package org.trustroots.android.api

import org.json.JSONObject

/** The link grants access to one action. Keep it out of saved state, navigation keys and logs. */
internal class EmailConfirmationLink private constructor(val token: String) {
    companion object {
        const val PREFIX = "https://www.trustroots.org/confirm-email/"
        // Buttons in signup and reminder emails include UTM parameters. Never pass the query
        // to the API or infer the action from it. The preview decides which account flow applies.
        private val link = Regex(Regex.escape(PREFIX) + """([a-f0-9]{40,1024})(?:\?[^#]*)?""")

        fun parse(url: String): EmailConfirmationLink? =
            link.matchEntire(url)?.let { EmailConfirmationLink(it.groupValues[1]) }
    }
}

internal enum class EmailAction(val method: String, val suffix: String) {
    REVIEW("GET", "/details"),
    CONFIRM("POST", ""),
    CANCEL_CHANGE("POST", "/cancel"),
}

internal sealed interface EmailResult {
    class Review(val currentEmail: String?, val newEmail: String) : EmailResult
    class Confirmed(val username: String?, val mfaRequired: Boolean) : EmailResult
    class Cancelled(val currentEmail: String) : EmailResult
}

internal fun emailResult(action: EmailAction, body: JSONObject): EmailResult = when (action) {
    EmailAction.REVIEW -> EmailResult.Review(
        currentEmail = if (body.getBoolean("signup")) null else body.getString("currentEmail"),
        newEmail = body.getString("newEmail"),
    )
    EmailAction.CONFIRM -> {
        // The confirmation endpoint can also create a browser session. Never import it into the app.
        val mfaRequired = body.optBoolean("mfaRequired")
        val username = if (mfaRequired) null else body.getJSONObject("user").getString("username")
        EmailResult.Confirmed(username, mfaRequired)
    }
    EmailAction.CANCEL_CHANGE -> {
        EmailResult.Cancelled(body.getString("currentEmail").also { require(it.isNotBlank()) })
    }
}
