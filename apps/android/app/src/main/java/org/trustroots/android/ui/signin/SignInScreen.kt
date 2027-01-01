package org.trustroots.android.ui.signin

import android.os.Build
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetCredentialResponse
import androidx.credentials.GetPublicKeyCredentialOption
import androidx.credentials.PublicKeyCredential
import androidx.credentials.exceptions.GetCredentialException
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import org.trustroots.android.R
import org.trustroots.android.ServerUrls
import org.trustroots.android.ui.common.resolveFailureMessage
import org.trustroots.android.analytics.UsageAnalytics
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MobileApiException
import org.trustroots.android.ui.common.UsageAnalyticsSettings
import org.trustroots.android.ui.common.rememberBuildDate
import org.trustroots.shared.ui.icons.TrustrootsLogo

@Composable
internal fun SignInScreen(
    analytics: UsageAnalytics,
    viewModel: SignInViewModel,
    servers: ServerUrls,
    defaultApi: String,
    onSaveServers: (ServerUrls) -> Unit,
    browserSignInLinks: BrowserSignInLinks,
    onOpenBrowserSignIn: (String) -> Boolean,
    onSignedIn: (MemberSession) -> Unit,
    onSignUp: () -> Unit,
    onForgotPassword: () -> Unit,
) {
    val state by viewModel.state.collectAsState()
    val context = LocalContext.current
    val buildDate = rememberBuildDate()
    val pendingSuccess = state.pendingSuccess
    val browserCallback by browserSignInLinks.callback.collectAsState()
    val readyCallback = browserCallback.takeIf { state.canAuthenticate }

    LaunchedEffect(pendingSuccess?.id) {
        val success = pendingSuccess ?: return@LaunchedEffect
        viewModel.onEvent(SignInEvent.SuccessDelivered(success.id))
        onSignedIn(success.session)
    }
    LaunchedEffect(readyCallback) {
        val callback = readyCallback ?: return@LaunchedEffect
        browserSignInLinks.consume(callback, viewModel::completeBrowserSignIn)
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.primaryContainer)
            .safeDrawingPadding()
            .imePadding(),
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(start = 24.dp, top = 72.dp, end = 24.dp, bottom = 72.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Top,
        ) {
            Image(
                imageVector = TrustrootsLogo,
                contentDescription = stringResource(R.string.screen_brand_name),
                colorFilter = if (isSystemInDarkTheme()) {
                    ColorFilter.tint(Color.White)
                } else {
                    null
                },
                modifier = Modifier.size(156.dp),
            )
            Text(stringResource(R.string.screen_travellers_community), style = MaterialTheme.typography.titleMedium)
            Text(
                stringResource(R.string.screen_sign_in_description),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(28.dp))
            val mfa = state.mfa
            if (mfa != null) {
                TextField(
                    value = state.mfaCode,
                    onValueChange = { viewModel.onEvent(SignInEvent.CodeChanged(it)) },
                    label = { Text(stringResource(R.string.screen_sign_in_mfa_code)) },
                    enabled = state.canAuthenticate,
                    singleLine = true,
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, imeAction = ImeAction.Done),
                    keyboardActions = KeyboardActions(onDone = { viewModel.onEvent(SignInEvent.VerifyCode) }),
                    modifier = Modifier.fillMaxWidth().testTag("signin-mfa-code"),
                )
                Button(
                    onClick = { viewModel.onEvent(SignInEvent.VerifyCode) },
                    enabled = state.canAuthenticate && state.mfaCode.isNotBlank(),
                    modifier = Modifier.fillMaxWidth().testTag("signin-mfa-verify"),
                ) { Text(stringResource(R.string.screen_sign_in_mfa_verify)) }

                if (canUseNativePasskey(mfa.passkeyAvailable, Build.VERSION.SDK_INT)) {
                    val unavailableMessage = stringResource(R.string.screen_sign_in_passkey_unavailable)
                    val credentials = CredentialManager.create(context)
                    TextButton(
                        enabled = state.canAuthenticate,
                        onClick = {
                            // One line: JaCoCo misses a line whose call throws before suspending, which the
                            // system's credential manager does on some runs; the click always covers this one.
                            viewModel.usePasskey { requestNativePasskey(it, unavailableMessage) { request -> credentials.getCredential(context, request) } }
                        },
                    ) { Text(stringResource(R.string.screen_sign_in_passkey)) }
                }
                TextButton(
                    onClick = { viewModel.onEvent(SignInEvent.StartOver) },
                    enabled = state.canAuthenticate,
                ) { Text(stringResource(R.string.screen_sign_in_start_over)) }
                if (state.isLoading) CircularProgressIndicator(modifier = Modifier.size(20.dp))
            } else {
                ServerSettings(servers, defaultApi, state.canAuthenticate, onSaveServers)
                TextField(
                    value = state.username,
                    onValueChange = { viewModel.onEvent(SignInEvent.UsernameChanged(it)) },
                    label = { Text(stringResource(R.string.form_username_or_email)) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp)
                        .semantics { contentType = ContentType.Username }
                        .testTag("signin-username"),
                )
                TextField(
                    value = state.password,
                    onValueChange = { viewModel.onEvent(SignInEvent.PasswordChanged(it)) },
                    label = { Text(stringResource(R.string.form_password)) },
                    visualTransformation = PasswordVisualTransformation(),
                    keyboardOptions = KeyboardOptions(
                        keyboardType = KeyboardType.Password,
                        imeAction = ImeAction.Done,
                    ),
                    keyboardActions = KeyboardActions(onDone = { viewModel.onEvent(SignInEvent.Submit) }),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth().padding(bottom = 12.dp)
                        .semantics { contentType = ContentType.Password }
                        .testTag("signin-password"),
                )
                Button(
                    onClick = { viewModel.onEvent(SignInEvent.Submit) },
                    enabled = state.canAuthenticate &&
                        state.username.isNotBlank() && state.password.isNotBlank(),
                    modifier = Modifier.fillMaxWidth().padding(top = 18.dp),
                ) {
                    if (state.isLoading) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(20.dp),
                            color = MaterialTheme.colorScheme.onPrimary,
                            strokeWidth = 2.dp,
                        )
                    } else {
                        Text(stringResource(R.string.screen_sign_in))
                    }
                }
                if (state.browserSignInRequired) {
                    TextButton(
                        onClick = { viewModel.startBrowserSignIn(onOpenBrowserSignIn) },
                        enabled = state.canAuthenticate,
                        modifier = Modifier.fillMaxWidth().testTag("signin-continue-browser"),
                    ) { Text(stringResource(R.string.screen_sign_in_browser)) }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    TextButton(
                        onClick = onSignUp,
                    ) { Text(stringResource(R.string.screen_join)) }
                    TextButton(
                        onClick = onForgotPassword,
                    ) { Text(stringResource(R.string.screen_forgot_password)) }
                }
            }
            state.error?.let {
                Text(
                    resolveFailureMessage(it),
                    color = MaterialTheme.colorScheme.error,
                    style = MaterialTheme.typography.bodySmall,
                    modifier = Modifier.fillMaxWidth().padding(top = 10.dp),
                )
            }
            Spacer(Modifier.height(20.dp))
            UsageAnalyticsSettings(analytics)
            Text(
                stringResource(R.string.screen_build_date, buildDate),
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.62f),
                modifier = Modifier.padding(top = 12.dp),
            )
        }
    }
}

internal fun canUseNativePasskey(available: Boolean, sdk: Int): Boolean =
    available && sdk >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE

internal suspend fun requestNativePasskey(
    options: String,
    unavailableMessage: String,
    getCredential: suspend (GetCredentialRequest) -> GetCredentialResponse,
): String {
    val result = try {
        getCredential(GetCredentialRequest(listOf(GetPublicKeyCredentialOption(options))))
    } catch (_: GetCredentialException) {
        throw MobileApiException(422, serverMessage = unavailableMessage)
    }
    return (result.credential as? PublicKeyCredential)?.authenticationResponseJson
        ?: throw MobileApiException(422, serverMessage = unavailableMessage)
}
