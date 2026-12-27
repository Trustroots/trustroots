package org.trustroots.android.ui

import org.trustroots.android.ui.account.AccountSettingsScreen

import android.Manifest
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.PackageManager
import android.os.Build
import androidx.activity.ComponentActivity
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.UriHandler
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import androidx.test.rule.GrantPermissionRule
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.net.SocketTimeoutException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import kotlin.concurrent.thread
import org.junit.After
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.MobileMember
import org.trustroots.android.notifications.MessageAlerts
import org.trustroots.android.notifications.MessageAlertStatusMetadata
import org.trustroots.android.ui.theme.TrustrootsTheme

@RunWith(AndroidJUnit4::class)
class AccountAlertSettingsJourneyTest {
    @get:Rule val notificationPermissionRule = GrantPermissionRule.grant(*notificationPermissionsToGrant())
    @get:Rule val compose = createAndroidComposeRule<ComponentActivity>()

    private val server = ServerSocket(0).apply { soTimeout = 20_000 }
    private val session = MemberSession("connect.sid=fictional-session", MobileMember("steady-heron", "Steady Heron"))
    private val activeSocket = AtomicReference<Socket?>()
    private var responder: Thread? = null
    private var previousPreferences: Map<String, *> = emptyMap<String, Any>()
    private var previousStatus: String? = null
    private var previousStatusMetadata: MessageAlertStatusMetadata? = null
    private val preferences
        get() = InstrumentationRegistry.getInstrumentation().targetContext
            .getSharedPreferences("message-alerts", Context.MODE_PRIVATE)

    @Before fun isolateMessageAlertState() {
        previousPreferences = preferences.all
        previousStatus = MessageAlerts.status.value
        previousStatusMetadata = MessageAlerts.statusMetadata.value
        preferences.edit().clear().commit()
        MessageAlerts.status.value = null
        MessageAlerts.statusMetadata.value = null
    }

    @After fun cleanUp() {
        server.close()
        activeSocket.getAndSet(null)?.close()
        responder?.join(2_000)
        restorePreferences(preferences, previousPreferences)
        MessageAlerts.status.value = previousStatus
        MessageAlerts.statusMetadata.value = previousStatusMetadata
    }

    @Test fun showsPendingEmailConfirmationAddress() {
        respondToAccountRequest(
            """{"username":"steady-heron","displayName":"Steady Heron","email":"member@example.test","emailTemporary":"pending@example.test","newsletter":false}""",
        )
        compose.setContent {
            TrustrootsTheme {
                AccountSettingsScreen(
                    api = api(),
                    session = session,
                    onSessionInvalidated = {},
                    onBack = {},
                    onResetPassword = {},
                    onSignedOut = {},
                )
            }
        }

        waitForText("Email confirmation is pending for pending@example.test.")
        compose.onNodeWithText("Email confirmation is pending for pending@example.test.")
            .performScrollTo()
            .assertIsDisplayed()
        compose.onNodeWithText("member@example.test").performScrollTo().assertIsDisplayed()
        responder?.join(1_000)
    }

