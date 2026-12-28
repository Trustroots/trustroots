import SwiftUI
import TrustrootsShared

struct MessageThreadAccumulator {
    private var loadedIDs = Set<String>()
    private(set) var threads: [MessageThread] = []

    mutating func append(_ page: [MessageThread]) {
        threads.append(contentsOf: page.filter { loadedIDs.insert($0.id).inserted })
    }
}

struct MessageInboxView: View {
    @ObservedObject var session: MemberSessionStore
    let openSearch: () -> Void
    @State private var threads: [MessageThread] = []
    @State private var filterText = ""
    @State private var threadMessages: [String: [DirectMessage]] = [:]
    @State private var isSearchingThreadContent = false
    @State private var isLoading = true
    @State private var errorMessage: String?
    @State private var selectedThread: MessageThread?
    @State private var reloadID = 0

    private let api = TrustrootsAPI()

    var body: some View {
        let loadID = reloadID
        let search = searchRequest

        NavigationStack {
            ComposeMessageInbox(
                threads: filteredThreads.map(presentationThread),
                filter: filterText,
                hasThreads: !threads.isEmpty,
                isLoading: isLoading,
                isSearching: isSearchingThreadContent,
                error: errorMessage,
                serverURLString: session.serverURLString,
                // A previously hosted avatar can reappear before Compose replaces its row.
                canLoadAvatar: { id in threads.contains { $0.id == id && $0.readOnly != true } },
                onFilter: { filterText = $0 },
                onOpen: openConversation,
                onRetry: { reloadID += 1 },
                onSearch: openSearch
            )
            .navigationDestination(isPresented: isConversationOpen) {
                if let selectedThread {
                    ConversationView(
                        otherMember: selectedThread.otherMember(excluding: session.member?.username),
                        session: session,
                        readOnly: selectedThread.readOnly == true
                    ) {
                        // Hide the stale avatar before the inbox refreshes on return.
                        if let index = threads.firstIndex(where: { $0.id == selectedThread.id }) {
                            threads[index].readOnly = true
                        }
                    }
                }
            }
            .task(id: loadID) { await loadInbox(loadID: loadID) }
            .task(id: search) { await loadThreadContentIfNeeded(for: search) }
        }
    }

    private var isConversationOpen: Binding<Bool> {
        Binding(
            get: { selectedThread != nil },
            set: { isOpen in
                guard !isOpen, selectedThread != nil else { return }
                selectedThread = nil
                reloadID += 1
            }
        )
    }

    private func openConversation(threadID: String) {
        guard selectedThread == nil else { return }
        selectedThread = threads.first { $0.id == threadID }
    }

    private func presentationThread(_ thread: MessageThread) -> MemberInboxThread {
        let member = thread.otherMember(excluding: session.member?.username)
        let identity = MemberIdentityText(member: member)
        return MemberInboxThread(
            id: thread.id,
            memberId: thread.readOnly == true ? nil : member.id,
            name: identity.primary,
            handle: identity.secondary,
            excerpt: thread.message.excerpt?.plainText ?? "…",
            timestamp: thread.updated.relativeDescription,
            unread: !thread.read
        )
    }

    private var filteredThreads: [MessageThread] {
        let query = filterQuery
        guard !query.isEmpty else { return threads }
        return threads.filter { thread in
            let member = thread.otherMember(excluding: session.member?.username)
            let messages = threadMessages[thread.id] ?? []
            let fields = [member.displayName, member.username, thread.message.excerpt]
                .compactMap { $0 }
                + messages.map(\.content)
            return fields
                .joined(separator: " ")
                .localizedCaseInsensitiveContains(query)
        }
    }

