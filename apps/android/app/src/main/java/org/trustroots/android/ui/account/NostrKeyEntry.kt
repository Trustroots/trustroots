package org.trustroots.android.ui.account

import android.app.Activity
import android.app.KeyguardManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import okhttp3.WebSocket
import org.trustroots.android.api.NostrootsNotesClient
import org.trustroots.android.nostr.RemoteProfileProof
import org.trustroots.android.nostr.bunkerProfileProof
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.trustroots.android.R
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.MobileApiException
import kotlinx.coroutines.ensureActive
import org.trustroots.android.nostr.AndroidNostrKeys
import org.trustroots.android.nostr.nostrAccountScope
import org.trustroots.android.notifications.NostranslationAlerts

@Composable
internal fun NostrKeyEntry(
    api: MobileApiClient,
    session: MemberSession,
    enabled: Boolean,
    credentialPrompt: (Context, String, String) -> Intent? = ::deviceCredentialPrompt,
) {
    NostrKeyEntryWithSockets(api, session, enabled, NostrootsNotesClient.sharedWebSocketFactory, credentialPrompt)
}

@Composable
internal fun NostrKeyEntry(
    api: MobileApiClient,
    session: MemberSession,
    enabled: Boolean,
    sockets: WebSocket.Factory,
    credentialPrompt: (Context, String, String) -> Intent? = ::deviceCredentialPrompt,
) {
    NostrKeyEntryWithSockets(api, session, enabled, sockets, credentialPrompt)
}

@Composable
private fun NostrKeyEntryWithSockets(
    api: MobileApiClient,
    session: MemberSession,
    enabled: Boolean,
    sockets: WebSocket.Factory,
    credentialPrompt: (Context, String, String) -> Intent?,
) {
    var open by remember { mutableStateOf(false) }
    TextButton(onClick = { open = true }, enabled = enabled) { Text(stringResource(R.string.nostr_key)) }
    if (open && enabled) key(api.backendURL, session.member.username) {
        NostrKeyDialog(api, session, credentialPrompt, sockets, onClose = { open = false })
    }
}

private sealed interface KeyConfirmation {
    data object RemoveLocal : KeyConfirmation
    data class ReplaceProfile(val publicKey: String) : KeyConfirmation
    data object UnlinkProfile : KeyConfirmation
}

private data class RemoteProfileConfirmation(
    val proof: RemoteProfileProof,
    val replacesExistingKey: Boolean,
)

@Suppress("DEPRECATION") // System credential activity also supports API 26–29.
internal fun deviceCredentialPrompt(context: Context, title: String, message: String): Intent? =
    context.getSystemService(KeyguardManager::class.java)?.createConfirmDeviceCredentialIntent(title, message)

