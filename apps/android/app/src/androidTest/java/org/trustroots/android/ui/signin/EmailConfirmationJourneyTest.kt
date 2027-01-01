package org.trustroots.android.ui.signin

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.lifecycle.ViewModelProvider
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.trustroots.android.R
import org.trustroots.android.api.EmailAction
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.SecureMobileSessionStore
import org.trustroots.android.ui.BrowserSignInJourneyActivity
import org.trustroots.android.ui.LocalTransportFixture
import org.trustroots.android.ui.SignInJourneyActivity
import org.trustroots.android.ui.captureUsabilityScreenshot

@RunWith(AndroidJUnit4::class)
class EmailConfirmationJourneyTest {
    @get:Rule val compose = createEmptyComposeRule()
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val prefs = context.getSharedPreferences("mobile-session", Context.MODE_PRIVATE)
    private val store = SecureMobileSessionStore(context)
    private lateinit var originalPreferences: Map<String, *>
    private val token = "ab".repeat(28)
    private val endpoint = "/api/auth/confirm-email/$token"
    private val link = "https://www.trustroots.org/confirm-email/$token"

    @Before fun clearAccount() {
        originalPreferences = prefs.all
        store.clear()
    }

    @After fun restoreAccount() {
        val editor = prefs.edit().clear()
        originalPreferences.forEach { (key, value) -> if (value is String) editor.putString(key, value) }
        assertTrue(editor.commit())
    }

    @Test fun coldStartReviewsBeforePostingAndNeverAdoptsTheReturnedBrowserSession() {
        val release = CountDownLatch(1)
        LocalTransportFixture { req ->
            when (req.path) {
                "$endpoint/details" -> {
                    release.await(10, TimeUnit.SECONDS)
                    LocalTransportFixture.Response("""{"signup":true,"newEmail":"owl@example.test"}""")
                }
                endpoint -> LocalTransportFixture.Response(
                    """{"user":{"username":"fictional-owl"},"profileMadePublic":true}""",
                    headers = mapOf("Set-Cookie" to "connect.sid=browser-session; Path=/"),
                )
                else -> LocalTransportFixture.Response("{}", status = 404)
            }
        }.use { fixture ->
            val signup = "$link?signup=true&utm_source=transactional-email&utm_medium=email&utm_campaign=confirm-email"
            // ActivityScenario matches every lifecycle event against the original URI.
            // A cold launch deliberately clears that URI in onCreate after consuming the link.
            val instrumentation = InstrumentationRegistry.getInstrumentation()
            val activity = instrumentation.startActivitySync(
                activityIntent(fixture, signup).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            ) as BrowserSignInJourneyActivity
            try {
                waitForText(context.getString(R.string.signup_working))
                val api = MobileApiClient(fixture.baseURL)
                compose.runOnIdle {
                    assertNull(activity.intent.data)
                    val model = ViewModelProvider(activity)[EmailConfirmationViewModel::class.java]
                    assertFalse(model.capture(Intent(Intent.ACTION_VIEW), api))
                    assertTrue(model.capture(activityIntent(fixture, link), api))
                    model.send(api, EmailAction.CONFIRM)
                }
                release.countDown()
                val message = context.getString(R.string.confirm_signup_address, "owl@example.test")
                waitForText(message)
                captureUsabilityScreenshot(compose, "android_review_signup_email")
                compose.runOnIdle {
                    ViewModelProvider(activity)[EmailConfirmationViewModel::class.java].send(api, EmailAction.CANCEL_CHANGE)
                }
                assertEquals(listOf("GET"), fixture.requests.filter { it.path.startsWith(endpoint) }.map { it.method })
                click(R.string.confirm_address)
                waitForText(context.getString(R.string.address_confirmed))
                compose.runOnIdle {
                    // A second tap after completion must not submit the token again.
                    ViewModelProvider(activity)[EmailConfirmationViewModel::class.java].send(api, EmailAction.CONFIRM)
                }
                click(R.string.screen_close)
                compose.runOnIdle {
                    ViewModelProvider(activity)[EmailConfirmationViewModel::class.java].send(api, EmailAction.CONFIRM)
                }
                assertNull(store.load())
                val requests = fixture.requests.filter { it.path.startsWith(endpoint) }
                assertEquals(listOf("GET $endpoint/details", "POST $endpoint"), requests.map { "${it.method} ${it.path}" })
                assertTrue(requests.all { it.cookie == null && it.authorization == null })
            } finally {
                release.countDown()
                instrumentation.runOnMainSync { activity.finish() }
                instrumentation.waitForIdleSync()
            }
        }
    }

