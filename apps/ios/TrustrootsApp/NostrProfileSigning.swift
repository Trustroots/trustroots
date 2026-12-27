import Foundation
import SwiftUI
import TrustrootsShared
import VisionKit

struct NostrProfileLink {
    static let relay = "wss://relay.trustroots.org"
    let peer: String
    let secret: String
    let origin: String

    init?(_ input: String, profileOrigin: String?) {
        let input = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard input.utf8.count <= 2_048, let url = URLComponents(string: input),
              url.scheme?.lowercased() == "nostrconnect",
              url.user == nil, url.password == nil, url.port == nil, url.path.isEmpty, url.fragment == nil,
              let peer = url.host, peer.wholeMatch(of: #/[a-f0-9]{64}/#) != nil,
              let items = url.queryItems else { return nil }
        var values: [String: String] = [:]
        for item in items {
            guard ["relay", "url", "perms", "secret", "name"].contains(item.name),
                  values[item.name] == nil, let value = item.value else { return nil }
            values[item.name] = value
        }
        guard let origin = values["url"], values["relay"] == Self.relay,
              origin == profileOrigin, origin.hasPrefix("https://"),
              ["sign_event:27235", "sign_event:27235,sign_event:22242,sign_event:0"].contains(values["perms"] ?? ""),
              let secret = values["secret"],
              secret.wholeMatch(of: #/[a-zA-Z0-9_-]{1,128}/#) != nil else { return nil }
        self.origin = origin
        self.peer = peer
        self.secret = secret
    }
}

@MainActor
final class NostrProfileSigner: ObservableObject {
    struct Client: Codable, Equatable, Identifiable {
        var id: String { peer }
        let peer: String
        let transportSecret: String
        let signingKey: String
        // Legacy records without this marker were never authorised for profile proofs.
        let profile: Bool?
    }

    struct Review: Identifiable {
        var id: String { peer + ":" + request }
        let peer: String
        let request: String
        let approval: NostrProfileApproval
    }

    private struct Event: Decodable {
        let id: String
        let pubkey: String
        let created_at: Int
        let kind: Int
        let tags: [[String]]
        let content: String
        let sig: String
    }

    private struct Unsigned: Decodable {
        let created_at: Int64
        let kind: Int32
        let tags: [[String]]
        let content: String
    }

    private final class Connection {
        let client: Client
        let policy: NostrProfilePairing
        let transportPublicKey: String
        let socket: URLSessionWebSocketTask
        let subscription = UUID().uuidString
        var handshake: String?
        var task: Task<Void, Never>?
        var earlyEvents: [[Any]] = []

        init(client: Client, scope: NostrAccountScope, socket: URLSessionWebSocketTask) throws {
            self.client = client
            self.socket = socket
            transportPublicKey = try NostrCrypto.publicKey(secret: client.transportSecret)
            policy = NostrProfilePairing(account: scope, clientPublicKey: client.peer, signingPublicKey: client.signingKey)
        }
    }

    @Published private(set) var clients: [Client] = []
    @Published private(set) var reviews: [Review] = []
    @Published var error: String?
    private let identity: NostrIdentityManager
    private let keyStore = NostrKeyStore()
    private let policySession = NostrSigningSession()
    private var revision: Int64 = 0
    private var connections: [String: Connection] = [:]
    private var seen: [String: Int] = [:]
    private var now: Int { Int(Date().timeIntervalSince1970) }
    private var publicKey: String? {
        identity.isCurrent(revision) && policySession.scope != nil ? identity.publicKey : nil
    }

    init(identity: NostrIdentityManager = .shared) { self.identity = identity }

    func start() throws {
        guard let scope = identity.accountScope, let publicKey = identity.publicKey else { throw NostrIdentityError.missingKey }
        revision = identity.revision
        _ = policySession.activate(account: scope)
        clients = try Self.loadClients(from: keyStore, account: scope.storageAccount, signingKey: publicKey)
        for client in clients { try connect(client) }
    }

    static func loadClients(from store: NostrKeyStorage, account: String, signingKey: String) throws -> [Client] {
        let current = NostrIdentityManager.pairingAccount(account)
        let legacy = NostrIdentityManager.legacyPairingAccount(account)
        let saved = try store.read(account: current)
        let previous = try store.read(account: legacy)
        guard let record = saved ?? previous else { return [] }
        let clients = try JSONDecoder().decode([Client].self, from: Data(record.utf8)).filter {
            $0.profile == true && $0.signingKey == signingKey
        }
        // If a migration was interrupted, the new record wins even after revocation.
        if previous != nil {
            if saved == nil && !clients.isEmpty {
                let encoded = String(decoding: try JSONEncoder().encode(clients), as: UTF8.self)
                try store.save(secret: encoded, account: current)
            }
            try store.remove(account: legacy)
        }
        return clients
    }

    func pair(_ link: NostrProfileLink) throws {
        let knownPeers = Set(clients.map(\.peer)).union(connections.keys)
        guard let publicKey, link.origin == identity.accountScope?.serverOrigin,
              knownPeers.count < 8, !knownPeers.contains(link.peer) else {
            throw NostrIdentityError.inactiveSession
        }
        let client = Client(peer: link.peer, transportSecret: try NostrKeyCodec.generateSecret(), signingKey: publicKey, profile: true)
        try connect(client, pairingSecret: link.secret)
    }

    func revoke(_ client: Client) throws {
        try save(clients.filter { $0 != client })
        reviews.filter { $0.peer == client.peer }.forEach { $0.approval.deny() }
        reviews.removeAll { $0.peer == client.peer }
        disconnect(client.peer)
    }

    func decide(_ review: Review, approved: Bool) async throws {
        guard reviews.contains(where: { $0.id == review.id }) else { return }
        reviews.removeAll { $0.id == review.id }
        guard let publicKey, let connection = connections[review.peer] else { return }
        if approved, let event = review.approval.approve(now: Int64(now), localPublicKey: publicKey), let secret = identity.secret() {
            let signed = try NIP07Bridge.sign(event: [
                "created_at": event.createdAt, "kind": event.kind, "tags": event.tags, "content": event.content
            ], secret: secret)
            try await reply(connection, id: review.request, field: "result", value: Self.json(signed))
        } else {
            review.approval.deny()
            let reason = approved ? "Authorisation expired. Retry in the requesting client." : "Authorisation denied."
            try await reply(connection, id: review.request, field: "error", value: reason)
        }
    }

    private func connect(_ client: Client, pairingSecret: String? = nil) throws {
        guard let scope = policySession.scope, let relay = URL(string: NostrProfileLink.relay) else {
            throw NostrIdentityError.inactiveSession
        }
        let socket = URLSession.shared.webSocketTask(with: relay)
        socket.maximumMessageSize = 32_768
        let connection = try Connection(client: client, scope: scope, socket: socket)
        connections[client.peer] = connection
        socket.resume()
        connection.task = Task { [weak self, weak connection] in
            do {
                try await self?.subscribe(connection, pairingSecret: pairingSecret)
                while !Task.isCancelled {
                    let message = try await socket.receive()
                    guard let self, let connection, self.isCurrent(connection) else { return }
                    if case let .string(text) = message,
                       let frame = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [Any] {
                        try await self.receive(frame, connection: connection)
                    }
                }
            } catch {
                guard let self, let connection, self.isCurrent(connection) else { return }
                self.disconnect(client.peer)
                self.error = "The relay connection failed. Close and reopen this screen to retry."
            }
        }
    }

    private func subscribe(_ connection: Connection?, pairingSecret: String?) async throws {
        guard let connection, isCurrent(connection) else { return }
        try await send(connection, frame: ["REQ", connection.subscription, [
            "kinds": [24133], "authors": [connection.client.peer],
            "#p": [connection.transportPublicKey], "since": now - 60
        ]])
        if let pairingSecret {
            let handshake = try envelope(connection, rpc: ["id": UUID().uuidString, "result": pairingSecret])
            connection.handshake = handshake["id"] as? String
            try await send(connection, frame: ["EVENT", handshake])
        }
    }

    private func receive(_ frame: [Any], connection: Connection) async throws {
        guard frame.count >= 3, let type = frame[0] as? String, let id = frame[1] as? String, isCurrent(connection) else { return }
        let peer = connection.client.peer
        if type == "OK", id == connection.handshake {
            guard frame[2] as? Bool == true else { throw NostrIdentityError.invalidKey }
            try save(clients + [connection.client])
            connection.handshake = nil
            let waiting = connection.earlyEvents
            connection.earlyEvents.removeAll()
            for event in waiting { try await receive(event, connection: connection) }
            return
        }
        guard type == "EVENT", id == connection.subscription else { return }
        guard clients.contains(connection.client) else {
            if connection.handshake != nil, connection.earlyEvents.count < 8 { connection.earlyEvents.append(frame) }
            return
        }
        guard let key = publicKey, let request = try? Self.decode(frame[2], peer: peer, recipient: connection.transportPublicKey, secret: connection.client.transportSecret, now: now),
              let rpcID = request["id"] as? String, rpcID.wholeMatch(of: #/[a-zA-Z0-9_.:-]{1,128}/#) != nil,
              let method = request["method"] as? String, let params = request["params"] as? [Any] else { return }
        seen = seen.filter { $0.value >= now - 120 }
        let seenID = peer + ":" + rpcID
        guard seen[seenID] == nil, seen.count < 256 else { return }
        seen[seenID] = now
        switch method {
        case "connect" where (1...4).contains(params.count) && params.first as? String == connection.transportPublicKey:
            try await reply(connection, id: rpcID, field: "result", value: "ack")
        case "get_public_key" where params.isEmpty:
            try await reply(connection, id: rpcID, field: "result", value: key)
        case "sign_event" where params.count == 1:
            reviews.removeAll { $0.approval.expiresAt < Int64(now) }
            if let text = params[0] as? String,
               let event = try? JSONDecoder().decode(Unsigned.self, from: Data(text.utf8)),
               let approval = connection.policy.prepareReview(
                session: policySession, authenticatedPeer: peer, localPublicKey: key,
                kind: event.kind, createdAt: event.created_at, content: event.content, tags: event.tags, now: Int64(now)
               ), reviews.count < 8 {
                reviews.append(Review(peer: peer, request: rpcID, approval: approval))
                return
            }
            try await reply(connection, id: rpcID, field: "error", value: "Authorisation unavailable. Retry in the requesting client.")
        default:
            try await reply(connection, id: rpcID, field: "error", value: "Unsupported method.")
        }
    }

    private static func decode(_ object: Any, peer: String, recipient: String, secret: String, now: Int) throws -> [String: Any] {
        let event = try JSONDecoder().decode(Event.self, from: JSONSerialization.data(withJSONObject: object, options: [.fragmentsAllowed]))
        guard event.kind == 24133, event.pubkey == peer,
              event.tags == [["p", recipient]], (now - 300...now + 30).contains(event.created_at),
              (132...22_000).contains(event.content.utf8.count),
              try NIP07Bridge.eventID(publicKey: event.pubkey, createdAt: event.created_at,
                                      kind: event.kind, tags: event.tags, content: event.content) == event.id else {
            throw NostrIdentityError.invalidKey
        }
        try NostrCrypto.verifyEventID(event.id, signature: event.sig, publicKey: event.pubkey)
        let plaintext = try NostrCrypto.nip44Decrypt(event.content, secret: secret, peer: event.pubkey)
        guard let rpc = try JSONSerialization.jsonObject(with: Data(plaintext.utf8)) as? [String: Any] else {
            throw NostrIdentityError.invalidKey
        }
        return rpc
    }

    private func reply(_ connection: Connection, id: String, field: String, value: String) async throws {
        let event = try envelope(connection, rpc: ["id": id, field: value])
        try await send(connection, frame: ["EVENT", event])
    }

    private func envelope(_ connection: Connection, rpc: [String: String]) throws -> [String: Any] {
        return try Self.envelope(rpc, peer: connection.client.peer, secret: connection.client.transportSecret, now: now)
    }

    private static func envelope(_ rpc: [String: Any], peer: String, secret: String, now: Int) throws -> [String: Any] {
        let ciphertext = try NostrCrypto.nip44Encrypt(Self.json(rpc), secret: secret, peer: peer)
        return try NIP07Bridge.sign(event: [
            "kind": 24133, "created_at": now, "tags": [["p", peer]], "content": ciphertext
        ], secret: secret)
    }

    private func send(_ connection: Connection, frame: [Any]) async throws {
        guard isCurrent(connection) else { throw NostrIdentityError.inactiveSession }
        try await connection.socket.send(.string(Self.json(frame)))
    }

    private func isCurrent(_ connection: Connection) -> Bool {
        connections[connection.client.peer] === connection && publicKey == connection.client.signingKey
    }

    private func save(_ next: [Client]) throws {
        guard publicKey != nil, let scope = policySession.scope else { throw NostrIdentityError.inactiveSession }
        let encoded = String(decoding: try JSONEncoder().encode(next), as: UTF8.self)
        try keyStore.update(secret: encoded, account: NostrIdentityManager.pairingAccount(scope.storageAccount))
        clients = next
    }

    private func disconnect(_ peer: String) {
        guard let connection = connections.removeValue(forKey: peer) else { return }
        connection.policy.revoke()
        connection.task?.cancel()
        connection.socket.cancel(with: .normalClosure, reason: nil)
    }

    func stop() {
        policySession.pause()
        reviews.forEach { $0.approval.deny() }
        reviews.removeAll()
        for peer in Array(connections.keys) { disconnect(peer) }
        clients.removeAll()
    }

    private static func json(_ value: Any) throws -> String {
        String(decoding: try JSONSerialization.data(withJSONObject: value, options: [.withoutEscapingSlashes]), as: UTF8.self)
    }
}

struct NostrProfileSigningSheet: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.scenePhase) private var scenePhase
    @ObservedObject private var identity = NostrIdentityManager.shared
    @StateObject private var signer = NostrProfileSigner()
    @State private var input = ""
    @State private var link: NostrProfileLink?
    @State private var showScanner = false

    var body: some View {
        NavigationStack {
            Form {
                if let review = signer.reviews.first {
                    Section("Approve linking your key to a Trustroots profile") {
                        TimelineView(.periodic(from: .now, by: 1)) { context in
                            NostrPendingReviewRow(
                                destination: review.approval.destination,
                                expired: Int64(context.date.timeIntervalSince1970) > review.approval.expiresAt,
                                onApprove: { decide(review, approved: true) },
                                onDeny: { decide(review, approved: false) }
                            )
                        }
                        .id(ObjectIdentifier(review.approval))
                    }
                }
                Section("Connect a client") {
                    TextField("Nostr Connect link", text: $input)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                        .privacySensitive()
                    Button("Review connection") { reviewLink(input) }.disabled(input.isEmpty)
                    if DataScannerViewController.isSupported && DataScannerViewController.isAvailable {
                        Button("Scan QR code") { showScanner = true }
                    }
                    if let link {
                        Text(link.origin)
                        Text(NostrProfileLink.relay)
                        Button("Pair with client") {
                            perform { try signer.pair(link) }
                            self.link = nil
                            input = ""
                        }
                        Button("Cancel", role: .cancel) { self.link = nil }
                    }
                }
                if !signer.clients.isEmpty {
                    Section("Connected clients") {
                        ForEach(signer.clients) { client in
                            NostrConnectedClientRow(peerPrefix: String(client.peer.prefix(12))) {
                                guard signer.clients.contains(client) else { return }
                                perform { try signer.revoke(client) }
                            }
                        }
                    }
                }
                if let error = signer.error { Text(error).foregroundStyle(.secondary) }
            }
            .navigationTitle("Nostr signing")
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .task { perform { try signer.start() } }
        .onDisappear { signer.stop() }
        .sheet(isPresented: $showScanner) {
            NavigationStack {
                NostrProfileQRScanner { input in
                    showScanner = false
                    reviewLink(input)
                } onUnavailable: {
                    showScanner = false
                    signer.error = "The camera is unavailable. Paste the connection link instead."
                }
                .navigationTitle("Scan Nostr Connect QR code")
                .toolbar { Button("Cancel") { showScanner = false } }
            }
        }
        .onChange(of: identity.revision) { _, _ in dismiss() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .background { dismiss() }
        }
    }

    private func reviewLink(_ input: String) {
        link = NostrProfileLink(input, profileOrigin: identity.accountScope?.serverOrigin)
        signer.error = link == nil ? "Enter a valid Nostr Connect link." : nil
    }

    private func decide(_ review: NostrProfileSigner.Review, approved: Bool) {
        Task {
            guard signer.reviews.first?.approval === review.approval else { return }
            do { try await signer.decide(review, approved: approved) }
            catch { signer.error = "The response could not be sent. Retry in the requesting client." }
        }
    }

    private func perform(_ action: () throws -> Void) {
        signer.error = nil
        do { try action() }
        catch { signer.error = "This action could not be completed. Check your local Nostr key and try again." }
    }
}

private struct NostrPendingReviewRow: View {
    let destination: String
    let expired: Bool
    let onApprove: () -> Void
    let onDeny: () -> Void
    @State private var height: CGFloat = 1

    var body: some View {
        Controller(
            destination: destination,
            expired: expired,
            onApprove: onApprove,
            onDeny: onDeny,
            height: $height
        )
        .frame(maxWidth: .infinity)
        .frame(height: height)
        .clipped()
    }

    @MainActor
    private struct Controller: UIViewControllerRepresentable {
        let destination: String
        let expired: Bool
        let onApprove: () -> Void
        let onDeny: () -> Void
        @Binding var height: CGFloat

        func makeCoordinator() -> NostrPendingReviewState { NostrPendingReviewState() }

        func makeUIViewController(context: Context) -> UIViewController {
            let state = context.coordinator
            state.update(expired: expired)
            let measuredHeight = $height
            return NostrPendingReviewControllerKt.NostrPendingReviewViewController(
                state: state,
                destination: destination,
                onApprove: onApprove,
                onDeny: onDeny,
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
            context.coordinator.update(expired: expired)
        }
    }
}

private struct NostrConnectedClientRow: View {
    let peerPrefix: String
    let onRevoke: () -> Void
    @State private var height: CGFloat = 1

    var body: some View {
        Controller(peerPrefix: peerPrefix, onRevoke: onRevoke, height: $height)
            .frame(maxWidth: .infinity)
            .frame(height: height)
            .clipped()
    }

    @MainActor
    private struct Controller: UIViewControllerRepresentable {
        let peerPrefix: String
        let onRevoke: () -> Void
        @Binding var height: CGFloat

        final class Coordinator {
            var onRevoke: () -> Void = {}
        }

        func makeCoordinator() -> Coordinator { Coordinator() }

        func makeUIViewController(context: Context) -> UIViewController {
            let coordinator = context.coordinator
            coordinator.onRevoke = onRevoke
            let measuredHeight = $height
            return NostrConnectedClientControllerKt.NostrConnectedClientViewController(
                peerPrefix: peerPrefix,
                onRevoke: { [weak coordinator] in coordinator?.onRevoke() },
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
            context.coordinator.onRevoke = onRevoke
        }
    }
}

private struct NostrProfileQRScanner: UIViewControllerRepresentable {
    let onScan: (String) -> Void
    let onUnavailable: () -> Void

    func makeCoordinator() -> Coordinator { Coordinator(onScan: onScan) }

    func makeUIViewController(context: Context) -> DataScannerViewController {
        let scanner = DataScannerViewController(
            recognizedDataTypes: [.barcode(symbologies: [.qr])],
            qualityLevel: .balanced,
            recognizesMultipleItems: false
        )
        scanner.delegate = context.coordinator
        Task { @MainActor in
            do { try scanner.startScanning() }
            catch { onUnavailable() }
        }
        return scanner
    }

    func updateUIViewController(_ scanner: DataScannerViewController, context: Context) {}

    static func dismantleUIViewController(_ scanner: DataScannerViewController, coordinator: Coordinator) {
        scanner.stopScanning()
    }

    final class Coordinator: NSObject, DataScannerViewControllerDelegate {
        let onScan: (String) -> Void

        init(onScan: @escaping (String) -> Void) { self.onScan = onScan }

        func dataScanner(_ scanner: DataScannerViewController, didTapOn item: RecognizedItem) {
            guard case let .barcode(barcode) = item, let value = barcode.payloadStringValue else { return }
            scanner.stopScanning()
            onScan(value)
        }
    }
}

struct ProfileBunkerLink {
    let peer: String
    let relay: URL
    let secret: String

    init?(_ input: String) {
        guard input.utf8.count <= 4096,
              let url = URLComponents(string: input.trimmingCharacters(in: .whitespacesAndNewlines)),
              url.scheme == "bunker", url.user == nil, url.password == nil, url.port == nil,
              url.path.isEmpty, url.fragment == nil, let peer = url.host,
              peer.wholeMatch(of: #/[a-f0-9]{64}/#) != nil else { return nil }
        let items = url.queryItems ?? []
        let relays = items.filter { $0.name == "relay" }
        let secrets = items.filter { $0.name == "secret" }
        guard secrets.count <= 1, relays.allSatisfy({
            guard let raw = $0.value, let relay = URLComponents(string: raw) else { return false }
            return relay.scheme == "wss" && relay.host?.isEmpty == false &&
                relay.user == nil && relay.password == nil && relay.fragment == nil
        }), let first = relays.first?.value, let relay = URL(string: first) else { return nil }
        self.peer = peer
        self.relay = relay
        secret = secrets.first?.value ?? ""
    }
}

struct RemoteProfileProof {
    let npub: String
    let signed: [String: Any]
}

extension NostrProfileSigner {
    static func profileProof(uri: String, challenge: @MainActor (String) async throws -> [String: Any]) async throws -> RemoteProfileProof {
        guard let link = ProfileBunkerLink(uri) else { throw NostrIdentityError.invalidKey }
        let secret = try NostrKeyCodec.generateSecret()
        let recipient = try NostrCrypto.publicKey(secret: secret)
        let subscription = UUID().uuidString
        let socket = URLSession.shared.webSocketTask(with: link.relay)
        socket.maximumMessageSize = 32_768
        let timeout = Task {
            try await Task.sleep(nanoseconds: 120_000_000_000)
            socket.cancel()
        }
        defer { timeout.cancel(); socket.cancel() }
        func call(_ method: String, _ params: [String]) async throws -> String {
            let id = UUID().uuidString
            let event = try envelope(["id": id, "method": method, "params": params], peer: link.peer,
                                     secret: secret, now: Int(Date().timeIntervalSince1970))
            try await socket.send(.string(json(["EVENT", event])))
            while true {
                try Task.checkCancellation()
                guard case .string(let text) = try await socket.receive(),
                      let frame = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [Any],
                      frame.count == 3, frame[0] as? String == "EVENT", frame[1] as? String == subscription,
                      let rpc = try? decode(frame[2], peer: link.peer, recipient: recipient, secret: secret,
                                            now: Int(Date().timeIntervalSince1970)), rpc["id"] as? String == id else { continue }
                guard (rpc["error"] as? String ?? "").isEmpty, let value = rpc["result"] as? String else {
                    throw NostrIdentityError.invalidKey
                }
                return value
            }
        }
        return try await withTaskCancellationHandler {
            socket.resume()
            let filter: [String: Any] = ["kinds": [24133], "authors": [link.peer], "#p": [recipient],
                                         "since": Int(Date().timeIntervalSince1970) - 60]
            try await socket.send(.string(json(["REQ", subscription, filter])))
            guard try await call("connect", [link.peer, link.secret]) == "ack" else { throw NostrIdentityError.invalidKey }
            let key = try await call("get_public_key", [])
            guard let npub = NostrCrypto.npub(publicKey: key) else { throw NostrIdentityError.invalidKey }
            let unsigned = try await challenge(npub)
            let result = try await call("sign_event", [json(unsigned)])
            let data = Data(result.utf8)
            let event = try JSONDecoder().decode(Event.self, from: data)
            guard event.pubkey == key, event.created_at == unsigned["created_at"] as? Int,
                  event.kind == unsigned["kind"] as? Int, event.tags == unsigned["tags"] as? [[String]],
                  event.content == unsigned["content"] as? String,
                  try NIP07Bridge.eventID(publicKey: key, createdAt: event.created_at, kind: event.kind,
                                          tags: event.tags, content: event.content) == event.id,
                  let signed = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
                throw NostrIdentityError.invalidKey
            }
            try NostrCrypto.verifyEventID(event.id, signature: event.sig, publicKey: key)
            return RemoteProfileProof(npub: npub, signed: signed)
        } onCancel: { socket.cancel() }
    }
}
