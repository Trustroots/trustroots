package org.trustroots.android.ui.hostmap

import androidx.annotation.StringRes
import org.osmdroid.tileprovider.tilesource.XYTileSource
import org.trustroots.android.R
import org.trustroots.android.OSM_TILES
import okio.ByteString.Companion.encodeUtf8

/** Tile imagery and its attribution must always select the same provider. */
internal class HostMapTiles(val source: XYTileSource, @StringRes val attribution: Int)

internal fun hostMapTiles(mapboxToken: String, tileBase: String = ""): HostMapTiles = if (tileBase.isEmpty() && mapboxToken.isNotBlank()) {
    HostMapTiles(
        XYTileSource(
            "Mapbox Streets", 0, 19, 256, ".png?access_token=$mapboxToken",
            arrayOf("https://api.mapbox.com/styles/v1/mapbox/streets-v11/tiles/256/"),
        ),
        R.string.screen_mapbox_attribution,
    )
} else {
    HostMapTiles(
        XYTileSource(
            if (tileBase.isEmpty()) "OpenStreetMap" else "OSM-${tileBase.encodeUtf8().sha256().hex()}", 0, 19, 256, ".png",
            arrayOf(tileBase.ifEmpty { OSM_TILES }),
        ),
        R.string.screen_openstreetmap_attribution,
    )
}