    @Test fun warmStartRetriesReviewAndLetsTheMemberCancelAnAddressChange() {
        val attempts = AtomicInteger()
        LocalTransportFixture { req ->
            when (req.path) {
                "$endpoint/details" -> if (attempts.getAndIncrement() == 0) {
                    LocalTransportFixture.Response("{}", status = 503)
                } else {
                    LocalTransportFixture.Response("""{"signup":false,"currentEmail":"owl@example.test","newEmail":"fox@example.test"}""")
                }
                "$endpoint/cancel" -> LocalTransportFixture.Response("""{"currentEmail":"owl@example.test"}""")
                "${endpoint}bb/details" -> LocalTransportFixture.Response("{}")
                "${endpoint}cc/details" -> LocalTransportFixture.Response("{}", status = 409)
                "${endpoint}dd/details" -> LocalTransportFixture.Response("{}", status = 400)
                "${endpoint}ee/details" -> LocalTransportFixture.Response("""{"signup":true,"newEmail":"fox@example.test"}""")
                "${endpoint}ee" -> LocalTransportFixture.Response("""{"mfaRequired":true}""")
                else -> LocalTransportFixture.Response("{}", status = 404)
            }
        }.use { fixture ->
            ActivityScenario.launch<BrowserSignInJourneyActivity>(activityIntent(fixture)).use { scenario ->
                fun follow(url: String) {
                    scenario.onActivity { activity ->
                        activity.startActivity(activityIntent(fixture, url).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP))
                    }
                }
                follow("$link/invalid")
                waitForText(context.getString(R.string.address_link_invalid))
                assertFalse(fixture.requests.any { it.path.startsWith(endpoint) })
                click(R.string.screen_close)
                follow(link)
                waitForText(context.getString(R.string.address_link_unavailable))
                click(R.string.retry)
                val message = context.getString(R.string.confirm_change_address, "owl@example.test", "fox@example.test")
                waitForText(message)
                scenario.recreate()
                waitForText(message)
                assertEquals(2, attempts.get())
                compose.onNodeWithText(context.getString(R.string.cancel_address_change)).performScrollTo().performClick()
                waitForText(context.getString(R.string.address_change_cancelled, "owl@example.test"))
                assertEquals(1, fixture.requests.count { it.path == "$endpoint/cancel" && it.method == "POST" })
                assertFalse(fixture.requests.any { it.path == endpoint })
                follow("${link}bb")
                waitForText(context.getString(R.string.address_link_unavailable))
                compose.onNodeWithText(context.getString(R.string.confirm_address)).assertDoesNotExist()
                follow("${link}cc")
                waitForText(context.getString(R.string.address_link_invalid))
                click(R.string.screen_close)
                follow("${link}dd")
                waitForText(context.getString(R.string.address_link_invalid))
                follow("${link}ee")
                waitForText(context.getString(R.string.confirm_signup_address, "fox@example.test"))
                click(R.string.confirm_address)
                waitForText(context.getString(R.string.address_confirmed_mfa))
                assertNull(store.load())
            }
        }
    }

    private fun activityIntent(fixture: LocalTransportFixture, url: String? = null) =
        Intent(context, BrowserSignInJourneyActivity::class.java).apply {
            putExtra(SignInJourneyActivity.API_BASE_URL_EXTRA, fixture.baseURL)
            if (url != null) {
                action = Intent.ACTION_VIEW
                data = Uri.parse(url)
            }
        }

    private fun waitForText(text: String) {
        compose.waitUntil(10_000) {
            // A warm intent can briefly detach every Compose root before the next screen appears.
            compose.onAllNodesWithText(text).fetchSemanticsNodes(atLeastOneRootRequired = false).isNotEmpty()
        }
    }

    private fun click(label: Int) {
        compose.onNodeWithText(context.getString(label)).performClick()
    }
}