    private var filterQuery: String {
        filterText.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private struct SearchRequest: Equatable {
        struct ThreadVersion: Equatable {
            let id: String
            let updated: Date
        }
        let query: String
        let threads: [ThreadVersion]
    }

    private var searchRequest: SearchRequest {
        SearchRequest(query: filterQuery, threads: threads.map { .init(id: $0.id, updated: $0.updated) })
    }

    private func loadInbox(loadID: Int) async {
        guard loadID == reloadID else { return }
        isLoading = true
        errorMessage = nil
        defer {
            if loadID == reloadID { isLoading = false }
        }

        let previousVersions = Dictionary(uniqueKeysWithValues: threads.map { ($0.id, $0.updated) })
        do {
            let pageSize = 50
            var page = 1
            var accumulator = MessageThreadAccumulator()

            while !Task.isCancelled {
                let pageThreads = try await api.inbox(
                    serverURLString: session.serverURLString,
                    page: page,
                    limit: pageSize
                )
                guard !Task.isCancelled, loadID == reloadID else { return }
                for thread in pageThreads where previousVersions[thread.id] != thread.updated {
                    threadMessages.removeValue(forKey: thread.id)
                }
                accumulator.append(pageThreads)
                threads = accumulator.threads

                guard pageThreads.count == pageSize else { break }
                page += 1
                await Task.yield()
            }
        } catch {
            guard !Task.isCancelled, loadID == reloadID else { return }
            errorMessage = error.localizedDescription
        }
    }

    private func loadThreadContentIfNeeded(for search: SearchRequest) async {
        guard search == searchRequest else { return }
        let needsContent = threads.filter { threadMessages[$0.id] == nil }
        isSearchingThreadContent = !search.query.isEmpty && !needsContent.isEmpty
        guard isSearchingThreadContent else { return }
        defer {
            if search == searchRequest { isSearchingThreadContent = false }
        }

        for thread in needsContent {
            guard !Task.isCancelled else { return }
            guard let memberID = thread.otherMember(excluding: session.member?.username).id else { continue }
            let messages = try? await api.conversation(
                serverURLString: session.serverURLString,
                memberID: memberID,
                markRead: false
            )
            guard !Task.isCancelled, search == searchRequest else { return }
            threadMessages[thread.id] = messages
        }
    }
}

@MainActor
private struct ComposeMessageInbox: UIViewControllerRepresentable {
    let threads: [MemberInboxThread]
    let filter: String
    let hasThreads: Bool
    let isLoading: Bool
    let isSearching: Bool
    let error: String?
    let serverURLString: String
    let canLoadAvatar: (String) -> Bool
    let onFilter: (String) -> Void
    let onOpen: (String) -> Void
    let onRetry: () -> Void
    let onSearch: () -> Void

    final class Coordinator {
        let state = MemberInboxState()
        var onFilter: ((String) -> Void)?
        var onOpen: ((String) -> Void)?
        var onRetry: (() -> Void)?
        var onSearch: (() -> Void)?
        var serverURLString = ""
    }

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIViewController(context: Context) -> UIViewController {
        update(context.coordinator)
        let coordinator = context.coordinator
        return MainViewControllerKt.MemberInboxViewController(
            state: coordinator.state,
            onFilter: { [weak coordinator] filter in coordinator?.onFilter?(filter) },
            onOpen: { [weak coordinator] threadID in coordinator?.onOpen?(threadID) },
            onRetry: { [weak coordinator] in coordinator?.onRetry?() },
            onSearch: { [weak coordinator] in coordinator?.onSearch?() },
            createAvatar: { [weak coordinator] thread in
                guard let coordinator else { return UIViewController() }
                return makeSharedMemberAvatarController(
                    memberID: thread.memberId,
                    name: thread.name,
                    serverURLString: coordinator.serverURLString,
                    size: 40,
                    canLoad: { canLoadAvatar(thread.id) }
                )
            }
        )
    }

    func updateUIViewController(_ uiViewController: UIViewController, context: Context) {
        update(context.coordinator)
    }

    private func update(_ coordinator: Coordinator) {
        coordinator.onFilter = onFilter
        coordinator.onOpen = onOpen
        coordinator.onRetry = onRetry
        coordinator.onSearch = onSearch
        coordinator.serverURLString = serverURLString
        coordinator.state.update(
            threads: threads,
            filter: filter,
            hasThreads: hasThreads,
            isLoading: isLoading,
            isSearching: isSearching,
            error: error
        )
    }
}

struct ConversationView: View {
    let otherMember: MiniMember
    @ObservedObject var session: MemberSessionStore
    @State private var messages: [DirectMessage] = []
    let onReadOnly: () -> Void
    @State private var readOnly: Bool
    @State private var showingReport = false
    @State private var nextPage: Int?
    @State private var isLoading = false
    @State private var hasLoaded = false
    @State private var loadError: String?
    @State private var sendError: String?
    @State private var draftError: String?
    @State private var draft = ""
    @State private var isSending = false
    @State private var conversationExperience: ConversationExperience?
    @State private var hasCheckedExperience = false
    @State private var showingExperienceForm = false
    @State private var hostingMode = false
    @State private var editingHosting = false
    @State private var hostingGuests = 1
    @State private var hostingArrival = ""
    @State private var hostingDeparture = ""
    @State private var hostingContext: HostingContext?
    @State private var hostingDescription = AttributedString()
    @State private var hasUnansweredHostingMessage: Bool?
    @State private var hostingContextError: String?
    @State private var acknowledged = false
    @State private var contextRequest = UUID()

