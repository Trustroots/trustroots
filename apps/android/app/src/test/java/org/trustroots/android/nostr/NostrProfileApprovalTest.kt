package org.trustroots.android.nostr

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test
import org.trustroots.shared.nostr.NostrAccountScope
import org.trustroots.shared.nostr.NostrSigningSession
import org.trustroots.shared.nostr.NostrProfilePairing

class NostrProfileApprovalTest {
    private val now = 1800000000L
    private val client = "1".repeat(64)
    private val identity = "2".repeat(64)
    private val otherKey = "3".repeat(64)
    private val account = NostrAccountScope("https://example.test", "alice")
    private val session = NostrSigningSession().apply { activate(account) }
    private val pairing = NostrProfilePairing(account, client, identity)
    private val destination = "https://example.test/api/users"
    private val challenge = "a".repeat(64)
    private val tags = listOf(listOf("u", destination), listOf("method", "PUT"), listOf("challenge", challenge))

    @Test fun reviewExposesItsDestinationAndApprovalPreservesTheExactEventOnce() {
        val review = requireNotNull(prepare())
        assertEquals(destination, review.destination)
        assertEquals(now + 60, review.expiresAt)
        val event = requireNotNull(review.approve(now + 60, identity))
        assertEquals(27235, event.kind)
        assertEquals(now, event.createdAt)
        assertEquals("", event.content)
        assertEquals(challenge, event.challenge)
        assertEquals(identity, event.signingPublicKey)
        assertEquals(tags, event.tags)
        assertNull(review.approve(now + 60, identity))
    }

    @Test fun keepsTheEventHashProducedByTheProfileClient() {
        // Generated with nostr-tools getEventHash for this synthetic profile challenge.
        val secret = ByteArray(32).apply { this[31] = 1 }
        val pubkey = NostrEventSigner.publicKey(secret)
        val approval = requireNotNull(NostrProfilePairing(account, client, pubkey).prepareReview(
            session, client, pubkey, 27235, now, "", tags, now,
        ))
        val approved = requireNotNull(approval.approve(now, pubkey))
        val event = JSONObject().put("kind", approved.kind).put("created_at", approved.createdAt)
            .put("content", approved.content)
            .put("tags", JSONArray().apply { approved.tags.forEach { put(JSONArray(it)) } })
        val signed = NostrEventSigner.sign(event, secret)
        assertEquals("4fffaa3b45a05e3220a51dd9a47fd038ea8e6b82b1239cc1f4ea9e8cfb0b42b9", signed.getString("id"))
        assertEquals(approved.signingPublicKey, signed.getString("pubkey"))
    }

    @Test fun rejectsAChangedEndpointIncludingQueryOrLookalikeHost() {
        for (url in listOf(
            "http://example.test/api/users",
            "https://example.test.other.example/api/users",
            "https://example.test/api/other",
            "$destination/",
            "$destination?test=1",
            "$destination#preview",
        )) {
            assertNull(prepare(tags = listOf(listOf("u", url)) + tags.drop(1)))
        }
    }

    @Test fun rejectsOtherMethodsMissingDuplicateExtraAndInvalidTags() {
        for (invalid in listOf(
            tags.dropLast(1),
            tags.take(2) + listOf(listOf("payload", challenge)),
            listOf(tags[0], listOf("method", "POST"), tags[2]),
            tags + listOf(listOf("p", client)),
            tags.take(2) + listOf(tags[0]),
            tags.take(2) + listOf(listOf("challenge", "unhashed")),
            tags.take(2) + listOf(listOf("challenge", challenge, "extra")),
            listOf(tags[0], listOf("method", "GET"), tags[2]),
        )) {
            assertNull(prepare(tags = invalid))
        }
        assertNull(prepare(kind = 1))
        assertNull(prepare(content = "unexpected content"))
    }

    @Test fun matchesTheServerClockWindowBothAtReviewAndAtApproval() {
        assertNotNull(prepare(createdAt = now - 60))
        assertNotNull(prepare(createdAt = now + 60))
        assertNull(prepare(createdAt = now - 61))
        assertNull(prepare(createdAt = now + 61))
        assertNull(prepare(createdAt = Long.MIN_VALUE))
        val review = requireNotNull(prepare())
        assertNull(review.approve(now + 61, identity))
        assertNull(review.approve(now, identity)) // An expired decision cannot be retried against a changed clock.
    }

    @Test fun requiresAnActiveAccountAndKeyAndAnAuthenticatedMatchingPeer() {
        assertThrows(IllegalArgumentException::class.java) { NostrProfilePairing(account, "invalid", identity) }
        assertThrows(IllegalArgumentException::class.java) { NostrProfilePairing(account, client, "invalid") }
        assertNull(prepare(peer = otherKey))
        assertNull(prepare(localPublicKey = otherKey))
        session.activate(NostrAccountScope("https://other.example.test", "alice"))
        assertNull(prepare())
        session.activate(NostrAccountScope("https://example.test", "bob"))
        assertNull(prepare())
        session.pause()
        assertNull(prepare())
    }

    @Test fun signOutAndKeyRevisionChangesCancelOnlyThePendingApproval() {
        val beforePause = requireNotNull(prepare())
        session.pause()
        session.activate(account)
        assertNull(beforePause.approve(now, identity))
        val beforeKeyChange = requireNotNull(prepare())
        session.invalidate()
        assertNull(beforeKeyChange.approve(now, identity))
        assertNull(prepare(localPublicKey = otherKey))
        assertFalse(pairing.isRevoked)
        assertNotNull(requireNotNull(prepare()).approve(now, identity))
    }

    @Test fun denialRevocationAndChangingTheKeyAtApprovalAllRejectTheRequest() {
        val denied = requireNotNull(prepare())
        denied.deny()
        assertNull(denied.approve(now, identity))
        assertNull(requireNotNull(prepare()).approve(now, otherKey))

        val revoked = requireNotNull(prepare())
        pairing.revoke()
        assertTrue(pairing.isRevoked)
        assertNull(revoked.approve(now, identity))
        assertNull(prepare())
    }

    @Test fun aMutableTransportPayloadCannotChangeWhatIsApproved() {
        val mutable = tags.map { it.toMutableList() }.toMutableList()
        val approval = requireNotNull(prepare(tags = mutable))
        mutable.first()[1] = "https://example.test/api/other"
        mutable.clear()
        val event = requireNotNull(approval.approve(now, identity))
        assertEquals(tags, event.tags)
        (event.tags[0] as MutableList<String>)[1] = "https://example.test/api/other"
        assertEquals(tags, event.tags)
    }

    private fun prepare(
        peer: String = client,
        localPublicKey: String = identity,
        kind: Int = 27235,
        createdAt: Long = now,
        content: String = "",
        tags: List<List<String>> = this.tags,
    ) = pairing.prepareReview(session, peer, localPublicKey, kind, createdAt, content, tags, now)
}
