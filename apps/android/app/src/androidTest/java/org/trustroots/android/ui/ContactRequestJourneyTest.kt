package org.trustroots.android.ui

import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.MobileMember
import org.trustroots.android.ui.LocalTransportFixture.Response
import org.trustroots.android.ui.profile.MemberProfileScreen

@RunWith(AndroidJUnit4::class)
class ContactRequestJourneyTest {
    @get:Rule val compose = createComposeRule()
    private val release = CountDownLatch(1)
    private val writes = AtomicInteger()
    private lateinit var fixture: LocalTransportFixture

    @After fun close() {
        release.countDown()
        fixture.close()
    }

    @Test fun bearerMemberCanCancelRetryAndSendOneContactInvitationWithoutWebView() {
        showProfile {
            when (writes.get()) {
                1 -> Response("""{"message":"Try again later."}""", 503)
                2 -> Response("{}", 500)
                else -> {
                    release.await(10, TimeUnit.SECONDS)
                    Response("""{"message":"An email was sent to your contact."}""")
                }
            }
        }
        openForm()
        compose.onNodeWithText("Cancel").performClick()
        assertEquals(0, writes.get())
        openForm()
        compose.onNodeWithTag("contactRequestMessage").performTextReplacement("Hi <Fox> & friends")
        compose.onNodeWithText("Send request").performClick()
        waitFor("Try again later.")
        compose.onNodeWithText("Send request").performClick()
        waitFor("Couldn’t send the request. Please try again.")
        compose.onNodeWithText("Send request").performClick()
        waitFor("Sending…")
        compose.onNodeWithText("Sending…").assertIsNotEnabled()
        release.countDown()
        waitFor("Request sent. Your contact will get an email asking them to confirm.")
        compose.onNodeWithText("Done").performClick()
        compose.onNodeWithContentDescription("More profile actions").performClick()
        waitFor("Delete contact request")
        assertEquals(3, writes.get())
        val request = fixture.requests.last { it.method == "POST" }
        assertEquals("/api/mobile/v0/contact", request.path)
        assertNull(request.cookie)
        assertEquals("Bearer test-mobile-token", request.authorization)
        assertEquals("member-two", JSONObject(request.body).getString("friendUserId"))
        assertEquals("Hi &lt;Fox&gt; &amp; friends", JSONObject(request.body).getString("message"))
    }

    @Test fun existingContactIsAcknowledgedWithoutTryingAgain() {
        showProfile { Response("""{"confirmed":false}""", 409) }
        openForm()
        compose.onNodeWithText("Send request").performClick()
        waitFor("You’re already connected or a request is pending.")
        compose.onNodeWithText("Send request").assertDoesNotExist()
        assertEquals(1, writes.get())
    }

    private fun openForm() {
        waitFor("Send a message")
        compose.onNodeWithContentDescription("More profile actions").performClick()
        waitFor("Add contact")
        compose.onNodeWithText("Add contact").performClick()
        waitFor("Add Quiet Fox as a contact")
    }

    private fun waitFor(label: String) {
        compose.waitUntil(10_000) { compose.onAllNodesWithText(label).fetchSemanticsNodes().isNotEmpty() }
        compose.onNodeWithText(label).assertIsDisplayed()
    }

    private fun showProfile(post: () -> Response) {
        fixture = LocalTransportFixture { request ->
            when (request.path) {
                "/api/mobile/v0/profiles/quiet-fox" ->
                    Response("""{"profile":{"_id":"member-two","username":"quiet-fox","displayName":"Quiet Fox"}}""")
                "/api/mobile/v0/contact-by/member-two" ->
                    if (writes.get() == 0) Response("{}", 404)
                    else Response("""{"_id":"contact-two","confirmed":false}""")
                "/api/mobile/v0/contact" -> {
                    writes.incrementAndGet()
                    post()
                }
                "/api/mobile/v0/blocked-users", "/api/mobile/v0/offers-by/member-two?types=host",
                "/api/mobile/v0/contacts/member-two", "/api/mobile/v0/experiences?userTo=member-two" -> Response("[]")
                else -> Response("{}", 404)
            }
        }
        val session = MemberSession("", MobileMember("steady-heron", "Steady Heron"), accessToken = "test-mobile-token")
        val api = MobileApiClient(fixture.baseURL)
        compose.setContent {
            MemberProfileScreen(
                api = api,
                session = session,
                username = "quiet-fox",
                onSessionInvalidated = { error("Unexpected session invalidation") },
                onBack = {},
                browserContent = { _, _, _ -> error("Bearer sessions must not enter the browser") },
            )
        }
    }
}
