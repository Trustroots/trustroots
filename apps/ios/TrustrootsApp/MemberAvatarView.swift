import SwiftUI
import UIKit

@MainActor
func makeSharedMemberAvatarController(
    memberID: String?,
    name: String,
    serverURLString: String,
    size: CGFloat = 44,
    canLoad: @escaping () -> Bool = { true }
) -> UIViewController {
    let controller = UIHostingController(rootView: MemberAvatarView(
        memberID: memberID,
        displayName: name,
        serverURLString: serverURLString,
        size: size,
        canLoad: canLoad
    ).accessibilityHidden(true))
    controller.view.backgroundColor = .clear
    controller.view.isUserInteractionEnabled = false
    return controller
}

struct MemberAvatarView: View {
    let memberID: String?
    let displayName: String
    let serverURLString: String
    var size: CGFloat = 48
    var canLoad: () -> Bool = { true }

    var body: some View {
        MemberAvatarImageView(
            memberID: memberID,
            displayName: displayName,
            serverURLString: serverURLString,
            fallbackFontSize: size * 0.34,
            canLoad: canLoad
        )
        .frame(width: size, height: size)
        .background(TrustrootsPalette.paleGreen)
        .clipShape(Circle())
    }
}

struct MemberIdentityView: View {
    let member: MiniMember
    let serverURLString: String
    var avatarSize: CGFloat = 48
    var primaryFont: Font = .headline
    var secondaryFont: Font = .subheadline
    var foreground: Color = .primary
    var secondaryForeground: Color = .secondary
    var lineLimit: Int? = nil

    var body: some View {
        let identity = MemberIdentityText(member: member)

        HStack(spacing: 10) {
            MemberAvatarView(
                memberID: member.id,
                displayName: identity.name ?? identity.handle ?? "",
                serverURLString: serverURLString,
                size: avatarSize
            )
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 3) {
                Text(identity.primary)
                    .font(primaryFont)
                    .foregroundStyle(foreground)
                    .lineLimit(lineLimit)
                if let secondary = identity.secondary {
                    Text(secondary)
                        .font(secondaryFont)
                        .foregroundStyle(secondaryForeground)
                        .lineLimit(lineLimit)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .combine)
    }
}

struct MemberIdentityText: Equatable {
    let name: String?
    let handle: String?

    init(member: MiniMember) {
        name = Self.normalised(member.displayName)
        handle = Self.normalised(member.username)
    }

    var primary: String {
        name ?? handle.map { "@\($0)" } ?? String(localized: "Unknown member")
    }

    var secondary: String? {
        guard name != nil, let handle else { return nil }
        return "@\(handle)"
    }

    private static func normalised(_ value: String?) -> String? {
        guard let text = value?.trimmingCharacters(in: .whitespacesAndNewlines),
              !text.isEmpty else { return nil }
        return text
    }
}

struct MemberAvatarImageView: View {
    let memberID: String?
    let displayName: String
    let serverURLString: String
    var fallbackFontSize: CGFloat = 32
    var canLoad: () -> Bool = { true }
    @State private var image: UIImage?

    var body: some View {
        Group {
            if let image, canLoad() {
                Image(uiImage: image)
                    .resizable()
                    .scaledToFill()
            } else {
                fallback
            }
        }
        .task(id: avatarURL) {
            image = await loadAvatar()
        }
    }

    private var fallback: some View {
        Text(initials)
            .font(.system(size: fallbackFontSize, weight: .bold, design: .rounded))
            .foregroundStyle(TrustrootsPalette.darkGreen)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(TrustrootsPalette.paleGreen)
    }

    private var initials: String {
        let words = displayName.split(separator: " ")
        let initials = words.prefix(2).compactMap(\.first)
        return initials.isEmpty ? "?" : String(initials).uppercased()
    }

    private var avatarURL: URL? {
        guard let memberID,
              let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            return nil
        }
        return configuration.baseURL
            .appendingPathComponent("api/mobile/v0/members/\(memberID)/avatar")
            .appending(queryItems: [URLQueryItem(name: "size", value: "128")])
    }

    private func loadAvatar() async -> UIImage? {
        guard let memberID, canLoad() else { return nil }
        do {
            let data = try await TrustrootsAPI(session: MemberAvatarSession.shared)
                .avatar(serverURLString: serverURLString, memberID: memberID)
            return UIImage(data: data)
        } catch {
            return nil
        }
    }
}

private enum MemberAvatarSession {
    private static let redirectDelegate = AvatarRedirectDelegate()

    static let shared: URLSession = {
        let configuration = URLSessionConfiguration.default
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.httpCookieStorage = nil
        return URLSession(
            configuration: configuration,
            delegate: redirectDelegate,
            delegateQueue: nil
        )
    }()
}

private final class AvatarRedirectDelegate: NSObject, URLSessionTaskDelegate {
    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping (URLRequest?) -> Void
    ) {
        var safeRequest = request
        if request.url?.host?.lowercased() != task.originalRequest?.url?.host?.lowercased()
            || request.url?.scheme != task.originalRequest?.url?.scheme
            || request.url?.port != task.originalRequest?.url?.port {
            safeRequest.setValue(nil, forHTTPHeaderField: "Cookie")
            safeRequest.setValue(nil, forHTTPHeaderField: "Authorization")
        }
        completionHandler(safeRequest)
    }
}
