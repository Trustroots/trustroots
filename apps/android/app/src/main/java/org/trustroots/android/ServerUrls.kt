package org.trustroots.android

import android.content.Context
import java.net.URI
import org.trustroots.android.ui.common.SharedNavigationLinks
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okio.ByteString.Companion.encodeUtf8

internal const val OSM_TILES = "https://tile.openstreetmap.org/"

// Empty overrides follow the build defaults, including local debug builds.
internal data class ServerUrls(val api: String = "", val tiles: String = "") {
    fun apiOrigin(default: String = BuildConfig.API_BASE_URL) = api.ifEmpty { default }

    val website get() = apiOrigin(SharedNavigationLinks.SITE_URL)

    fun preferenceName(name: String) =
        if (api.isEmpty()) name else "$name-${api.encodeUtf8().sha256().hex()}"

    fun save(context: Context) {
        preferences(context).edit().putString("api", api).putString("tiles", tiles).apply()
    }

    companion object {
        private fun preferences(context: Context) =
            context.getSharedPreferences("server-urls", Context.MODE_PRIVATE)

        fun load(context: Context): ServerUrls = with(preferences(context)) {
            ServerUrls(getString("api", null).orEmpty(), getString("tiles", null).orEmpty())
        }
    }
}

/** Accept HTTPS origins for the API and optional path prefixes for XYZ tile servers. */
internal fun serverOverride(input: String, tileServer: Boolean): String? {
    val value = input.trim()
    if (value.isEmpty()) return ""
    val uri = runCatching { URI(value) }.getOrNull() ?: return null
    if (uri.host == null || uri.rawUserInfo != null || uri.rawQuery != null || uri.rawFragment != null) return null
    val url = value.toHttpUrlOrNull() ?: return null
    if (!url.isHttps) return null
    if (tileServer) return url.toString().trimEnd('/') + "/"
    if (uri.rawPath.isNotEmpty() && uri.rawPath != "/") return null
    return url.toString().trimEnd('/')
}
