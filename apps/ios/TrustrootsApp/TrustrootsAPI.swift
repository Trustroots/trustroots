import Foundation
import CryptoKit
import MapKit
import Security
import SwiftUI

struct TrustrootsAPIConfiguration: Equatable {
    static let localDefaultURLString = "http://127.0.0.1:13001"
    static let productionURLString = "https://www.trustroots.org"

    static var buildDefaultURLString: String {
#if DEBUG && targetEnvironment(simulator)
        localDefaultURLString
#else
        productionURLString
#endif
    }

    let baseURL: URL

    private static var permitsInsecureLoopback: Bool {
#if DEBUG && targetEnvironment(simulator)
        true
#else
        false
#endif
    }

    private static func isLoopback(host: String) -> Bool {
        ["localhost", "127.0.0.1", "::1"].contains(host.lowercased())
    }

    init?(baseURLString: String) {
        let trimmed = baseURLString.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: trimmed),
              let scheme = url.scheme?.lowercased(),
              let host = url.host,
              url.user == nil,
              url.password == nil,
              url.query == nil,
              url.fragment == nil,
              url.path.isEmpty || url.path == "/",
              scheme == "https" || (
                scheme == "http"
                    && Self.permitsInsecureLoopback
                    && Self.isLoopback(host: host)
              ) else {
            return nil
        }
        self.baseURL = url
    }

    var normalizedURLString: String {
        baseURL.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
    }
}

struct MobileBrowserSignIn {
    static let callbackScheme = "org.trustroots.mobile"

    let server: TrustrootsAPIConfiguration
    let startURL: URL
    let codeVerifier: String
    private let state: String

    init(serverURLString: String) throws {
        guard let server = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        let verifier = try Self.randomToken()
        let state = try Self.randomToken()
        let challenge = Self.base64URL(Data(SHA256.hash(data: Data(verifier.utf8))))
        var start = URLComponents(url: server.baseURL.appendingPathComponent("auth/mobile/start"), resolvingAgainstBaseURL: false)
        start?.queryItems = [
            URLQueryItem(name: "platform", value: "ios"),
            URLQueryItem(name: "code_challenge", value: challenge),
            URLQueryItem(name: "state", value: state),
        ]
        guard let url = start?.url else { throw TrustrootsAPIError.invalidServerURL }
        self.server = server
        self.startURL = url
        self.codeVerifier = verifier
        self.state = state
    }

    func code(from callback: URL) throws -> String {
        guard let parts = URLComponents(url: callback, resolvingAgainstBaseURL: false),
              parts.scheme == Self.callbackScheme, parts.percentEncodedHost == "auth",
              parts.percentEncodedPath == "/complete", parts.port == nil,
              parts.user == nil, parts.password == nil, parts.fragment == nil,
              let items = parts.queryItems, items.count == 2,
              items.first(where: { $0.name == "state" })?.value == state,
              let code = items.first(where: { $0.name == "code" })?.value,
              code.utf8.count == 43,
              code.utf8.allSatisfy({
                  (48...57).contains($0) || (65...90).contains($0) || (97...122).contains($0) || $0 == 45 || $0 == 95
              }) else {
            throw TrustrootsAPIError.serverMessage("The browser sign-in response was invalid. Please try again.")
        }
        return code
    }

    private static func randomToken() throws -> String {
        var bytes = [UInt8](repeating: 0, count: 32)
        guard SecRandomCopyBytes(kSecRandomDefault, 32, &bytes) == errSecSuccess else {
            throw TrustrootsAPIError.serverMessage("Could not start secure browser sign-in. Please try again.")
        }
        return base64URL(Data(bytes))
    }

    private static func base64URL(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }
}