@Composable
private fun NostrKeyDialog(
    api: MobileApiClient,
    session: MemberSession,
    credentialPrompt: (Context, String, String) -> Intent?,
    sockets: WebSocket.Factory,
    onClose: () -> Unit,
) {
    val context = LocalContext.current
    val store = remember(context, api.backendURL, session.member.username) {
        AndroidNostrKeys(context, nostrAccountScope(api.backendURL, session.member.username))
    }
    val scope = rememberCoroutineScope()
    var publicKey by remember { mutableStateOf<String?>(null) }
    var linkedKey by remember { mutableStateOf<Result<String?>?>(null) }
    var bunker by remember(store) { mutableStateOf("") }
    var remoteConfirmation by remember(store) { mutableStateOf<RemoteProfileConfirmation?>(null) }
    var input by remember { mutableStateOf("") }
    var secret by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<Int?>(null) }
    var busy by remember { mutableStateOf(true) }
    var ready by remember { mutableStateOf(false) }
    var confirmation by remember { mutableStateOf<KeyConfirmation?>(null) }
    var awaitingCredential by remember { mutableStateOf(false) }
    var foregroundVersion by remember { mutableStateOf(0) }
    val title = stringResource(R.string.nostr_key)
    val backupLabel = stringResource(R.string.nostr_backup)
    val controlsEnabled = !busy && !awaitingCredential

    LaunchedEffect(store) {
        withContext(Dispatchers.IO) { runCatching(store::publicKey) }.fold(
            onSuccess = { publicKey = it; ready = true },
            onFailure = { error = R.string.nostr_storage_error },
        )
        busy = false
    }
    LaunchedEffect(api, session.member.username) { linkedKey = api.linkedNostrKey(session) }

    val credential = rememberLauncherForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        if (awaitingCredential && result.resultCode == Activity.RESULT_OK) {
            val version = foregroundVersion
            busy = true
            scope.launch {
                val backup = withContext(Dispatchers.IO) { runCatching(store::backup) }
                if (version == foregroundVersion) {
                    backup.fold(
                        onSuccess = { secret = it },
                        onFailure = { error = R.string.nostr_storage_error },
                    )
                }
                busy = false
            }
        }
        awaitingCredential = false
    }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
        foregroundVersion++
        secret = null
        input = ""
    }

    fun update(operation: () -> String?) {
        error = null
        busy = true
        scope.launch {
            withContext(Dispatchers.IO) { runCatching(operation) }.fold(
                onSuccess = {
                    publicKey = it
                    input = ""
                    if (it == null) NostranslationAlerts.reconcile(context, api, session)
                },
                onFailure = {
                    error = if (it is IllegalArgumentException) R.string.nostr_invalid_key else R.string.nostr_storage_error
                },
            )
            busy = false
        }
    }

    fun updateProfile(npub: String?, remote: RemoteProfileProof? = null) {
        if (busy || awaitingCredential) return
        secret = null
        error = null
        busy = true
        scope.launch {
            val result = runCatching {
                val proof = if (remote != null) remote.signed else npub?.let { key ->
                    val event = api.nostrProfileChallenge(session, key)
                    withContext(Dispatchers.IO) { store.signProfileChallenge(event, api.backendURL, key) }
                }
                coroutineContext.ensureActive()
                api.updateNostrProfile(session, npub, proof)
            }
            coroutineContext.ensureActive()
            result.fold(
                onSuccess = { linkedKey = Result.success(it) },
                onFailure = { error = if ((it as? MobileApiException)?.statusCode == 403) {
                    R.string.nostr_profile_key_unavailable
                } else {
                    R.string.nostr_profile_update_error
                } },
            )
            busy = false
        }
    }

    val secure = DialogProperties(securePolicy = SecureFlagPolicy.SecureOn)
    val remote = remoteConfirmation
    if (remote != null) {
        AlertDialog(onDismissRequest = { remoteConfirmation = null },
            title = { Text(stringResource(R.string.nostr_remote_link)) },
            text = { Text(remote.proof.npub) },
            confirmButton = { TextButton(onClick = {
                remoteConfirmation = null
                updateProfile(remote.proof.npub, remote.proof)
            }) { Text(stringResource(if (remote.replacesExistingKey) R.string.nostr_replace_profile else R.string.nostr_save_external_profile)) } },
            dismissButton = { TextButton(onClick = { remoteConfirmation = null }) { Text(stringResource(R.string.cancel)) } },
            properties = secure)
        return
    }
    val decision = confirmation
    if (decision != null) {
        val (action, explanation) = when (decision) {
            KeyConfirmation.RemoveLocal -> R.string.nostr_remove to R.string.nostr_remove_explanation
            is KeyConfirmation.ReplaceProfile -> R.string.nostr_replace_profile to R.string.nostr_replace_explanation
            KeyConfirmation.UnlinkProfile -> R.string.nostr_unlink_profile to R.string.nostr_unlink_explanation
        }
        AlertDialog(
            onDismissRequest = { confirmation = null },
            title = { Text(stringResource(action)) },
            text = { Text(stringResource(explanation)) },
            confirmButton = {
                TextButton(onClick = {
                    confirmation = null
                    secret = null
                    when (decision) {
                        KeyConfirmation.RemoveLocal -> update { store.remove(); null }
                        is KeyConfirmation.ReplaceProfile -> updateProfile(decision.publicKey)
                        KeyConfirmation.UnlinkProfile -> updateProfile(null)
                    }
                }) { Text(stringResource(action)) }
            },
            dismissButton = {
                TextButton(onClick = { confirmation = null }) { Text(stringResource(R.string.cancel)) }
            },
            properties = secure,
        )
        return
    }

    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(title) },
        text = {
            Column(Modifier.heightIn(max = 450.dp).verticalScroll(rememberScrollState())) {
                Text(stringResource(R.string.nostr_profile_public))
                val linked = linkedKey
                when {
                    linked == null -> Text(stringResource(R.string.nostr_loading))
                    linked.isFailure -> Text(stringResource(R.string.nostr_profile_unavailable))
                    else -> SelectionContainer {
                        Text(linked.getOrThrow() ?: stringResource(R.string.nostr_no_profile_key))
                    }
                }
                val npub = publicKey
                if (linked?.isSuccess == true && session.accessToken != null) {
                    val current = linked.getOrThrow()
                    TextField(value = bunker, onValueChange = { if (it.length <= 4096) bunker = it },
                        label = { Text(stringResource(R.string.nostr_bunker_uri)) }, singleLine = true,
                        visualTransformation = PasswordVisualTransformation(), enabled = controlsEnabled)
                    TextButton(enabled = controlsEnabled && bunker.isNotBlank(), onClick = {
                        val uri = bunker
                        bunker = ""
                        busy = true
                        error = null
                        scope.launch {
                            val result = runCatching {
                                bunkerProfileProof(uri, sockets) {
                                    api.nostrProfileChallenge(session, it)
                                }
                            }
                            coroutineContext.ensureActive()
                            result.fold(
                                onSuccess = { remoteConfirmation = RemoteProfileConfirmation(it, current != null) },
                                onFailure = { error = R.string.nostr_profile_update_error },
                            )
                            busy = false
                        }
                    }) { Text(stringResource(R.string.nostr_remote_link)) }
                    if (npub != null && npub != current) {
                        TextButton(enabled = controlsEnabled, onClick = {
                            if (current == null) updateProfile(npub)
                            else confirmation = KeyConfirmation.ReplaceProfile(npub)
                        }) {
                            Text(stringResource(if (current == null) R.string.nostr_link_profile else R.string.nostr_replace_profile))
                        }
                    }
                    if (current != null) {
                        TextButton(enabled = controlsEnabled, onClick = {
                            confirmation = KeyConfirmation.UnlinkProfile
                        }) { Text(stringResource(R.string.nostr_unlink_profile)) }
                    }
                }
                Text(stringResource(R.string.nostr_local_public))
                when {
                    npub != null -> {
                        SelectionContainer { Text(npub) }
                        TextButton(onClick = {
                            context.getSystemService(ClipboardManager::class.java)
                                .setPrimaryClip(ClipData.newPlainText("npub", npub))
                        }) { Text(stringResource(R.string.nostr_copy_public)) }
                        val backup = secret
                        if (backup == null) {
                            TextButton(enabled = controlsEnabled, onClick = {
                                error = null
                                val prompt = credentialPrompt(context, title, backupLabel)
                                if (prompt == null) {
                                    error = R.string.nostr_device_lock_required
                                } else {
                                    awaitingCredential = true
                                    credential.launch(prompt)
                                }
                            }) { Text(backupLabel) }
                        } else {
                            Text(stringResource(R.string.nostr_secret_label))
                            Text(backup)
                            TextButton(onClick = { secret = null }) { Text(stringResource(R.string.nostr_hide_secret)) }
                        }
                        TextButton(enabled = controlsEnabled, onClick = { confirmation = KeyConfirmation.RemoveLocal; secret = null }) {
                            Text(stringResource(R.string.nostr_remove))
                        }
                    }
                    ready -> {
                        Text(stringResource(R.string.nostr_no_local_key))
                        TextField(
                            value = input,
                            onValueChange = { if (it.length <= 128) input = it },
                            label = { Text(stringResource(R.string.nostr_import_label)) },
                            enabled = !busy,
                            singleLine = true,
                            visualTransformation = PasswordVisualTransformation(),
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password, autoCorrectEnabled = false),
                        )
                        TextButton(enabled = !busy && input.isNotBlank(), onClick = {
                            val candidate = input
                            input = ""
                            update { store.import(candidate) }
                        }) { Text(stringResource(R.string.nostr_import)) }
                        TextButton(enabled = !busy, onClick = { update(store::generate) }) {
                            Text(stringResource(R.string.nostr_generate))
                        }
                    }
                }
                error?.let { Text(stringResource(it)) }
            }
        },
        confirmButton = { TextButton(onClick = onClose) { Text(stringResource(R.string.nostr_done)) } },
        properties = secure,
    )
}
