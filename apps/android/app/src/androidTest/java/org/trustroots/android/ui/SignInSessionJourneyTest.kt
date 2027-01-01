package org.trustroots.android.ui

import android.content.Context
import android.content.SharedPreferences
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.ComposeTimeoutException
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.core.view.WindowCompat
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import java.net.ServerSocket
import java.net.SocketException
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.atomic.AtomicInteger
import kotlin.concurrent.thread
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.trustroots.android.ServerUrls
import org.trustroots.android.api.SecureMobileSessionStore
import org.trustroots.android.notifications.MessageAlerts
import org.trustroots.android.notifications.MessageDestination
import org.trustroots.android.testing.KeyboardTestSupport
import org.trustroots.android.testing.foregroundActivityTask
import org.trustroots.android.ui.theme.TrustrootsTheme

@RunWith(AndroidJUnit4::class)
class SignInSessionJourneyTest {
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()
    private lateinit var keyboardTestSupport: KeyboardTestSupport
    private val context = ApplicationProvider.getApplicationContext<Context>()
    private val server = ServerSocket(0)
    private val sessionPreferences by lazy {
        context.getSharedPreferences("mobile-session", Context.MODE_PRIVATE)
    }
    private val alertPreferences by lazy {
        context.getSharedPreferences("message-alerts", Context.MODE_PRIVATE)
    }
    private lateinit var previousSessionPreferences: Map<String, *>
    private lateinit var previousAlertPreferences: Map<String, *>
    private var previousDestination: MessageDestination? = null
    private var previousStatus: String? = null
    private var responder: Thread? = null
    private val requests = CopyOnWriteArrayList<CapturedRequest>()
    private val signInAttempts = AtomicInteger()

    @Before fun clearStoredAccountAndAlerts() {
        keyboardTestSupport = KeyboardTestSupport(InstrumentationRegistry.getInstrumentation().uiAutomation, compose.activity)
        compose.runOnUiThread {
            WindowCompat.setDecorFitsSystemWindows(compose.activity.window, false)
            compose.activity.window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        }
        previousSessionPreferences = sessionPreferences.all
        previousAlertPreferences = alertPreferences.all
        previousDestination = MessageAlerts.destination.value
        previousStatus = MessageAlerts.status.value
        sessionPreferences.edit().clear().commit()
        alertPreferences.edit().clear().commit()
        MessageAlerts.clearDestination()
        MessageAlerts.status.value = null
    }

    @After fun restoreSavedStateAndCloseServer() {
        keyboardTestSupport.close()
        server.close()
        responder?.join(1_000)
        restorePreferences(sessionPreferences, previousSessionPreferences)
        restorePreferences(alertPreferences, previousAlertPreferences)
        MessageAlerts.destination.value = previousDestination
        MessageAlerts.status.value = previousStatus
    }

    @Test fun serverSettingsValidateSaveAndResetBeforeSignIn() {
        val previous = ServerUrls.load(context)
        try {
            ServerUrls().save(context)
            compose.setContent { TrustrootsTheme { TrustrootsApp() } }
            compose.waitUntil(10_000) {
                compose.onAllNodesWithText("Username or email").fetchSemanticsNodes().isNotEmpty()
            }
            fun openSettings() = compose.onNodeWithTag("server-settings").performScrollTo().performClick()
            openSettings()
            compose.onNodeWithText("Use custom servers").assertIsOff()
            compose.onNodeWithTag("server-api").assertDoesNotExist()
            compose.onNodeWithTag("server-tiles").assertDoesNotExist()
            compose.onNodeWithText("Changing servers can stop", substring = true).assertIsDisplayed()
            captureUsabilityScreenshot(compose, "android_server_defaults")
            compose.onNodeWithText("Cancel").performClick()
            assertEquals(ServerUrls(), ServerUrls.load(context))
            compose.onNodeWithText("Username or email").performScrollTo().performTextReplacement("fictional-member")
            openSettings()
            compose.onNodeWithText("Use custom servers").performScrollTo().performClick()
            captureUsabilityScreenshot(compose, "android_custom_servers")
            compose.onNodeWithTag("server-api").performTextReplacement("http://insecure.example")
            compose.onNodeWithText("Save servers").assertIsNotEnabled()
            compose.onNodeWithTag("server-api").performTextReplacement("https://host.example/")
            compose.onNodeWithTag("server-tiles").performTextReplacement("https://tiles.example/?token=bad")
            compose.onNodeWithText("Save servers").assertIsNotEnabled()
            compose.onNodeWithTag("server-tiles").performTextReplacement("https://tiles.example/base")
            compose.onNodeWithText("Save servers").performClick()
            compose.waitUntil(10_000) {
                compose.onAllNodesWithText("Server: https://host.example").fetchSemanticsNodes().isNotEmpty()
            }
            compose.onNodeWithText("fictional-member").assertDoesNotExist()
            assertEquals(ServerUrls("https://host.example", "https://tiles.example/base/"), ServerUrls.load(context))
            openSettings()
            compose.onNodeWithTag("server-tiles").performTextReplacement("https://mirror.example")
            compose.onNodeWithText("Save servers").performClick()
            assertEquals("https://mirror.example/", ServerUrls.load(context).tiles)
            openSettings()
            compose.onNodeWithTag("server-api").performTextReplacement("invalid")
            compose.onNodeWithText("Use custom servers").assertIsOn().performScrollTo().performClick()
            compose.onNodeWithTag("server-api").assertDoesNotExist()
            compose.onNodeWithText("Save servers").performClick()
            compose.waitForIdle()
            assertEquals(ServerUrls(), ServerUrls.load(context))
        } finally {
            previous.save(context)
        }
    }

