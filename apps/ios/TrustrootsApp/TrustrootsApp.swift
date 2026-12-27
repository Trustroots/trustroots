import SwiftUI

@main
struct TrustrootsApp: App {
    @StateObject private var session = MemberSessionStore()
    @State private var isSharedMemberPilotEnabled = Self.sharedMemberPilotLaunchArgumentEnabled

    var body: some Scene {
        WindowGroup {
            appContent
                .preferredColorScheme(.light)
                .onReceive(
                    NotificationCenter.default.publisher(for: .trustrootsAuthenticationRequired)
                ) { _ in
                    session.invalidateSession()
                }
        }
    }

    @ViewBuilder
    private var appContent: some View {
#if DEBUG
        if isSharedMemberPilotEnabled {
            VStack(spacing: 0) {
                if session.member != nil {
                    OfflineSavedDataBanner(availability: .shared)
                }

                SharedComposeHost(session: session) {
                    isSharedMemberPilotEnabled = false
                }
                .id(session.member?.username.lowercased() ?? "signed-out")
                .ignoresSafeArea()
            }
        } else {
            nativeAppContent
        }
#else
        nativeAppContent
#endif
    }

    @ViewBuilder
    private var nativeAppContent: some View {
        if session.member == nil {
            SignInView(session: session)
        } else {
            TrustrootsRootView(session: session)
        }
    }

    private static var sharedMemberPilotLaunchArgumentEnabled: Bool {
#if DEBUG
        ProcessInfo.processInfo.arguments.contains("--shared-member-pilot")
            || (Bundle.main.object(forInfoDictionaryKey: "TrustrootsSharedMemberPilot") as? Bool == true)
#else
        false
#endif
    }
}
