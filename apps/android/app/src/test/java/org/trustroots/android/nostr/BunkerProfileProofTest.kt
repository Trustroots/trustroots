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
        assertEquals("", BunkerLink.parse("bunker://${NostrEventSigner.publicKey(transport)}?relay=wss://relay.example.test").secret)
        for (invalid in listOf(
            "bunker://${"a".repeat(64)}?relay=wss://relay.example.test" + "x".repeat(4097),
            "https://${NostrEventSigner.publicKey(transport)}?relay=wss://relay.example.test",
            "bunker://invalid?relay=wss://relay.example.test",
            "bunker://?relay=wss://relay.example.test",
            "bunker://${NostrEventSigner.publicKey(transport)}/path?relay=wss://relay.example.test",
            "bunker://${NostrEventSigner.publicKey(transport)}?relay=wss://relay.example.test#fragment",
            "bunker://${NostrEventSigner.publicKey(transport)}?relay=wss%3A%2F%2Frelay.example.test%23fragment",
            "bunker://${NostrEventSigner.publicKey(transport)}",
            "bunker://${NostrEventSigner.publicKey(transport)}?secret=only-secret",
            "bunker://${NostrEventSigner.publicKey(transport)}?relay=ws://relay.example.test",
            "bunker://${NostrEventSigner.publicKey(transport)}?relay=wss:///path",
            "bunker://${NostrEventSigner.publicKey(transport)}?relay=wss://user@relay.example.test",
            "bunker://${NostrEventSigner.publicKey(transport)}?relay=wss://relay.example.test#fragment",
            "bunker://${NostrEventSigner.publicKey(transport)}?relay=wss://relay.example.test&relay=ws://bad.example.test",
            uri.replace("wss:", "ws:"), uri + "&secret=duplicate", uri + "#fragment",
        )) {
            assertThrows(IllegalArgumentException::class.java) { BunkerLink.parse(invalid) }
        }
    }

    @Test fun rejectsDisconnectedAndFailedRelaysAndRefusedSends() {
        for (scenario in listOf(Scenario.CLOSED, Scenario.FAILED, Scenario.REFUSE_SUBSCRIPTION, Scenario.REFUSE_REQUEST)) {
            val relay = SignerRelay(scenario)
            assertThrows(Exception::class.java) {
                runBlocking { bunkerProfileProof(uri, relay) { challenge() } }
            }
            assertTrue(relay.cancelled)
        }
    }

    @Test fun rejectsUnexpectedHandshakeAndSignerResponses() {
        for (scenario in listOf(
            Scenario.BAD_ACK, Scenario.RPC_ERROR, Scenario.MISSING_RESULT, Scenario.BAD_PUBLIC_KEY,
            Scenario.INVALID_SIGNATURE, Scenario.CHANGED_CHALLENGE,
        )) {
            val relay = SignerRelay(scenario)
            assertThrows(Exception::class.java) {
                runBlocking { bunkerProfileProof(uri, relay) { challenge() } }
            }
            assertTrue(relay.cancelled)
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

    private fun challenge() = JSONObject().put("kind", 27235).put("content", "")
        .put("created_at", System.currentTimeMillis() / 1000)
        .put("tags", JSONArray(listOf(listOf("u", "https://example.test/api/users"),
            listOf("method", "PUT"), listOf("challenge", "a".repeat(64)))))

    private enum class Scenario { SUCCESS, CLOSED, FAILED, REFUSE_SUBSCRIPTION, REFUSE_REQUEST,
        BAD_ACK, RPC_ERROR, MISSING_RESULT, BAD_PUBLIC_KEY, INVALID_SIGNATURE, CHANGED_CHALLENGE }

    private inner class SignerRelay(private val scenario: Scenario = Scenario.SUCCESS) : WebSocket.Factory {
        var cancelled = false
        override fun newWebSocket(request: Request, listener: WebSocketListener): WebSocket = object : WebSocket {
            lateinit var subscription: String
            init {
                if (scenario == Scenario.CLOSED) listener.onClosed(this, 1000, "closed")
                if (scenario == Scenario.FAILED) listener.onFailure(this, IllegalStateException("failed"), null)
            }
            override fun request() = request
            override fun queueSize() = 0L
            override fun cancel() { cancelled = true }
            override fun close(code: Int, reason: String?) = true
            override fun send(bytes: ByteString) = false
            override fun send(text: String): Boolean {
                val frame = JSONArray(text)
                if (frame.getString(0) == "REQ") {
                    if (scenario == Scenario.REFUSE_SUBSCRIPTION) return false
                    subscription = frame.getString(1)
                    return true
                }
                if (scenario == Scenario.REFUSE_REQUEST) return false
                if (scenario == Scenario.CLOSED || scenario == Scenario.FAILED) return true
                val event = frame.getJSONObject(1)
                val now = System.currentTimeMillis() / 1000
                AndroidNostrConnectWire(event.getString("pubkey"), transport).use { wire ->
                    val rpc = requireNotNull(wire.decodeMessage(event, now))
                    val result = when (rpc.getString("method")) {
                        "connect" -> {
                            assertEquals("a+b", rpc.getJSONArray("params").getString(1))
                            if (scenario == Scenario.BAD_ACK) "no" else "ack"
                        }
                        "get_public_key" -> if (scenario == Scenario.BAD_PUBLIC_KEY) "bad-key" else NostrEventSigner.publicKey(member)
                        "sign_event" -> {
                            val template = JSONObject(rpc.getJSONArray("params").getString(0))
                            if (scenario == Scenario.CHANGED_CHALLENGE) template.put("content", "changed")
                            val signed = NostrEventSigner.sign(template, member)
                            if (scenario == Scenario.INVALID_SIGNATURE) signed.put("sig", "0".repeat(128))
                            signed.toString()
                        }
                        else -> error("Unexpected RPC")
                    }
                    val reply = when {
                        scenario == Scenario.RPC_ERROR -> wire.error(rpc.getString("id"), "refused", now)
                        scenario == Scenario.MISSING_RESULT -> wire.request(rpc.getString("id"), "", emptyList(), now)
                        else -> wire.response(rpc.getString("id"), result, now)
                    }
                    listener.onMessage(this, "x".repeat(32_769))
                    listener.onMessage(this, "not-json")
                    listener.onMessage(this, "[]")
                    listener.onMessage(this, JSONArray().put("NOTICE").put("ignored").toString())
                    listener.onMessage(this, JSONArray().put("EVENT").put("wrong-subscription").put(reply).toString())
                    listener.onMessage(this, JSONArray().put("EVENT").put(subscription).put("not-an-event").toString())
                    listener.onMessage(this, JSONArray().put("EVENT").put(subscription).put(JSONObject()).toString())
                    if (rpc.getString("method") == "connect") {
                        val wrongID = wire.response("wrong-id", result, now)
                        listener.onMessage(this, JSONArray().put("EVENT").put(subscription).put(wrongID).toString())
                    }
                    listener.onMessage(this, JSONArray().put("EVENT").put(subscription).put(reply).toString())
                }
                return true
            }
        }
    }
}