    private let api = TrustrootsAPI()
    private let drafts = PilotMessageDraftStore()

    init(
        otherMember: MiniMember,
        session: MemberSessionStore,
        readOnly: Bool = false,
        onReadOnly: @escaping () -> Void = {}
    ) {
        self.otherMember = otherMember
        self.session = session
        self.onReadOnly = onReadOnly
        _readOnly = State(initialValue: readOnly)
    }

    private var reportTarget: MiniMember? {
        guard readOnly, let id = otherMember.id else { return nil }
        return messages.lazy.compactMap { message in
            message.userFrom.id == id ? message.userFrom : message.userTo
        }.first { $0.id == id && $0.username?.isEmpty == false }
    }

    var body: some View {
        let key = draftKey
        ComposeConversation(
            messages: messages.map { message in
                PilotMessage(
                    id: message.id,
                    author: MemberIdentityText(member: message.userFrom).primary,
                    content: [message.displayText, message.hostingDetails?.summary].compactMap { $0 }.joined(separator: "\n"),
                    outgoing: message.isFrom(username: key?.username)
                )
            },
            draft: draft,
            isLoading: !hasLoaded || isLoading,
            isSending: isSending,
            loadError: loadError,
            sendError: sendError ?? draftError,
            experience: experienceAction?.title,
            canShareExperience: experienceAction?.canShare == true,
            hostingLabel: hostingMode ? "Edit hosting details" : "Add hosting details",
            hostingReady: !hostingMode || hostingReady,
            showHostingReplies: hasUnansweredHostingMessage ??
                HostingReplyPolicy.shouldShow(messages: messages, username: key?.username),
            readOnly: readOnly,
            canReport: reportTarget != nil,
            canLoadEarlier: readOnly && nextPage != nil,
            onReport: { showingReport = true },
            onLoadEarlier: {
                guard let key, let nextPage else { return }
                Task { await loadConversation(for: key, pageNumber: nextPage) }
            },
            onEditHosting: {
                guard !readOnly else { return }
                hostingMode = true
                editingHosting = true
            },
            onQuickReply: { accepted in
                guard let key else { return }
                let reply = accepted
                    ? #"<p data-hosting="yes"><b><i>Yes, I can host!</i></b></p>"#
                    : #"<p data-hosting="no"><b><i>Sorry I can't host</i></b></p>"#
                Task { await sendMessage(for: key, quickReply: reply) }
            },
            onDraft: { value in
                guard let key, draftKey == key else { return }
                draft = value
                storeDraft(value, for: key)
            },
            onSend: {
                guard let key else { return }
                Task { await sendMessage(for: key) }
            },
            onRetry: {
                guard let key else { return }
                Task { await loadConversation(for: key) }
            },
            onShareExperience: { showingExperienceForm = true }
        )
        .navigationTitle("")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                if readOnly || !hasLoaded || loadError != nil {
                    Text(MemberIdentityText(member: otherMember).primary).lineLimit(1)
                } else if let username = otherMember.username {
                    NavigationLink {
                        MemberProfileView(session: session, username: username)
                    } label: {
                        conversationMemberHeader
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("View \(otherMember.displayName ?? username)'s profile")
                } else {
                    conversationMemberHeader
                }
            }
        }
        .task(id: key) {
            guard let key else { return }
            resetHosting()
            hasUnansweredHostingMessage = nil
            editingHosting = false
            draft = drafts.load(key)
            await loadConversation(for: key)
        }
        .onChange(of: readOnly) { _, isReadOnly in
            if isReadOnly { onReadOnly() }
        }
        .sheet(isPresented: $showingReport) {
            if let target = reportTarget, let username = target.username {
                ReportMemberView(session: session, username: username, displayName: target.displayName ?? username)
            }
        }
        .sheet(isPresented: $editingHosting) {
            NavigationStack {
                Form {
                    if let hostingContext {
                        Section {
                            if !hostingContext.description.isEmpty {
                                Text(hostingDescription)
                                Text("Please read the host’s description before sharing your visit details.")
                            }
                            if hostingContext.acknowledgementRequired {
                                Toggle("I have read this host’s hosting description and requirements.", isOn: $acknowledged)
                            }
                        }
                    } else if let hostingContextError {
                        Text(hostingContextError)
                        Button("Retry") { contextRequest = UUID() }
                    } else {
                        ProgressView("Checking hosting details…")
                    }
                    Section {
                        Stepper("Guests: \(hostingGuests)", value: $hostingGuests, in: 1...100)
                        TextField("Arrival (YYYY-MM-DD, optional)", text: $hostingArrival)
                        TextField("Departure (YYYY-MM-DD, optional)", text: $hostingDeparture)
                        if let validation = HostingDetailsValidation.error(guests: hostingGuests, arrival: hostingArrival, departure: hostingDeparture) {
                            Text(validation).foregroundStyle(.red)
                        }
                    }
                    Button("Remove hosting details") {
                        resetHosting()
                        editingHosting = false
                    }
                }
                .navigationTitle("Hosting details")
                .toolbar {
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Done") { editingHosting = false }.disabled(!hostingReady)
                    }
                }
                .task(id: contextRequest) {
                    if let key { await loadHostingContext(for: key) }
                }
            }
        }
        .sheet(isPresented: $showingExperienceForm) {
            if let key {
                CreateExperienceView(member: otherMember, key: key, isCurrent: { self.draftKey == key }) { createdExperience in
                    conversationExperience = createdExperience
                    showingExperienceForm = false
                }
            }
        }
    }

    private var draftKey: PilotMessageDraftStore.Key? {
        guard let username = session.member?.username, let recipientID = otherMember.id,
              let server = TrustrootsAPIConfiguration(baseURLString: session.serverURLString) else { return nil }
        return .init(server: server.normalizedURLString, username: username, recipientID: recipientID)
    }

    private var experienceAction: (title: String, canShare: Bool)? {
        guard hasCheckedExperience else { return nil }
        if let conversationExperience {
            if conversationExperience.userFromID == otherMember.id, conversationExperience.response == nil {
                return ("They shared an experience — share yours", true)
            }
            return ("There is an experience between you", false)
        }
        return messages.count >= 6 ? ("You’ve talked a while — share an experience", true) : nil
    }

    private var conversationMemberHeader: some View {
        MemberIdentityView(
            member: otherMember,
            serverURLString: session.serverURLString,
            avatarSize: 28,
            primaryFont: .caption.weight(.semibold),
            secondaryFont: .caption2,
            secondaryForeground: .secondary,
            lineLimit: 1
        )
        .frame(maxWidth: 220)
    }

    private func loadConversation(for key: PilotMessageDraftStore.Key, pageNumber: Int = 1) async {
        guard !isLoading, draftKey == key, pageNumber == 1 || pageNumber == nextPage else { return }
        isLoading = true
        loadError = nil
        defer {
            isLoading = false
            if !Task.isCancelled { hasLoaded = true }
        }

        do {
            let page = try await api.conversationPage(serverURLString: key.server, memberID: key.recipientID, page: pageNumber)
            guard !Task.isCancelled, draftKey == key else { return }
            if pageNumber == 1 {
                readOnly = page.readOnly ?? readOnly
                messages = page.messages
            } else {
                let knownIDs = Set(messages.map(\.id))
                messages.append(contentsOf: page.messages.filter { !knownIDs.contains($0.id) })
            }
            nextPage = page.messages.count == TrustrootsAPI.conversationPageSize ? pageNumber + 1 : nil
            // The server clears the private inbox badge without sharing a receipt
            // for blocked conversations. Older servers may omit readOnly.
            if !readOnly || page.readOnly == true {
                try? await api.markMessagesRead(
                    serverURLString: key.server,
                    messageIDs: page.messages.filter { !$0.isFrom(username: key.username) }.map(\.id)
                )
            }
            guard !readOnly else { return }
            hasUnansweredHostingMessage = page.hasUnansweredHostingMessage
            let experience = try? await api.conversationExperience(
                serverURLString: key.server,
                memberID: key.recipientID
            )
            guard !Task.isCancelled, draftKey == key else { return }
            conversationExperience = experience
            hasCheckedExperience = true
        } catch {
            guard !Task.isCancelled, draftKey == key else { return }
            loadError = error.localizedDescription
        }
    }

    private func storeDraft(_ value: String, for key: PilotMessageDraftStore.Key) {
        do {
            try drafts.save(value, for: key)
            draftError = nil
        } catch {
            draftError = "Could not save the draft on this device."
        }
    }

    private var hostingDetails: HostingMessageDetails? {
        HostingDetailsValidation.details(guests: hostingGuests, arrival: hostingArrival, departure: hostingDeparture)
    }

    private var hostingReady: Bool {
        guard let hostingContext, hostingDetails != nil else { return false }
        return !hostingContext.acknowledgementRequired || acknowledged
    }

    private func resetHosting() {
        hostingMode = false
        hostingGuests = 1
        hostingArrival = ""
        hostingDeparture = ""
        hostingContext = nil
        hostingContextError = nil
        acknowledged = false
    }

    private func loadHostingContext(for key: PilotMessageDraftStore.Key) async {
        hostingContextError = nil
        do {
            let context = try await api.hostingContext(serverURLString: key.server, userID: key.recipientID)
            guard !Task.isCancelled, draftKey == key, hostingMode else { return }
            if context != hostingContext { acknowledged = false }
            hostingContext = context
            hostingDescription = TrustrootsRichText.formattedHTML(context.description)
        } catch {
            guard !Task.isCancelled, draftKey == key, hostingMode else { return }
            hostingContext = nil
            hostingContextError = error.localizedDescription
        }
    }

    private func sendMessage(for key: PilotMessageDraftStore.Key, quickReply: String? = nil) async {
        let withHosting = quickReply == nil && hostingMode
        guard !readOnly, hasLoaded, loadError == nil, !withHosting || hostingReady else { return }
        let content = quickReply ?? draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard draftKey == key, !content.isEmpty, !isSending, !isLoading else { return }
        isSending = true
        sendError = nil
        defer { isSending = false }

        do {
            let sent = try await api.sendMessage(
                serverURLString: key.server,
                memberID: key.recipientID,
                content: content,
                hostingDescriptionAcknowledged: withHosting && hostingContext?.acknowledgementRequired == true ? acknowledged : nil,
                hostingDetails: withHosting ? hostingDetails : nil
            )
            guard draftKey == key else { return }
            messages.removeAll { $0.id == sent.id }
            messages.insert(sent, at: 0)
            hasUnansweredHostingMessage = false
            if quickReply == nil {
                draft = ""
                storeDraft("", for: key)
                resetHosting()
            }
        } catch {
            guard draftKey == key else { return }
            if error as? TrustrootsAPIError == .conversationReadOnly {
                readOnly = true
                editingHosting = false
                showingExperienceForm = false
                resetHosting()
                return
            }
            sendError = error.localizedDescription
            if withHosting, error as? TrustrootsAPIError == .hostingDescriptionAcknowledgementRequired {
                acknowledged = false
                hostingContext = nil
                editingHosting = true
            }
        }
    }
}

