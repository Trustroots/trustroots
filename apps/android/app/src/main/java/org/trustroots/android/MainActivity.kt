package org.trustroots.android

import android.os.Bundle
import android.content.Intent
import android.graphics.Color
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.viewModels
import androidx.compose.runtime.CompositionLocalProvider
import org.trustroots.android.api.BROWSER_SIGN_IN_CALLBACK_HOST
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.ui.signin.EmailConfirmationDialog
import org.trustroots.android.ui.signin.EmailConfirmationViewModel
import org.trustroots.android.ui.signin.LocalConfirmedUsername
import org.trustroots.android.notifications.MessageAlerts
import org.trustroots.android.notifications.NostranslationAlerts
import org.trustroots.android.ui.TrustrootsApp
import org.trustroots.android.ui.signin.BrowserSignInLinks
import org.trustroots.android.ui.theme.TrustrootsTheme
import org.trustroots.android.updates.ApkUpdateAlerts

open class MainActivity : ComponentActivity() {
    protected open val apiBaseUrl: String get() = BuildConfig.API_BASE_URL
    private val browserSignInLinks by viewModels<BrowserSignInLinks>()
    private val emailConfirmation by viewModels<EmailConfirmationViewModel>()
    // A verified www.trustroots.org link must never send a token to a custom debug backend.
    protected open val confirmationBaseUrl: String get() = "https://$BROWSER_SIGN_IN_CALLBACK_HOST"
    private val confirmationApi by lazy { MobileApiClient(confirmationBaseUrl) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState == null) emailConfirmation.capture(intent, confirmationApi)
        browserSignInLinks.capture(intent)
        MessageAlerts.captureIntent(intent)
        NostranslationAlerts.captureIntent(intent)
        ApkUpdateAlerts.reconcile(this)
        applyAppearance()
        val backend = apiBaseUrl
        setContent {
            TrustrootsTheme {
                CompositionLocalProvider(LocalConfirmedUsername provides emailConfirmation.confirmedUsername) {
                    TrustrootsApp(apiBaseUrl = backend)
                    EmailConfirmationDialog(emailConfirmation, confirmationApi)
                }
            }
        }
    }

    override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
        super.onConfigurationChanged(newConfig)
        applyAppearance()
    }

    private fun applyAppearance() {
        enableEdgeToEdge(
            statusBarStyle = SystemBarStyle.auto(
                lightScrim = getColor(R.color.trustroots_light_bar_scrim),
                darkScrim = getColor(R.color.trustroots_dark_bar_scrim),
            ),
            navigationBarStyle = SystemBarStyle.auto(
                lightScrim = getColor(R.color.trustroots_light_bar_scrim),
                darkScrim = getColor(R.color.trustroots_dark_bar_scrim),
            ),
        )
        window.setBackgroundDrawableResource(R.color.trustroots_background)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (emailConfirmation.capture(intent, confirmationApi)) return
        if (browserSignInLinks.capture(intent)) return
        setIntent(intent)
        MessageAlerts.captureIntent(intent)
        NostranslationAlerts.captureIntent(intent)
    }
}
