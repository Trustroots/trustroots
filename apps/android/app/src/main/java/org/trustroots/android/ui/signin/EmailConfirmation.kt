package org.trustroots.android.ui.signin

import android.content.Intent
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import org.trustroots.android.R
import org.trustroots.android.api.EmailAction
import org.trustroots.android.api.EmailConfirmationLink
import org.trustroots.android.api.EmailResult
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.MobileApiException
import org.trustroots.android.ui.common.LatestRequest
import org.trustroots.android.ui.common.requestResult

internal val LocalConfirmedUsername = compositionLocalOf<String?> { null }

internal sealed interface EmailConfirmationState {
    data object Working : EmailConfirmationState
    data object Invalid : EmailConfirmationState
    data object Unavailable : EmailConfirmationState
    class Ready(val result: EmailResult) : EmailConfirmationState
}

internal class EmailConfirmationViewModel : ViewModel() {
    private val request = LatestRequest(viewModelScope)
    private var link: EmailConfirmationLink? = null
    var state by mutableStateOf<EmailConfirmationState?>(null)
        private set
    var confirmedUsername by mutableStateOf<String?>(null)
        private set

    fun capture(intent: Intent, api: MobileApiClient): Boolean {
        if (intent.action != Intent.ACTION_VIEW) return false
        val url = intent.dataString ?: return false
        if (!url.startsWith(EmailConfirmationLink.PREFIX)) return false
        val incoming = EmailConfirmationLink.parse(url)
        intent.data = null
        if (incoming == null) {
            dismiss()
            state = EmailConfirmationState.Invalid
        } else if (link?.token != incoming.token) {
            link = incoming
            send(api, EmailAction.REVIEW)
        }
        return true
    }

    fun send(api: MobileApiClient, action: EmailAction) {
        val active = link ?: return
        if (action != EmailAction.REVIEW) {
            val review = (state as? EmailConfirmationState.Ready)?.result as? EmailResult.Review ?: return
            if (action == EmailAction.CANCEL_CHANGE && review.currentEmail == null) return
        }
        state = EmailConfirmationState.Working
        request.launch {
            val result = requestResult { api.emailConfirmation(active, action) }
            state = result.fold(
                onSuccess = {
                    if (it is EmailResult.Confirmed) confirmedUsername = it.username
                    EmailConfirmationState.Ready(it)
                },
                onFailure = {
                    when ((it as? MobileApiException)?.statusCode) {
                        400, 409 -> EmailConfirmationState.Invalid
                        else -> EmailConfirmationState.Unavailable
                    }
                },
            )
        }
    }

    fun dismiss() {
        request.cancel()
        state = null
        link = null
    }
}

@Composable
internal fun EmailConfirmationDialog(model: EmailConfirmationViewModel, api: MobileApiClient) {
    val state = model.state ?: return
    val result = (state as? EmailConfirmationState.Ready)?.result
    val review = result as? EmailResult.Review
    AlertDialog(
        onDismissRequest = model::dismiss,
        title = { if (review != null) Text(stringResource(R.string.review_email)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                val message = when {
                    state == EmailConfirmationState.Invalid -> stringResource(R.string.address_link_invalid)
                    state == EmailConfirmationState.Unavailable -> stringResource(R.string.address_link_unavailable)
                    review != null -> if (review.currentEmail == null) {
                        stringResource(R.string.confirm_signup_address, review.newEmail)
                    } else {
                        stringResource(R.string.confirm_change_address, review.currentEmail, review.newEmail)
                    }
                    result is EmailResult.Confirmed -> stringResource(
                        if (result.mfaRequired) R.string.address_confirmed_mfa else R.string.address_confirmed,
                    )
                    result is EmailResult.Cancelled -> stringResource(R.string.address_change_cancelled, result.currentEmail)
                    else -> stringResource(R.string.signup_working)
                }
                Text(message)
                if (review?.currentEmail != null) {
                    TextButton(onClick = { model.send(api, EmailAction.CANCEL_CHANGE) }) {
                        Text(stringResource(R.string.cancel_address_change))
                    }
                }
            }
        },
        confirmButton = {
            when {
                review != null -> Button(onClick = { model.send(api, EmailAction.CONFIRM) }) {
                    Text(stringResource(R.string.confirm_address))
                }
                state == EmailConfirmationState.Unavailable -> Button(onClick = { model.send(api, EmailAction.REVIEW) }) {
                    Text(stringResource(R.string.retry))
                }
                else -> Unit
            }
        },
        dismissButton = {
            TextButton(onClick = model::dismiss) { Text(stringResource(R.string.screen_close)) }
        },
    )
}