private final class BrowserSignInExchangeDelegate: NSObject, URLSessionTaskDelegate {
    func urlSession(
        _ session: URLSession,
        task: URLSessionTask,
        willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest,
        completionHandler: @escaping @Sendable (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}

enum TrustrootsBuildInfo {
    static var date: Date {
        let executablePath = Bundle.main.executableURL?.path ?? Bundle.main.bundlePath
        return (try? FileManager.default.attributesOfItem(atPath: executablePath)[.modificationDate] as? Date)
            ?? .now
    }

    static func formatted(_ date: Date = date) -> String {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.dateFormat = "yyyy-MM-dd HH:mm"
        return formatter.string(from: date)
    }
}

struct SignedInMember: Codable, Equatable {
    let username: String
    let displayName: String
    let isPublic: Bool
    let email: String?
    let newsletter: Bool?

    enum CodingKeys: String, CodingKey {
        case username
        case displayName
        case isPublic = "public"
        case email
        case newsletter
    }

    init(
        username: String,
        displayName: String,
        isPublic: Bool,
        email: String? = nil,
        newsletter: Bool? = nil
    ) {
        self.username = username
        self.displayName = displayName
        self.isPublic = isPublic
        self.email = email
        self.newsletter = newsletter
    }
}

struct MobileAPIStatus: Decodable, Equatable {
    let contractVersion: String
    let buildVersion: String
    let startedAt: Date
    let revision: String?
}

struct MobileCredentials: Codable, Equatable {
    let accessToken: String
    let refreshToken: String
}

struct MobileSessionResponse: Decodable {
    let accessToken: String
    let refreshToken: String
    let accessTokenExpiresAt: Date
    let member: SignedInMember

    var credentials: MobileCredentials {
        MobileCredentials(accessToken: accessToken, refreshToken: refreshToken)
    }
}

protocol MobileCredentialStoring: AnyObject {
    func load() -> MobileCredentials?
    @discardableResult func save(_ credentials: MobileCredentials) -> Bool
    func delete()
}

final class MobileCredentialStore: MobileCredentialStoring {
    private let service: String
    private let account: String

    init(
        service: String = "org.trustroots.ios.mobile-session",
        account: String = "bearer-tokens"
    ) {
        self.service = service
        self.account = account
    }

    func load() -> MobileCredentials? {
        var query = lookup
        query[kSecReturnData as String] = true
        query[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?
        guard SecItemCopyMatching(query as CFDictionary, &result) == errSecSuccess,
              let data = result as? Data else {
            return nil
        }
        return try? JSONDecoder().decode(MobileCredentials.self, from: data)
    }

    @discardableResult
    func save(_ credentials: MobileCredentials) -> Bool {
        guard let data = try? JSONEncoder().encode(credentials) else { return false }
        if SecItemCopyMatching(lookup as CFDictionary, nil) == errSecSuccess {
            return SecItemUpdate(
                lookup as CFDictionary,
                [kSecValueData as String: data] as CFDictionary
            ) == errSecSuccess
        }
        var attributes = lookup
        attributes[kSecValueData as String] = data
        attributes[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        return SecItemAdd(attributes as CFDictionary, nil) == errSecSuccess
    }

    func delete() {
        SecItemDelete(lookup as CFDictionary)
    }

    private var lookup: [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: account,
        ]
    }
}

struct MapOffer: Decodable, Identifiable {
    struct Properties: Decodable {
        let id: String
        let type: String
        let status: String?
    }

    struct Geometry: Decodable {
        let coordinates: [Double]
    }

    let properties: Properties
    let geometry: Geometry

    var id: String { properties.id }
    var type: String { properties.type }
    var coordinate: CLLocationCoordinate2D? {
        guard geometry.coordinates.count == 2 else { return nil }
        let coordinate = CLLocationCoordinate2D(
            latitude: geometry.coordinates[1],
            longitude: geometry.coordinates[0]
        )
        return CLLocationCoordinate2DIsValid(coordinate) ? coordinate : nil
    }
}

struct OfferFeatureCollection: Decodable {
    let features: [MapOffer]
}

struct DashboardFeaturedNote: Decodable {
    let content: String
    let authorUsername: String?
    let publishedAt: String
}

struct DashboardConnection: Decodable {
    let username: String
    let displayName: String?
    let activity: String?
    let location: [Double]?
}

struct DashboardConnections: Decodable {
    let recent: [DashboardConnection]
    let hosts: [DashboardConnection]
    let meetings: [DashboardConnection]?
}

struct MiniMember: Decodable {
    let id: String?
    let username: String?
    let displayName: String?
    let hasConversation: Bool

    enum CodingKeys: String, CodingKey {
        case id
        case mongoID = "_id"
        case username
        case displayName
        case hasConversation
    }

    init(id: String?, username: String?, displayName: String?) {
        self.id = id
        self.username = username
        self.displayName = displayName
        hasConversation = false
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decodeIfPresent(String.self, forKey: .mongoID)
            ?? container.decodeIfPresent(String.self, forKey: .id)
        username = try container.decodeIfPresent(String.self, forKey: .username)
        displayName = try container.decodeIfPresent(String.self, forKey: .displayName)
        hasConversation = try container.decodeIfPresent(Bool.self, forKey: .hasConversation) ?? false
    }
}

struct MemberSearchFilters: Equatable {
    var hosts = false
    var meetings = false
    var volunteering = false
    var connectionsOnly = false
    var onlineRecently = false
    var circleIDs: Set<String> = []
    var languages: Set<String> = []

    var queryItems: [URLQueryItem] {
        let types = (hosts ? ["host"] : []) + (meetings ? ["meet"] : [])
        return [
            ("types", types.joined(separator: ",")),
            ("volunteering", volunteering ? "true" : ""),
            ("connectionsOnly", connectionsOnly ? "true" : ""),
            ("onlineRecently", onlineRecently ? "true" : ""),
            ("tribes", circleIDs.sorted().joined(separator: ",")),
            ("languages", languages.sorted().joined(separator: ",")),
        ].compactMap { name, value in
            value.isEmpty ? nil : URLQueryItem(name: name, value: value)
        }
    }
}

struct MemberSearchResult: Decodable, Identifiable {
    let id: String?
    let username: String
    let displayName: String
    let locationLiving: String?
    let locationFrom: String?

    enum CodingKeys: String, CodingKey {
        case id
        case mongoID = "_id"
        case username
        case displayName
        case locationLiving
        case locationFrom
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decodeIfPresent(String.self, forKey: .mongoID)
            ?? container.decodeIfPresent(String.self, forKey: .id)
        username = try container.decode(String.self, forKey: .username)
        displayName = try container.decodeIfPresent(String.self, forKey: .displayName) ?? username
        locationLiving = try container.decodeIfPresent(String.self, forKey: .locationLiving)
        locationFrom = try container.decodeIfPresent(String.self, forKey: .locationFrom)
    }

    var locationSummary: String? {
        let living = locationLiving?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let living, !living.isEmpty {
            return living
        }
        let from = locationFrom?.trimmingCharacters(in: .whitespacesAndNewlines)
        if let from, !from.isEmpty {
            return "From \(from)"
        }
        return nil
    }
}

struct MemberProfile: Decodable {
    let id: String?
    let displayName: String
    let username: String
    let tagline: String?
    let description: String?
    let locationLiving: String?
    let locationFrom: String?
    let languages: [String]?
    let seen: Date?
    let created: Date?
    let avatarUploaded: Bool?
    let replyRate: String?
    let replyTime: String?
    let email: String?
    let emailTemporary: String?
    let newsletter: Bool?
    let nostrNpub: String?
    let member: [ProfileCircleMembership]?

    enum CodingKeys: String, CodingKey {
        case id
        case mongoID = "_id"
        case displayName
        case username
        case tagline
        case description
        case locationLiving
        case locationFrom
        case languages
        case seen
        case created
        case avatarUploaded
        case replyRate
        case replyTime
        case email
        case emailTemporary
        case newsletter
        case nostrNpub
        case member
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decodeIfPresent(String.self, forKey: .mongoID)
            ?? container.decodeIfPresent(String.self, forKey: .id)
        username = try container.decode(String.self, forKey: .username)
        displayName = try container.decodeIfPresent(String.self, forKey: .displayName) ?? username
        tagline = try container.decodeIfPresent(String.self, forKey: .tagline)
        description = try container.decodeIfPresent(String.self, forKey: .description)
        locationLiving = try container.decodeIfPresent(String.self, forKey: .locationLiving)
        locationFrom = try container.decodeIfPresent(String.self, forKey: .locationFrom)
        languages = try container.decodeIfPresent([String].self, forKey: .languages)
        seen = try container.decodeIfPresent(Date.self, forKey: .seen)
        created = try container.decodeIfPresent(Date.self, forKey: .created)
        avatarUploaded = try container.decodeIfPresent(Bool.self, forKey: .avatarUploaded)
        replyRate = try container.decodeIfPresent(String.self, forKey: .replyRate)
        replyTime = try container.decodeIfPresent(String.self, forKey: .replyTime)
        email = try container.decodeIfPresent(String.self, forKey: .email)
        emailTemporary = try container.decodeIfPresent(String.self, forKey: .emailTemporary)
        newsletter = try container.decodeIfPresent(Bool.self, forKey: .newsletter)
        nostrNpub = try container.decodeIfPresent(String.self, forKey: .nostrNpub)
        member = try container.decodeIfPresent([ProfileCircleMembership].self, forKey: .member)
    }
}

struct ProfileCircleMembership: Decodable {
    let tribe: ProfileCircle
}

struct ProfileCircle: Decodable, Identifiable, Hashable {
    let id: String
    let label: String

    enum CodingKeys: String, CodingKey {
        case id
        case mongoID = "_id"
        case label
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decodeIfPresent(String.self, forKey: .mongoID)
            ?? container.decode(String.self, forKey: .id)
        label = try container.decodeIfPresent(String.self, forKey: .label) ?? "Circle"
    }
}

struct HostOffer: Decodable {
    let id: String
    let type: String
    let status: String?
    let description: String?
    let noOfferDescription: String?
    let maxGuests: Int?
    let meetingStatus: String?
    let volunteering: Bool?
    let user: MiniMember

    enum CodingKeys: String, CodingKey {
        case id = "_id"
        case type
        case status
        case description
        case noOfferDescription
        case maxGuests
        case meetingStatus
        case volunteering
        case user
    }

    var meetingLabel: String? {
        switch meetingStatus {
        case "yes": return "Happy to meet"
        case "maybe": return "Might meet"
        default: return nil
        }
    }
}

struct AccommodationOffer: Decodable, Identifiable {
    let id: String
    let status: String?
    let description: String?
    let noOfferDescription: String?
    let maxGuests: Int?
    let meetingStatus: String?
    let volunteering: Bool?
    let showOnlyInMyCircles: Bool?
    let location: [Double]?

    enum CodingKeys: String, CodingKey {
        case id = "_id"
        case status
        case description
        case noOfferDescription
        case maxGuests
        case meetingStatus
        case volunteering
        case showOnlyInMyCircles
        case location
    }
}

struct HostingOfferUpdate: Encodable {
    let type = "host"
    let status: String
    let meetingStatus: String
    let description: String
    let noOfferDescription: String
    let maxGuests: Int
    let volunteering: Bool
    let showOnlyInMyCircles: Bool
    let location: [Double]
}

struct TrustrootsCircle: Decodable, Identifiable {
    let id: String
    let slug: String
    let label: String
    let count: Int
    let description: String?
    let image: Bool
    let color: String?

    enum CodingKeys: String, CodingKey {
        case id
        case mongoID = "_id"
        case slug
        case label
        case count
        case description
        case image
        case color
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decodeIfPresent(String.self, forKey: .mongoID)
            ?? container.decode(String.self, forKey: .id)
        slug = try container.decode(String.self, forKey: .slug)
        label = try container.decode(String.self, forKey: .label)
        count = try container.decodeIfPresent(Int.self, forKey: .count) ?? 0
        description = try container.decodeIfPresent(String.self, forKey: .description)
        image = try container.decodeIfPresent(Bool.self, forKey: .image) ?? false
        color = try container.decodeIfPresent(String.self, forKey: .color)
    }
}

struct CircleMembership: Decodable {
    let tribe: TrustrootsCircle
}

struct TrustrootsContact: Decodable, Identifiable {
    let id: String
    let confirmed: Bool
    let user: MiniMember

    enum CodingKeys: String, CodingKey {
        case id = "_id"
        case confirmed
        case user
    }
}

struct MemberExperience: Decodable, Identifiable {
    struct Interactions: Decodable {
        let met: Bool?
        let guest: Bool?
        let host: Bool?
    }

    let id: String
    let created: Date?
    let feedbackPublic: String?
    let recommend: String?
    let interactions: Interactions?
    let userFrom: MiniMember
    let userTo: MiniMember
    let response: ExperienceResponse?

    enum CodingKeys: String, CodingKey {
        case id = "_id"
        case created
        case feedbackPublic
        case recommend
        case interactions
        case userFrom
        case userTo
        case response
    }
}

struct ExperienceResponse: Decodable {
    let feedbackPublic: String?
    let recommend: String?
}

struct ConversationExperience: Decodable, Identifiable {
    let id: String
    let userFromID: String?
    let feedbackPublic: String?
    let recommend: String?
    let response: ExperienceResponse?

    enum CodingKeys: String, CodingKey {
        case id = "_id"
        case userFrom
        case feedbackPublic
        case recommend
        case response
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        id = try container.decode(String.self, forKey: .id)
        if let id = try? container.decode(String.self, forKey: .userFrom) {
            userFromID = id
        } else {
            let member = try? container.decode(MiniMember.self, forKey: .userFrom)
            userFromID = member?.id
        }
        feedbackPublic = try container.decodeIfPresent(String.self, forKey: .feedbackPublic)
        recommend = try container.decodeIfPresent(String.self, forKey: .recommend)
        response = try container.decodeIfPresent(ExperienceResponse.self, forKey: .response)
    }
}

struct MessageExcerpt: Decodable {
    let excerpt: String?
}

struct MessageThread: Decodable, Identifiable {
    let id: String
    let message: MessageExcerpt
    let read: Bool
    var readOnly: Bool?
    let updated: Date
    let userFrom: MiniMember
    let userTo: MiniMember

    enum CodingKeys: String, CodingKey {
        case id = "_id"
        case message
        case read
        case readOnly
        case updated
        case userFrom
        case userTo
    }

    func otherMember(excluding username: String?) -> MiniMember {
        guard let username else { return userTo }
        return userFrom.username == username ? userTo : userFrom
    }
}

struct DirectMessage: Decodable, Identifiable {
    let id: String
    let content: String
    let plainText: String?
    let userFrom: MiniMember
    var userTo: MiniMember?
    let created: Date?
    let hostingDetails: HostingMessageDetails?

    enum CodingKeys: String, CodingKey {
        case id = "_id"
        case content
        case plainText
        case userFrom
        case userTo
        case created
        case hostingDetails
    }

    var displayText: String {
        plainText ?? content.replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
    }

    func isFrom(username: String?) -> Bool {
        userFrom.username == username
    }
}

struct MobileNativeMfa: Decodable, Equatable {
    let code: String
    let challenge: String
    let passkeyAvailable: Bool
}

struct MobilePasskeyOptions: Decodable {
    struct Credential: Decodable {
        let id: String
    }

    struct Options: Decodable {
        let challenge: String
        let rpId: String
        let allowCredentials: [Credential]
    }

    let ceremonyId: String
    let options: Options
}

struct HostingMessageDetails: Codable, Equatable {
    let guests: Int
    let arrival: String?
    let departure: String?

    var summary: String {
        var text = "Hosting · \(guests) \(guests == 1 ? "guest" : "guests")"
        if let arrival, let departure { text += " · \(arrival)–\(departure)" }
        return text
    }
}

struct HostingContext: Decodable, Equatable {
    let description: String
    let acknowledgementRequired: Bool
}

enum HostingDetailsValidation {
    static func error(guests: Int, arrival: String, departure: String) -> String? {
        guard (1...100).contains(guests) else { return "Guest count must be from 1 to 100." }
        if arrival.isEmpty && departure.isEmpty { return nil }
        guard !arrival.isEmpty, !departure.isEmpty else {
            return "Enter both arrival and departure dates, or leave both blank."
        }
        guard let arrivalDate = date(arrival), let departureDate = date(departure) else {
            return "Enter real dates in YYYY-MM-DD format."
        }
        guard departureDate > arrivalDate else {
            return "Departure must be after arrival."
        }
        return nil
    }

    static func details(guests: Int, arrival: String, departure: String) -> HostingMessageDetails? {
        guard error(guests: guests, arrival: arrival, departure: departure) == nil else { return nil }
        return HostingMessageDetails(
            guests: guests,
            arrival: arrival.isEmpty ? nil : arrival,
            departure: departure.isEmpty ? nil : departure
        )
    }

    private static func date(_ value: String) -> Date? {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.dateFormat = "yyyy-MM-dd"
        formatter.isLenient = false
        guard let date = formatter.date(from: value), formatter.string(from: date) == value else { return nil }
        return date
    }
}

struct ConversationPage: Decodable {
    let messages: [DirectMessage]
    let hasUnansweredHostingMessage: Bool?
    let readOnly: Bool?

    private enum CodingKeys: String, CodingKey {
        case messages, hasUnansweredHostingMessage, readOnly
    }

    init(from decoder: Decoder) throws {
        if let page = try? decoder.container(keyedBy: CodingKeys.self) {
            messages = try page.decode([DirectMessage].self, forKey: .messages)
            hasUnansweredHostingMessage = try page.decode(Bool.self, forKey: .hasUnansweredHostingMessage)
            readOnly = try page.decodeIfPresent(Bool.self, forKey: .readOnly)
        } else {
            messages = try decoder.singleValueContainer().decode([DirectMessage].self)
            hasUnansweredHostingMessage = nil
            readOnly = nil
        }
    }
}

struct HostingReplyPolicy {
    static func shouldShow(messages: [DirectMessage], username: String?) -> Bool {
        guard let username else { return false }
        let latestHostingIncoming = messages.firstIndex {
            !$0.isFrom(username: username) && $0.hostingDetails != nil
        }
        let latestOutgoing = messages.firstIndex { $0.isFrom(username: username) }
        guard let latestHostingIncoming else { return false }
        guard let latestOutgoing else { return true }
        return latestHostingIncoming < latestOutgoing
    }
}

enum TrustrootsAPIError: LocalizedError, Equatable {
    case invalidServerURL
    case invalidResponse
    case authenticationRequired
    case hostingDescriptionAcknowledgementRequired
    case conversationReadOnly
    case requestFailed(String)
    case serverMessage(String)
    case webSignInRequired(String)
    case nativeMfaRequired(MobileNativeMfa)
    case nativeMfaExpired

    var errorDescription: String? {
        switch self {
        case .nativeMfaRequired:
            return "Verify your second factor to sign in."
        case .nativeMfaExpired:
            return "This sign-in attempt has expired. Enter your password again."
        case .invalidServerURL:
            return "Enter a valid API server address."
        case .invalidResponse:
            return "Trustroots returned an unexpected response."
        case .authenticationRequired:
            return "Your session is no longer valid. Please sign in again."
        case .hostingDescriptionAcknowledgementRequired:
            return "Please review and acknowledge the host’s description before sending hosting details."
        case .conversationReadOnly:
            return "This conversation is read-only. You can still view past messages and report a concern."
        case .requestFailed(let description):
            return "Could not reach Trustroots: \(description)"
        case .serverMessage(let message), .webSignInRequired(let message):
            return message
        }
    }
}

struct APIServerDiagnostic: Equatable {
    enum State: Equatable {
        case checking
        case available
        case authenticationRejected
        case endpointMissing
        case rateLimited
        case serverError
        case networkError
        case invalidConfiguration
        case unexpectedResponse
    }

    let state: State
    let title: String
    let detail: String
    let statusCode: Int?

    static let checking = APIServerDiagnostic(
        state: .checking,
        title: "Checking mobile API…",
        detail: "Testing the authenticated mobile endpoint.",
        statusCode: nil
    )

    var isUsable: Bool { state == .available }
    var serverResponded: Bool {
        guard let statusCode else { return false }
        return statusCode < 500
    }

    var systemImage: String {
        switch state {
        case .checking: return "arrow.triangle.2.circlepath"
        case .available: return "checkmark.circle.fill"
        case .authenticationRejected: return "person.crop.circle.badge.exclamationmark"
        case .endpointMissing: return "questionmark.folder"
        case .rateLimited: return "hourglass.circle"
        case .serverError: return "exclamationmark.icloud.fill"
        case .networkError: return "wifi.slash"
        case .invalidConfiguration: return "link.badge.plus"
        case .unexpectedResponse: return "exclamationmark.triangle.fill"
        }
    }

    var colour: Color {
        switch state {
        case .available: return TrustrootsPalette.darkGreen
        case .checking: return .secondary
        case .authenticationRejected, .endpointMissing, .rateLimited, .unexpectedResponse: return .orange
        case .serverError, .networkError, .invalidConfiguration: return .red
        }
    }

    static func response(statusCode: Int, message: String? = nil) -> APIServerDiagnostic {
        let suffix = "HTTP \(statusCode)"
        switch statusCode {
        case 200..<300:
            return .init(state: .available, title: "Mobile API available", detail: suffix, statusCode: statusCode)
        case 401, 403:
            let reason = message.map { "Server message: \($0). " } ?? ""
            return .init(
                state: .authenticationRejected,
                title: "Session rejected",
                detail: "\(reason)The server is reachable, but it did not accept this app session (\(suffix)). Sign in again if this persists.",
                statusCode: statusCode
            )
        case 404:
            return .init(
                state: .endpointMissing,
                title: "Mobile API not found",
                detail: "The server is reachable, but /api/mobile/v0/me is unavailable (\(suffix)).",
                statusCode: statusCode
            )
        case 429:
            return .init(
                state: .rateLimited,
                title: "Too many requests",
                detail: message ?? "The API asked the app to slow down (\(suffix)).",
                statusCode: statusCode
            )
        case 500..<600:
            return .init(
                state: .serverError,
                title: "API server error",
                detail: message ?? "The server returned an error (\(suffix)).",
                statusCode: statusCode
            )
        default:
            return .init(
                state: .unexpectedResponse,
                title: "Unexpected API response",
                detail: message ?? suffix,
                statusCode: statusCode
            )
        }
    }

    static func networkFailure(_ error: Error) -> APIServerDiagnostic {
        let urlError = error as? URLError
        let title: String
        switch urlError?.code {
        case .notConnectedToInternet: title = "No internet connection"
        case .timedOut: title = "API request timed out"
        case .cannotFindHost, .dnsLookupFailed: title = "API hostname not found"
        case .cannotConnectToHost: title = "Could not connect to API"
        case .networkConnectionLost: title = "Connection to API was lost"
        case .secureConnectionFailed, .serverCertificateUntrusted: title = "Secure connection failed"
        default: title = "API network error"
        }
        return .init(
            state: .networkError,
            title: title,
            detail: error.localizedDescription,
            statusCode: nil
        )
    }

    static let invalidConfiguration = APIServerDiagnostic(
        state: .invalidConfiguration,
        title: "Invalid API address",
        detail: "The configured API server URL is not allowed.",
        statusCode: nil
    )

    static let unexpectedResponse = APIServerDiagnostic(
        state: .unexpectedResponse,
        title: "Unexpected API response",
        detail: "The server did not return an HTTP response.",
        statusCode: nil
    )
}

final class TrustrootsAPI {
    private let session: URLSession
    private let credentialStore: MobileCredentialStoring
    private let notificationCenter: NotificationCenter
    private let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .custom { decoder in
            let container = try decoder.singleValueContainer()
            let value = try container.decode(String.self)
            let fractional = ISO8601DateFormatter()
            fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
            let standard = ISO8601DateFormatter()
            standard.formatOptions = [.withInternetDateTime]
            if let date = fractional.date(from: value) ?? standard.date(from: value) {
                return date
            }
            throw DecodingError.dataCorruptedError(in: container, debugDescription: "Invalid ISO 8601 date")
        }
        return decoder
    }()
    private let encoder = JSONEncoder()

    init(
        session: URLSession = .trustroots,
        credentialStore: MobileCredentialStoring = MobileCredentialStore(),
        notificationCenter: NotificationCenter = .default
    ) {
        self.session = session
        self.credentialStore = credentialStore
        self.notificationCenter = notificationCenter
    }

    func signIn(
        serverURLString: String,
        usernameOrEmail: String,
        password: String
    ) async throws -> MobileSessionResponse {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }

        let endpoint = configuration.baseURL.appendingPathComponent("api/mobile/v0/auth/signin")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        let credentials: [String: String] = [
            "username": usernameOrEmail,
            "password": password,
            "nativeMfaPlatform": "ios",
        ]
        request.httpBody = try encoder.encode(credentials)

        do {
            var (data, response) = try await session.data(for: request)
            guard var httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            if httpResponse.statusCode == 429,
               let challenge = signinChallenge(from: data) {
                let solution = try await solveSigninChallenge(token: challenge.token, difficulty: challenge.difficulty)
                var retry = request
                let body = try JSONSerialization.data(withJSONObject: [
                    "username": usernameOrEmail,
                    "password": password,
                    "nativeMfaPlatform": "ios",
                    "signinProof": ["token": challenge.token, "solution": solution],
                ])
                retry.httpBody = body
                (data, response) = try await session.data(for: retry)
                guard let retriedResponse = response as? HTTPURLResponse else {
                    throw TrustrootsAPIError.invalidResponse
                }
                httpResponse = retriedResponse
            }
            if httpResponse.statusCode == 409,
               let mfa = try? decoder.decode(MobileNativeMfa.self, from: data),
               mfa.code == "native_mfa_required",
               mfa.challenge.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil {
                throw TrustrootsAPIError.nativeMfaRequired(mfa)
            }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode, isSignIn: true)
            }
            let responseObject = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            let requiresMFA = httpResponse.statusCode == 202 ||
                responseObject?["mfaRequired"] as? Bool == true
            if requiresMFA {
                throw TrustrootsAPIError.serverMessage(
                    "Sign-in is incomplete. Start again to continue in your browser."
                )
            }
            do {
                return try decoder.decode(MobileSessionResponse.self, from: data)
            } catch {
                throw TrustrootsAPIError.invalidResponse
            }
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    func mobilePasskeyOptions(server: String, challenge: String) async throws -> MobilePasskeyOptions {
        try await mobileMfaRequest(server: server, operation: "options", body: ["challenge": challenge])
    }

    func verifyMobileMfa(
        server: String,
        operation: String,
        challenge: String,
        factor: [String: Any]
    ) async throws -> MobileSessionResponse {
        var body = factor
        body["challenge"] = challenge
        return try await mobileMfaRequest(server: server, operation: operation, body: body)
    }

    private func mobileMfaRequest<Result: Decodable>(
        server: String,
        operation: String,
        body: [String: Any]
    ) async throws -> Result {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: server) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        let url = configuration.baseURL.appendingPathComponent("api/mobile/v0/auth/mfa/" + operation)
        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else { throw TrustrootsAPIError.invalidResponse }
        if http.statusCode == 401 { throw TrustrootsAPIError.nativeMfaExpired }
        guard (200..<300).contains(http.statusCode) else {
            throw decodedError(from: data, statusCode: http.statusCode, isSignIn: true)
        }
        return try decoder.decode(Result.self, from: data)
    }

