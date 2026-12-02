package org.trustroots.android.ui.signin

import org.trustroots.android.ui.common.requireNavigationViewModelStoreOwner

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewModelScope
import androidx.compose.runtime.Composable
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.BrowserSignInAttempt
import org.trustroots.android.api.BrowserSignInCallback
import org.trustroots.android.api.MobileApiClient
import org.json.JSONObject
import org.trustroots.android.api.MobileApiException
import org.trustroots.android.api.NativeMfaRequired
import org.trustroots.android.api.SecureMobileSessionStore
import org.trustroots.android.ui.common.UiFailure
import org.trustroots.android.ui.common.UiFailureFallback
import org.trustroots.android.ui.common.toUiFailure
import org.trustroots.android.ui.common.rememberEntryViewModel

internal data class SignInUiState(
    val username: String = "",
    val password: String = "",
    val isLoading: Boolean = false,
    val error: UiFailure? = null,
    val pendingSuccess: SignInSuccess? = null,
    val mfa: NativeMfaRequired? = null,
    val mfaCode: String = "",
    val browserSignInRequired: Boolean = false,
) {
    val canAuthenticate: Boolean get() = !isLoading && pendingSuccess == null
}

internal data class SignInSuccess(
    val id: Long,
    val session: MemberSession,
)

internal sealed interface SignInEvent {
    data class UsernameChanged(val value: String) : SignInEvent
    data class PasswordChanged(val value: String) : SignInEvent
    data class CodeChanged(val value: String) : SignInEvent
    data object StartOver : SignInEvent
    data object VerifyCode : SignInEvent
    data object Submit : SignInEvent
    data class SuccessDelivered(val id: Long) : SignInEvent
}

internal fun interface SignInAuthenticator {
    suspend fun signIn(username: String, password: String): Result<MemberSession>
}

internal class SignInViewModel(
    apiBaseUrl: String,
    initialMessage: UiFailure?,
    private val authenticator: SignInAuthenticator = SignInAuthenticator(MobileApiClient(apiBaseUrl)::signIn),
    scope: CoroutineScope?,
    private val sessionStore: SecureMobileSessionStore? = null,
) : ViewModel() {
    private val parentScope = scope ?: viewModelScope
    private val requestJob = SupervisorJob(parentScope.coroutineContext[Job])
    private val requestScope = CoroutineScope(parentScope.coroutineContext + requestJob)
    private val mutableState = MutableStateFlow(SignInUiState(error = initialMessage))
    val state = mutableState.asStateFlow()
    private var nextSuccessID = 0L
    private val mobileApi = MobileApiClient(apiBaseUrl)

    fun onEvent(event: SignInEvent) {
        when (event) {
            is SignInEvent.UsernameChanged -> mutableState.update { it.copy(username = event.value) }
            is SignInEvent.PasswordChanged -> mutableState.update { it.copy(password = event.value) }
            is SignInEvent.CodeChanged -> mutableState.update { it.copy(mfaCode = event.value) }
            SignInEvent.StartOver -> if (mutableState.value.canAuthenticate) {
                mutableState.update { it.copy(mfa = null, mfaCode = "", error = null) }
            }
            SignInEvent.VerifyCode -> {
                val current = mutableState.value
                val mfa = current.mfa
                if (mfa != null && current.canAuthenticate && current.mfaCode.isNotBlank()) {
                    mutableState.update { it.copy(mfaCode = "") }
                    authenticate {
                        mobileApi.verifyMobileMfa(mfa.challenge, "code", JSONObject().put("code", current.mfaCode))
                    }
                }
            }
            SignInEvent.Submit -> submit()
            is SignInEvent.SuccessDelivered -> mutableState.update { state ->
                if (state.pendingSuccess?.id == event.id) state.copy(pendingSuccess = null) else state
            }
        }
    }

    private fun submit() {
        val current = mutableState.value
        if (
            !current.canAuthenticate || current.mfa != null ||
            current.username.isBlank() || current.password.isBlank()
        ) return

        val username = current.username.trim()
        val password = current.password
        mutableState.update { it.copy(browserSignInRequired = false) }
        authenticate { authenticator.signIn(username, password) }
    }

    fun usePasskey(assertion: suspend (String) -> String) {
        val current = mutableState.value
        val mfa = current.mfa ?: return
        if (!current.canAuthenticate || !mfa.passkeyAvailable) return
        authenticate {
            val options = mobileApi.mobilePasskeyOptions(mfa.challenge)
            val response = JSONObject(assertion(options.getJSONObject("options").toString()))
            mobileApi.verifyMobileMfa(
                mfa.challenge,
                "passkey",
                JSONObject().put("ceremonyId", options.getString("ceremonyId")).put("response", response),
            )
        }
    }

    fun startBrowserSignIn(openBrowser: (String) -> Boolean) {
        val store = sessionStore ?: return
        val current = mutableState.value
        if (!current.browserSignInRequired || !current.canAuthenticate) return
        val opened = runCatching {
            val attempt = BrowserSignInAttempt.create(mobileApi.backendURL)
            store.saveBrowserSignIn(attempt)
            openBrowser(attempt.startURL())
        }.getOrDefault(false)
        if (!opened) {
            mutableState.update { it.copy(error = UiFailure(fallback = UiFailureFallback.BROWSER_SIGN_IN_UNAVAILABLE)) }
        }
    }

    fun completeBrowserSignIn(callback: BrowserSignInCallback) {
        val store = sessionStore ?: return
        val current = mutableState.value
        if (!current.canAuthenticate) return
        authenticate(UiFailureFallback.BROWSER_SIGN_IN_RETRY) {
            val attempt = withContext(Dispatchers.IO) {
                store.takeBrowserSignIn(mobileApi.backendURL, callback.state)
            }
            if (attempt == null) {
                Result.failure(IllegalStateException("No matching pending browser sign-in"))
            } else {
                mobileApi.exchangeBrowserSignInCode(callback.code, attempt.codeVerifier)
            }
        }
    }

    private fun authenticate(
        fallback: UiFailureFallback = UiFailureFallback.REACH_TRUSTROOTS,
        request: suspend () -> Result<MemberSession>,
    ) {
        mutableState.update { it.copy(isLoading = true, error = null, pendingSuccess = null) }
        requestScope.launch {
            val result = try {
                request()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Throwable) {
                Result.failure(error)
            }
            currentCoroutineContext().ensureActive()
            result.fold(
                onSuccess = { session ->
                    val id = ++nextSuccessID
                    mutableState.update {
                        it.copy(isLoading = false, pendingSuccess = SignInSuccess(id, session), mfa = null, mfaCode = "")
                    }
                },
                onFailure = { error ->
                    if (error is NativeMfaRequired) {
                        mutableState.update { it.copy(isLoading = false, mfa = error, password = "") }
                        return@fold
                    }
                    val expired = error is MobileApiException && error.code == "mfa_challenge_expired"
                    val webSignInRequired = fallback == UiFailureFallback.REACH_TRUSTROOTS && error is MobileApiException &&
                        error.statusCode == 403 && error.code == "web_sign_in_required"
                    mutableState.update {
                        it.copy(
                            isLoading = false,
                            mfa = if (expired) null else it.mfa,
                            error = if (fallback == UiFailureFallback.BROWSER_SIGN_IN_RETRY) {
                                UiFailure(fallback = fallback)
                            } else {
                                error.toUiFailure(fallback)
                            },
                            browserSignInRequired = it.browserSignInRequired || webSignInRequired,
                            password = if (webSignInRequired) "" else it.password,
                        )
                    }
                },
            )
        }
    }

    override fun onCleared() {
        requestJob.cancel()
        mutableState.value = SignInUiState()
        super.onCleared()
    }
}

