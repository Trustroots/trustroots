package org.trustroots.android.ui

import android.location.Address
import android.location.Geocoder
import java.util.Locale
import java.io.File
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import okio.Buffer
import org.trustroots.android.ServerUrls
import org.trustroots.android.ui.hostmap.OfflineCities
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.trustroots.android.ui.hostmap.lookupAndroidPlaces

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE, shadows = [SynchronousNameGeocoderShadow::class])
class AndroidGeocoderAdapterTest {
    @Test fun downloadsOnceWithoutCredentialsAndReusesVerifiedCitiesOffline() {
        val context = RuntimeEnvironment.getApplication()
        val path = "places/cities-20261228.tsv.gz"
        val bytes = File("../../../public/$path").readBytes()
        MockWebServer().use { server ->
            server.enqueue(MockResponse.Builder().body(Buffer().write(bytes)).build())
            server.start()
            ServerUrls(api = server.url("/").toString()).save(context)
            val index = OfflineCities()
            val places = lookupAndroidPlaces(context, "lisbon", 1, index)
            assertEquals("Lisbon, Portugal", places.single().getAddressLine(0))
            assertEquals(38.72, places.single().latitude, 0.1)
            val request = server.takeRequest()
            assertEquals("/$path", request.url.encodedPath)
            assertEquals(null, request.url.query)
            assertEquals(null, request.headers["Authorization"])
            assertEquals(null, request.headers["Cookie"])
            assertEquals(1, server.requestCount)
        }
        SynchronousNameGeocoderShadow.unavailable = true
        val offline = OfflineCities("http://127.0.0.1:1")
        val results = lookupAndroidPlaces(context, "Sao Paulo", 1, offline)
        assertEquals("São Paulo, Brazil", results.single().getAddressLine(0))
    }

    @Test fun rejectsInvalidDownloadAndAvoidsRetryingOnEveryKeystroke() {
        val context = RuntimeEnvironment.getApplication()
        MockWebServer().use { server ->
            server.enqueue(MockResponse(body = "not a city index"))
            server.start()
            val index = OfflineCities(server.url("/").toString())
            assertEquals(0, index.search(context, "Unknown", 3).size)
            assertEquals(0, index.search(context, "Unknown place", 3).size)
            assertEquals(1, server.requestCount)
            assertEquals(false, File(context.noBackupFilesDir, "cities-20261228.tsv.gz").exists())
        }
    }

    @Test fun ignoresInvalidQueriesAndRanksExactMatchesBeforeLimitedPrefixes() {
        val context = RuntimeEnvironment.getApplication()
        val file = File(context.noBackupFilesDir, "cities-20261228.tsv.gz")
        val rows = listOf(
            "Bayport, Example\tBayport\t10\t20",
            "Bayview, Example\tBayview\t11\t21",
            "Bayton, Example\tBayton\t12\t22",
            "Bay, Example\tBay\t13\t23",
        )
        file.outputStream().use { output ->
            java.util.zip.GZIPOutputStream(output).bufferedWriter().use { it.write(rows.joinToString("\n")) }
        }
        val digest = java.security.MessageDigest.getInstance("SHA-256").digest(file.readBytes())
            .joinToString("") { "%02x".format(it) }
        val index = OfflineCities("http://127.0.0.1:1", digest)
        assertEquals(emptyList<Address>(), index.search(context, "  ", 2))
        assertEquals(emptyList<Address>(), index.search(context, "Bay", 0))
        assertEquals(listOf("Bay, Example", "Bayport, Example"),
            index.search(context, " bay ", 2).map { it.getAddressLine(0) })
        file.delete()
        assertEquals("Bayview, Example", index.search(context, "Bayview", 1).single().getAddressLine(0))
    }

    @Test fun rejectsServerErrorsAndOversizedDownloadsAfterCorruptCache() {
        val context = RuntimeEnvironment.getApplication()
        val file = File(context.noBackupFilesDir, "cities-20261228.tsv.gz")
        file.writeText("damaged")
        MockWebServer().use { server ->
            server.enqueue(MockResponse(code = 503))
            server.enqueue(MockResponse.Builder().body(Buffer().write(ByteArray(1_000_001))).build())
            server.start()
            repeat(2) {
                val index = OfflineCities(server.url("/").toString())
                assertEquals(emptyList<Address>(), index.search(context, "Bay", 2))
                assertEquals("damaged", file.readText())
            }
            assertEquals(2, server.requestCount)
        }
    }

    @Test fun unsupportedGeocoderStillReturnsVerifiedResultsWhenCacheCannotBeWritten() {
        val app = RuntimeEnvironment.getApplication()
        val blocked = File(app.cacheDir, "not-a-directory").apply { writeText("occupied") }
        val context = object : android.content.ContextWrapper(app) {
            override fun getNoBackupFilesDir(): File = blocked
        }
        SynchronousNameGeocoderShadow.unsupported = true
        MockWebServer().use { server ->
            val bytes = File("../../../public/places/cities-20261228.tsv.gz").readBytes()
            server.enqueue(MockResponse.Builder().body(Buffer().write(bytes)).build())
            server.start()
            val index = OfflineCities(server.url("/").toString())
            assertEquals("Lisbon, Portugal", lookupAndroidPlaces(context, "Lisbon", 1, index).single().getAddressLine(0))
            assertEquals("occupied", blocked.readText())
        }
    }

    @Before fun resetShadow() = SynchronousNameGeocoderShadow.reset()

    @After fun clearShadow() = SynchronousNameGeocoderShadow.reset()

    @Test fun passesQueryAndLimitToAndroidGeocoderAndReturnsItsPlaces() {
        val fictionalAddress = Address(Locale.UK).apply {
            latitude = 51.5
            longitude = -0.12
            setAddressLine(0, "Fictional Harbour")
        }
        SynchronousNameGeocoderShadow.results = mutableListOf(fictionalAddress)

        val result = lookupAndroidPlaces(
            RuntimeEnvironment.getApplication(),
            "Fictional Harbour",
            3,
        )

        assertEquals("Fictional Harbour", SynchronousNameGeocoderShadow.lastQuery)
        assertEquals(3, SynchronousNameGeocoderShadow.lastMaxResults)
        assertEquals(1, result.size)
        assertSame(fictionalAddress, result.single())
    }
}

@Implements(Geocoder::class)
class SynchronousNameGeocoderShadow {
    @Implementation
    fun getFromLocationName(locationName: String, maxResults: Int): MutableList<Address>? {
        lastQuery = locationName
        lastMaxResults = maxResults
        if (unsupported) throw UnsupportedOperationException()
        if (unavailable) throw java.io.IOException("No provider")
        return results
    }

    companion object {
        var unsupported = false
        var unavailable = false
        var results: MutableList<Address> = mutableListOf()
        var lastQuery: String? = null
        var lastMaxResults: Int? = null

        fun reset() {
            unsupported = false
            unavailable = false
            results = mutableListOf()
            lastQuery = null
            lastMaxResults = null
        }
    }
}