@MainActor
private struct ComposeConversation: UIViewControllerRepresentable {
    let messages: [PilotMessage]
    let draft: String
    let isLoading: Bool
    let isSending: Bool
    let loadError: String?
    let sendError: String?
    let experience: String?
    let canShareExperience: Bool
    let hostingLabel: String
    let hostingReady: Bool
    let showHostingReplies: Bool
    let readOnly: Bool
    let canReport: Bool
    let canLoadEarlier: Bool
    let onReport: () -> Void
    let onLoadEarlier: () -> Void
    let onEditHosting: () -> Void
    let onQuickReply: (Bool) -> Void
    let onDraft: (String) -> Void
    let onSend: () -> Void
    let onRetry: () -> Void
    let onShareExperience: () -> Void

    final class Coordinator {
        let state = MemberConversationState()
        var view: ComposeConversation?
    }

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIViewController(context: Context) -> UIViewController {
        let coordinator = context.coordinator
        update(coordinator)
        return MainViewControllerKt.MemberConversationViewController(
            state: coordinator.state,
            onDraft: { [weak coordinator] in coordinator?.view?.onDraft($0) },
            onSend: { [weak coordinator] in coordinator?.view?.onSend() },
            onRetry: { [weak coordinator] in coordinator?.view?.onRetry() },
            onShareExperience: { [weak coordinator] in coordinator?.view?.onShareExperience() },
            onEditHosting: { [weak coordinator] in coordinator?.view?.onEditHosting() },
            onAcceptHosting: { [weak coordinator] in coordinator?.view?.onQuickReply(true) },
            onDeclineHosting: { [weak coordinator] in coordinator?.view?.onQuickReply(false) },
            onReport: { [weak coordinator] in coordinator?.view?.onReport() },
            onLoadEarlier: { [weak coordinator] in coordinator?.view?.onLoadEarlier() }
        )
    }

