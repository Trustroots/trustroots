package org.trustroots.android.ui.account

import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasSetTextAction
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.compose.ui.test.waitUntilAtLeastOneExists
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import okhttp3.Request
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.MobileMember
import org.trustroots.android.nostr.AndroidNostrConnectWire
import org.trustroots.android.nostr.AndroidNostrKeys
import org.trustroots.android.nostr.NostrEventSigner
import org.trustroots.android.nostr.NostrKeyCodec
import org.trustroots.android.nostr.nostrAccountScope
import org.trustroots.android.ui.LocalTransportFixture

@OptIn(ExperimentalTestApi::class)
@RunWith(AndroidJUnit4::class)
class NostrKeyRemoteLinkJourneyTest {
    @get:Rule val compose = createComposeRule()

    @Test fun validatesSignerInputConfirmsRemoteProofAndReportsRejectedProfileWrite() {
        val username = "test-remote-key-member"
        val transportKey = ByteArray(32).apply { this[31] = 1 }
        val signerKey = ByteArray(32).apply { this[31] = 2 }
        val peer = NostrEventSigner.publicKey(transportKey)
        val signerPublicKey = NostrEventSigner.publicKey(signerKey)
        val relayURL = "wss://relay.example.test"
        val uri = "bunker://$peer?relay=$relayURL&secret=fixture-secret"
        val writes = AtomicInteger()
        val challenges = AtomicInteger()
        val backend = AtomicReference<String>()
        val profile = JSONObject().put("username", username).put("nostrNpub", JSONObject.NULL)

        LocalTransportFixture { request ->
            when (request.method to request.path) {
                "GET" to "/api/mobile/v0/profiles/$username" ->
                    LocalTransportFixture.Response(JSONObject().put("profile", profile).toString())
                "POST" to "/api/mobile/v0/profile/nostr/challenge" -> {
                    challenges.incrementAndGet()
                    val challenge = JSONObject().put("kind", 27235)
                        .put("created_at", System.currentTimeMillis() / 1000)
                        .put("content", "")
                        .put("tags", JSONArray()
                            .put(JSONArray().put("u").put("${backend.get()}/api/users"))
                            .put(JSONArray().put("method").put("PUT"))
                            .put(JSONArray().put("challenge").put("a".repeat(64))))
                    LocalTransportFixture.Response(JSONObject().put("event", challenge).toString())
                }
                "PUT" to "/api/mobile/v0/profile" -> {
                    val write = writes.incrementAndGet()
                    val body = JSONObject(request.body)
                    assertEquals(signerPublicKey, body.getJSONObject("nostrProof").getString("pubkey"))
                    if (write == 1) {
                        profile.put("nostrNpub", body.getString("nostrNpub"))
                        LocalTransportFixture.Response(profile.toString())
                    } else {
                        LocalTransportFixture.Response("{}", status = 503)
                    }
                }
                else -> LocalTransportFixture.Response("{}", status = 404)
            }
        }.use { fixture ->
            backend.set(fixture.baseURL)
            val context = InstrumentationRegistry.getInstrumentation().targetContext
            val keys = AndroidNostrKeys(context, nostrAccountScope(fixture.baseURL, username))
            try {
                val api = MobileApiClient(fixture.baseURL)
                val session = MemberSession("", MobileMember(username, "Test Member"), accessToken = "fixture")
                compose.setContent {
                    NostrKeyEntry(api, session, enabled = true, sockets = SignerRelay(transportKey, signerKey))
                }
                compose.onNodeWithText("Nostr key").performClick()
                awaitText("No linked public key.")
                val field = compose.onNode(hasSetTextAction() and hasText("Signer connection (bunker://)"))
                val link = compose.onNodeWithText("Link profile with an external signer")
                field.performScrollTo().performTextReplacement("x".repeat(4097))
                link.assertIsNotEnabled()
                field.performTextReplacement("not-a-bunker-uri")
                link.performScrollTo().performClick()
                awaitText("The profile key could not be updated. Please try again.")
                assertEquals(0, challenges.get())
                assertEquals(0, writes.get())

                field.performScrollTo().performTextReplacement(uri)
                link.performScrollTo().performClick()
                awaitText(NostrKeyCodec.npubFromHex(signerPublicKey))
                compose.onNodeWithText("Cancel").performClick()
                field.performScrollTo().performTextReplacement(uri)
                compose.onNodeWithText("Link profile with an external signer").performScrollTo().performClick()
                compose.onNodeWithText("Link this key to profile").performClick()
                awaitText(NostrKeyCodec.npubFromHex(signerPublicKey))

                field.performScrollTo().performTextReplacement(uri)
                val relink = compose.onNodeWithText("Link profile with an external signer")
                relink.performScrollTo()
                relink.assertIsEnabled()
                relink.performClick()
                awaitText("Replace profile key")
                compose.onNode(hasText("Replace profile key") and hasClickAction()).performClick()
                awaitText("The profile key could not be updated. Please try again.")
                assertEquals(3, challenges.get())
                assertEquals(2, writes.get())
            } finally {
                keys.remove()
            }
        }
    }

    private fun awaitText(text: String) {
        compose.waitUntilAtLeastOneExists(hasText(text), timeoutMillis = 10_000)
    }

    private class SignerRelay(private val transport: ByteArray, private val member: ByteArray) : WebSocket.Factory {
        override fun newWebSocket(request: Request, listener: WebSocketListener): WebSocket = object : WebSocket {
            private lateinit var subscription: String
            override fun request() = request
            override fun queueSize() = 0L
            override fun cancel() = Unit
            override fun close(code: Int, reason: String?) = true
            override fun send(bytes: okio.ByteString) = false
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
                        "connect" -> "ack"
                        "get_public_key" -> NostrEventSigner.publicKey(member)
                        "sign_event" -> NostrEventSigner.sign(JSONObject(rpc.getJSONArray("params").getString(0)), member).toString()
                        else -> error("Unexpected signer request")
                    }
                    val response = wire.response(rpc.getString("id"), result, now)
                    listener.onMessage(this, JSONArray().put("EVENT").put(subscription).put(response).toString())
                }
                return true
            }
        }
    }
}
