package org.trustroots.android.ui.account

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.DialogProperties
import androidx.compose.ui.window.SecureFlagPolicy
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions
import kotlinx.coroutines.delay
import okhttp3.WebSocket
import org.trustroots.android.R
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.NostrootsNotesClient
import org.trustroots.android.browser.BrowserNostrSession
import org.trustroots.android.nostr.AndroidNostrProfileSession
import org.trustroots.android.nostr.NostrProfileConnectionLink
import org.trustroots.android.nostr.nostrAccountScope

@Composable
internal fun NostrProfileSigningEntry(
    api: MobileApiClient,
    session: MemberSession,
    activeSession: BrowserNostrSession?,
    enabled: Boolean,
    sockets: WebSocket.Factory = NostrootsNotesClient.sharedWebSocketFactory,
    currentTimeSeconds: () -> Long = { System.currentTimeMillis() / 1000 },
) {
    var dialogSession by remember(activeSession) { mutableStateOf<BrowserNostrSession?>(null) }
    TextButton(onClick = { dialogSession = activeSession }, enabled = enabled && activeSession != null) {
        Text(stringResource(R.string.nostr_connect_signing))
    }
    if (enabled) {
        dialogSession?.let { signingSession ->
            NostrProfileSigningDialog(api, session, signingSession, sockets = sockets, currentTimeSeconds = currentTimeSeconds) {
                dialogSession = null
            }
        }
    }
}

@Composable
private fun NostrProfileSigningDialog(
    api: MobileApiClient,
    session: MemberSession,
    activeSession: BrowserNostrSession,
    sockets: WebSocket.Factory,
    currentTimeSeconds: () -> Long,
    close: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val account = remember(api.backendURL, session.member.username) {
        nostrAccountScope(api.backendURL, session.member.username)
    }
    val signer = remember(activeSession, account) {
        AndroidNostrProfileSession(
            account, activeSession.keys, scope, activeSession::isActive, sockets,
            now = currentTimeSeconds,
        )
    }
    var input by remember { mutableStateOf("") }
    var pairing by remember { mutableStateOf<NostrProfileConnectionLink?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var scanning by remember { mutableStateOf(false) }
    var now by remember { mutableStateOf(currentTimeSeconds()) }
    val failed = stringResource(R.string.nostr_connect_action_failed)
    val invalid = stringResource(R.string.nostr_connect_invalid_link)
    val scanPrompt = stringResource(R.string.nostr_connect_scan_qr)

    fun reviewLink(link: String) {
        pairing = NostrProfileConnectionLink.parse(link, account.serverOrigin)
        error = if (pairing == null) invalid else null
    }

    val scanner = rememberLauncherForActivityResult(ScanContract()) { result ->
        scanning = false
        result.contents?.let(::reviewLink)
    }
    val readTime by rememberUpdatedState(currentTimeSeconds)

    fun launchScanner() {
        val options = ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            .setPrompt(scanPrompt).setBeepEnabled(false).setBarcodeImageEnabled(false)
        scanning = true
        runCatching { scanner.launch(options) }.onFailure {
            scanning = false
            error = failed
        }
    }

    fun revokeClient(peer: String) {
        runCatching { signer.revoke(peer) }.onFailure { error = failed }
    }

    DisposableEffect(signer) {
        runCatching(signer::start).onFailure { error = failed }
        onDispose(signer::close)
    }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { if (!scanning) close() }
    LaunchedEffect(signer) {
        while (true) {
            now = readTime()
            delay(1000)
        }
    }

    val candidate = pairing
    val review = signer.reviews.firstOrNull()
    val secure = DialogProperties(securePolicy = SecureFlagPolicy.SecureOn)
    when {
        candidate != null -> AlertDialog(
            onDismissRequest = { pairing = null },
            title = { Text(stringResource(R.string.nostr_connect_pair)) },
            text = { Text(stringResource(R.string.nostr_connect_connection_details, candidate.clientURL, candidate.relay)) },
            confirmButton = {
                TextButton(onClick = {
                    pairing = null
                    input = ""
                    runCatching { signer.pair(candidate) }.onFailure { error = failed }
                }) { Text(stringResource(R.string.nostr_connect_pair)) }
            },
            dismissButton = { TextButton(onClick = { pairing = null }) { Text(stringResource(R.string.cancel)) } },
            properties = secure,
        )
        review != null -> {
            val expired = now > review.approval.expiresAt
            AlertDialog(
                onDismissRequest = { runCatching { signer.decide(review, false) }.onFailure { error = failed } },
                title = { Text(stringResource(R.string.nostr_profile_approval)) },
                text = { Text(if (expired) stringResource(R.string.nostr_connect_expired) else review.approval.destination) },
                confirmButton = {
                    TextButton(onClick = {
                        runCatching { signer.decide(review, !expired) }.onFailure { error = failed }
                    }) {
                        Text(stringResource(if (expired) R.string.nostr_done else R.string.nostr_connect_approve))
                    }
                },
                dismissButton = {
                    TextButton(onClick = { runCatching { signer.decide(review, false) }.onFailure { error = failed } }) {
                        Text(stringResource(R.string.nostr_connect_deny))
                    }
                },
                properties = secure,
            )
        }
        else -> AlertDialog(
            onDismissRequest = close,
            title = { Text(stringResource(R.string.nostr_connect_signing)) },
            text = {
                Column(Modifier.heightIn(max = 450.dp).verticalScroll(rememberScrollState())) {
                    TextField(
                        value = input,
                        onValueChange = { if (it.length <= 2_048) input = it },
                        label = { Text(stringResource(R.string.nostr_connect_paste_link)) },
                        singleLine = true,
                    )
                    TextButton(onClick = { reviewLink(input) }, enabled = input.isNotBlank()) {
                        Text(stringResource(R.string.nostr_connect_review_link))
                    }
                    TextButton(onClick = ::launchScanner) { Text(scanPrompt) }
                    signer.connectedClients.forEach { peer ->
                        Text(stringResource(R.string.nostr_connect_client, peer.take(12)))
                        TextButton(onClick = { revokeClient(peer) }) {
                            Text(stringResource(R.string.nostr_connect_revoke))
                        }
                    }
                    if (signer.relayFailed) Text(stringResource(R.string.nostr_connect_relay_failed))
                    error?.let { Text(it) }
                }
            },
            confirmButton = { TextButton(onClick = close) { Text(stringResource(R.string.nostr_done)) } },
            properties = secure,
        )
    }
}