    @Test fun togglesMessageAlertsThroughInjectedOfflineCallbacks() {
        preferences.edit().clear().commit()
        MessageAlerts.status.value = null
        MessageAlerts.statusMetadata.value = null
        val enableCalls = AtomicInteger()
        val disableCalls = AtomicInteger()
        val openedUri = AtomicReference<String>()
        val uriHandler = object : UriHandler {
            override fun openUri(uri: String) {
                openedUri.set(uri)
            }
        }
        respondToAccountRequest(
            """{"username":"steady-heron","displayName":"Steady Heron","email":"member@example.test","newsletter":false}""",
        )
        compose.setContent {
            TrustrootsTheme {
                CompositionLocalProvider(LocalUriHandler provides uriHandler) {
                    AccountSettingsScreen(
                        api = api(),
                        session = session,
                        onSessionInvalidated = {},
                        onBack = {},
                        onResetPassword = {},
                        onSignedOut = {},
                        enableMessageAlerts = { _, activeSession, onResult ->
                            if (enableCalls.incrementAndGet() == 1) {
                                onResult(MessageAlertStatusMetadata(org.trustroots.android.R.string.message_alerts_install_distributor))
                                return@AccountSettingsScreen
                            }
                            preferences.edit()
                                .putString("account", activeSession.member.username)
                                .putBoolean("enabled", true)
                                .apply()
                            onResult(MessageAlertStatusMetadata(org.trustroots.android.R.string.message_alerts_waiting_registration))
                        },
                        disableMessageAlerts = { _, _ ->
                            disableCalls.incrementAndGet()
                            preferences.edit().clear().apply()
                        },
                    )
                }
            }
        }
        waitForText("member@example.test")

        compose.onNodeWithText("ntfy", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Turn on message alerts").performScrollTo()
        captureUsabilityScreenshot(compose, "android_message_alerts")
        compose.onNodeWithText("Turn on message alerts").performScrollTo().performClick()
        waitForText("Install and set up ntfy")
        compose.onNodeWithText("Install and set up ntfy").performScrollTo()
        captureUsabilityScreenshot(compose, "android_message_alerts_missing_provider")
        compose.onNodeWithText("Install and set up ntfy").performClick()
        org.junit.Assert.assertEquals(
            "https://unifiedpush.org/users/distributors/ntfy/#ntfy-quickstart-guide",
            openedUri.get(),
        )

        compose.onNodeWithText("Turn on message alerts").performScrollTo().performClick()
        waitForText("Cancel setup")
        compose.onNodeWithText("Turn off message alerts").assertDoesNotExist()
        compose.onNodeWithText("Test on locked screen").assertDoesNotExist()
        compose.runOnIdle {
            registerAlertFixture()
            MessageAlerts.statusMetadata.value = MessageAlertStatusMetadata(org.trustroots.android.R.string.message_alerts_ready)
        }
        waitForText("Message alerts are ready.")
        compose.onNodeWithText("ntfy", substring = true).assertDoesNotExist()
        compose.onNodeWithText("Turn off message alerts").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Message alerts are ready.").performScrollTo().assertIsDisplayed()

        compose.onNodeWithText("Turn off message alerts").performScrollTo().performClick()
        waitForText("Message alerts are off.")
        compose.onNodeWithText("Turn on message alerts").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Message alerts are off.").performScrollTo().assertIsDisplayed()

        org.junit.Assert.assertEquals(2, enableCalls.get())
        org.junit.Assert.assertEquals(1, disableCalls.get())
        responder?.join(1_000)
    }

    @Test fun requestsALockedScreenTestAfterRegistration() {
        registerAlertFixture()
        val releaseResponse = CountDownLatch(1)
        respondToAccountRequest(
            """{"username":"steady-heron","displayName":"Steady Heron","email":"member@example.test","newsletter":false}""",
            alertTestResponses = listOf("202 Accepted", "429 Too Many Requests"),
            firstAlertTestRelease = releaseResponse,
        )
        compose.setContent {
            TrustrootsTheme {
                AccountSettingsScreen(
                    api = api(),
                    session = session,
                    onSessionInvalidated = {},
                    onBack = {},
                    onResetPassword = {},
                    onSignedOut = {},
                )
            }
        }

        waitForText("member@example.test")
        val testButton = compose.onNodeWithText("Test on locked screen")
        try {
            testButton.performScrollTo().performClick()
            testButton.assertIsNotEnabled()
        } finally {
            releaseResponse.countDown()
        }
        waitForText("Lock your phone now. The test alert is due in about 15 seconds.")
        testButton.performScrollTo().performClick()
        waitForText("Could not schedule the test alert. Check your message alert setup and wait a minute before trying again.")
    }

    @Test fun hidesTheLockedScreenTestWhenNotificationPermissionIsDenied() {
        assumeTrue(Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU)
        registerAlertFixture()
        respondToAccountRequest(
            """{"username":"steady-heron","displayName":"Steady Heron","email":"member@example.test","newsletter":false}""",
        )
        val deniedContext = object : ContextWrapper(compose.activity) {
            override fun checkSelfPermission(permission: String): Int =
                if (permission == Manifest.permission.POST_NOTIFICATIONS) PackageManager.PERMISSION_DENIED
                else super.checkSelfPermission(permission)
        }
        compose.setContent {
            CompositionLocalProvider(LocalContext provides deniedContext) {
                TrustrootsTheme {
                    AccountSettingsScreen(
                        api = api(),
                        session = session,
                        onSessionInvalidated = {},
                        onBack = {},
                        onResetPassword = {},
                        onSignedOut = {},
                    )
                }
            }
        }

        waitForText("member@example.test")
        compose.onNodeWithText("Turn off message alerts").performScrollTo().assertIsDisplayed()
        compose.onNodeWithText("Test on locked screen").assertDoesNotExist()
    }

    private fun registerAlertFixture() {
        preferences.edit()
            .putString("account", session.member.username)
            .putBoolean("enabled", true)
            .putString("endpoint", "https://ntfy.sh/anonymous-test-device")
            .commit()
    }

    private fun api() = MobileApiClient("http://127.0.0.1:${server.localPort}")

    private fun waitForText(text: String) {
        compose.waitUntil(10_000) {
            compose.onAllNodesWithText(text).fetchSemanticsNodes().isNotEmpty()
        }
    }

    private fun respondToAccountRequest(
        payload: String,
        alertTestResponses: List<String> = emptyList(),
        firstAlertTestRelease: CountDownLatch? = null,
    ) {
        responder = thread(isDaemon = true, name = "account-alert-settings-fixture") {
            try {
                val socket = try {
                    server.accept()
                } catch (_: SocketTimeoutException) {
                    return@thread
                } catch (error: SocketException) {
                    if (server.isClosed) return@thread else throw error
                }
                activeSocket.set(socket)
                socket.use {
                    socket.soTimeout = 5_000
                    val input = socket.getInputStream()
                    val requestLine = readLine(input).orEmpty()
                    while (!readLine(input).isNullOrEmpty()) Unit
                    val bytes = payload.toByteArray(Charsets.UTF_8)
                    val output = socket.getOutputStream()
                    output.write(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray(),
                    )
                    output.write(bytes)
                    output.flush()
                    check(requestLine == "GET /api/users/steady-heron HTTP/1.1") {
                        "Unexpected account fixture request: $requestLine"
                    }
                }
                activeSocket.compareAndSet(socket, null)
                for ((index, response) in alertTestResponses.withIndex()) {
                    server.accept().use { testSocket ->
                        activeSocket.set(testSocket)
                        testSocket.soTimeout = 5_000
                        val input = testSocket.getInputStream()
                        check(readLine(input) == "POST /api/users/unified-push/test HTTP/1.1")
                        while (!readLine(input).isNullOrEmpty()) Unit
                        if (index == 0 && firstAlertTestRelease != null) {
                            check(firstAlertTestRelease.await(10, TimeUnit.SECONDS))
                        }
                        testSocket.getOutputStream().write(
                            "HTTP/1.1 $response\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray(),
                        )
                    }
                }
            } catch (error: IOException) {
                if (!server.isClosed) throw error
            } finally {
                activeSocket.getAndSet(null)?.close()
            }
        }
    }

    private fun readLine(input: java.io.InputStream): String? {
        val bytes = ByteArrayOutputStream()
        while (true) {
            val next = input.read()
            if (next < 0) return if (bytes.size() == 0) null else bytes.toString(Charsets.US_ASCII.name())
            if (next == '\n'.code) {
                val line = bytes.toByteArray()
                val length = if (line.lastOrNull() == '\r'.code.toByte()) line.size - 1 else line.size
                return String(line, 0, length, Charsets.US_ASCII)
            }
            bytes.write(next)
        }
    }

    private fun restorePreferences(preferences: android.content.SharedPreferences, values: Map<String, *>) {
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

    private fun notificationPermissionsToGrant(): Array<String> =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            arrayOf(Manifest.permission.POST_NOTIFICATIONS)
        } else {
            emptyArray()
        }
}
