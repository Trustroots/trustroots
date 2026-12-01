package org.trustroots.android.nostr

import java.net.URI
import java.net.URLDecoder
import java.util.UUID
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.withTimeout
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject

internal class BunkerLink private constructor(val peer: String, val relay: String, val secret: String) {
    companion object {
        fun parse(input: String): BunkerLink {
            require(input.length <= 4096)
            val uri = URI(input.trim())
            val peer = requireNotNull(uri.rawAuthority)
            require(uri.scheme == "bunker" && peer.matches(Regex("[a-f0-9]{64}")) &&
                uri.rawPath.isNullOrEmpty() && uri.rawFragment == null)
            val query = requireNotNull(uri.rawQuery).split('&').groupBy(
                { it.substringBefore('=') }, { URLDecoder.decode(it.substringAfter('=', ""), "UTF-8") },
            )
            val relays = query["relay"].orEmpty()
            require(relays.isNotEmpty() && relays.all {
                val relay = URI(it)
                relay.scheme == "wss" && relay.host != null && relay.userInfo == null && relay.fragment == null
            })
            val secrets = query["secret"].orEmpty()
            require(secrets.size <= 1)
            return BunkerLink(peer, relays.first(), secrets.firstOrNull().orEmpty())
        }
    }
}

internal data class RemoteProfileProof(val npub: String, val signed: JSONObject)

internal suspend fun bunkerProfileProof(
    input: String, sockets: WebSocket.Factory, challenge: suspend (String) -> JSONObject,
): RemoteProfileProof = withTimeout(120_000L) {
    val link = BunkerLink.parse(input)
    val secret = NostrKeyCodec.generate()
    val wire = try { AndroidNostrConnectWire(link.peer, secret) } finally { secret.fill(0) }
    val frames = Channel<String>(32)
    val subscription = UUID.randomUUID().toString()
    val socket = sockets.newWebSocket(Request.Builder().url(link.relay).build(), object : WebSocketListener() {
        override fun onMessage(webSocket: WebSocket, text: String) {
            if (text.length <= 32_768) frames.trySend(text)
        }
        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) { frames.close(t) }
        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) { frames.close() }
    })
    fun now() = System.currentTimeMillis() / 1000
    suspend fun call(method: String, params: List<String>): String {
        val id = UUID.randomUUID().toString()
        check(socket.send(JSONArray().put("EVENT").put(wire.request(id, method, params, now())).toString()))
        for (text in frames) {
            val frame = runCatching { JSONArray(text) }.getOrNull() ?: continue
            if (frame.opt(0) != "EVENT" || frame.opt(1) != subscription) continue
            val message = wire.decodeMessage(frame.optJSONObject(2) ?: continue, now()) ?: continue
            if (message.opt("id") != id) continue
            require(message.optString("error").isEmpty())
            return message.getString("result")
        }
        error("Signer disconnected")
    }
    try {
        val filter = JSONObject().put("kinds", JSONArray(listOf(24133))).put("authors", JSONArray(listOf(link.peer)))
            .put("#p", JSONArray(listOf(wire.transportPublicKey))).put("since", now() - 60)
        check(socket.send(JSONArray().put("REQ").put(subscription).put(filter).toString()))
        check(call("connect", listOf(link.peer, link.secret)) == "ack")
        val key = call("get_public_key", emptyList())
        val npub = NostrKeyCodec.npubFromHex(key)
        val event = challenge(npub)
        val signed = JSONObject(call("sign_event", listOf(event.toString())))
        require(NostrEventSigner.verifies(signed, key) && NostrEventSigner.matchesTemplate(signed, event))
        RemoteProfileProof(npub, signed)
    } finally {
        socket.cancel()
        frames.cancel()
        wire.close()
    }
}
