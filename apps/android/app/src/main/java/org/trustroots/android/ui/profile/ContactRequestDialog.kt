package org.trustroots.android.ui.profile

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import org.trustroots.android.R

@Composable
internal fun ContactRequestDialog(
    displayName: String,
    form: ContactRequestForm,
    onEvent: (MemberProfileEvent) -> Unit,
) {
    val dismiss = { onEvent(MemberProfileEvent.DismissContactRequest) }
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text(stringResource(R.string.contact_request_title, displayName)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                when (form.created) {
                    true -> Text(stringResource(R.string.contact_request_sent))
                    false -> Text(stringResource(R.string.contact_request_exists))
                    null -> {
                        Text(stringResource(R.string.contact_request_guidance))
                        TextField(
                            value = form.message,
                            onValueChange = { onEvent(MemberProfileEvent.ContactMessageChanged(it)) },
                            enabled = !form.sending,
                            label = { Text(stringResource(R.string.contact_request_message)) },
                            minLines = 2,
                            modifier = Modifier.fillMaxWidth().padding(vertical = 8.dp).testTag("contactRequestMessage"),
                        )
                        form.failure?.let {
                            Text(
                                it.serverMessage ?: stringResource(R.string.contact_request_failed),
                                color = MaterialTheme.colorScheme.error,
                            )
                        }
                    }
                }
            }
        },
        confirmButton = {
            if (form.created == null) {
                val focusManager = LocalFocusManager.current
                TextButton(
                    onClick = {
                        focusManager.clearFocus()
                        onEvent(MemberProfileEvent.SendContactRequest)
                    },
                    enabled = !form.sending,
                ) {
                    Text(stringResource(if (form.sending) R.string.contact_request_sending else R.string.contact_request_send))
                }
            } else {
                TextButton(onClick = dismiss) { Text(stringResource(R.string.profile_safety_done)) }
            }
        },
        dismissButton = {
            if (form.created == null) {
                TextButton(onClick = dismiss, enabled = !form.sending) { Text(stringResource(R.string.profile_cancel)) }
            }
        },
    )
}