    func exchangeBrowserSignIn(attempt: MobileBrowserSignIn, callbackURL: URL) async throws -> MobileSessionResponse {
        let code = try attempt.code(from: callbackURL)
        let endpoint = attempt.server.baseURL.appendingPathComponent("api/mobile/v0/auth/browser/exchange")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try encoder.encode([
            "code": code,
            "codeVerifier": attempt.codeVerifier,
            "platform": "ios",
        ])
        let (data, response) = try await session.data(for: request, delegate: BrowserSignInExchangeDelegate())
        guard let http = response as? HTTPURLResponse, http.url == endpoint else {
            throw TrustrootsAPIError.invalidResponse
        }
        guard (200..<300).contains(http.statusCode) else {
            throw decodedError(from: data, statusCode: http.statusCode, isSignIn: true)
        }
        guard let mobileSession = try? decoder.decode(MobileSessionResponse.self, from: data),
              !mobileSession.accessToken.isEmpty, !mobileSession.refreshToken.isEmpty else {
            throw TrustrootsAPIError.invalidResponse
        }
        return mobileSession
    }

    private struct SigninChallenge: Decodable {
        let token: String
        let difficulty: Int
    }

    private func signinChallenge(from data: Data) -> SigninChallenge? {
        struct Envelope: Decodable { let signinChallenge: SigninChallenge? }
        guard let challenge = try? decoder.decode(Envelope.self, from: data).signinChallenge,
              !challenge.token.isEmpty, challenge.token.utf8.count <= 2048,
              challenge.difficulty == 14 else { return nil }
        return challenge
    }

