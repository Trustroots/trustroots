package org.trustroots.android.ui.signin

import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.awaitCancellation
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.trustroots.android.ui.common.UiFailure
import org.trustroots.android.ui.common.toUiFailure
import org.trustroots.android.api.ApiFailureKind
import org.trustroots.android.ui.common.UiFailureFallback
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.BrowserSignInCallback
import org.trustroots.android.api.MobileApiException
import org.trustroots.android.api.MobileMember
import org.trustroots.android.api.NativeMfaRequired

class SignInViewModelTest {
    @Test
    fun nativeMfaAllowsAnotherFactorAfterCancellationAndResetsAnExpiredChallenge() = runBlocking {
        MockWebServer().use { server ->
            val challenge = "a".repeat(64)
            server.enqueue(MockResponse(
                body = """{"ceremonyId":"fictional-ceremony","options":{"challenge":"fictional-key-challenge"}}""",
            ))
            server.enqueue(MockResponse(
                code = 401,
                body = """{"code":"mfa_challenge_expired","message":"Start sign-in again."}""",
            ))
            server.start()
            val scope = testScope()
            try {
                val model = SignInViewModel(
                    apiBaseUrl = server.url("/").toString(),
                    initialMessage = null,
                    authenticator = SignInAuthenticator { _, _ ->
                        Result.failure(NativeMfaRequired(challenge, true))
                    },
                    scope = scope,
                )
                model.usePasskey { error("A password challenge is required") }
                model.onEvent(SignInEvent.VerifyCode)
                assertEquals(0, server.requestCount)

                model.onEvent(SignInEvent.UsernameChanged("fictional-owl"))
                model.onEvent(SignInEvent.PasswordChanged("fictional-password"))
                model.onEvent(SignInEvent.Submit)
                assertEquals("", model.state.value.password)
                assertEquals(challenge, model.state.value.mfa?.challenge)
                model.onEvent(SignInEvent.PasswordChanged("unused-password"))
                model.onEvent(SignInEvent.Submit)
                model.onEvent(SignInEvent.VerifyCode)
                assertEquals(0, server.requestCount)

                model.usePasskey { options ->
                    assertEquals("fictional-key-challenge", JSONObject(options).getString("challenge"))
                    throw MobileApiException(422, serverMessage = "Fictional passkey was unavailable.")
                }
                val cancelled = withTimeout(5_000) {
                    model.state.first { !it.isLoading && it.error != null }
                }
                assertEquals(challenge, cancelled.mfa?.challenge)
                assertNull(cancelled.pendingSuccess)

                model.onEvent(SignInEvent.CodeChanged("123456"))
                model.onEvent(SignInEvent.VerifyCode)
                val expired = withTimeout(5_000) {
                    model.state.first { !it.isLoading && it.mfa == null }
                }
                assertEquals("", expired.mfaCode)
                assertEquals("Start sign-in again.", expired.error?.serverMessage)
                assertEquals(2, server.requestCount)
            } finally {
                scope.cancel()
            }
        }
    }

