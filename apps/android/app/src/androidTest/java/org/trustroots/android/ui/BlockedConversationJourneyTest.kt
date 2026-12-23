package org.trustroots.android.ui

import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextReplacement
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.MobileMember
import org.trustroots.android.ui.inbox.MessageInboxScreen
import org.trustroots.android.ui.menu.MenuNavigationDisplay
import org.trustroots.android.ui.theme.TrustrootsTheme

@RunWith(AndroidJUnit4::class)
class BlockedConversationJourneyTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val session = MemberSession("connect.sid=fictional-session", MobileMember("river-fox", "River Fox"))
    private val sender = """{"_id":"fox","username":"river-fox","displayName":"River Fox"}"""
    private val recipient = """{"_id":"bird","username":"tiny-bird","displayName":"Tiny Bird"}"""
    private val greeting = """{"_id":"note","content":"Welcome, traveller!","userFrom":$sender,"userTo":$recipient}"""
    private val notice = "This conversation is read-only. You can still view past messages and report a concern."
    private val thread = "/api/messages/bird?limit=100&includeHostingReplyStatus=true"
    private var blocked = true
    private var listAttempts = 0

    private val fixture = LocalTransportFixture { request ->
        when (request.path) {
            "/api/users/river-fox" -> LocalTransportFixture.Response(sender)
            "/api/users/mini/bird" -> if (blocked) LocalTransportFixture.Response("{}", 404)
                else LocalTransportFixture.Response(recipient)
            "/api/blocked-users" -> if (++listAttempts == 1) LocalTransportFixture.Response("{}", 503)
                else LocalTransportFixture.Response(
                    """[{"_id":"bird","username":"tiny-bird","displayName":"Tiny Bird","hasConversation":true},
                        {"_id":"wren","username":"wild-wren","displayName":"Wild Wren","hasConversation":false}]""",
                )
            "/api/messages?page=1&limit=50" -> LocalTransportFixture.Response(
                """[{"_id":"pair","message":{"excerpt":"Welcome"},"userFrom":$sender,"userTo":$recipient,"readOnly":true}]""",
            )
            thread -> LocalTransportFixture.Response(
                """{"messages":[$greeting],"hasUnansweredHostingMessage":false,"readOnly":$blocked}""",
                headers = mapOf("Link" to "</api/messages/bird?page=2>; rel=\"next\""),
            )
            "$thread&page=2" -> LocalTransportFixture.Response(
                """{"messages":[{"_id":"older","content":"Older note","userFrom":$recipient,"userTo":$sender}],"hasUnansweredHostingMessage":false,"readOnly":true}""",
            )
            "/api/messages" -> LocalTransportFixture.Response("""{"error":"conversation-read-only"}""", 409)
            "/api/support" -> LocalTransportFixture.Response("{}")
            else -> LocalTransportFixture.Response("{}", 404)
        }
    }
    private val api = MobileApiClient(fixture.baseURL)

    @After fun close() = fixture.close()

    private fun waitFor(text: String) {
        compose.waitUntil(15_000) { compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty() }
    }

    private fun checkHistory() {
        waitFor(notice)
        compose.onNodeWithText("Welcome, traveller!").assertIsDisplayed()
        compose.onNodeWithText("Report").assertIsDisplayed()
        compose.onNodeWithText("View profile").assertDoesNotExist()
        compose.onNodeWithTag("messageComposer").assertDoesNotExist()
        compose.onNodeWithTag("hostingModeToggle").assertDoesNotExist()
    }

    @Test fun inboxAllowsReadingAndReportingWithoutAProfile() {
        compose.setContent {
            TrustrootsTheme {
                MessageInboxScreen(api, session, onSessionInvalidated = { error("Unexpected sign-out") },
                    isMessageAlertsEnabled = { _, _ -> true })
            }
        }
        waitFor("Welcome")
        compose.onNodeWithText("Profile").assertDoesNotExist()
        compose.onNodeWithTag("message-thread-pair").performClick()
        checkHistory()
        compose.onNodeWithText("Load older messages").performClick()
        waitFor("Older note")
        compose.onNodeWithText("Report").performClick()
        compose.onNodeWithText("Cancel").performClick()
        assertTrue(fixture.requests.none { it.method == "POST" })
        compose.onNodeWithText("Report").performClick()
        compose.onNodeWithText("Reported member: tiny-bird").assertIsDisplayed()
        compose.onNodeWithTag("profileReportDetails").performTextReplacement("A test concern")
        compose.onNodeWithTag("submitProfileReport").assertIsEnabled().performClick()
        waitFor("Report sent")
        val request = fixture.requests.single { it.method == "POST" }
        assertEquals("/api/support", request.path)
        assertEquals("tiny-bird", JSONObject(request.body).getString("reportMember"))
        assertEquals("A test concern", JSONObject(request.body).getString("message"))
        assertFalse(fixture.requests.any { it.path.contains("avatar") || it.path.contains("/mini/") })
    }

    @Test fun accountShowsOnlyAvailableHistoryAndNeverRequiresUnblocking() {
        compose.setContent {
            TrustrootsTheme {
                MenuNavigationDisplay(
                    initialVisitID = 1L, session = session, api = api,
                    onSessionInvalidated = { error("Unexpected sign-out") },
                    onMemberUpdated = {}, onSignedOut = {}, onCurrentUsageScreen = { _, _ -> },
                    isActiveTabVisit = true, onResetAvailable = {}, openFindPeople = {}, openCircles = {},
                )
            }
        }
        compose.onNodeWithText("Account").performScrollTo().performClick()
        waitFor("Blocked members")
        compose.onNodeWithText("Blocked members").performScrollTo().performClick()
        waitFor("Could not load blocked members.")
        compose.onNodeWithText("Retry").performScrollTo().performClick()
        waitFor("Wild Wren")
        compose.onNodeWithText("Welcome, traveller!").assertDoesNotExist()
        compose.onNodeWithText("View past messages").performScrollTo().performClick()
        checkHistory()
        compose.onNodeWithContentDescription("Back").performClick()
        waitFor("View past messages")
        assertTrue(fixture.requests.all { it.method == "GET" && !it.path.contains("/mini/") })
    }

    @Test fun staleSendDoesNotLogMemberOutOrEnableRetry() {
        blocked = false
        compose.setContent {
            ConversationRouteTestHarness(api, session, "bird", onSessionInvalidated = { error("Unexpected sign-out") })
        }
        waitFor("Welcome, traveller!")
        compose.onNodeWithTag("messageComposer").performTextReplacement("A fictional follow-up")
        compose.onNodeWithContentDescription("Send").performClick()
        checkHistory()
        assertEquals(1, fixture.requests.count { it.method == "POST" })
    }

    @Test fun oldLinkRecoversOnlyWhenConversationIsReadOnly() {
        compose.setContent {
            ConversationRouteTestHarness(api, session, "bird", onSessionInvalidated = { error("Unexpected sign-out") })
        }
        checkHistory()
        assertTrue(fixture.requests.any { it.path == "/api/users/mini/bird" })
    }
}
