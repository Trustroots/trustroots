package org.trustroots.android.ui.signin

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import org.trustroots.android.OSM_TILES
import org.trustroots.android.R
import org.trustroots.android.ServerUrls
import org.trustroots.android.serverOverride

@Composable
internal fun ServerSettings(
    servers: ServerUrls,
    defaultApi: String,
    enabled: Boolean,
    onSave: (ServerUrls) -> Unit,
) {
    var open by rememberSaveable { mutableStateOf(false) }
    TextButton(onClick = { open = true }, enabled = enabled, modifier = Modifier.testTag("server-settings")) {
        Text(stringResource(R.string.server_current, servers.apiOrigin(defaultApi)))
    }
    if (!open) return
    var custom by rememberSaveable { mutableStateOf(servers != ServerUrls()) }
    var api by rememberSaveable { mutableStateOf(servers.api) }
    var tiles by rememberSaveable { mutableStateOf(servers.tiles) }
    val origin = serverOverride(if (custom) api else "", tileServer = false)
    val base = serverOverride(if (custom) tiles else "", tileServer = true)
    val dismiss = { open = false }
    AlertDialog(
        onDismissRequest = dismiss,
        title = { Text(stringResource(R.string.server_settings)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text(
                    stringResource(R.string.server_warning),
                    style = MaterialTheme.typography.titleSmall,
                    color = MaterialTheme.colorScheme.error,
                )
                Text(stringResource(R.string.server_trust), style = MaterialTheme.typography.bodyMedium)
                Row(
                    modifier = Modifier.fillMaxWidth()
                        .toggleable(value = custom, role = Role.Switch, onValueChange = { custom = it }),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(stringResource(R.string.server_custom), modifier = Modifier.weight(1f))
                    Switch(checked = custom, onCheckedChange = null)
                }
                if (custom) {
                    ServerField(api, { api = it }, R.string.server_api, defaultApi, origin == null, "server-api")
                    ServerField(tiles, { tiles = it }, R.string.server_tiles, OSM_TILES, base == null, "server-tiles")
                    Text(stringResource(R.string.server_format), style = MaterialTheme.typography.bodySmall)
                } else {
                    Text(stringResource(R.string.server_defaults, defaultApi, OSM_TILES))
                }
            }
        },
        confirmButton = {
            TextButton(
                enabled = origin != null && base != null,
                onClick = {
                    open = false
                    onSave(ServerUrls(origin!!, base!!))
                },
            ) { Text(stringResource(R.string.server_save)) }
        },
        dismissButton = { TextButton(onClick = dismiss) { Text(stringResource(R.string.cancel)) } },
    )
}

@Composable
private fun ServerField(
    value: String,
    onChange: (String) -> Unit,
    label: Int,
    defaultUrl: String,
    invalid: Boolean,
    tag: String,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onChange,
        modifier = Modifier.fillMaxWidth().testTag(tag),
        label = { Text(stringResource(label)) },
        placeholder = { Text(defaultUrl) },
        isError = invalid,
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
    )
}
