package org.trustroots.android.ui.common

import android.content.Intent
import android.provider.Settings
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import org.trustroots.android.R
import org.trustroots.android.notifications.MessageAlertStatusMetadata

@Composable
internal fun MessageAlertSetupHelp(status: MessageAlertStatusMetadata) {
    val context = LocalContext.current
    val uriHandler = LocalUriHandler.current
    when (status.resourceId) {
        R.string.message_alerts_install_distributor,
        R.string.message_alerts_registration_error,
        R.string.message_alerts_missing_encryption_keys -> TextButton(
            onClick = { uriHandler.openUri("https://unifiedpush.org/users/distributors/ntfy/#ntfy-quickstart-guide") },
            contentPadding = PaddingValues(horizontal = 0.dp),
        ) {
            Text(stringResource(R.string.screen_ntfy_setup_guide))
        }
        R.string.screen_allow_message_notifications -> TextButton(
            onClick = {
                context.startActivity(
                    Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
                        .putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName),
                )
            },
            contentPadding = PaddingValues(horizontal = 0.dp),
        ) {
            Text(stringResource(R.string.message_alerts_open_settings))
        }
    }
}
