package org.trustroots.android.ui.hostmap

import android.content.Context
import android.location.Address
import android.os.SystemClock
import android.util.AtomicFile
import java.io.File
import java.io.IOException
import java.security.MessageDigest
import java.util.Locale
import java.util.concurrent.TimeUnit
import java.util.zip.GZIPInputStream
import okhttp3.OkHttpClient
import okhttp3.Request
import org.trustroots.android.ServerUrls

/** A public, versioned download with no session headers or search terms. Called on Dispatchers.IO. */
internal class OfflineCities(
    private val baseUrl: String? = null,
    private val checksum: String = "4aa9fab996b3da68cb8f442224f2d9eb2cfdec2731f762535bdc5561a32f6b33",
) {
    private val filename = "cities-20261228.tsv.gz"
    private val client by lazy {
        OkHttpClient.Builder().followRedirects(false).callTimeout(15, TimeUnit.SECONDS).build()
    }
    private var loaded: List<String>? = null
    private var retryAfter = 0L

    private fun verified(bytes: ByteArray): Boolean =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) } == checksum

    private fun download(context: Context): ByteArray {
        val origin = baseUrl ?: ServerUrls.load(context).apiOrigin()
        val request = Request.Builder().url("${origin.trimEnd('/')}/places/$filename").build()
        return client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("City index unavailable")
            val source = response.body.source()
            if (source.request(1_000_001)) throw IOException("City index too large")
            source.readByteArray().also { if (!verified(it)) throw IOException("Invalid city index") }
        }
    }

    @Synchronized
    private fun load(context: Context): List<String> {
        loaded?.let { return it }
        if (SystemClock.elapsedRealtime() < retryAfter) return emptyList()
        val file = AtomicFile(File(context.noBackupFilesDir, filename))
        val cached = try { file.readFully().takeIf(::verified) } catch (_: IOException) { null }
        val bytes = cached ?: try {
            download(context)
        } catch (_: IOException) {
            // Avoid retrying on every keystroke during an outage.
            retryAfter = SystemClock.elapsedRealtime() + 30_000
            return emptyList()
        }
        if (cached == null) {
            var stream: java.io.FileOutputStream? = null
            try {
                stream = file.startWrite()
                stream.write(bytes)
                file.finishWrite(stream)
            } catch (_: IOException) {
                file.failWrite(stream) // Still use the verified data in memory.
            }
        }
        return GZIPInputStream(bytes.inputStream()).reader(Charsets.UTF_8).use { it.readLines() }
            .also { loaded = it }
    }

    // Population order breaks ties between names.
    fun search(context: Context, query: String, limit: Int): List<Address> {
        val name = query.trim()
        if (name.isEmpty() || limit <= 0) return emptyList()
        val exact = mutableListOf<String>()
        val prefixes = mutableListOf<String>()
        for (row in load(context)) {
            val alias = row.indexOf('\t') + 1
            if (!row.startsWith(name, ignoreCase = true) && !row.startsWith(name, alias, ignoreCase = true)) continue
            if (row.substringBefore(", ").equals(name, true) ||
                row.substring(alias, row.indexOf('\t', alias)).equals(name, true)
            ) {
                exact.add(row)
                if (exact.size == limit) break
            } else if (prefixes.size < limit) prefixes.add(row)
        }
        return (exact + prefixes).take(limit).map { row ->
            val (label, _, lat, lon) = row.split('\t')
            Address(Locale.ROOT).apply {
                setAddressLine(0, label)
                latitude = lat.toDouble()
                longitude = lon.toDouble()
            }
        }
    }
}
