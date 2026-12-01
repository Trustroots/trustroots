package org.trustroots.android.nostr

import kotlinx.coroutines.runBlocking
import okhttp3.Request
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

class BunkerProfileProofTest {
    private val transport = ByteArray(32).apply { this[31] = 1 }
    private val member = ByteArray(32).apply { this[31] = 2 }
    private val uri = "bunker://${NostrEventSigner.publicKey(transport)}?relay=wss://relay.example.test&secret=a%2Bb"

    @Test fun requiresSecureRelayAndUnambiguousCredentials() {
        assertEquals("a+b", BunkerLink.parse(uri).secret)
        for (invalid in listOf(uri.replace("wss:", "ws:"), uri + "&secret=duplicate", uri + "#fragment")) {
            assertThrows(IllegalArgumentException::class.java) { BunkerLink.parse(invalid) }
        }
    }

    @Test fun obtainsAnEncryptedProofForTheMemberKeyAndClosesTheRelay() = runBlocking {
        val relay = SignerRelay()
        val proof = bunkerProfileProof(uri, relay) { npub ->
            assertEquals(NostrKeyCodec.npub(member), npub)
            JSONObject().put("kind", 27235).put("content", "").put("created_at", System.currentTimeMillis() / 1000)
                .put("tags", JSONArray(listOf(listOf("u", "https://example.test/api/users"),
                    listOf("method", "PUT"), listOf("challenge", "a".repeat(64)))))
        }
        assertEquals(NostrKeyCodec.npub(member), proof.npub)
        assertTrue(NostrEventSigner.verifies(proof.signed, NostrEventSigner.publicKey(member)))
        assertTrue(relay.cancelled)
    }

    @Test fun rejectsAValidSignatureForADifferentChallengeAndClosesTheRelay() {
        val relay = SignerRelay(changeChallenge = true)
        assertThrows(IllegalArgumentException::class.java) {
            runBlocking {
                bunkerProfileProof(uri, relay) {
                    JSONObject().put("kind", 27235).put("content", "").put("created_at", System.currentTimeMillis() / 1000)
                        .put("tags", JSONArray())
                }
            }
        }
        assertTrue(relay.cancelled)
    }

    private inner class SignerRelay(private val changeChallenge: Boolean = false) : WebSocket.Factory {
        var cancelled = false
        override fun newWebSocket(request: Request, listener: WebSocketListener): WebSocket = object : WebSocket {
            lateinit var subscription: String
            override fun request() = request
            override fun queueSize() = 0L
            override fun cancel() { cancelled = true }
            override fun close(code: Int, reason: String?) = true
            override fun send(bytes: ByteString) = false
            override fun send(text: String): Boolean {
                val frame = JSONArray(text)
                if (frame.getString(0) == "REQ") {
                    subscription = frame.getString(1)
                    return true
                }
                val event = frame.getJSONObject(1)
                val now = System.currentTimeMillis() / 1000
                AndroidNostrConnectWire(event.getString("pubkey"), transport).use { wire ->
                    val rpc = requireNotNull(wire.decodeMessage(event, now))
                    val result = when (rpc.getString("method")) {
                        "connect" -> {
                            assertEquals("a+b", rpc.getJSONArray("params").getString(1))
                            "ack"
                        }
                        "get_public_key" -> NostrEventSigner.publicKey(member)
                        "sign_event" -> {
                            val template = JSONObject(rpc.getJSONArray("params").getString(0))
                            if (changeChallenge) template.put("content", "changed")
                            NostrEventSigner.sign(template, member).toString()
                        }
                        else -> error("Unexpected RPC")
                    }
                    val reply = wire.response(rpc.getString("id"), result, now)
                    listener.onMessage(this, JSONArray().put("EVENT").put(subscription).put(reply).toString())
                }
                return true
            }
        }
    }
}
