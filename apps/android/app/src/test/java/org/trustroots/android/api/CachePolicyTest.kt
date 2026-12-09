package org.trustroots.android.api

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class CachePolicyTest {
    @Test fun keepsOnlySelectedAuthenticatedReads() {
        assertEquals("map" to 4, cachePolicy("/api/offers?southWestLat=1", "quiet-fox"))
        assertEquals("offer" to 6, cachePolicy("/api/offers/offer-one", "quiet-fox"))
        assertEquals("inbox" to 3, cachePolicy("/api/messages?page=1&limit=50", "quiet-fox"))
        assertEquals("thread" to 12, cachePolicy("/api/messages/member-one?limit=100", "quiet-fox"))
        assertEquals(
            "thread" to 12,
            cachePolicy("/api/messages/member-one?limit=100&includeHostingReplyStatus=true", "quiet-fox"),
        )
        assertEquals("own-profile" to 1, cachePolicy("/api/users/quiet-fox", "quiet-fox"))
        assertEquals("profile" to 8, cachePolicy("/api/users/calm-lynx", "quiet-fox"))
        assertEquals("profile-detail" to 24, cachePolicy("/api/contacts/member-one", "quiet-fox"))
        assertEquals("profile-detail" to 24, cachePolicy("/api/experiences?userTo=member-one", "quiet-fox"))
        assertEquals("profile-detail" to 24, cachePolicy("/api/offers-by/member-one?types=host", "quiet-fox"))
        assertNull(cachePolicy("/api/users?search=someone", "quiet-fox"))
        assertNull(cachePolicy("/api/users/member-one?include=private", "quiet-fox"))
        assertNull(cachePolicy("/api/messages?page=4&limit=50", "quiet-fox"))
        assertNull(cachePolicy("/api/offers", "quiet-fox"))
    }

    @Test fun doesNotCacheUnsupportedThreadLimitsOrNestedProfileRoutes() {
        assertNull(cachePolicy("/api/messages/member-one?limit=50", "quiet-fox"))
        assertNull(cachePolicy("/api/messages/member-one?limit=50&includeHostingReplyStatus=true", "quiet-fox"))
        assertNull(cachePolicy("/api/users/member-one/settings", "quiet-fox"))
    }
}
