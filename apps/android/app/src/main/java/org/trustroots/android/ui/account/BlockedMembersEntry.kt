package org.trustroots.android.ui.account

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import org.trustroots.android.R
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MessageMember
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.ui.common.isAuthenticationFailure
import org.trustroots.android.ui.common.localizedLabel
import org.trustroots.android.ui.common.requestResult

@Composable
internal fun BlockedMembersEntry(
    api: MobileApiClient,
    session: MemberSession,
    onSessionInvalidated: () -> Unit,
    onViewHistory: (String) -> Unit,
) {
    var open by rememberSaveable { mutableStateOf(false) }
    TextButton(onClick = { open = !open }, modifier = Modifier.semantics { selected = open }) {
        Text(stringResource(R.string.account_blocked_members))
    }
    if (!open) return

    // Fetch on demand. Never save the member list or any message content in navigation state.
    var attempt by remember { mutableIntStateOf(0) }
    var result by remember(attempt) { mutableStateOf<Result<List<MessageMember>>?>(null) }
    LaunchedEffect(attempt) {
        val response = requestResult { api.blockedMembers(session) }
        if (response.exceptionOrNull()?.isAuthenticationFailure() == true) {
            onSessionInvalidated()
        } else {
            result = response
        }
    }
    val members = result?.getOrNull()
    when {
        result == null -> CircularProgressIndicator()
        members == null -> {
            Text(stringResource(R.string.account_blocked_members_failed), color = MaterialTheme.colorScheme.error)
            TextButton(onClick = { attempt++ }) { Text(stringResource(R.string.retry)) }
        }
        members.isEmpty() -> Text(stringResource(R.string.account_blocked_members_empty))
        else -> members.forEach { member ->
            Column(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
                Text(member.localizedLabel(), style = MaterialTheme.typography.titleMedium)
                if (member.hasConversation && member.id != null) {
                    TextButton(onClick = { onViewHistory(member.id) }) {
                        Text(stringResource(R.string.account_view_messages))
                    }
                }
            }
        }
    }
}
