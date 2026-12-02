import AuthenticationServices
import SwiftUI
import UIKit

struct SignInView: View {
    @ObservedObject var session: MemberSessionStore
    @State private var browserRoute: TrustrootsBrowserRoute?
    @State private var code = ""
    @State private var apiStatus: MobileAPIStatus?
    @ScaledMetric(relativeTo: .caption2) private var buildInfoSize: CGFloat = 8

    private let api = TrustrootsAPI()

    var body: some View {
        VStack(spacing: 0) {
            Group {
                if let attempt = session.nativeMfa {
                    nativeVerification(passkeyAvailable: attempt.passkeyAvailable)
                } else {
                    SharedSignInController(session: session) {
                        browserRoute = .join
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)

            if session.requiresBrowserSignIn {
                VStack(spacing: 8) {
                    Button("Continue in browser") {
                        Task { await session.signInUsingBrowser(open: openBrowser) }
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(session.isSigningIn)
                    .accessibilityIdentifier("sign-in-browser")
                    if let error = session.browserSignInError {
                        Text(error)
                            .font(.footnote)
                            .foregroundStyle(.red)
                            .multilineTextAlignment(.center)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 12)
            }

            VStack(spacing: 5) {
#if DEBUG && targetEnvironment(simulator)
                Picker("API server", selection: $session.serverURLString) {
                    Text("Local API")
                        .tag(TrustrootsAPIConfiguration.localDefaultURLString)
                    Text("Live Trustroots")
                        .tag(TrustrootsAPIConfiguration.productionURLString)
                }
                .pickerStyle(.segmented)
                .disabled(session.isSigningIn)
#endif

                VStack(spacing: 2) {
                    if let apiStatus {
                        Text("API build: \(apiStatus.buildVersion)")
                    }
                    Text("iOS build: \(TrustrootsBuildInfo.formatted())")
                        .accessibilityLabel("iOS build time: \(TrustrootsBuildInfo.formatted())")
                        .accessibilityIdentifier("sign-in-ios-build")
                }
                .font(.system(size: buildInfoSize, design: .monospaced))
            }
            .foregroundStyle(.secondary)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 16)
            .padding(.bottom, 12)
        }
        .fullScreenCover(item: $browserRoute) { route in
            TrustrootsBrowserView(route: route) {
                browserRoute = nil
            }
        }
        .task(id: session.serverURLString) {
            apiStatus = nil
            let status = try? await api.status(serverURLString: session.serverURLString)
            if !Task.isCancelled { apiStatus = status }
        }
    }

    private func nativeVerification(passkeyAvailable: Bool) -> some View {
        Form {
            Section("Verify your sign-in") {
                SecureField("Authenticator or recovery code", text: $code)
                    .textContentType(.oneTimeCode)
                    .accessibilityIdentifier("sign-in-mfa-code")
                    .onSubmit(verifyCode)
                Button("Verify code", action: verifyCode)
                    .disabled(code.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                    .accessibilityIdentifier("sign-in-mfa-verify")
                if passkeyAvailable {
                    Button("Use a registered passkey") {
                        code = ""
                        Task {
                            await session.verifyNativePasskey { options in
                                guard let window = activeWindow else {
                                    throw MobilePasskeyPrompt.unavailable
                                }
                                return try await MobilePasskeyPrompt(anchor: window).authenticate(options)
                            }
                        }
                    }
                    .accessibilityIdentifier("sign-in-mfa-passkey")
                }
                Button("Start sign-in again") {
                    code = ""
                    session.cancelNativeMfa()
                }
            }
            .disabled(session.isSigningIn)

            if let error = session.errorMessage {
                Text(error)
                    .foregroundStyle(.red)
                    .accessibilityIdentifier("sign-in-mfa-error")
            }
            if session.isSigningIn { ProgressView() }
        }
    }

    private func verifyCode() {
        let enteredCode = code.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !enteredCode.isEmpty, !session.isSigningIn else { return }
        code = ""
        Task { await session.verifyNativeCode(enteredCode) }
    }

    @MainActor
    private var activeWindow: UIWindow? {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }?.keyWindow
    }

    @MainActor
    private func openBrowser(_ url: URL) async throws -> URL {
        guard let window = activeWindow else {
            throw TrustrootsAPIError.serverMessage("Could not open browser sign-in. Please try again.")
        }
        return try await MobileSignInBrowser(anchor: window).open(url)
    }
}

@MainActor
private final class MobilePasskeyPrompt: NSObject, ASAuthorizationControllerDelegate, ASAuthorizationControllerPresentationContextProviding {
    static let unavailable = TrustrootsAPIError.serverMessage("Passkey sign-in did not complete. Try again or use a code.")
    private let anchor: ASPresentationAnchor
    private var continuation: CheckedContinuation<[String: Any], Error>?

    init(anchor: ASPresentationAnchor) {
        self.anchor = anchor
    }

    func authenticate(_ options: MobilePasskeyOptions.Options) async throws -> [String: Any] {
        let challenge = try Self.decode(options.challenge)
        let provider = ASAuthorizationPlatformPublicKeyCredentialProvider(relyingPartyIdentifier: options.rpId)
        let request = provider.createCredentialAssertionRequest(challenge: challenge)
        request.allowedCredentials = try options.allowCredentials.map {
            ASAuthorizationPlatformPublicKeyCredentialDescriptor(credentialID: try Self.decode($0.id))
        }
        request.userVerificationPreference = .required
        let controller = ASAuthorizationController(authorizationRequests: [request])
        controller.delegate = self
        controller.presentationContextProvider = self
        defer { withExtendedLifetime(controller) {} }
        return try await withCheckedThrowingContinuation { continuation in
            self.continuation = continuation
            controller.performRequests()
        }
    }

    func presentationAnchor(for controller: ASAuthorizationController) -> ASPresentationAnchor { anchor }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithAuthorization authorization: ASAuthorization) {
        guard let credential = authorization.credential as? ASAuthorizationPlatformPublicKeyCredentialAssertion else {
            finish(.failure(Self.unavailable))
            return
        }
        let id = Self.encode(credential.credentialID)
        var response = [
            "clientDataJSON": Self.encode(credential.rawClientDataJSON),
            "authenticatorData": Self.encode(credential.rawAuthenticatorData),
            "signature": Self.encode(credential.signature),
        ]
        if !credential.userID.isEmpty { response["userHandle"] = Self.encode(credential.userID) }
        finish(.success([
            "id": id, "rawId": id, "type": "public-key", "clientExtensionResults": [:], "response": response,
        ]))
    }

    func authorizationController(controller: ASAuthorizationController, didCompleteWithError error: Error) {
        finish(.failure(Self.unavailable))
    }

    private func finish(_ result: Result<[String: Any], Error>) {
        let pending = continuation
        continuation = nil
        pending?.resume(with: result)
    }

    private static func encode(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    private static func decode(_ value: String) throws -> Data {
        let base64 = value.replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
        let padding = (4 - base64.count % 4) % 4
        guard let data = Data(base64Encoded: base64 + String(repeating: "=", count: padding)), !data.isEmpty else {
            throw TrustrootsAPIError.invalidResponse
        }
        return data
    }
}

@MainActor
private final class MobileSignInBrowser: NSObject, ASWebAuthenticationPresentationContextProviding {
    private let anchor: ASPresentationAnchor
    private var session: ASWebAuthenticationSession?
    private var continuation: CheckedContinuation<URL, Error>?

    init(anchor: ASPresentationAnchor) {
        self.anchor = anchor
    }

    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        anchor
    }

    func open(_ url: URL) async throws -> URL {
        defer { session = nil }
        return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
                self.continuation = continuation
                guard !Task.isCancelled else {
                    finish(.failure(CancellationError()))
                    return
                }
                let browser = ASWebAuthenticationSession(
                    url: url,
                    callbackURLScheme: MobileBrowserSignIn.callbackScheme
                ) { [weak self] callback, error in
                    Task { @MainActor in
                        if let callback {
                            self?.finish(.success(callback))
                        } else if (error as? ASWebAuthenticationSessionError)?.code == .canceledLogin {
                            self?.finish(.failure(CancellationError()))
                        } else {
                            self?.finish(.failure(TrustrootsAPIError.serverMessage(
                                "Could not complete browser sign-in. Please try again."
                            )))
                        }
                    }
                }
                browser.presentationContextProvider = self
                session = browser
                if !browser.start() {
                    finish(.failure(TrustrootsAPIError.serverMessage("Could not open browser sign-in. Please try again.")))
                }
            }
        } onCancel: { [weak self] in
            Task { @MainActor in
                self?.session?.cancel()
                self?.finish(.failure(CancellationError()))
            }
        }
    }

    private func finish(_ result: Result<URL, Error>) {
        let pending = continuation
        continuation = nil
        pending?.resume(with: result)
    }
}
