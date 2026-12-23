package org.trustroots.android.ui

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.mutableStateOf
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
import java.util.concurrent.atomic.AtomicInteger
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
import org.trustroots.android.ui.account.BlockedMembersEntry
import org.trustroots.android.ui.inbox.MessageInboxScreen
import org.trustroots.android.ui.menu.MenuNavigationDisplay
import org.trustroots.android.ui.theme.TrustrootsTheme

@RunWith(AndroidJUnit4::class)
class BlockedConversationJourneyTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val session = MemberSession("connect.sid=fictional-session", MobileMember("river-fox", "River Fox"))
    private val sender = """{"_id":"fox","username":"river-fox","displayName":"River Fox"}"""
    private val recipient = """{"_id":"bird","username":"tiny-bird","displayName":"Tiny Bird"}"""
    @Volatile private var historyRecipient = recipient
    private val greeting get() = """{"_id":"note","content":"Welcome, traveller!","userFrom":$sender,"userTo":$historyRecipient}"""
    private val notice = "This conversation is read-only. You can still view past messages and report a concern."
    private val thread = "/api/messages/bird?limit=100&includeHostingReplyStatus=true"
    @Volatile private var blocked = true
    @Volatile private var listResponse: LocalTransportFixture.Response? = null
    @Volatile private var failOlder = false
    @Volatile private var reportStatus = 200
    private var listAttempts = 0

    private val fixture = LocalTransportFixture { request ->
        when (request.path) {
            "/api/users/river-fox" -> LocalTransportFixture.Response(sender)
            "/api/users/mini/bird" -> if (blocked) LocalTransportFixture.Response("{}", 404)
                else LocalTransportFixture.Response(recipient)
            "/api/blocked-users" -> listResponse ?: if (++listAttempts == 1) LocalTransportFixture.Response("{}", 503)
                else LocalTransportFixture.Response(
                    """[{"_id":"bird","username":"tiny-bird","displayName":"Tiny Bird","hasConversation":true},
                        {"_id":"wren","username":"wild-wren","displayName":"Wild Wren","hasConversation":false},
                        {"username":"missing-id","displayName":"Missing ID","hasConversation":true}]""",
                )
            "/api/messages?page=1&limit=50" -> LocalTransportFixture.Response(
                """[{"_id":"pair","message":{"excerpt":"Welcome"},"userFrom":$sender,"userTo":$recipient,"readOnly":true}]""",
            )
            thread -> LocalTransportFixture.Response(
                """{"messages":[$greeting],"hasUnansweredHostingMessage":false,"readOnly":$blocked}""",
                headers = mapOf("Link" to "</api/messages/bird?page=2>; rel=\"next\""),
            )
            "$thread&page=2" -> if (failOlder) LocalTransportFixture.Response("{}", 503)
                else LocalTransportFixture.Response(
                    """{"messages":[{"_id":"older","content":"Older note","userFrom":$recipient,"userTo":$sender}],"hasUnansweredHostingMessage":false,"readOnly":true}""",
                )
            "/api/messages" -> LocalTransportFixture.Response("""{"error":"conversation-read-only"}""", 409)
            "/api/support" -> LocalTransportFixture.Response("{}", reportStatus)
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

    private fun openBlockedMembers() {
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
    }

    @Test fun accountShowsOnlyAvailableHistoryAndNeverRequiresUnblocking() {
        openBlockedMembers()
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

    @Test fun staleAccountEntryRechecksWhetherTheConversationIsStillReadOnly() {
        listResponse = LocalTransportFixture.Response(
            """[{"_id":"bird","username":"tiny-bird","displayName":"Tiny Bird","hasConversation":true}]""",
        )
        openBlockedMembers()
        waitFor("View past messages")
        blocked = false
        compose.onNodeWithText("View past messages").performScrollTo().performClick()
        waitFor("Welcome, traveller!")
        compose.onNodeWithTag("messageComposer").assertIsEnabled()
        compose.onNodeWithText(notice).assertDoesNotExist()
        compose.onNodeWithText("View profile").assertDoesNotExist()
        val paths = fixture.requests.map { it.path }
        assertTrue(paths.indexOf(thread) in 0 until paths.indexOf("/api/users/mini/bird"))
        assertTrue(fixture.requests.all { it.method == "GET" })
    }

    @Test fun visibleHistoryUsesTheCurrentNavigationCallbackWithoutReloadingTheList() {
        val visits = mutableListOf<String>()
        val open = mutableStateOf<(String) -> Unit>({ error("Outdated navigation") })
        listResponse = LocalTransportFixture.Response(
            """[{"_id":"bird","username":"tiny-bird","displayName":"Tiny Bird","hasConversation":true}]""",
        )
        compose.setContent {
            TrustrootsTheme {
                Column {
                    BlockedMembersEntry(api, session, { error("Unexpected sign-out") }, open.value)
                }
            }
        }
        compose.onNodeWithText("Blocked members").performClick()
        waitFor("View past messages")
        compose.runOnIdle { open.value = { visits.add(it) } }
        compose.onNodeWithText("View past messages").performClick()
        compose.runOnIdle { assertEquals(listOf("bird"), visits) }
        assertEquals(1, fixture.requests.size)
    }

    @Test fun collapsingAnEmptyListClearsStateAndReopeningChecksTheSession() {
        val invalidations = AtomicInteger()
        listResponse = LocalTransportFixture.Response("[]")
        compose.setContent {
            TrustrootsTheme {
                Column {
                    BlockedMembersEntry(api, session, { invalidations.incrementAndGet() }, { error("No history") })
                }
            }
        }
        compose.onNodeWithText("Blocked members").performClick()
        waitFor("You haven’t blocked anyone.")
        compose.onNodeWithText("View past messages").assertDoesNotExist()
        compose.onNodeWithText("Blocked members").performClick()
        compose.onNodeWithText("You haven’t blocked anyone.").assertDoesNotExist()
        listResponse = LocalTransportFixture.Response("{}", 401)
        compose.onNodeWithText("Blocked members").performClick()
        compose.waitUntil(15_000) { invalidations.get() == 1 }
        compose.onNodeWithText("Could not load blocked members.").assertDoesNotExist()
        assertEquals(2, fixture.requests.size)
    }

    @Test fun reportAndOlderPageCanRetryWithoutLosingHistoryOrTheDraft() {
        failOlder = true
        reportStatus = 503
        compose.setContent {
            ConversationRouteTestHarness(api, session, "bird", onSessionInvalidated = { error("Unexpected sign-out") })
        }
        checkHistory()
        compose.onNodeWithText("Load older messages").performClick()
        waitFor("Retry")
        failOlder = false
        compose.onNodeWithText("Retry").performClick()
        waitFor("Older note")
        compose.onNodeWithText("Report").performClick()
        compose.onNodeWithTag("profileReportDetails").performTextReplacement("A fictional concern")
        compose.onNodeWithTag("submitProfileReport").performClick()
        waitFor("Could not send your report. Please try again.")
        reportStatus = 200
        compose.onNodeWithTag("submitProfileReport").assertIsEnabled().performClick()
        waitFor("Report sent")
        compose.onNodeWithText("Done").performClick()
        checkHistory()
        val requests = fixture.requests.filter { it.method == "POST" }
        assertEquals(2, requests.size)
        assertTrue(requests.all { it.path == "/api/support" && JSONObject(it.body).getString("message") == "A fictional concern" })
    }

    @Test fun expiredReportInvalidatesTheSessionOnceWithoutSendingANewMessage() {
        val invalidations = AtomicInteger()
        reportStatus = 401
        compose.setContent {
            ConversationRouteTestHarness(api, session, "bird", onSessionInvalidated = { invalidations.incrementAndGet() })
        }
        checkHistory()
        compose.onNodeWithText("Report").performClick()
        compose.onNodeWithTag("profileReportDetails").performTextReplacement("A fictional concern")
        compose.onNodeWithTag("submitProfileReport").performClick()
        compose.waitUntil(15_000) { invalidations.get() == 1 }
        compose.onNodeWithText("Report sent").assertDoesNotExist()
        assertEquals("/api/support", fixture.requests.single { it.method == "POST" }.path)
    }

    @Test fun missingUsernameKeepsPastMessagesButOffersNoUnverifiedReport() {
        checkUnreportableHistory("""{"_id":"bird","displayName":"Tiny Bird"}""")
    }

    @Test fun anInconsistentRecipientCannotBeUsedForASelfReport() {
        checkUnreportableHistory("""{"_id":"bird","username":"river-fox","displayName":"Tiny Bird"}""")
    }

    private fun checkUnreportableHistory(peer: String) {
        historyRecipient = peer
        compose.setContent {
            ConversationRouteTestHarness(api, session, "bird", onSessionInvalidated = { error("Unexpected sign-out") })
        }
        waitFor(notice)
        compose.onNodeWithText("Welcome, traveller!").assertIsDisplayed()
        compose.onNodeWithText("Report").assertDoesNotExist()
        compose.onNodeWithTag("messageComposer").assertDoesNotExist()
        assertTrue(fixture.requests.none { it.method == "POST" })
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
