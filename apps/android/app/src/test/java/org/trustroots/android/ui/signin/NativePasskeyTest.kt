package org.trustroots.android.ui.signin

import android.os.Build
import androidx.credentials.GetCredentialResponse
import androidx.credentials.GetPublicKeyCredentialOption
import androidx.credentials.PasswordCredential
import androidx.credentials.PublicKeyCredential
import androidx.credentials.exceptions.GetCredentialCancellationException
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.trustroots.android.api.MobileApiException

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class NativePasskeyTest {
    private val options = """{"challenge":"fictional-challenge","rpId":"example.test"}"""
    private val unavailable = "Passkey sign-in did not complete."

    @Test
    fun showsPasskeysOnlyOnSupportedDevicesForAnEnrolledAccount() {
        assertFalse(canUseNativePasskey(false, Build.VERSION_CODES.UPSIDE_DOWN_CAKE))
        assertFalse(canUseNativePasskey(true, Build.VERSION_CODES.TIRAMISU))
        assertTrue(canUseNativePasskey(true, Build.VERSION_CODES.UPSIDE_DOWN_CAKE))
    }

    @Test
    fun handsTheServerOptionsAndTheDeviceAssertionThroughUnchanged() = runBlocking {
        val assertion = """{"id":"fictional-passkey"}"""
        val result = requestNativePasskey(options, unavailable) { request ->
            val option = request.credentialOptions.single() as GetPublicKeyCredentialOption
            assertEquals(options, option.requestJson)
            GetCredentialResponse(PublicKeyCredential(assertion))
        }
        assertEquals(assertion, result)
    }

    @Test
    fun cancelledOrUnexpectedCredentialsLeaveCodeEntryAvailable() = runBlocking {
        val cancelled = runCatching {
            requestNativePasskey(options, unavailable) { throw GetCredentialCancellationException() }
        }.exceptionOrNull() as MobileApiException
        assertEquals(unavailable, cancelled.serverMessage)

        val wrongType = runCatching {
            requestNativePasskey(options, unavailable) {
                GetCredentialResponse(PasswordCredential("fictional-owl", "fictional-password"))
            }
        }.exceptionOrNull() as MobileApiException
        assertEquals(unavailable, wrongType.serverMessage)
    }
}
