package org.trustroots.android.ui

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.Density
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.net.ServerSocket
import kotlin.concurrent.thread
import org.junit.After
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.MobileMember
import org.trustroots.android.ui.contacts.ContactsScreen

@RunWith(AndroidJUnit4::class)
class ContactsScreenTest {
    @get:Rule val compose = createComposeRule()
    private val server = ServerSocket(0)

    @After fun closeServer() = server.close()

    @Test fun showsEmptyContactsMessage() {
        thread(isDaemon = true) {
            repeat(4) {
                val connection = runCatching { server.accept() }.getOrNull() ?: return@thread
                connection.use { socket ->
                    val input = socket.getInputStream().bufferedReader()
                    val request = input.readLine()
                    while (!input.readLine().isNullOrEmpty()) Unit
                    val payload = when {
                        request.contains("/api/contacts/") -> "[]"
                        else -> """{"_id":"member-one","username":"river-otter","displayName":"River Otter"}"""
                    }
                    val body = payload.toByteArray()
                    socket.getOutputStream().write(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray() + body,
                    )
                    socket.getOutputStream().flush()
                }
            }
        }
        val api = MobileApiClient("http://127.0.0.1:${server.localPort}")
        val session = MemberSession("connect.sid=test", MobileMember("river-otter", "River Otter"))
        compose.setContent {
            CompositionLocalProvider(LocalDensity provides Density(LocalDensity.current.density, fontScale = 1.6f)) {
                ContactsScreen(api = api, session = session, onSessionInvalidated = {}, onBack = {}, onOpenProfile = {})
            }
        }
        compose.waitUntil(timeoutMillis = 5_000) {
            compose.onAllNodesWithText("People you connect with on Trustroots will appear here.")
                .fetchSemanticsNodes()
                .isNotEmpty()
        }
        val heading = compose.onNodeWithText("No contacts yet").assertIsDisplayed().fetchSemanticsNode()
        val message = compose.onNodeWithText("People you connect with on Trustroots will appear here.")
            .assertIsDisplayed().fetchSemanticsNode()
        assertTrue("Heading must be above the explanation", heading.boundsInRoot.bottom <= message.boundsInRoot.top)
        compose.onNodeWithText("Contacts").assertIsDisplayed()
    }
}