    @Test fun rejectedCredentialsCanBeCorrectedAndCreateAnEncryptedSession() {
        startResponder()
        compose.setContent {
            TrustrootsTheme {
                TrustrootsApp(
                    apiBaseUrl = "http://127.0.0.1:${server.localPort}",
                    reconcileAlerts = { _, _ -> },
                )
            }
        }

        compose.waitUntil(10_000) {
            compose.onAllNodesWithText("Username or email").fetchSemanticsNodes().isNotEmpty()
        }
        foregroundActivityTask(compose, compose.activity, InstrumentationRegistry.getInstrumentation().uiAutomation)
        compose.onNodeWithText("Username or email").performScrollTo().performClick().performTextInput("  steady-heron  ")
        compose.onNodeWithText("Password").performScrollTo().performClick().performTextInput("wrong-fictional-password")
        keyboardTestSupport.awaitShown(compose)
        compose.onNodeWithText("Sign in").performScrollTo()
        assertAboveIme("Sign in")
        pressImeBack()
        compose.onNodeWithText("steady-heron", substring = true).performScrollTo().assertIsDisplayed()
        foregroundActivityTask(compose, compose.activity, InstrumentationRegistry.getInstrumentation().uiAutomation)
        compose.onNodeWithText("Password").performScrollTo().performClick()
        keyboardTestSupport.awaitShown(compose)
        compose.onNodeWithText("Build:", substring = true).performScrollTo()
        assertAboveIme("Build:", substring = true)
        compose.onNodeWithText("Join").assertIsDisplayed()
        compose.onNodeWithText("Forgot password?").assertIsDisplayed()
        val forgotBounds = compose.onNodeWithText("Forgot password?").getUnclippedBoundsInRoot()
        val buildBounds = compose.onNodeWithText("Build:", substring = true).getUnclippedBoundsInRoot()
        assertTrue("The build date must not cover the sign-in links", buildBounds.top >= forgotBounds.bottom)
        compose.onNodeWithText("Sign in").performScrollTo()
        assertAboveIme("Sign in")
        compose.onNodeWithText("Sign in").performScrollTo().assertIsEnabled().performClick()
        compose.waitUntil(10_000) {
            compose.onAllNodesWithText("Those credentials were not accepted.").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("Those credentials were not accepted.").assertIsDisplayed()
        assertNull(SecureMobileSessionStore(context).load())

        compose.onNodeWithText("Password").performTextReplacement("correct-fictional-password")
        compose.waitUntil(5_000) {
            runCatching { compose.onNodeWithText("Sign in").assertIsEnabled() }.isSuccess
        }
        compose.onNodeWithText("Sign in").performScrollTo().assertIsEnabled().performClick()
        compose.waitUntil(10_000) {
            compose.onAllNodesWithText("No conversations yet.").fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNodeWithText("No conversations yet.").assertIsDisplayed()
        captureUsabilityScreenshot(compose, "android_after_signin_messages")

        val signInRequests = requests.filter { it.requestLine.startsWith("POST /api/mobile/v0/auth/signin ") }
        assertEquals(2, signInRequests.size)
        assertEquals("steady-heron", JSONObject(signInRequests[0].body).getString("username"))
        assertEquals("wrong-fictional-password", JSONObject(signInRequests[0].body).getString("password"))
        assertEquals("correct-fictional-password", JSONObject(signInRequests[1].body).getString("password"))
        assertEquals(
            "connect.sid=fictional-session",
            SecureMobileSessionStore(context).load()?.cookieHeader,
        )
        assertEquals("steady-heron", SecureMobileSessionStore(context).load()?.member?.username)
    }

    private fun startResponder() {
        responder = thread(isDaemon = true) {
            while (!server.isClosed) {
                val socket = try {
                    server.accept()
                } catch (error: SocketException) {
                    if (server.isClosed) break else throw error
                }
                socket.use {
                    val input = socket.getInputStream().bufferedReader()
                    val requestLine = input.readLine().orEmpty()
                    var contentLength = 0
                    while (true) {
                        val header = input.readLine().orEmpty()
                        if (header.isEmpty()) break
                        if (header.startsWith("Content-Length:", ignoreCase = true)) {
                            contentLength = header.substringAfter(':').trim().toInt()
                        }
                    }
                    val bodyBuffer = CharArray(contentLength)
                    var bodyOffset = 0
                    while (bodyOffset < bodyBuffer.size) {
                        val count = input.read(bodyBuffer, bodyOffset, bodyBuffer.size - bodyOffset)
                        if (count < 0) break
                        bodyOffset += count
                    }
                    val body = bodyBuffer.concatToString()
                    requests += CapturedRequest(requestLine, body)
                    val response = when {
                        requestLine.startsWith("POST /api/mobile/v0/auth/signin ") -> {
                            if (signInAttempts.incrementAndGet() == 1) {
                                FixtureResponse("401 Unauthorized", """{"message":"Those credentials were not accepted."}""")
                            } else {
                                FixtureResponse(
                                    "200 OK",
                                    """{"username":"steady-heron","displayName":"Steady Heron"}""",
                                    "Set-Cookie: connect.sid=fictional-session; Path=/; HttpOnly\r\n",
                                )
                            }
                        }
                        requestLine.startsWith("GET /api/users/steady-heron ") -> FixtureResponse(
                            "200 OK",
                            """{"_id":"member-self","username":"steady-heron","displayName":"Steady Heron"}""",
                        )
                        requestLine.startsWith("GET /api/messages?") -> FixtureResponse("200 OK", "[]")
                        requestLine == "GET /api/tribes?limit=150 HTTP/1.1" -> FixtureResponse("200 OK", "[]")
                        requestLine == "GET /api/users/memberships HTTP/1.1" -> FixtureResponse("200 OK", "[]")
                        requestLine.contains("/avatar?") -> FixtureResponse("404 Not Found", "")
                        else -> FixtureResponse("404 Not Found", "")
                    }
                    val bytes = response.body.toByteArray()
                    socket.getOutputStream().write(
                        "HTTP/1.1 ${response.status}\r\nContent-Type: application/json\r\n${response.extraHeaders}Content-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray(),
                    )
                    socket.getOutputStream().write(bytes)
                    socket.getOutputStream().flush()
                }
            }
        }
    }

    private var imeGeometry = "No keyboard geometry recorded"

    private fun assertAboveIme(text: String, substring: Boolean = false) {
        try {
            compose.waitUntil(5_000) { isAboveIme(text, substring) }
        } catch (error: ComposeTimeoutException) {
            throw AssertionError("$text should remain above the open keyboard: $imeGeometry", error)
        }
        compose.onNodeWithText(text, substring = substring).assertIsDisplayed()
        assertTrue("$text should remain above the open keyboard", isAboveIme(text, substring))
    }

    private fun isAboveIme(text: String, substring: Boolean): Boolean {
        val decor = compose.activity.window.decorView
        val imeBounds = keyboardTestSupport.imeBoundsOnScreen()
        val viewTop = decor.locationOnScreenY()
        imeGeometry = "windowTop=$viewTop windowHeight=${decor.height} imeBounds=$imeBounds ${keyboardTestSupport.windowDiagnostics}"
        if (imeBounds == null) return false
        val bounds = compose.onNodeWithText(text, substring = substring).getUnclippedBoundsInRoot()
        val top = with(compose.density) { bounds.top.toPx() }
        val bottom = with(compose.density) { bounds.bottom.toPx() }
        imeGeometry += " fieldTop=${top + viewTop} fieldBottom=${bottom + viewTop}"
        return top + viewTop >= 0 && bottom + viewTop <= imeBounds.top
    }

    private fun pressImeBack() {
        InstrumentationRegistry.getInstrumentation().uiAutomation
            .executeShellCommand("input keyevent KEYCODE_BACK").close()
        compose.waitUntil(5_000) { keyboardTestSupport.imeBoundsOnScreen() == null }
    }

    private fun android.view.View.locationOnScreenY(): Int = IntArray(2).let { getLocationOnScreen(it); it[1] }

    private fun restorePreferences(preferences: SharedPreferences, values: Map<String, *>) {
        preferences.edit().clear().commit()
        val editor = preferences.edit()
        values.forEach { (key, value) ->
            when (value) {
                is String -> editor.putString(key, value)
                is Boolean -> editor.putBoolean(key, value)
                is Int -> editor.putInt(key, value)
                is Long -> editor.putLong(key, value)
                is Float -> editor.putFloat(key, value)
                is Set<*> -> editor.putStringSet(key, value.filterIsInstance<String>().toSet())
            }
        }
        editor.commit()
    }

    private data class CapturedRequest(val requestLine: String, val body: String)
    private data class FixtureResponse(
        val status: String,
        val body: String,
        val extraHeaders: String = "",
    )
}
