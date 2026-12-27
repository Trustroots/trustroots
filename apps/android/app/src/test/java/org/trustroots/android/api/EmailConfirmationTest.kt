package org.trustroots.android.api

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class EmailConfirmationTest {
    @Test fun onlyAcceptsTheIssuedConfirmationLinkShapes() {
        val token = "ab".repeat(20)
        val change = "https://www.trustroots.org/confirm-email/$token"
        val signup = "${change}abcdef?signup=true"
        assertEquals(token, EmailConfirmationLink.parse(change)?.token)
        assertEquals(token + "abcdef", EmailConfirmationLink.parse(signup)?.token)
        val tracking = "utm_source=transactional-email&utm_medium=email&utm_campaign="
        assertEquals(token, EmailConfirmationLink.parse("$change?${tracking}confirm-email")?.token)
        assertEquals(token + "abcdef", EmailConfirmationLink.parse("$signup&${tracking}signup-reminder")?.token)
        assertEquals(token, EmailConfirmationLink.parse("$change?redirect=elsewhere")?.token)
        for (invalid in listOf(
            change.replace("https:", "http:"),
            change.replace("www.", "account@www."),
            change.replace(".org", ".org.other.test"),
            change.replace(".org", ".org:443"),
            change.replace("confirm-email", "mobile-auth/complete"),
            change.dropLast(1),
            "$change/another",
            "$change%2Fdetails",
            "$change#fragment",
            "$change?signup=true#fragment",
            "$change${"a".repeat(985)}",
        )) assertNull(invalid, EmailConfirmationLink.parse(invalid))
    }

    @Test fun distinguishesSignupAndAddressChangesUsingTheServerResponse() {
        val body = JSONObject().put("newEmail", "new@example.test").put("currentEmail", "original@example.test")
        val signup = emailResult(EmailAction.REVIEW, body.put("signup", true)) as EmailResult.Review
        assertNull(signup.currentEmail)
        assertEquals("new@example.test", signup.newEmail)
        val change = emailResult(EmailAction.REVIEW, body.put("signup", false)) as EmailResult.Review
        assertEquals("original@example.test", change.currentEmail)
        val cancelled = emailResult(EmailAction.CANCEL_CHANGE, body) as EmailResult.Cancelled
        assertEquals("original@example.test", cancelled.currentEmail)
        assertTrue(runCatching {
            emailResult(EmailAction.CANCEL_CHANGE, body.put("currentEmail", ""))
        }.isFailure)
    }

    @Test fun successfulConfirmationOnlyExposesTheUsernameWhenAvailable() {
        val body = JSONObject("""{"user":{"username":"quiet-fox"}}""")
        val success = emailResult(EmailAction.CONFIRM, body) as EmailResult.Confirmed
        assertEquals("quiet-fox", success.username)
        assertFalse(success.mfaRequired)
        val mfa = emailResult(EmailAction.CONFIRM, JSONObject().put("mfaRequired", true)) as EmailResult.Confirmed
        assertTrue(mfa.mfaRequired)
        assertNull(mfa.username)
    }
}