    private func solveSigninChallenge(token: String, difficulty: Int) async throws -> Int {
        guard difficulty == 14, !token.isEmpty, token.utf8.count <= 2048 else {
            throw TrustrootsAPIError.serverMessage("Sign-in check was invalid. Please try again later.")
        }
        do {
            return try await Task.detached(priority: .utility) {
                let start = DispatchTime.now().uptimeNanoseconds
                for solution in 0...4_194_304 {
                    if (solution & 0x3fff) == 0 {
                        try Task.checkCancellation()
                        if DispatchTime.now().uptimeNanoseconds - start >= 25_000_000_000 {
                            throw TrustrootsAPIError.serverMessage("Sign-in check timed out. Please try again.")
                        }
                    }
                    let input = Data("\(token):\(solution)".utf8)
                    let hash = Array(SHA256.hash(data: input))
                    if hash[0] == 0 && (hash[1] & 0xfc) == 0 { return solution }
                }
                throw TrustrootsAPIError.serverMessage("Sign-in check could not be completed. Please try again.")
            }.value
        } catch is CancellationError {
            throw TrustrootsAPIError.serverMessage("Sign-in check timed out. Please try again.")
        }
    }

    func status(serverURLString: String) async throws -> MobileAPIStatus {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        let endpoint = configuration.baseURL.appendingPathComponent("api/mobile/v0/status")
        var request = URLRequest(url: endpoint)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 8
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        do {
            let (data, response) = try await session.data(for: request)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode, isSignIn: true)
            }
            return try decoder.decode(MobileAPIStatus.self, from: data)
        } catch let error as TrustrootsAPIError {
            throw error
        } catch is DecodingError {
            throw TrustrootsAPIError.invalidResponse
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    func refresh(serverURLString: String, refreshToken: String) async throws -> MobileSessionResponse {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        let endpoint = configuration.baseURL.appendingPathComponent("api/mobile/v0/auth/refresh")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try encoder.encode(["refreshToken": refreshToken])

        do {
            let (data, response) = try await session.data(for: request)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode)
            }
            return try decoder.decode(MobileSessionResponse.self, from: data)
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    func currentMember(serverURLString: String) async throws -> SignedInMember {
        struct CurrentMemberResponse: Decodable { let member: SignedInMember }
        let response: CurrentMemberResponse = try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/me"
        )
        return response.member
    }

    func signOut(serverURLString: String) async {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            return
        }
        let endpoint = configuration.baseURL.appendingPathComponent("api/mobile/v0/auth/signout")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        authorise(&request)
        _ = try? await authenticatedData(for: request, serverURLString: serverURLString)
        credentialStore.delete()
    }

    func isServerReachable(serverURLString: String) async -> Bool {
        await diagnoseServer(serverURLString: serverURLString).serverResponded
    }

    func diagnoseServer(serverURLString: String) async -> APIServerDiagnostic {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            return .invalidConfiguration
        }
        let endpoint = configuration.baseURL.appendingPathComponent("api/mobile/v0/me")
        var request = URLRequest(url: endpoint)
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 8
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        authorise(&request)

        do {
            let (data, rawResponse) = try await session.data(for: request)
            guard let response = rawResponse as? HTTPURLResponse else {
                return .unexpectedResponse
            }
            struct ErrorResponse: Decodable { let message: String? }
            let message = (try? decoder.decode(ErrorResponse.self, from: data))?.message
            return .response(statusCode: response.statusCode, message: message)
        } catch {
            return .networkFailure(error)
        }
    }

    func searchOffers(
        serverURLString: String,
        in region: MKCoordinateRegion,
        types: [String] = ["host"],
        tribeIDs: [String] = [],
        seenWithinMonths: Int? = 6,
        languages: [String] = [],
        volunteering: Bool = false,
        connectionsOnly: Bool = false
    ) async throws -> [MapOffer] {
        struct Filters: Encodable {
            struct Seen: Encodable { let months: Int }
            let types: [String]
            let tribes: [String]
            let seen: Seen?
            let languages: [String]?
            let volunteering: Bool?
            let connectionsOnly: Bool?
        }

        let filters = Filters(
            types: types,
            tribes: tribeIDs,
            seen: seenWithinMonths.map(Filters.Seen.init),
            languages: languages.isEmpty ? nil : languages,
            volunteering: volunteering ? true : nil,
            connectionsOnly: connectionsOnly ? true : nil
        )
        let encodedFilters = String(decoding: try encoder.encode(filters), as: UTF8.self)
        let latitudeDelta = region.span.latitudeDelta / 2
        let longitudeDelta = region.span.longitudeDelta / 2
        let response: OfferFeatureCollection = try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/offers",
            queryItems: [
                URLQueryItem(name: "southWestLat", value: String(region.center.latitude - latitudeDelta)),
                URLQueryItem(name: "southWestLng", value: String(region.center.longitude - longitudeDelta)),
                URLQueryItem(name: "northEastLat", value: String(region.center.latitude + latitudeDelta)),
                URLQueryItem(name: "northEastLng", value: String(region.center.longitude + longitudeDelta)),
                URLQueryItem(name: "filters", value: encodedFilters),
            ]
        )
        return response.features.filter { $0.coordinate != nil }
    }

    func avatar(serverURLString: String, memberID: String) async throws -> Data {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        let url = configuration.baseURL.appendingPathComponent("api/mobile/v0/members/\(memberID)/avatar")
            .appending(queryItems: [URLQueryItem(name: "size", value: "128")])
        var request = URLRequest(url: url)
        request.setValue("image/*", forHTTPHeaderField: "Accept")
        authorise(&request)
        let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
        guard let httpResponse = response as? HTTPURLResponse else {
            throw TrustrootsAPIError.invalidResponse
        }
        guard (200..<300).contains(httpResponse.statusCode) else {
            throw decodedError(from: data, statusCode: httpResponse.statusCode)
        }
        return data
    }

    func offer(serverURLString: String, offerID: String) async throws -> HostOffer {
        try await get(serverURLString: serverURLString, path: "api/mobile/v0/offers/\(offerID)")
    }

    func featuredNotes(serverURLString: String) async throws -> [DashboardFeaturedNote] {
        try await get(
            serverURLString: serverURLString,
            path: "api/nostr/featured-notes",
            requiresAuthentication: false,
            useOfflineCache: false
        )
    }

    func dashboardConnections(serverURLString: String) async throws -> DashboardConnections {
        try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/connections",
            useOfflineCache: false
        )
    }

    func profile(serverURLString: String, username: String, allowSaved: Bool = true) async throws -> MemberProfile {
        struct ProfileResponse: Decodable { let profile: MemberProfile }
        let response: ProfileResponse = try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/profiles/\(username)",
            useOfflineCache: allowSaved
        )
        return response.profile
    }

    func accommodationOffer(
        serverURLString: String,
        userID: String,
        allowSaved: Bool = true
    ) async throws -> AccommodationOffer? {
        let offers: [AccommodationOffer] = try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/offers-by/\(userID)",
            queryItems: [URLQueryItem(name: "types", value: "host")],
            useOfflineCache: allowSaved,
            notFound: []
        )
        return offers.first
    }

    func saveHostingOffer(
        serverURLString: String,
        offerID: String?,
        update: HostingOfferUpdate
    ) async throws -> String {
        struct CreatedOffer: Decodable {
            let id: String
            enum CodingKeys: String, CodingKey { case id = "_id" }
        }

        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        let endpoint = configuration.baseURL.appendingPathComponent("api/mobile/v0/offers")
        var request = URLRequest(url: offerID.map { endpoint.appendingPathComponent($0) } ?? endpoint)
        request.httpMethod = offerID == nil ? "POST" : "PUT"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try encoder.encode(update)
        authorise(&request)

        do {
            let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode)
            }
            if let offerID { return offerID }
            guard let created = try? decoder.decode(CreatedOffer.self, from: data), !created.id.isEmpty else {
                throw TrustrootsAPIError.invalidResponse
            }
            return created.id
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    func searchMembers(
        serverURLString: String,
        query: String,
        limit: Int = 50,
        filters: MemberSearchFilters = MemberSearchFilters()
    ) async throws -> [MemberSearchResult] {
        try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/members",
            queryItems: [
                URLQueryItem(name: "search", value: query),
                URLQueryItem(name: "limit", value: String(limit)),
            ] + filters.queryItems
        )
    }

    func blockedMembers(serverURLString: String) async throws -> [MiniMember] {
        try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/blocked-users",
            useOfflineCache: false
        )
    }

    func setMemberBlocked(
        serverURLString: String,
        username: String,
        blocked: Bool
    ) async throws {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        var request = URLRequest(
            url: configuration.baseURL
                .appendingPathComponent("api/mobile/v0/blocked-users")
                .appendingPathComponent(username)
        )
        request.httpMethod = blocked ? "PUT" : "DELETE"
        authorise(&request)
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        do {
            let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode)
            }
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    func circles(serverURLString: String) async throws -> [TrustrootsCircle] {
        try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/circles",
            queryItems: [URLQueryItem(name: "limit", value: "150")]
        )
    }

    func circleMemberships(serverURLString: String) async throws -> [CircleMembership] {
        try await get(serverURLString: serverURLString, path: "api/mobile/v0/memberships")
    }

    func contacts(serverURLString: String, userID: String) async throws -> [TrustrootsContact] {
        try await get(serverURLString: serverURLString, path: "api/mobile/v0/contacts/\(userID)")
    }

    func experiences(serverURLString: String, userID: String) async throws -> [MemberExperience] {
        try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/experiences",
            queryItems: [URLQueryItem(name: "userTo", value: userID)]
        )
    }

    func conversationExperience(
        serverURLString: String,
        memberID: String
    ) async throws -> ConversationExperience? {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        let components = URLComponents(
            url: configuration.baseURL.appendingPathComponent("api/mobile/v0/experiences/with/\(memberID)"),
            resolvingAgainstBaseURL: false
        )
        guard let url = components?.url else { throw TrustrootsAPIError.invalidResponse }
        var request = URLRequest(url: url)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        authorise(&request)

        do {
            let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            if httpResponse.statusCode == 404 { return nil }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode)
            }
            return try decoder.decode(ConversationExperience.self, from: data)
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    func createExperience(
        serverURLString: String,
        memberID: String,
        met: Bool,
        hosted: Bool,
        wasGuest: Bool,
        recommendation: String,
        feedback: String
    ) async throws -> ConversationExperience {
        struct ExperienceInteractions: Encodable {
            let met: Bool
            let guest: Bool
            let host: Bool
        }
        struct ExperienceRequest: Encodable {
            let userTo: String
            let interactions: ExperienceInteractions
            let recommend: String
            let feedbackPublic: String
        }

        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        var request = URLRequest(url: configuration.baseURL.appendingPathComponent("api/mobile/v0/experiences"))
        request.httpMethod = "POST"
        authorise(&request)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try encoder.encode(ExperienceRequest(
            userTo: memberID,
            interactions: ExperienceInteractions(met: met, guest: wasGuest, host: hosted),
            recommend: recommendation,
            feedbackPublic: feedback
        ))

        do {
            let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode)
            }
            return try decoder.decode(ConversationExperience.self, from: data)
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    func sendSupportMessage(
        serverURLString: String,
        message: String,
        reportMember: String? = nil
    ) async throws {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        var request = URLRequest(url: configuration.baseURL.appendingPathComponent("api/mobile/v0/support"))
        request.httpMethod = "POST"
        authorise(&request)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        var body = ["message": message]
        if let reportMember, !reportMember.isEmpty {
            body["reportMember"] = reportMember
        }
        request.httpBody = try encoder.encode(body)

        do {
            let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode)
            }
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    func updateAccount(
        serverURLString: String,
        email: String,
        newsletter: Bool
    ) async throws -> MemberProfile {
        struct AccountUpdate: Encodable {
            let email: String
            let newsletter: Bool
        }

        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        var request = URLRequest(url: configuration.baseURL.appendingPathComponent("api/mobile/v0/account"))
        request.httpMethod = "PUT"
        authorise(&request)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try encoder.encode(AccountUpdate(email: email, newsletter: newsletter))

        do {
            let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode)
            }
            return try decoder.decode(MemberProfile.self, from: data)
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    func nostrProfileChallenge(serverURLString: String, npub: String) async throws -> [String: Any] {
        let data = try await writeNostrProfile(
            serverURLString: serverURLString, path: "api/mobile/v0/profile/nostr/challenge",
            method: "POST", body: ["nostrNpub": npub]
        )
        guard let response = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let event = response["event"] as? [String: Any] else {
            throw TrustrootsAPIError.invalidResponse
        }
        return event
    }

    func updateNostrProfile(serverURLString: String, npub: String?, proof: [String: Any]?) async throws -> MemberProfile {
        var body: [String: Any] = ["nostrNpub": npub ?? ""]
        if let proof { body["nostrProof"] = proof }
        let data = try await writeNostrProfile(
            serverURLString: serverURLString, path: "api/mobile/v0/profile", method: "PUT", body: body
        )
        return try decoder.decode(MemberProfile.self, from: data)
    }

    func registerTranslationAlert(
        serverURLString: String,
        registration: [String: Any],
        sign: ([String: Any]) throws -> [String: Any]
    ) async throws {
        let path = "api/mobile/v0/nostranslation/alerts"
        let data = try await writeNostrProfile(
            serverURLString: serverURLString, path: path + "/challenge", method: "POST", body: registration
        )
        guard let response = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let event = response["event"] as? [String: Any] else { throw TrustrootsAPIError.invalidResponse }
        var body = registration
        body["proof"] = try sign(event)
        _ = try await writeNostrProfile(serverURLString: serverURLString, path: path, method: "PUT", body: body)
    }

    func unregisterTranslationAlert(serverURLString: String, transport: String) async throws {
        _ = try await writeNostrProfile(
            serverURLString: serverURLString, path: "api/mobile/v0/nostranslation/alerts",
            method: "DELETE", body: ["transport": transport]
        )
    }

    func pendingTranslationAlerts(serverURLString: String, transport: String) async throws -> [[String: Any]] {
        let data = try await writeNostrProfile(
            serverURLString: serverURLString, path: "api/mobile/v0/nostranslation/alerts/pending",
            method: "POST", body: ["transport": transport]
        )
        guard let response = try JSONSerialization.jsonObject(with: data) as? [String: Any],
              let events = response["events"] as? [[String: Any]] else { throw TrustrootsAPIError.invalidResponse }
        return events
    }

    func translationAlertsAvailable(serverURLString: String) async throws -> Bool {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        var request = URLRequest(url: configuration.baseURL.appendingPathComponent("api/mobile/v0/nostranslation/alerts"))
        authorise(&request)
        let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else { throw TrustrootsAPIError.invalidResponse }
        struct Capabilities: Decodable { let ios: Bool }
        return try decoder.decode(Capabilities.self, from: data).ios
    }

    private func writeNostrProfile(
        serverURLString: String, path: String, method: String, body: [String: Any]
    ) async throws -> Data {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        var request = URLRequest(url: configuration.baseURL.appendingPathComponent(path))
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try JSONSerialization.data(withJSONObject: body)
        authorise(&request)
        let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
        guard let http = response as? HTTPURLResponse else { throw TrustrootsAPIError.invalidResponse }
        guard (200..<300).contains(http.statusCode) else {
            struct Failure: Decodable { let message: String? }
            if let message = (try? decoder.decode(Failure.self, from: data))?.message {
                throw TrustrootsAPIError.serverMessage(message)
            }
            throw TrustrootsAPIError.serverMessage("The profile key could not be updated.")
        }
        return data
    }

    func updateProfile(
        serverURLString: String,
        displayName: String,
        tagline: String,
        description: String,
        locationLiving: String,
        locationFrom: String,
        languages: [String]
    ) async throws -> MemberProfile {
        struct ProfileUpdate: Encodable {
            let displayName: String
            let tagline: String
            let description: String
            let locationLiving: String
            let locationFrom: String
            let languages: [String]
        }

        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        var request = URLRequest(url: configuration.baseURL.appendingPathComponent("api/mobile/v0/profile"))
        request.httpMethod = "PUT"
        authorise(&request)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try encoder.encode(
            ProfileUpdate(
                displayName: displayName,
                tagline: tagline,
                description: description,
                locationLiving: locationLiving,
                locationFrom: locationFrom,
                languages: languages
            )
        )

        do {
            let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode)
            }
            return try decoder.decode(MemberProfile.self, from: data)
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    func changePassword(
        serverURLString: String,
        currentPassword: String,
        newPassword: String,
        verifyPassword: String
    ) async throws {
        struct PasswordChange: Encodable {
            let currentPassword: String
            let newPassword: String
            let verifyPassword: String
        }

        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        var request = URLRequest(url: configuration.baseURL.appendingPathComponent("api/mobile/v0/account/password"))
        request.httpMethod = "POST"
        authorise(&request)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.httpBody = try encoder.encode(
            PasswordChange(
                currentPassword: currentPassword,
                newPassword: newPassword,
                verifyPassword: verifyPassword
            )
        )

        do {
            let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode)
            }
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    func setCircleMembership(
        serverURLString: String,
        circleID: String,
        isMember: Bool
    ) async throws {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        var request = URLRequest(
            url: configuration.baseURL.appendingPathComponent("api/mobile/v0/memberships/\(circleID)")
        )
        request.httpMethod = isMember ? "DELETE" : "POST"
        authorise(&request)
        request.setValue("application/json", forHTTPHeaderField: "Accept")

        do {
            let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode)
            }
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    func inbox(
        serverURLString: String,
        page: Int = 1,
        limit: Int = 50
    ) async throws -> [MessageThread] {
        try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/messages",
            queryItems: [
                URLQueryItem(name: "page", value: String(page)),
                URLQueryItem(name: "limit", value: String(limit)),
            ]
        )
    }

    func conversation(
        serverURLString: String,
        memberID: String,
        markRead: Bool = true
    ) async throws -> [DirectMessage] {
        try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/messages/\(memberID)",
            queryItems: [
                URLQueryItem(name: "limit", value: "30"),
                URLQueryItem(name: "markRead", value: String(markRead)),
            ]
        )
    }

    static let conversationPageSize = 30

    func conversationPage(serverURLString: String, memberID: String, page: Int = 1) async throws -> ConversationPage {
        try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/messages/\(memberID)",
            queryItems: [
                URLQueryItem(name: "page", value: String(page)),
                URLQueryItem(name: "limit", value: String(Self.conversationPageSize)),
                // Only acknowledge after the server confirms the conversation is writable.
                URLQueryItem(name: "markRead", value: "false"),
                URLQueryItem(name: "includeHostingReplyStatus", value: "true"),
            ]
        )
    }

    func markMessagesRead(serverURLString: String, messageIDs: [String]) async throws {
        guard !messageIDs.isEmpty else { return }
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        var request = URLRequest(url: configuration.baseURL.appendingPathComponent("api/mobile/v0/messages-read"))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try encoder.encode(["messageIds": messageIDs])
        authorise(&request)
        let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
        guard let httpResponse = response as? HTTPURLResponse else {
            throw TrustrootsAPIError.invalidResponse
        }
        guard (200..<300).contains(httpResponse.statusCode) else {
            throw decodedError(from: data, statusCode: httpResponse.statusCode)
        }
    }

    func hostingContext(serverURLString: String, userID: String) async throws -> HostingContext {
        try await get(
            serverURLString: serverURLString,
            path: "api/mobile/v0/messages-hosting",
            queryItems: [URLQueryItem(name: "userTo", value: userID)],
            useOfflineCache: false
        )
    }

    func sendMessage(
        serverURLString: String,
        memberID: String,
        content: String,
        hostingDescriptionAcknowledged: Bool? = nil,
        hostingDetails: HostingMessageDetails? = nil
    ) async throws -> DirectMessage {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }
        let endpoint = configuration.baseURL.appendingPathComponent("api/mobile/v0/messages")
        var request = URLRequest(url: endpoint)
        request.httpMethod = "POST"
        authorise(&request)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        struct MessageRequest: Encodable {
            let userTo: String
            let content: String
            let hostingDescriptionAcknowledged: Bool?
            let hostingDetails: HostingMessageDetails?
        }
        let body = MessageRequest(
            userTo: memberID,
            content: content,
            hostingDescriptionAcknowledged: hostingDescriptionAcknowledged,
            hostingDetails: hostingDetails
        )
        request.httpBody = try encoder.encode(body)

        do {
            let (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode)
            }
            do {
                return try decoder.decode(DirectMessage.self, from: data)
            } catch {
                throw TrustrootsAPIError.invalidResponse
            }
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    private func get<Response: Decodable>(
        serverURLString: String,
        path: String,
        queryItems: [URLQueryItem] = [],
        requiresAuthentication: Bool = true,
        useOfflineCache: Bool = true,
        notFound: Response? = nil
    ) async throws -> Response {
        guard let configuration = TrustrootsAPIConfiguration(baseURLString: serverURLString) else {
            throw TrustrootsAPIError.invalidServerURL
        }

        var components = URLComponents(
            url: configuration.baseURL.appendingPathComponent(path),
            resolvingAgainstBaseURL: false
        )
        components?.queryItems = queryItems
        guard let url = components?.url else {
            throw TrustrootsAPIError.invalidResponse
        }

        var request = URLRequest(url: url)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if requiresAuthentication {
            authorise(&request)
        }
        if !useOfflineCache {
            request.cachePolicy = .reloadIgnoringLocalCacheData
        }

        do {
            let (data, response): (Data, URLResponse)
            if requiresAuthentication {
                (data, response) = try await authenticatedData(for: request, serverURLString: serverURLString)
            } else {
                (data, response) = try await session.data(for: request)
            }
            guard let httpResponse = response as? HTTPURLResponse else {
                throw TrustrootsAPIError.invalidResponse
            }
            if httpResponse.statusCode == 404, let notFound { return notFound }
            guard (200..<300).contains(httpResponse.statusCode) else {
                throw decodedError(from: data, statusCode: httpResponse.statusCode)
            }
            do {
                let decoded = try decoder.decode(Response.self, from: data)
                if useOfflineCache {
                    try? await OfflineResponseCache.shared.save(data, for: url)
                    await OfflineAvailability.shared.showLiveData()
                }
                return decoded
            } catch {
                throw TrustrootsAPIError.invalidResponse
            }
        } catch let error as TrustrootsAPIError {
            throw error
        } catch {
            if useOfflineCache,
               let cached = await OfflineResponseCache.shared.response(for: url),
               let decoded = try? decoder.decode(Response.self, from: cached.data) {
                await OfflineAvailability.shared.showSavedData(from: cached.savedAt)
                return decoded
            }
            throw TrustrootsAPIError.requestFailed(error.localizedDescription)
        }
    }

    private func decodedError(
        from data: Data,
        statusCode: Int,
        isSignIn: Bool = false
    ) -> TrustrootsAPIError {
        struct ErrorResponse: Decodable {
            let message: String?
            let code: String?
            let error: String?
        }
        let error = try? decoder.decode(ErrorResponse.self, from: data)
        if isSignIn && statusCode == 404 {
            return .serverMessage(
                "This API server has not been updated for the mobile app yet. It is missing /api/mobile/v0."
            )
        }
        if !isSignIn && (statusCode == 401 || statusCode == 403) {
            return .authenticationRequired
        }
        if isSignIn && statusCode == 403 && error?.code == "web_sign_in_required" {
            return .webSignInRequired(error?.message ?? "Continue on the Trustroots website to sign in.")
        }
        if statusCode == 409, (error?.code ?? error?.error) == "conversation-read-only" {
            return .conversationReadOnly
        }
        if (error?.code ?? error?.error) == "hosting-description-acknowledgement-required" {
            return .hostingDescriptionAcknowledgementRequired
        }
        return .serverMessage(error?.message ?? "Sign-in was not accepted.")
    }

    private func authorise(_ request: inout URLRequest) {
        if request.httpMethod != "GET" && request.httpMethod != "HEAD" {
            request.setValue("1", forHTTPHeaderField: "X-Trustroots-Request")
        }
        guard let accessToken = credentialStore.load()?.accessToken else { return }
        request.setValue("Bearer \(accessToken)", forHTTPHeaderField: "Authorization")
    }

    private func authenticatedData(
        for request: URLRequest,
        serverURLString: String
    ) async throws -> (Data, URLResponse) {
        let result = try await session.data(for: request)
        guard (result.1 as? HTTPURLResponse)?.statusCode == 401 else { return result }

        do {
            try await refreshCredentialsForRetry(
                serverURLString: serverURLString,
                rejectedAuthorization: request.value(forHTTPHeaderField: "Authorization")
            )
            var retry = request
            authorise(&retry)
            let retriedResult = try await session.data(for: retry)
            guard (retriedResult.1 as? HTTPURLResponse)?.statusCode != 401 else {
                throw TrustrootsAPIError.authenticationRequired
            }
            return retriedResult
        } catch TrustrootsAPIError.authenticationRequired {
            notificationCenter.post(name: .trustrootsAuthenticationRequired, object: nil)
            throw TrustrootsAPIError.authenticationRequired
        }
    }

    private func refreshCredentialsForRetry(
        serverURLString: String,
        rejectedAuthorization: String?
    ) async throws {
        guard let rejectedCredentials = credentialStore.load() else {
            throw TrustrootsAPIError.authenticationRequired
        }
        // Another request may have completed its rotation before this 401 arrived.
        if rejectedAuthorization != "Bearer \(rejectedCredentials.accessToken)" { return }
        _ = try await MobileRefreshCoordinator.shared.refresh(
            serverURLString: serverURLString
        ) { [self] in
            guard let currentCredentials = credentialStore.load() else {
                throw TrustrootsAPIError.authenticationRequired
            }
            if currentCredentials.refreshToken != rejectedCredentials.refreshToken {
                return currentCredentials
            }

            let mobileSession = try await refresh(
                serverURLString: serverURLString,
                refreshToken: rejectedCredentials.refreshToken
            )
            guard credentialStore.load()?.refreshToken == rejectedCredentials.refreshToken else {
                guard let currentCredentials = credentialStore.load() else {
                    throw TrustrootsAPIError.authenticationRequired
                }
                return currentCredentials
            }
            guard credentialStore.save(mobileSession.credentials) else {
                throw TrustrootsAPIError.serverMessage("Secure credential storage is unavailable.")
            }
            return mobileSession.credentials
        }
    }
}

actor MobileRefreshCoordinator {
    static let shared = MobileRefreshCoordinator()

    private var refreshTasks: [String: Task<MobileCredentials, Error>] = [:]

    func refresh(
        serverURLString: String,
        operation: @escaping @Sendable () async throws -> MobileCredentials
    ) async throws -> MobileCredentials {
        if let existing = refreshTasks[serverURLString] {
            return try await existing.value
        }

        let task = Task { try await operation() }
        refreshTasks[serverURLString] = task
        defer { refreshTasks[serverURLString] = nil }
        return try await task.value
    }
}

extension Notification.Name {
    static let trustrootsAuthenticationRequired = Notification.Name(
        "org.trustroots.ios.authentication-required"
    )
}

extension URLSession {
    static let trustroots: URLSession = {
        let configuration = URLSessionConfiguration.default
        configuration.httpShouldSetCookies = false
        configuration.httpCookieAcceptPolicy = .never
        configuration.httpCookieStorage = nil
        return URLSession(configuration: configuration)
    }()
}
