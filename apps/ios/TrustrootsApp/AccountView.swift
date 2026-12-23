import SwiftUI
import TrustrootsShared

struct AccountView: View {
    @ObservedObject var session: MemberSessionStore
    let openPasswordRecovery: () -> Void
    @State private var profile: MemberProfile?
    @State private var email = ""
    @State private var newsletter = false
    @State private var currentPassword = ""
    @State private var newPassword = ""
    @State private var verifyPassword = ""
    @State private var isLoading = false
    @State private var isSavingAccount = false
    @State private var isChangingPassword = false
    @State private var emailSectionHeight: CGFloat = 1
    @State private var passwordActionsHeight: CGFloat = 1
    @State private var emailSectionPosition = AccountSectionPosition()
    @State private var passwordActionsPosition = AccountSectionPosition()
    @State private var accountConfirmation: String?
    @State private var accountError: String?
    @State private var confirmation: String?
    @State private var errorMessage: String?
    @State private var showNostranslationSigning = false
    @State private var showBlockedMembers = false
    @FocusState private var focusedPassword: PasswordField?

    private enum PasswordField: Hashable {
        case current, new, repeatNew
    }

    private let api = TrustrootsAPI()

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                ComposeAccountOverviewSection(section: .heading)
                Button {
                    showBlockedMembers = true
                } label: {
                    HStack {
                        Label("Blocked members", systemImage: "person.crop.circle.badge.minus")
                        Spacer()
                        Image(systemName: "chevron.forward").foregroundStyle(.secondary)
                    }
                    .padding(16)
                    .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 18))
                }
                .tint(TrustrootsPalette.darkGreen)
                .accessibilityIdentifier("account-blocked-members")

                if isLoading && profile == nil {
                    ProgressView("Loading account…")
                        .frame(maxWidth: .infinity, minHeight: 240)
                } else {
                    NostrKeySection(
                        linkedNpub: profile?.nostrNpub,
                        profileLoaded: profile != nil,
                        server: session.serverURLString,
                        updateProfileLink: updateNostrProfile
                    )
                    ComposeAccountOverviewSection(section: .signing) {
                        showNostranslationSigning = true
                    }
                    emailSection
                    passwordSection
                    ComposeAccountOverviewSection(section: .signout) {
                        Task { await session.signOut() }
                    }
                }
            }
            .padding(16)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityIdentifier("account-scroll-view")
        .task { await loadAccount() }
        .sheet(isPresented: $showBlockedMembers) {
            BlockedMembersView(session: session)
        }
        .sheet(isPresented: $showNostranslationSigning) {
            NostranslationSigningSheet(serverURLString: session.serverURLString)
        }
    }

    private var emailSection: some View {
        ComposeAccountPreferences(
            email: $email,
            newsletter: $newsletter,
            height: $emailSectionHeight,
            position: emailSectionPosition,
            pendingEmail: profile?.emailTemporary,
            isSaving: isSavingAccount,
            confirmation: accountConfirmation,
            error: accountError,
            onSave: { Task { await saveAccount() } }
        )
        .frame(maxWidth: .infinity)
        .frame(height: emailSectionHeight)
        .clipped()
        .trackAccountSectionPosition(emailSectionPosition)
    }

    private var passwordSection: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Password")
                .font(.headline)
            SecureField("Current password", text: $currentPassword)
                .focused($focusedPassword, equals: .current)
                .submitLabel(.next)
                .onSubmit { focusedPassword = .new }
            SecureField("New password", text: $newPassword)
                .focused($focusedPassword, equals: .new)
                .submitLabel(.next)
                .onSubmit { focusedPassword = .repeatNew }
            SecureField("Repeat new password", text: $verifyPassword)
                .focused($focusedPassword, equals: .repeatNew)
                .submitLabel(.done)
                .onSubmit { focusedPassword = nil }

            ComposePasswordActions(
                height: $passwordActionsHeight,
                position: passwordActionsPosition,
                canSubmit: hasPasswordInputs,
                isChanging: isChangingPassword,
                confirmation: confirmation,
                error: errorMessage,
                onChangePassword: { Task { await changePassword() } },
                onRecoverPassword: openPasswordRecovery
            )
            .frame(maxWidth: .infinity)
            .frame(height: passwordActionsHeight)
            .clipped()
            .trackAccountSectionPosition(passwordActionsPosition)
        }
        .textFieldStyle(.roundedBorder)
        .padding(16)
        .background(Color(.secondarySystemBackground))
        .clipShape(RoundedRectangle(cornerRadius: 18, style: .continuous))
    }

    private var hasPasswordInputs: Bool {
        !currentPassword.isEmpty && !newPassword.isEmpty && !verifyPassword.isEmpty
    }

    private func loadAccount() async {
        guard !isLoading, let username = session.member?.username else { return }
        let serverURLString = session.serverURLString
        isLoading = true
        email = session.member?.email ?? ""
        newsletter = session.member?.newsletter ?? false
        defer { isLoading = false }
        do {
            let capturedRevision = NostrIdentityManager.shared.revision
            let loaded = try await api.profile(serverURLString: serverURLString, username: username, allowSaved: false)
            guard NostrIdentityManager.shared.isCurrent(capturedRevision),
                  loaded.username.caseInsensitiveCompare(username) == .orderedSame else { return }
            try NostrIdentityManager.shared.considerLegacy(linkedNpub: loaded.nostrNpub, capturedRevision: capturedRevision)
            profile = loaded
            email = loaded.email ?? session.member?.email ?? email
            newsletter = loaded.newsletter ?? session.member?.newsletter ?? newsletter

            if session.member?.email == nil || session.member?.newsletter == nil {
                // Adoption changes the key revision; bind the next response to
                // the resulting account/key rather than the earlier candidate.
                let accountRevision = NostrIdentityManager.shared.revision
                let account = try await api.currentMember(serverURLString: serverURLString)
                guard NostrIdentityManager.shared.isCurrent(accountRevision),
                      account.username.caseInsensitiveCompare(username) == .orderedSame else { return }
                email = account.email ?? email
                newsletter = account.newsletter ?? newsletter
                session.updateAccountDetails(email: account.email, newsletter: account.newsletter)
            }
        } catch {
            accountError = error.localizedDescription
        }
    }

    @MainActor
    private func updateNostrProfile(_ npub: String?, remote: RemoteProfileProof?) async throws {
        let identity = NostrIdentityManager.shared
        let revision = identity.revision
        let server = session.serverURLString
        guard let username = session.member?.username, identity.isCurrent(revision) else {
            throw NostrIdentityError.inactiveSession
        }
        let proof: [String: Any]?
        if let remote, remote.npub == npub {
            proof = remote.signed
        } else if let npub {
            let challenge = try await api.nostrProfileChallenge(serverURLString: server, npub: npub)
            try Task.checkCancellation()
            guard identity.isCurrent(revision), identity.npub == npub, let secret = identity.secret() else {
                throw NostrIdentityError.inactiveSession
            }
            proof = try NIP07Bridge.signProfileChallenge(challenge, serverURLString: server, secret: secret)
        } else {
            proof = nil
        }
        try Task.checkCancellation()
        let updated = try await api.updateNostrProfile(serverURLString: server, npub: npub, proof: proof)
        guard identity.isCurrent(revision), updated.username.caseInsensitiveCompare(username) == .orderedSame else { return }
        profile = updated
    }

    private func saveAccount() async {
        let submittedEmail = email.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !isSavingAccount, !submittedEmail.isEmpty else { return }
        isSavingAccount = true
        accountError = nil
        accountConfirmation = nil
        defer { isSavingAccount = false }
        do {
            let updated = try await api.updateAccount(
                serverURLString: session.serverURLString,
                email: submittedEmail,
                newsletter: newsletter
            )
            profile = updated
            email = updated.email ?? email
            newsletter = updated.newsletter ?? newsletter
            session.updateAccountDetails(email: email, newsletter: newsletter)
            accountConfirmation = "Account settings saved."
        } catch {
            accountError = error.localizedDescription
        }
    }

    private func changePassword() async {
        guard hasPasswordInputs, !isChangingPassword else { return }
        focusedPassword = nil
        isChangingPassword = true
        errorMessage = nil
        confirmation = nil
        defer { isChangingPassword = false }
        do {
            try await api.changePassword(
                serverURLString: session.serverURLString,
                currentPassword: currentPassword,
                newPassword: newPassword,
                verifyPassword: verifyPassword
            )
            currentPassword = ""
            newPassword = ""
            verifyPassword = ""
            confirmation = "Your password has been changed."
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

private struct BlockedMembersView: View {
    @ObservedObject var session: MemberSessionStore
    @Environment(\.dismiss) private var dismiss
    @State private var members: [MiniMember]?
    @State private var error: String?
    @State private var reloadID = 0

    var body: some View {
        NavigationStack {
            Group {
                if let members {
                    if members.isEmpty {
                        Text("You have no blocked members.")
                    } else {
                        List(members, id: \.id) { member in
                            let identity = MemberIdentityText(member: member)
                            let label = VStack(alignment: .leading) {
                                Text(identity.primary)
                                if let handle = identity.secondary {
                                    Text(handle).font(.caption).foregroundStyle(.secondary)
                                }
                            }
                            if member.hasConversation, let memberID = member.id {
                                NavigationLink {
                                    ConversationView(otherMember: member, session: session, readOnly: true)
                                } label: {
                                    VStack(alignment: .leading, spacing: 6) {
                                        label
                                        Text("View past messages").foregroundStyle(TrustrootsPalette.darkGreen)
                                    }
                                }
                                .accessibilityIdentifier("view-past-messages-\(memberID)")
                            } else {
                                label
                            }
                        }
                    }
                } else if let error {
                    VStack {
                        Text(error)
                        Button("Try again") { reloadID += 1 }
                    }
                } else {
                    ProgressView("Loading blocked members…")
                }
            }
            .navigationTitle("Blocked members")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .task(id: reloadID) {
                error = nil
                do {
                    let result = try await TrustrootsAPI().blockedMembers(serverURLString: session.serverURLString)
                    guard !Task.isCancelled else { return }
                    members = result.filter { $0.id != nil }
                } catch {
                    guard !Task.isCancelled else { return }
                    self.error = error.localizedDescription
                }
            }
        }
        .tint(TrustrootsPalette.darkGreen)
    }
}

@MainActor
private struct ComposeAccountOverviewSection: View {
    let section: MemberAccountOverviewSection
    let onAction: () -> Void
    @State private var height: CGFloat = 1
    @State private var position = AccountSectionPosition()

    init(section: MemberAccountOverviewSection, onAction: @escaping () -> Void = {}) {
        self.section = section
        self.onAction = onAction
    }

    var body: some View {
        Controller(section: section, position: position, onAction: onAction, height: $height)
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .clipped()
            .trackAccountSectionPosition(position)
    }

    private struct Controller: UIViewControllerRepresentable {
        let section: MemberAccountOverviewSection
        let position: AccountSectionPosition
        let onAction: () -> Void
        @Binding var height: CGFloat

        final class Coordinator {
            var onAction: () -> Void = {}
        }

        func makeCoordinator() -> Coordinator { Coordinator() }

        func makeUIViewController(context: Context) -> UIViewController {
            let coordinator = context.coordinator
            coordinator.onAction = onAction
            let measuredHeight = $height
            return MemberAccountOverviewViewControllerKt.MemberAccountOverviewViewController(
                section: section,
                position: position,
                onAction: { [weak coordinator] in coordinator?.onAction() },
                onHeight: { value in
                    let next = max(1, CGFloat(value.doubleValue))
                    Task { @MainActor in
                        if measuredHeight.wrappedValue != next {
                            measuredHeight.wrappedValue = next
                        }
                    }
                }
            )
        }

        func updateUIViewController(_ uiViewController: UIViewController, context: Context) {
            context.coordinator.onAction = onAction
        }
    }
}

@MainActor
private struct ComposePasswordActions: UIViewControllerRepresentable {
    @Binding var height: CGFloat
    let position: AccountSectionPosition
    let canSubmit: Bool
    let isChanging: Bool
    let confirmation: String?
    let error: String?
    let onChangePassword: () -> Void
    let onRecoverPassword: () -> Void

    final class Coordinator {
        let state = MemberAccountPasswordActionsState()
        var onChangePassword: (() -> Void)?
        var onRecoverPassword: (() -> Void)?
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIViewController(context: Context) -> UIViewController {
        let coordinator = context.coordinator
        update(coordinator)
        let measuredHeight = $height
        return MemberAccountPasswordActionsViewControllerKt.MemberAccountPasswordActionsViewController(
            state: coordinator.state,
            position: position,
            onChangePassword: { [weak coordinator] in coordinator?.onChangePassword?() },
            onRecoverPassword: { [weak coordinator] in coordinator?.onRecoverPassword?() },
            onHeight: { value in
                let next = max(1, CGFloat(value.doubleValue))
                Task { @MainActor in
                    if measuredHeight.wrappedValue != next {
                        measuredHeight.wrappedValue = next
                    }
                }
            }
        )
    }

    func updateUIViewController(_ uiViewController: UIViewController, context: Context) {
        update(context.coordinator)
    }

    private func update(_ coordinator: Coordinator) {
        coordinator.onChangePassword = onChangePassword
        coordinator.onRecoverPassword = onRecoverPassword
        coordinator.state.update(
            canSubmit: canSubmit,
            isChanging: isChanging,
            confirmation: confirmation,
            error: error
        )
    }
}

@MainActor
private struct ComposeAccountPreferences: UIViewControllerRepresentable {
    @Binding var email: String
    @Binding var newsletter: Bool
    @Binding var height: CGFloat
    let position: AccountSectionPosition
    let pendingEmail: String?
    let isSaving: Bool
    let confirmation: String?
    let error: String?
    let onSave: () -> Void

    final class Coordinator {
        let state = MemberAccountPreferencesState()
        var onEmail: ((String) -> Void)?
        var onNewsletter: ((Bool) -> Void)?
        var onSave: (() -> Void)?
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIViewController(context: Context) -> UIViewController {
        let coordinator = context.coordinator
        update(coordinator)
        let measuredHeight = $height
        return MemberAccountPreferencesViewControllerKt.MemberAccountPreferencesViewController(
            state: coordinator.state,
            position: position,
            onEmail: { [weak coordinator] in coordinator?.onEmail?($0) },
            onNewsletter: { [weak coordinator] in coordinator?.onNewsletter?($0.boolValue) },
            onSave: { [weak coordinator] in coordinator?.onSave?() },
            onHeight: { value in
                let next = max(1, CGFloat(value.doubleValue))
                Task { @MainActor in
                    if measuredHeight.wrappedValue != next {
                        measuredHeight.wrappedValue = next
                    }
                }
            }
        )
    }

    func updateUIViewController(_ uiViewController: UIViewController, context: Context) {
        update(context.coordinator)
    }

    private func update(_ coordinator: Coordinator) {
        let emailBinding = $email
        let newsletterBinding = $newsletter
        coordinator.onEmail = { emailBinding.wrappedValue = $0 }
        coordinator.onNewsletter = { newsletterBinding.wrappedValue = $0 }
        coordinator.onSave = onSave
        coordinator.state.update(
            email: email,
            newsletter: newsletter,
            pendingEmail: pendingEmail,
            isSaving: isSaving,
            confirmation: confirmation,
            error: error
        )
    }
}

extension View {
    func trackAccountSectionPosition(_ position: AccountSectionPosition) -> some View {
        onGeometryChange(for: CGPoint.self) { $0.frame(in: .global).origin } action: { origin in
            position.updateOrigin(x: Double(origin.x), y: Double(origin.y))
        }
    }
}