/** Activity-retained parent for the signed-out Navigation 3 destination graph. */
internal class SignInDestinationStoreHolder : ViewModel(), ViewModelStoreOwner {
    private var graphStore = ViewModelStore()
    override val viewModelStore: ViewModelStore get() = graphStore
    private val mutableGraphGeneration = MutableStateFlow(0L)
    val graphGeneration = mutableGraphGeneration.asStateFlow()
    private var backendIdentity: String? = null

    fun activateBackend(apiBaseUrl: String) {
        val identity = apiBaseUrl.trim().trimEnd('/')
        if (backendIdentity != null && backendIdentity != identity) clearDestination()
        backendIdentity = identity
    }

    fun clearDestination() {
        graphStore.clear()
        graphStore = ViewModelStore()
        mutableGraphGeneration.update { it + 1 }
    }

    override fun onCleared() {
        graphStore.clear()
        super.onCleared()
    }
}

@Composable
internal fun rememberSignInViewModel(
    apiBaseUrl: String,
    initialMessage: UiFailure?,
    sessionStore: SecureMobileSessionStore,
): SignInViewModel {
    val owner = requireNavigationViewModelStoreOwner("Sign-in screens must be hosted by their Navigation 3 entry.")
    return rememberEntryViewModel(
        owner,
        SignInViewModel::class.java,
        SignInViewModelFactory(apiBaseUrl, initialMessage, sessionStore = sessionStore),
    )
}

internal class SignInViewModelFactory(
    private val apiBaseUrl: String,
    private val initialMessage: UiFailure?,
    private val authenticator: SignInAuthenticator = SignInAuthenticator(MobileApiClient(apiBaseUrl)::signIn),
    private val scope: CoroutineScope? = null,
    private val sessionStore: SecureMobileSessionStore? = null,
) : ViewModelProvider.Factory {
    @Suppress("UNCHECKED_CAST")
    override fun <T : ViewModel> create(modelClass: Class<T>): T {
        require(modelClass.isAssignableFrom(SignInViewModel::class.java))
        return SignInViewModel(apiBaseUrl, initialMessage, authenticator, scope, sessionStore) as T
    }
}
