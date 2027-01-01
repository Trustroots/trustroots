package org.trustroots.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.trustroots.android.api.MessageDraftStore

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class ServerUrlsTest {
    @Test fun requiresHttpsOriginsButAllowsTileDirectories() {
        assertEquals("", serverOverride("  ", false))
        assertEquals("https://host.example", serverOverride(" https://HOST.example:443/ ", false))
        assertEquals("https://host.example:8443", serverOverride("https://host.example:8443", false))
        assertEquals("https://tiles.example/map/", serverOverride("https://tiles.example/map//", true))
        assertNull(serverOverride("https://host.example/path", false))
        for (invalid in listOf(
            "https://bad host", "/relative", "https://host.example:99999", "http://host.example",
            "https://name:password@host.example", "https://host.example?query", "https://host.example#fragment",
        )) {
            assertNull(invalid, serverOverride(invalid, false))
            assertNull(invalid, serverOverride(invalid, true))
        }
    }

    @Test fun keepsExistingDefaultsAndSeparatesDraftsBetweenInstallations() {
        val context = RuntimeEnvironment.getApplication()
        val defaults = ServerUrls.load(context)
        assertEquals(ServerUrls(), defaults)
        assertEquals(BuildConfig.API_BASE_URL, defaults.apiOrigin())
        assertEquals("mobile-session", defaults.preferenceName("mobile-session"))
        MessageDraftStore(context).save("self", "other", "Original draft")
        val custom = ServerUrls("https://host.example", "https://tiles.example/map/")
        custom.save(context)
        assertEquals(custom, ServerUrls.load(context))
        assertEquals(custom.api, custom.website)
        assertNotEquals("mobile-session", custom.preferenceName("mobile-session"))
        assertEquals("", MessageDraftStore(context).load("self", "other"))
        MessageDraftStore(context).save("self", "other", "Other draft")
        defaults.save(context)
        assertEquals("Original draft", MessageDraftStore(context).load("self", "other"))
    }
}