    @Test
    fun nativeMfaDoesNotRequestAPasskeyWhenOnlyACodeIsAvailable() {
        val scope = testScope()
        try {
            val challenge = "a".repeat(64)
            val model = SignInViewModel(
                apiBaseUrl = "https://api.example.test",
                initialMessage = null,
                authenticator = SignInAuthenticator { _, _ ->
                    Result.failure(NativeMfaRequired(challenge, false))
                },
                scope = scope,
            )
            model.onEvent(SignInEvent.UsernameChanged("fictional-owl"))
            model.onEvent(SignInEvent.PasswordChanged("fictional-password"))
            model.onEvent(SignInEvent.Submit)
            model.usePasskey { error("There is no passkey available to use") }
            assertFalse(model.state.value.isLoading)
            assertEquals(challenge, model.state.value.mfa?.challenge)
            model.onEvent(SignInEvent.StartOver)
            assertNull(model.state.value.mfa)
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun nativeMfaIgnoresOtherActionsWhileRequestingAPasskey() = runBlocking {
        MockWebServer().use { server ->
            val challenge = "a".repeat(64)
            server.enqueue(MockResponse(
                body = """{"ceremonyId":"fictional-ceremony","options":{"challenge":"fictional-key-challenge"}}""",
            ))
            server.start()
            val assertionRequested = CompletableDeferred<Unit>()
            val scope = testScope()
            try {
                val model = SignInViewModel(
                    apiBaseUrl = server.url("/").toString(),
                    initialMessage = null,
                    authenticator = SignInAuthenticator { _, _ ->
                        Result.failure(NativeMfaRequired(challenge, true))
                    },
                    scope = scope,
                )
                model.onEvent(SignInEvent.UsernameChanged("fictional-owl"))
                model.onEvent(SignInEvent.PasswordChanged("fictional-password"))
                model.onEvent(SignInEvent.Submit)
                model.usePasskey {
                    assertionRequested.complete(Unit)
                    awaitCancellation()
                }
                withTimeout(5_000) { assertionRequested.await() }

                model.onEvent(SignInEvent.CodeChanged("123456"))
                model.onEvent(SignInEvent.VerifyCode)
                model.onEvent(SignInEvent.StartOver)
                model.usePasskey { error("A second passkey request must not start") }

                val state = model.state.value
                assertTrue(state.isLoading)
                assertEquals(challenge, state.mfa?.challenge)
                assertEquals("123456", state.mfaCode)
                assertEquals(1, server.requestCount)
            } finally {
                scope.cancel()
            }
        }
    }

    @Test
    fun forwardsNativePasskeyAssertionAndPublishesTheVerifiedSession() = runBlocking {
        MockWebServer().use { server ->
            val challenge = "a".repeat(64)
            server.enqueue(MockResponse(
                body = """{"ceremonyId":"fictional-ceremony","options":{"challenge":"fictional-key-challenge"}}""",
            ))
            server.enqueue(MockResponse(
                body = """{"accessToken":"fictional-access","refreshToken":"fictional-refresh","member":{"username":"fictional-owl"}}""",
            ))
            server.start()
            val scope = testScope()
            try {
                val model = SignInViewModel(
                    apiBaseUrl = server.url("/").toString(),
                    initialMessage = null,
                    authenticator = SignInAuthenticator { _, _ ->
                        Result.failure(NativeMfaRequired(challenge, true))
                    },
                    scope = scope,
                )
                model.onEvent(SignInEvent.UsernameChanged("fictional-owl"))
                model.onEvent(SignInEvent.PasswordChanged("fictional-password"))
                model.onEvent(SignInEvent.Submit)
                model.usePasskey { """{"id":"fictional-passkey"}""" }
                val success = withTimeout(5_000) {
                    model.state.first { it.pendingSuccess != null }
                }
                assertEquals("fictional-access", success.pendingSuccess?.session?.accessToken)
                assertNull(success.mfa)
                assertEquals("/api/mobile/v0/auth/mfa/options", server.takeRequest().url.encodedPath)
                val request = server.takeRequest()
                assertEquals("/api/mobile/v0/auth/mfa/passkey", request.url.encodedPath)
                val assertion = JSONObject(requireNotNull(request.body).utf8())
                assertEquals(challenge, assertion.getString("challenge"))
                assertEquals("fictional-ceremony", assertion.getString("ceremonyId"))
                assertEquals("fictional-passkey", assertion.getJSONObject("response").getString("id"))
            } finally {
                scope.cancel()
            }
        }
    }

    @Test fun onlyTheExplicitBrowserRequirementOffersHandoffAndClearsThePassword() {
        val scope = testScope()
        try {
            for ((status, code, requiresBrowser) in listOf(
                Triple(403, "web_sign_in_required", true),
                Triple(403, "forbidden", false),
                Triple(401, "web_sign_in_required", false),
            )) {
                val model = SignInViewModel(
                    apiBaseUrl = "https://api.example.test",
                    initialMessage = null,
                    authenticator = SignInAuthenticator { _, _ ->
                        Result.failure(MobileApiException(status, code = code))
                    },
                    scope = scope,
                )
                model.onEvent(SignInEvent.UsernameChanged("fictional-owl"))
                model.onEvent(SignInEvent.PasswordChanged("fictional-password"))
                model.onEvent(SignInEvent.Submit)

                assertEquals(requiresBrowser, model.state.value.browserSignInRequired)
                assertEquals(if (requiresBrowser) "" else "fictional-password", model.state.value.password)
                assertNull(model.state.value.pendingSuccess)
                val beforeCallbacks = model.state.value
                model.startBrowserSignIn { error("No browser store was configured") }
                model.completeBrowserSignIn(BrowserSignInCallback("C".repeat(43), "S".repeat(43)))
                assertEquals(beforeCallbacks, model.state.value)
            }
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun defaultAuthenticatorSubmitsThroughTheConfiguredApiClient() = runBlocking {
        val scope = testScope()
        try {
            val viewModel = SignInViewModel(
                apiBaseUrl = "http://127.0.0.1:1",
                initialMessage = null,
                scope = scope,
            )
            viewModel.onEvent(SignInEvent.UsernameChanged("anonymous-heron"))
            viewModel.onEvent(SignInEvent.PasswordChanged("fictional-password"))

            viewModel.onEvent(SignInEvent.Submit)

            val state = withTimeout(5_000) {
                viewModel.state.first { !it.isLoading && it.error != null }
            }
            assertEquals(UiFailure(fallback = UiFailureFallback.REACH_TRUSTROOTS), state.error)
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun unexpectedAuthenticatorFailureUsesTheSafeFallbackMessage() {
        val scope = testScope()
        try {
            val viewModel = SignInViewModel(
                apiBaseUrl = "https://api.example.test",
                initialMessage = null,
                authenticator = SignInAuthenticator { _, _ -> throw IllegalStateException() },
                scope = scope,
            )
            viewModel.onEvent(SignInEvent.UsernameChanged("anonymous-heron"))
            viewModel.onEvent(SignInEvent.PasswordChanged("fictional-password"))

            viewModel.onEvent(SignInEvent.Submit)

            assertFalse(viewModel.state.value.isLoading)
            assertEquals(UiFailure(fallback = UiFailureFallback.REACH_TRUSTROOTS), viewModel.state.value.error)
            assertNull(viewModel.state.value.pendingSuccess)
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun blankCredentialsDoNotStartAuthenticationAndKeepTheFormReady() {
        var calls = 0
        val viewModel = SignInViewModel(
            apiBaseUrl = "https://api.example.test",
            initialMessage = null,
            authenticator = SignInAuthenticator { _, _ ->
                calls++
                error("Blank credentials must not be submitted")
            },
            scope = testScope(),
        )

        viewModel.onEvent(SignInEvent.Submit)
        viewModel.onEvent(SignInEvent.UsernameChanged("   "))
        viewModel.onEvent(SignInEvent.PasswordChanged("fictional-password"))
        viewModel.onEvent(SignInEvent.Submit)
        viewModel.onEvent(SignInEvent.UsernameChanged("anonymous-heron"))
        viewModel.onEvent(SignInEvent.PasswordChanged("  "))
        viewModel.onEvent(SignInEvent.Submit)

        assertEquals(0, calls)
        assertFalse(viewModel.state.value.isLoading)
        assertNull(viewModel.state.value.pendingSuccess)
        assertNull(viewModel.state.value.error)
    }

    @Test
    fun initialMessageAndCredentialEventsUpdateImmutableState() {
        val viewModel = SignInViewModel(
            apiBaseUrl = "https://api.example.test",
            initialMessage = UiFailure(fallback = UiFailureFallback.SESSION_EXPIRED),
            authenticator = SignInAuthenticator { _, _ -> error("Sign-in should not run") },
            scope = testScope(),
        )

        assertEquals(SignInUiState(error = UiFailure(fallback = UiFailureFallback.SESSION_EXPIRED)), viewModel.state.value)
        viewModel.onEvent(SignInEvent.UsernameChanged("  anonymous-heron  "))
        viewModel.onEvent(SignInEvent.PasswordChanged("fictional-password"))

        assertEquals("  anonymous-heron  ", viewModel.state.value.username)
        assertEquals("fictional-password", viewModel.state.value.password)
        assertEquals(UiFailure(fallback = UiFailureFallback.SESSION_EXPIRED), viewModel.state.value.error)
        assertFalse(viewModel.state.value.isLoading)
    }

    @Test
    fun successDeliveryBeforeAnyPendingSuccessLeavesTheFormUnchanged() {
        val scope = testScope()
        try {
            val viewModel = SignInViewModel(
                apiBaseUrl = "https://api.example.test",
                initialMessage = null,
                authenticator = SignInAuthenticator { _, _ -> error("Sign-in should not run") },
                scope = scope,
            )
            val initialState = viewModel.state.value

            viewModel.onEvent(SignInEvent.SuccessDelivered(1L))

            assertEquals(initialState, viewModel.state.value)
            assertNull(viewModel.state.value.pendingSuccess)
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun submissionTrimsUsernameRetainsProgressUntilResponseAndAcknowledgesSuccess() {
        val response = CompletableDeferred<Result<MemberSession>>()
        val submitted = mutableListOf<Pair<String, String>>()
        val session = MemberSession("connect.sid=fictional-session", MobileMember("anonymous-heron", "Anonymous Heron"))
        val viewModel = SignInViewModel(
            apiBaseUrl = "https://api.example.test",
            initialMessage = null,
            authenticator = SignInAuthenticator { username, password ->
                submitted += username to password
                response.await()
            },
            scope = testScope(),
        )
        viewModel.onEvent(SignInEvent.UsernameChanged("  anonymous-heron  "))
        viewModel.onEvent(SignInEvent.PasswordChanged("fictional-password"))

        viewModel.onEvent(SignInEvent.Submit)
        assertTrue(viewModel.state.value.isLoading)
        assertEquals(listOf("anonymous-heron" to "fictional-password"), submitted)

        viewModel.onEvent(SignInEvent.Submit)
        assertEquals("A second request must not start while the first is pending", 1, submitted.size)
        response.complete(Result.success(session))

        val success = viewModel.state.value.pendingSuccess
        assertNotNull(success)
        assertEquals(session, success?.session)
        assertFalse(viewModel.state.value.isLoading)
        viewModel.onEvent(SignInEvent.Submit)
        assertEquals("A pending success must not start another request", 1, submitted.size)
        val successID = requireNotNull(success).id
        viewModel.onEvent(SignInEvent.SuccessDelivered(successID + 1))
        assertEquals(
            "A stale navigation acknowledgement must not consume the current sign-in",
            success,
            viewModel.state.value.pendingSuccess,
        )
        viewModel.onEvent(SignInEvent.SuccessDelivered(successID))
        assertNull(viewModel.state.value.pendingSuccess)
        assertEquals("anonymous-heron", viewModel.state.value.username.trim())
        assertEquals("fictional-password", viewModel.state.value.password)
    }

    @Test
    fun failedSubmissionKeepsCredentialsEditableAndStoresFallbackIdentity() {
        val scope = testScope()
        try {
            val viewModel = SignInViewModel(
                apiBaseUrl = "https://api.example.test",
                initialMessage = null,
                authenticator = SignInAuthenticator { _, _ ->
                    Result.failure(IOException("Those credentials were not accepted."))
                },
                scope = scope,
            )
            viewModel.onEvent(SignInEvent.UsernameChanged("anonymous-heron"))
            viewModel.onEvent(SignInEvent.PasswordChanged("fictional-wrong-password"))

            viewModel.onEvent(SignInEvent.Submit)

            assertFalse(viewModel.state.value.isLoading)
            assertEquals(UiFailure(fallback = UiFailureFallback.REACH_TRUSTROOTS), viewModel.state.value.error)
            assertEquals("anonymous-heron", viewModel.state.value.username)
            assertEquals("fictional-wrong-password", viewModel.state.value.password)
            viewModel.onEvent(SignInEvent.PasswordChanged("fictional-corrected-password"))
            assertEquals("fictional-corrected-password", viewModel.state.value.password)
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun rejectedCredentialsUseTheLocalSignInHint() {
        val error = MobileApiException(401, "Mobile authentication is required.", ApiFailureKind.SIGN_IN_REJECTED,
            code = "authentication_required")
        val failure = error.toUiFailure(UiFailureFallback.REACH_TRUSTROOTS)
        assertNull(failure.serverMessage)
        assertEquals(ApiFailureKind.SIGN_IN_REJECTED, failure.apiKind)
    }

    @Test
    fun failedSignInRetainsDynamicServerTextAndApiKind() {
        val scope = testScope()
        try {
            val viewModel = SignInViewModel(
                apiBaseUrl = "https://api.example.test",
                initialMessage = null,
                authenticator = SignInAuthenticator { _, _ ->
                    Result.failure(
                        org.trustroots.android.api.MobileApiException(
                            statusCode = 401,
                            serverMessage = "A fictional sign-in response.",
                            failureKind = org.trustroots.android.api.ApiFailureKind.SIGN_IN_REJECTED,
                        ),
                    )
                },
                scope = scope,
            )
            viewModel.onEvent(SignInEvent.UsernameChanged("anonymous-heron"))
            viewModel.onEvent(SignInEvent.PasswordChanged("fictional-password"))
            viewModel.onEvent(SignInEvent.Submit)

            assertEquals(
                UiFailure(
                    serverMessage = "A fictional sign-in response.",
                    apiKind = org.trustroots.android.api.ApiFailureKind.SIGN_IN_REJECTED,
                    fallback = UiFailureFallback.REACH_TRUSTROOTS,
                ),
                viewModel.state.value.error,
            )
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun blankCredentialsDoNotStartAuthentication() {
        var requests = 0
        val scope = testScope()
        try {
            val viewModel = SignInViewModel(
                apiBaseUrl = "https://api.example.test",
                initialMessage = null,
                authenticator = SignInAuthenticator { _, _ ->
                    requests++
                    error("Blank credentials must not be submitted")
                },
                scope = scope,
            )

            viewModel.onEvent(SignInEvent.PasswordChanged("fictional-password"))
            viewModel.onEvent(SignInEvent.Submit)
            viewModel.onEvent(SignInEvent.UsernameChanged("anonymous-heron"))
            viewModel.onEvent(SignInEvent.PasswordChanged("  "))
            viewModel.onEvent(SignInEvent.Submit)

            assertEquals(0, requests)
            assertFalse(viewModel.state.value.isLoading)
            assertNull(viewModel.state.value.pendingSuccess)
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun thrownAuthenticatorFailureBecomesTheReachTrustrootsFallback() {
        val scope = testScope()
        try {
            val viewModel = SignInViewModel(
                apiBaseUrl = "https://api.example.test",
                initialMessage = null,
                authenticator = SignInAuthenticator { _, _ -> throw IOException("A fictional transport failure.") },
                scope = scope,
            )
            viewModel.onEvent(SignInEvent.UsernameChanged("anonymous-heron"))
            viewModel.onEvent(SignInEvent.PasswordChanged("fictional-password"))
            viewModel.onEvent(SignInEvent.Submit)

            assertEquals(UiFailure(fallback = UiFailureFallback.REACH_TRUSTROOTS), viewModel.state.value.error)
            assertFalse(viewModel.state.value.isLoading)
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun signInFactoryRejectsUnrelatedViewModelTypes() {
        val factory = SignInViewModelFactory("https://api.example.test", null)
        val failure = runCatching { factory.create(OtherViewModel::class.java) }.exceptionOrNull()

        assertTrue(failure is IllegalArgumentException)
    }

    @Test
    fun signInFactoryCreatesAViewModelWithItsDefaultScope() {
        val store = ViewModelStore()
        val owner = object : ViewModelStoreOwner {
            override val viewModelStore = store
        }
        val viewModel = ViewModelProvider(
            owner,
            SignInViewModelFactory("https://api.example.test", null),
        ).get(SignInViewModel::class.java)

        viewModel.onEvent(SignInEvent.UsernameChanged("anonymous-heron"))
        assertEquals("anonymous-heron", viewModel.state.value.username)
        store.clear()
        assertEquals(SignInUiState(), viewModel.state.value)
    }

    @Test
    fun graphHolderResetsOnlyWhenItsDestinationIsClearedOrBackendChanges() {
        val holder = SignInDestinationStoreHolder()
        holder.activateBackend("https://api.example.test/")
        assertEquals(0L, holder.graphGeneration.value)
        holder.activateBackend("https://api.example.test")
        assertEquals(0L, holder.graphGeneration.value)
        holder.activateBackend("https://other.example.test")
        assertEquals(1L, holder.graphGeneration.value)
        holder.clearDestination()
        assertEquals(2L, holder.graphGeneration.value)
    }

    @Test
    fun clearingTheNavigationEntryCancelsItsRequestAndErasesCredentials() {
        val requestStarted = CountDownLatch(1)
        val requestCancelled = CountDownLatch(1)
        val scope = testScope()
        val store = ViewModelStore()
        val owner = object : ViewModelStoreOwner {
            override val viewModelStore = store
        }
        val viewModel = ViewModelProvider(
            owner,
            SignInViewModelFactory(
                "https://api.example.test",
                null,
                SignInAuthenticator { _, _ ->
                    requestStarted.countDown()
                    try {
                        awaitCancellation()
                    } finally {
                        requestCancelled.countDown()
                    }
                },
                scope,
            ),
        ).get(SignInViewModel::class.java)
        viewModel.onEvent(SignInEvent.UsernameChanged("anonymous-heron"))
        viewModel.onEvent(SignInEvent.PasswordChanged("fictional-password"))
        viewModel.onEvent(SignInEvent.Submit)
        assertTrue(requestStarted.await(1, TimeUnit.SECONDS))

        store.clear()

        assertTrue(requestCancelled.await(1, TimeUnit.SECONDS))
        assertEquals(SignInUiState(), viewModel.state.value)
        scope.cancel()
    }

    @Test
    fun cancelledRequestCannotPublishAnAuthenticatorWrappedCancellation() {
        val pendingResponse = CompletableDeferred<Result<MemberSession>>()
        val job = SupervisorJob()
        val scope = CoroutineScope(job + Dispatchers.Unconfined)
        val viewModel = SignInViewModel(
            apiBaseUrl = "https://api.example.test",
            initialMessage = null,
            authenticator = SignInAuthenticator { _, _ ->
                try {
                    pendingResponse.await()
                } catch (cancellation: CancellationException) {
                    Result.failure(cancellation)
                }
            },
            scope = scope,
        )
        viewModel.onEvent(SignInEvent.UsernameChanged("anonymous-heron"))
        viewModel.onEvent(SignInEvent.PasswordChanged("fictional-password"))
        viewModel.onEvent(SignInEvent.Submit)
        assertTrue(viewModel.state.value.isLoading)

        job.cancel()

        assertNull(viewModel.state.value.error)
        assertNull(viewModel.state.value.pendingSuccess)
        scope.cancel()
    }

    private fun testScope() = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)

    private class OtherViewModel : androidx.lifecycle.ViewModel()
}