    func updateUIViewController(_ controller: UIViewController, context: Context) {
        update(context.coordinator)
    }

    private func update(_ coordinator: Coordinator) {
        coordinator.view = self
        coordinator.state.update(
            messages: messages,
            draft: draft,
            isLoading: isLoading,
            isSending: isSending,
            loadError: loadError,
            sendError: sendError,
            experience: experience,
            canShareExperience: canShareExperience,
            hostingLabel: hostingLabel,
            hostingReady: hostingReady,
            showHostingReplies: showHostingReplies,
            readOnly: readOnly,
            canReport: canReport,
            canLoadEarlier: canLoadEarlier
        )
    }
}

private struct CreateExperienceView: View {
    let member: MiniMember
    let key: PilotMessageDraftStore.Key
    let isCurrent: () -> Bool
    let onCreated: (ConversationExperience) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var isSaving = false
    @State private var errorMessage: String?

    private let api = TrustrootsAPI()

    var body: some View {
        NavigationStack {
            ComposeExperienceForm(isSaving: isSaving, error: errorMessage) { draft in
                Task { await createExperience(draft) }
            }
            .navigationTitle("Experience with \(member.displayName ?? member.username ?? "member")")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
        }
    }

    private func createExperience(_ draft: MemberExperienceDraft) async {
        guard isCurrent(), !isSaving, draft.hasInteraction else { return }
        isSaving = true
        errorMessage = nil
        defer { isSaving = false }
        do {
            let created = try await api.createExperience(
                serverURLString: key.server,
                memberID: key.recipientID,
                met: draft.met,
                hosted: draft.hosted,
                wasGuest: draft.wasGuest,
                recommendation: draft.recommendation.wireValue,
                feedback: draft.feedback.trimmingCharacters(in: .whitespacesAndNewlines)
            )
            guard isCurrent() else { return }
            onCreated(created)
        } catch {
            guard isCurrent() else { return }
            errorMessage = error.localizedDescription
        }
    }
}

@MainActor
private struct ComposeExperienceForm: UIViewControllerRepresentable {
    let isSaving: Bool
    let error: String?
    let onSubmit: (MemberExperienceDraft) -> Void

    final class Coordinator {
        let state = MemberExperienceFormState()
        var onSubmit: ((MemberExperienceDraft) -> Void)?
    }

    func makeCoordinator() -> Coordinator {
        Coordinator()
    }

    func makeUIViewController(context: Context) -> UIViewController {
        let coordinator = context.coordinator
        update(coordinator)
        return MemberExperienceFormControllerKt.MemberExperienceFormViewController(
            state: coordinator.state,
            onSubmit: { [weak coordinator] in coordinator?.onSubmit?($0) }
        )
    }

    func updateUIViewController(_ controller: UIViewController, context: Context) {
        update(context.coordinator)
    }

    private func update(_ coordinator: Coordinator) {
        coordinator.onSubmit = onSubmit
        coordinator.state.updateSubmission(isSaving: isSaving, error: error)
    }
}

private extension String {
    var plainText: String {
        replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
    }
}

private extension Date {
    var relativeDescription: String {
        formatted(.relative(presentation: .numeric))
    }
}
