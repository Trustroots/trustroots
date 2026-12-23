package org.trustroots.android.api

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.time.Instant
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread
import kotlinx.coroutines.runBlocking
import mockwebserver3.MockResponse
import mockwebserver3.MockWebServer
import org.json.JSONObject
import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Test

class MobileApiClientTest {
    @Test
    fun ignoresInvalidDashboardPinsAndDefaultsMissingListsAndNames() {
        val empty = parseDashboardConnections(JSONObject())
        assertTrue(empty.recent.isEmpty())
        assertTrue(empty.pins.isEmpty())

        val dashboard = parseDashboardConnections(JSONObject("""
            {
              "recent": [null, {"username":"quiet-fox","displayName":"Quiet Fox","activity":"today"}],
              "hosts": [
                {"username":"missing-location"},
                {"username":"invalid-latitude","location":[null,0]},
                {"username":"invalid-longitude","location":[0,"east"]},
                {"username":"too-far-north","location":[86,0]},
                {"username":"too-far-south","location":[-86,0]},
                {"username":"too-far-east","location":[0,181]},
                {"username":"too-far-west","location":[0,-181]},
                {"username":"quiet-fox","location":[41.15,-8.61]}
              ],
              "meetings": [{"username":"calm-wren","displayName":"Calm Wren","location":[48.86,2.35]}]
            }
        """.trimIndent()))

        assertEquals("today", dashboard.recent.single().activity)
        assertEquals(listOf("quiet-fox", "Calm Wren"), dashboard.pins.map { it.connection.name })
        assertEquals(listOf(41.15, 48.86), dashboard.pins.map { it.latitude })
        assertEquals(listOf(-8.61, 2.35), dashboard.pins.map { it.longitude })
        assertEquals(listOf(true, false), dashboard.pins.map { it.hosting })
    }

    @Test
    fun rejectsMissingKeyFieldsAndOtherMembersDuringNostrProfileOperations() {
        val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), accessToken = "example-access")
        for (profile in listOf(
            """{"username":"quiet-fox"}""",
            """{"username":"another-member","nostrNpub":null}""",
        )) {
            val (result, request) = withApiResponse(200, """{"profile":$profile}""") { baseURL ->
                runBlocking { MobileApiClient(baseURL).linkedNostrKey(session) }
            }
            assertTrue(result.exceptionOrNull() is IllegalStateException)
            assertEquals("GET /api/mobile/v0/profiles/quiet-fox HTTP/1.1", request.line)
        }
        val (result, request) = withApiResponse(200, """{"username":"another-member","nostrNpub":null}""") { baseURL ->
            runCatching { runBlocking { MobileApiClient(baseURL).updateNostrProfile(session, null, null) } }
        }
        assertTrue(result.exceptionOrNull() is IllegalStateException)
        assertEquals("PUT /api/mobile/v0/profile HTTP/1.1", request.line)
        assertEquals("", JSONObject(request.body).getString("nostrNpub"))
        assertFalse(JSONObject(request.body).has("nostrProof"))
    }

    @Test
    fun preservesTheBearerResourceContractForEveryMemberFeature() {
        val routes = listOf(
            Triple("/api/mobile/v0/auth/signout", "POST", "/api/mobile/v0/auth/signout"),
            Triple("/api/users?limit=50", "GET", "/api/mobile/v0/users?limit=50"),
            Triple("/api/users", "POST", "/api/mobile/v0/users"),
            Triple("/api/users/memberships", "GET", "/api/mobile/v0/memberships"),
            Triple("/api/users/unified-push", "POST", "/api/mobile/v0/users/unified-push"),
            Triple("/api/users/mini/member-one", "GET", "/api/mobile/v0/members/member-one"),
            Triple("/api/messages?page=2", "GET", "/api/mobile/v0/messages?page=2"),
            Triple("/api/offers-by/member-one?types=host", "GET", "/api/mobile/v0/offers-by/member-one?types=host"),
            Triple("/api/offers", "POST", "/api/mobile/v0/offers"),
            Triple("/api/offers/offer-one", "PUT", "/api/mobile/v0/offers/offer-one"),
            Triple("/api/blocked-users", "GET", "/api/mobile/v0/blocked-users"),
            Triple("/api/blocked-users/quiet-fox", "PUT", "/api/mobile/v0/blocked-users/quiet-fox"),
            Triple("/api/contacts/member-one", "GET", "/api/mobile/v0/contacts/member-one"),
            Triple("/api/experiences?userTo=member-one", "GET", "/api/mobile/v0/experiences?userTo=member-one"),
            Triple("/api/nostr/author-visibility?pubkey=example", "GET", "/api/nostr/author-visibility?pubkey=example"),
            Triple("/api/support", "POST", "/api/mobile/v0/support"),
        )
        routes.forEach { (path, method, expected) ->
            assertEquals("$method $path", expected, mobileApiPath(path, method, null))
        }
        assertEquals("/api/mobile/v0/account", mobileApiPath("/api/users", "PUT", "{\"newsletter\":true}"))
        assertEquals("/api/mobile/v0/profile", mobileApiPath("/api/users", "PUT", null))
        assertEquals("/api/mobile/v0/profile", mobileApiPath("/api/users", "PUT", "invalid-json"))
    }

    @Test
    fun selectsBearerCredentialsAndAvatarRoutesWhileRetainingLegacySessions() {
        val legacy = MemberSession("connect.sid=example", MobileMember("quiet-fox", "Quiet Fox"))
        val bearer = legacy.copy(accessToken = "example-access", refreshToken = "example-refresh")
        assertEquals("connect.sid=example", legacy.credentialKey)
        assertEquals("example-access", bearer.credentialKey)
        val api = MobileApiClient("https://example.invalid")
        assertEquals("https://example.invalid/api/users/member-one/avatar?size=128", api.avatarURL("member-one").toString())
        assertEquals("https://example.invalid/api/users/member-one/avatar?size=64", api.avatarURL("member-one", 64, legacy).toString())
        assertEquals("https://example.invalid/api/mobile/v0/members/member-one/avatar?size=64", api.avatarURL("member-one", 64, bearer).toString())
        assertEquals(legacy, runBlocking { api.refresh(legacy) }.getOrThrow())
    }

    @Test
    fun readsBearerProfileEnvelopesAndSignsOutTheMobileSession() {
        val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), "example-access", "example-refresh")
        val (profile, profileRequest) = withApiResponse(200, """{"profile":{"username":"quiet-fox","displayName":"Quiet Fox"}}""") { baseURL ->
            runBlocking { MobileApiClient(baseURL).profile(session, "quiet-fox") }
        }
        assertEquals("Quiet Fox", profile.getOrThrow().displayName)
        assertEquals("GET /api/mobile/v0/profiles/quiet-fox HTTP/1.1", profileRequest.line)
        val (bareProfile, _) = withApiResponse(200, """{"username":"quiet-fox","displayName":"Quiet Fox"}""") { baseURL ->
            runBlocking { MobileApiClient(baseURL).profile(session, "quiet-fox") }
        }
        assertEquals("Quiet Fox", bareProfile.getOrThrow().displayName)
        val (malformedProfile, _) = withApiResponse(200, "invalid-json") { baseURL ->
            runBlocking { MobileApiClient(baseURL).profile(session, "quiet-fox") }
        }
        assertTrue(malformedProfile.isFailure)
        val (member, _) = withApiResponse(200, """{"_id":"member-one","username":"quiet-fox","displayName":"Quiet Fox"}""") { baseURL ->
            runBlocking { MobileApiClient(baseURL).messageMember(session, "member-one") }
        }
        assertEquals("member-one", member.getOrThrow().id)
        val (result, request) = withApiResponse(200, "{}") { baseURL ->
            runBlocking { MobileApiClient(baseURL).signOut(session) }
        }
        result.getOrThrow()
        assertEquals("POST /api/mobile/v0/auth/signout HTTP/1.1", request.line)
        assertTrue(request.headers.any { it.equals("Authorization: Bearer example-access", ignoreCase = true) })
        assertFalse(request.headers.any { it.startsWith("Cookie:", ignoreCase = true) })
    }

    @Test
    fun mapsCookieApiRequestsToBearerResourceRoutes() {
        assertEquals("/api/mobile/v0/contact-by/member?limit=5", mobileApiPath("/api/contact-by/member?limit=5", "GET", null))
        assertEquals("/api/mobile/v0/members?search=quiet-fox&limit=50", mobileApiPath("/api/users?search=quiet-fox&limit=50", "GET", null))
        assertEquals("/api/mobile/v0/profiles/quiet-fox", mobileApiPath("/api/users/quiet-fox", "GET", null))
        assertEquals("/api/mobile/v0/circles/travellers/members", mobileApiPath("/api/tribes/travellers/members", "GET", null))
        assertEquals("/api/mobile/v0/messages/steady-heron", mobileApiPath("/api/messages/steady-heron", "GET", null))
        assertEquals("/api/mobile/v0/account/password", mobileApiPath("/api/users/password", "POST", "{}"))
        assertEquals("/api/mobile/v0/memberships/circle-id", mobileApiPath("/api/users/memberships/circle-id", "DELETE", null))
    }

    @Test
    fun mapsAccountAndProfileUpdatesSeparately() {
        assertEquals("/api/mobile/v0/account", mobileApiPath("/api/users", "PUT", "{\"email\":\"member@example.invalid\"}"))
        assertEquals("/api/mobile/v0/profile", mobileApiPath("/api/users", "PUT", "{\"displayName\":\"Quiet Fox\"}"))
    }

    @Test
    fun fetchesHostingContextWithBearerCredentials() {
        val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), "example-access")
        val (result, request) = withApiResponse(
            200,
            """{"description":"A quiet room","acknowledgementRequired":true}""",
        ) { baseURL ->
            runBlocking { MobileApiClient(baseURL).hostingContext(session, "member-one") }
        }
        assertEquals(HostingContext("A quiet room", true), result.getOrThrow())
        assertEquals("GET /api/mobile/v0/messages-hosting?userTo=member-one HTTP/1.1", request.line)
        assertTrue(request.headers.any { it.equals("Authorization: Bearer example-access", ignoreCase = true) })
    }

    @Test
    fun readsBlockedHistoryThroughBearerRoutesAndOnlyPaginatesOnNextLink() {
        val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), "example-access")
        val peer = """{"_id":"bird","username":"tiny-bird","displayName":"Tiny Bird","hasConversation":true}"""
        val (list, listRequest) = withApiResponse(200, """[$peer,{"_id":"other"}]""") { baseURL ->
            runBlocking { MobileApiClient(baseURL).blockedMembers(session) }
        }
        assertEquals("GET /api/mobile/v0/blocked-users HTTP/1.1", listRequest.line)
        assertEquals(listOf(true, false), list.getOrThrow().map { it.hasConversation })

        val outgoing = """{"_id":"welcome","content":"Hello","userFrom":{"username":"quiet-fox"},"userTo":$peer}"""
        val page = """{"readOnly":true,"hasUnansweredHostingMessage":false,"messages":[$outgoing]}"""
        val (result, request) = withApiResponse(200, page, listOf("""Link: </api/messages/bird?page=3>; rel="next" """)) { baseURL ->
            runBlocking { MobileApiClient(baseURL).conversation(session, "bird", 2) }
        }
        assertEquals("GET /api/mobile/v0/messages/bird?limit=100&includeHostingReplyStatus=true&page=2 HTTP/1.1", request.line)
        assertTrue(result.getOrThrow().readOnly)
        assertEquals("tiny-bird", result.getOrThrow().messages.single().recipient?.username)
        assertEquals(3, result.getOrThrow().nextPage)
        val (normal, _) = withApiResponse(200, """{"hasUnansweredHostingMessage":false,"messages":[]}""") { baseURL ->
            runBlocking { MobileApiClient(baseURL).conversation(session, "bird") }
        }
        assertEquals(ConversationPage(emptyList(), false), normal.getOrThrow())
    }

    @Test
    fun rejectsConversationResponseThatIsNeitherAnArrayNorAnObject() {
        val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), "example-access")
        val (result, _) = withApiResponse(200, "\"unexpected conversation response\"") { baseURL ->
            runBlocking { MobileApiClient(baseURL).conversation(session, "member-one") }
        }

        val failure = result.exceptionOrNull()
        assertTrue(failure is org.json.JSONException)
        assertEquals("Invalid conversation page", failure?.message)
    }

    @Test
    fun sendsAndDecodesOptionalHostingDetails() {
        val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), "example-access")
        val details = HostingDetails(2, "2027-04-01", "2027-04-04")
        val (result, request) = withApiResponse(
            200,
            """{"_id":"message-one","content":"Hello","userFrom":{"username":"quiet-fox"},"hostingDetails":{"guests":2,"arrival":"2027-04-01","departure":"2027-04-04"}}""",
        ) { baseURL ->
            runBlocking { MobileApiClient(baseURL).sendMessage(session, "member-one", "Hello", details, true) }
        }
        val body = JSONObject(request.body)
        assertEquals("POST /api/mobile/v0/messages HTTP/1.1", request.line)
        assertTrue(body.getBoolean("hostingDescriptionAcknowledged"))
        val sentDetails = body.getJSONObject("hostingDetails")
        assertEquals(details.guests, sentDetails.getInt("guests"))
        assertEquals(details.arrival, sentDetails.getString("arrival"))
        assertEquals(details.departure, sentDetails.getString("departure"))
        assertEquals(details, result.getOrThrow().hostingDetails)
    }

    @Test
    fun retainsTheServerCodeWhenHostingAcknowledgementIsRequired() {
        val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), "example-access")
        val (result, request) = withApiResponse(
            400,
            """{"error":"hosting-description-acknowledgement-required","message":"Please acknowledge."}""",
        ) { baseURL ->
            runBlocking { MobileApiClient(baseURL).sendMessage(session, "member-one", "Hello", HostingDetails(1)) }
        }
        val failure = result.exceptionOrNull() as MobileApiException
        assertEquals("hosting-description-acknowledgement-required", failure.code)
        assertEquals("Please acknowledge.", failure.serverMessage)
        val body = JSONObject(request.body)
        assertFalse(body.has("hostingDescriptionAcknowledged"))
        assertEquals(1, body.getJSONObject("hostingDetails").length())
    }

    @Test
    fun rejectsInvalidHostingDetailsBeforeSending() {
        val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), "example-access")
        val result = runBlocking {
            MobileApiClient("https://example.invalid").sendMessage(session, "member-one", "Hello", HostingDetails(0))
        }
        assertEquals("Enter a guest count from 1 to 100.", result.exceptionOrNull()?.message)
    }

    @Test
    fun parsesMemberSearchAndProfileFields() {
        val members = parseMembers(JSONArray("""[{"_id":"member-one","username":"quiet-fox","displayName":"Quiet Fox","locationLiving":"Leeds","languages":["en"],"member":[{"tribe":{"_id":"circle-one","slug":"travellers","label":"Travellers","image":true,"count":12}}]}]"""))
        assertEquals("member-one", members.single().id)
        assertEquals("Leeds", members.single().location)
        assertEquals(listOf("en"), members.single().languages)
        assertEquals("Travellers", members.single().circles.single().label)
    }

    @Test
    fun selectsOtherConversationMemberAndParsesMessages() {
        val threads = parseThreads(JSONArray("""[{"_id":"thread-one","message":{"excerpt":"Hello"},"read":false,"userFrom":{"_id":"mine","username":"quiet-fox"},"userTo":{"_id":"other","username":"steady-heron","displayName":"Steady Heron"}}]"""), "quiet-fox")
        assertEquals("other", threads.single().otherMember.id)
        assertEquals("Steady Heron", threads.single().otherMember.displayName)
        assertFalse(threads.single().read)
        assertEquals(null, threads.single().updatedAt)
        val messages = parseMessages(JSONArray("""[{"_id":"message-one","content":"Hello","userFrom":{"username":"quiet-fox"}}]"""))
        assertEquals("Hello", messages.single().content)
    }

    @Test
    fun resolvesConversationRecipientThroughAuthenticatedMiniUserEndpoint() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (result, request) = withApiResponse(
            status = 200,
            responseBody = """{"_id":"member-owl","username":"steady-owl","displayName":"Steady Owl"}""",
        ) { baseURL ->
            runBlocking { MobileApiClient(baseURL).messageMember(session, "member-owl") }
        }

        assertEquals(ConversationRecipient("member-owl", "steady-owl", "Steady Owl"), result.getOrThrow())
        assertEquals("GET /api/users/mini/member-owl HTTP/1.1", request.line)
        assertTrue(request.headers.any { it.equals("Cookie: connect.sid=session-value", ignoreCase = true) })
    }

    @Test
    fun resolvesConversationRecipientWhenMiniUserHasNoUsername() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (result, _) = withApiResponse(
            status = 200,
            responseBody = """{"_id":"member-owl","displayName":"A fictional traveller"}""",
        ) { baseURL ->
            runBlocking { MobileApiClient(baseURL).messageMember(session, "member-owl") }
        }

        assertEquals(ConversationRecipient("member-owl", null, "A fictional traveller"), result.getOrThrow())
    }

    @Test
    fun rejectsBlankConversationRecipientIDBeforeOpeningAConnection() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))

        val result = runBlocking {
            MobileApiClient("http://127.0.0.1:1").messageMember(session, "  \t ")
        }

        assertEquals(IllegalArgumentException::class.java, result.exceptionOrNull()?.javaClass)
    }

    @Test
    fun rejectsMiniUserResponseWithoutCanonicalMemberID() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (result, request) = withApiResponse(
            status = 200,
            responseBody = """{"username":"steady-owl","displayName":"Steady Owl"}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).messageMember(session, "anonymous-member-id") } }

        assertEquals(IllegalArgumentException::class.java, result.exceptionOrNull()?.javaClass)
        assertEquals("GET /api/users/mini/anonymous-member-id HTTP/1.1", request.line)
    }

    @Test
    fun rejectsMiniUserResponseWithBlankCanonicalMemberID() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (result, request) = withApiResponse(
            status = 200,
            responseBody = """{"_id":"   ","username":"steady-owl","displayName":"Steady Owl"}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).messageMember(session, "anonymous-member-id") } }

        assertEquals(IllegalArgumentException::class.java, result.exceptionOrNull()?.javaClass)
        assertEquals("GET /api/users/mini/anonymous-member-id HTTP/1.1", request.line)
    }

    @Test
    fun usesTheOtherConversationDirectionAndDefaultsMissingThreadFields() {
        val threads = parseThreads(
            JSONArray(
                """[{"_id":"thread-two","updated":"invalid","userFrom":{"username":"calm-lynx"},"userTo":{"username":"quiet-fox"},"message":"unexpected","read":"unexpected"}]""",
            ),
            "quiet-fox",
        )

        assertEquals("calm-lynx", threads.single().otherMember.username)
        assertEquals("", threads.single().excerpt)
        assertTrue(threads.single().read)
        assertEquals(null, threads.single().updatedAt)
    }

    @Test
    fun parsesThreadLastMessageTime() {
        val threads = parseThreads(JSONArray("""[{"_id":"thread-one","updated":"2025-02-03T04:05:06Z","userFrom":{"username":"quiet-fox"},"userTo":{"username":"steady-heron"}}]"""), "quiet-fox")
        assertEquals(java.time.Instant.parse("2025-02-03T04:05:06Z").toEpochMilli(), threads.single().updatedAt)
    }

    @Test
    fun parsesMapCoordinatesAndHostDetails() {
        val offers = parseMapOffers(JSONObject("""{"features":[{"properties":{"id":"offer-one","type":"host","status":"maybe"},"geometry":{"coordinates":[-9.1,38.7]}},{"properties":{"id":"invalid"},"geometry":{"coordinates":[200,38.7]}}]}"""))
        assertEquals(1, offers.size)
        assertEquals(38.7, offers.single().latitude, 0.0001)
        assertEquals("maybe", offers.single().status)
        val host = parseHostOffer(JSONObject("""{"_id":"offer-one","status":"yes","description":"A spare room","maxGuests":2,"meetingStatus":"maybe","volunteering":true,"user":{"_id":"member-one","username":"quiet-fox","displayName":"Quiet Fox"}}"""))
        assertEquals("Quiet Fox", host.user.displayName)
        assertEquals(2, host.maxGuests)
        assertEquals("maybe", host.meetingStatus)
        assertTrue(host.volunteering)
    }

    @Test
    fun parsesCircleList() {
        val circles = parseCircles(JSONArray("""[{"_id":"circle-one","slug":"travellers","label":"Travellers","count":12,"description":"Meet people","image":true,"color":"#123456"}]"""))
        assertEquals("Travellers", circles.single().label)
        assertEquals(12, circles.single().count)
        assertTrue(circles.single().image)
        assertEquals("#123456", circles.single().color)
    }

    @Test
    fun parsesCircleMemberGroupsAndSkipsMembersWithoutUsernames() {
        val groups = parseCircleMemberGroups(
            JSONObject(
                """{"contacts":[{"_id":"member-one","username":"quiet-fox","displayName":"Quiet Fox"},{"_id":"no-username"}],"recommenders":[{"_id":"member-two","username":"steady-heron","displayName":"Steady Heron"}],"active":[{"_id":"member-three","username":"calm-lynx","displayName":"Calm Lynx"}]}""",
            ),
        )

        assertEquals(listOf("quiet-fox"), groups.contacts.map { it.username })
        assertEquals(listOf("steady-heron"), groups.recommenders.map { it.username })
        assertEquals(listOf("calm-lynx"), groups.active.map { it.username })
        assertEquals("Quiet Fox", groups.contacts.single().displayName)
    }

    @Test
    fun loadsCircleMemberGroupsFromAuthenticatedNativeRoute() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (result, request) = withApiResponse(
            status = 200,
            responseBody = """{"contacts":[],"recommenders":[],"active":[]}""",
        ) { baseURL ->
            runBlocking { MobileApiClient(baseURL).circleMembers(session, "quiet-harbour") }
        }

        assertEquals(CircleMemberGroups(emptyList(), emptyList(), emptyList()), result.getOrThrow())
        assertEquals("GET /api/tribes/quiet-harbour/members HTTP/1.1", request.line)
        assertTrue(request.headers.any { it.equals("Cookie: connect.sid=session-value", ignoreCase = true) })
    }

    @Test
    fun parsesHostingInformation() {
        val offer = parseAccommodationOffer(
            JSONObject(
                """{"_id":"offer-host","status":"maybe","meetingStatus":"no","volunteering":true,"description":"<p>A sofa</p>","noOfferDescription":"Away","maxGuests":1,"showOnlyInMyCircles":true,"location":[51.5,-0.12]}""",
            ),
        )
        assertEquals("offer-host", offer.id)
        assertEquals("maybe", offer.status)
        assertEquals("no", offer.meetingStatus)
        assertTrue(offer.volunteering)
        assertEquals(1, offer.maxGuests)
        assertTrue(offer.showOnlyInMyCircles)
        assertEquals(51.5, offer.latitude!!, 0.0001)
        assertEquals(-0.12, offer.longitude!!, 0.0001)

        val malformedLocation = parseAccommodationOffer(
            JSONObject("""{"location":["unexpected",40.5]}"""),
        )
        assertNull(malformedLocation.latitude)
        assertNull(malformedLocation.meetingStatus)
        assertFalse(malformedLocation.volunteering)
        assertEquals(40.5, malformedLocation.longitude!!, 0.0001)
    }

    @Test
    fun skipsMapFeaturesWithUnexpectedCoordinateLengthsAndUsesOfferDefaults() {
        val offers = parseMapOffers(
            JSONObject(
                """{"features":[{"properties":{"id":"offer-one"},"geometry":{"coordinates":[-9.1,38.7]}},{"properties":{"id":"short"},"geometry":{"coordinates":[1]}}]}""",
            ),
        )

        assertEquals(1, offers.size)
        assertEquals("host", offers.single().type)
        assertEquals("yes", offers.single().status)
    }

    @Test
    fun parsesAccountDetails() {
        val details = parseAccountDetails(
            JSONObject(
                """{"username":"quiet-fox","displayName":"Quiet Fox","email":"quiet@example.test","emailTemporary":"pending@example.test","newsletter":true}""",
            ),
        )
        assertEquals("quiet-fox", details.username)
        assertEquals("quiet@example.test", details.email)
        assertEquals("pending@example.test", details.emailTemporary)
        assertTrue(details.newsletter)
    }

    @Test
    fun parsesContactsAndPublicReferences() {
        val contacts = parseContacts(JSONArray("""[{"_id":"contact-one","user":{"_id":"member-two","username":"calm-lynx","displayName":"Calm Lynx"}}]"""))
        val references = parseReferences(JSONArray("""[{"_id":"reference-one","userFrom":{"_id":"member-two","username":"calm-lynx","displayName":"Calm Lynx"},"feedbackPublic":"A thoughtful guest","response":{"feedbackPublic":"Thank you"}}]"""))
        assertEquals("Calm Lynx", contacts.single().user.displayName)
        assertEquals("A thoughtful guest", references.single().feedback)
        assertEquals("Thank you", references.single().response)
        val relationship = parseContactRelationship(
            JSONObject("""{"_id":"contact-nine","confirmed":true}"""),
        )
        assertEquals("contact-nine", relationship.id)
        assertTrue(relationship.confirmed)
    }

    @Test
    fun preservesReferenceHostingRolesWithoutInferringMissingRoles() {
        val references = parseReferences(JSONArray("""[
            {"_id":"guest","userFrom":{"username":"quiet-fox"},"recommend":"yes","interactions":{"guest":true,"host":false}},
            {"_id":"host","userFrom":{"username":"steady-heron"},"recommend":"no","interactions":{"guest":false,"host":true}},
            {"_id":"both","userFrom":{"username":"calm-lynx"},"interactions":{"guest":true,"host":true}},
            {"_id":"missing","userFrom":{"username":"wandering-owl"}},
            {"_id":"empty","userFrom":{"username":"gentle-badger"},"interactions":{}},
            {"_id":"invalid","userFrom":{"username":"bright-wren"},"interactions":null}
        ]"""))
        assertEquals(listOf(true, false, true, false, false, false), references.map { it.authorWasGuest })
        assertEquals(listOf(false, true, true, false, false, false), references.map { it.authorWasHost })
        assertEquals(listOf("yes", "no", null, null, null, null), references.map { it.recommendation })
    }

    @Test
    fun skipsMalformedContactAndReferenceRows() {
        val contacts = parseContacts(
            JSONArray(
                """["unexpected",null,{"_id":"missing-user"},{"_id":"blank-user","user":"unexpected"},{"_id":"   ","user":{"username":"quiet-fox"}},{"_id":"contact-one","user":{"username":"quiet-fox"}}]""",
            ),
        )
        val references = parseReferences(
            JSONArray(
                """["unexpected",null,{"_id":"missing-author"},{"_id":"bad-author","userFrom":12},{"_id":"   ","userFrom":{"username":"quiet-fox"}},{"_id":"reference-one","userFrom":{"username":"quiet-fox"}}]""",
            ),
        )

        assertEquals(listOf("contact-one"), contacts.map { it.id })
        assertEquals(listOf("reference-one"), references.map { it.id })
    }

    @Test
    fun appliesMemberAndCircleFallbacksToUnexpectedOptionalFields() {
        val member = parseMember(
            JSONObject(
                """{"id":"member-fallback","username":"quiet-fox","displayName":"  ","locationFrom":"North Ridge","languages":{"unexpected":"shape"},"member":[null,{"tribe":"unexpected"},{"tribe":{"id":"circle-fallback","slug":"travellers","label":"Travellers","count":"unexpected","image":"unexpected"}},{"tribe":{"_id":"missing-slug","label":"Incomplete"}}]}""",
            ),
        )
        val circles = parseCircles(
            JSONArray(
                """[{"_id":"missing-slug","label":"Incomplete"},{"_id":"missing-label","slug":"travellers"},{"id":"circle-two","slug":"wanderers","label":"Wanderers","count":"unexpected","image":"unexpected"}]""",
            ),
        )

        assertEquals("member-fallback", member.id)
        assertEquals("quiet-fox", member.displayName)
        assertEquals("North Ridge", member.location)
        assertEquals("North Ridge", member.locationFrom)
        assertEquals(emptyList<String>(), member.languages)
        assertEquals(listOf("circle-fallback"), member.circles.map { it.id })
        assertEquals(0, member.circles.single().count)
        assertFalse(member.circles.single().image)
        assertEquals(listOf("circle-two"), circles.map { it.id })
    }

    @Test
    fun profileEndpointUsesCanonicalMemberAliasesAndLocationFallbacks() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val result = withApiResponse(
            status = 200,
            responseBody = """{"id":"profile-alias-id","username":"calm-lynx","displayName":"  ","locationLiving":" ","locationFrom":"Fictional Hills","languages":null,"member":null,"seen":"2026-07-01T12:30:00Z","replyRate":"82%","replyTime":"4 hours"}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).profile(session, "calm-lynx") } }.first

        val profile = result.getOrThrow()
        assertEquals("profile-alias-id", profile.id)
        assertEquals("calm-lynx", profile.displayName)
        assertEquals("Fictional Hills", profile.location)
        assertEquals("Fictional Hills", profile.locationFrom)
        assertEquals(emptyList<String>(), profile.languages)
        assertEquals(emptyList<String>(), profile.circles)
        assertEquals(Instant.parse("2026-07-01T12:30:00Z").toEpochMilli(), profile.lastActiveAtMillis)
        assertEquals("82%", profile.replyRate)
        assertEquals("4 hours", profile.replyTime)
    }

    @Test
    fun skipsMissingBlankAndMalformedProfileActivityStatistics() {
        val absent = parseMember(JSONObject("""{"username":"quiet-fox"}"""))
        assertNull(absent.lastActiveAtMillis)
        assertNull(absent.replyRate)
        assertNull(absent.replyTime)

        val blankAndMalformed = parseMember(
            JSONObject(
                """{"username":"quiet-fox","seen":"not a timestamp","replyRate":"  ","replyTime":""}""",
            ),
        )
        assertNull(blankAndMalformed.lastActiveAtMillis)
        assertNull(blankAndMalformed.replyRate)
        assertNull(blankAndMalformed.replyTime)

        val wrongTypes = parseMember(
            JSONObject("""{"username":"quiet-fox","replyRate":0,"replyTime":false}"""),
        )
        assertNull(wrongTypes.replyRate)
        assertNull(wrongTypes.replyTime)

        val nullValues = parseMember(
            JSONObject("""{"username":"quiet-fox","seen":null,"replyRate":null,"replyTime":null}"""),
        )
        assertNull(nullValues.lastActiveAtMillis)
        assertNull(nullValues.replyRate)
        assertNull(nullValues.replyTime)
    }

    @Test
    fun defaultsOptionalAccountFieldsWithBlankOrUnexpectedValues() {
        val account = parseAccountDetails(
            JSONObject(
                """{"username":"quiet-fox","displayName":"  ","email":null,"emailTemporary":"  ","newsletter":"unexpected"}""",
            ),
        )

        assertEquals("quiet-fox", account.displayName)
        assertEquals("", account.email)
        assertNull(account.emailTemporary)
        assertFalse(account.newsletter)
    }

    @Test
    fun parsesMessageCreationTime() {
        val message = parseMessage(JSONObject("""{"_id":"message-one","content":"Hello","created":"2026-09-24T14:30:00.000Z","userFrom":{"username":"calm-lynx"}}"""))
        assertTrue(message.createdAt != null)

        val invalidTimestamp = parseMessage(
            JSONObject("""{"_id":"message-two","content":"Hello","created":"not a date","userFrom":{"username":"calm-lynx"}}"""),
        )
        assertNull(invalidTimestamp.createdAt)
    }
    @Test
    fun classifiesAuthenticationFailures() {
        assertTrue(MobileApiException(401, "Signed out").isAuthenticationFailure)
        assertFalse(MobileApiException(403, "Forbidden").isAuthenticationFailure)
        assertFalse(MobileApiException(500, "Unavailable").isAuthenticationFailure)
    }

    @Test
    fun parsesMobileSession() {
        val session = mobileSessionFrom(
            JSONObject(
                """
                {
                  "accessToken": "access-token",
                  "refreshToken": "refresh-token",
                  "member": {
                    "username": "river-otter",
                    "displayName": "River Otter"
                  }
                }
                """.trimIndent(),
            ),
        )

        assertEquals("access-token", session.accessToken)
        assertEquals("refresh-token", session.refreshToken)
        assertEquals("river-otter", session.member.username)
        assertEquals("River Otter", session.member.displayName)
    }

    @Test
    fun doesNotTreatPreAuthCookieOnMfaChallengeAsMemberSession() = runBlocking {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        var requests = 0
        server.createContext("/api/mobile/v0/auth/signin") { exchange ->
            requests += 1
            val (status, body) = if (requests == 1) {
                429 to """{"signinChallenge":{"token":"fictional-challenge","difficulty":14}}"""
            } else {
                202 to """{"username":"quiet-fox","displayName":"Quiet Fox","public":true,"mfaRequired":true,"challenge":"pre-auth-challenge"}"""
            }
            exchange.responseHeaders.add("Content-Type", "application/json")
            if (requests == 2) {
                exchange.responseHeaders.add("Set-Cookie", "connect.sid=pre-auth-session; Path=/; HttpOnly")
            }
            val response = body.toByteArray()
            exchange.sendResponseHeaders(status, response.size.toLong())
            exchange.responseBody.use { it.write(response) }
        }
        server.start()

        try {
            val result = MobileApiClient("http://127.0.0.1:${server.address.port}")
                .signIn("quiet-fox", "fictional-password")
            val error = result.exceptionOrNull()
            val mobileError = error as? MobileApiException

            assertEquals("Proof retry failed: ${error?.message}", 2, requests)
            assertTrue("An MFA challenge must not produce a member session", result.isFailure)
            assertTrue(mobileError != null)
            assertEquals(202, mobileError?.statusCode)
            assertTrue(mobileError?.message.orEmpty().contains("browser", ignoreCase = true))
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun rejectsMfaMarkerEvenWhenResponseStatusIsSuccessful() = runBlocking {
        val server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/api/mobile/v0/auth/signin") { exchange ->
            exchange.responseHeaders.add("Content-Type", "application/json")
            exchange.responseHeaders.add("Set-Cookie", "connect.sid=pre-auth-session; Path=/; HttpOnly")
            val body = """{"username":"quiet-fox","displayName":"Quiet Fox","public":true,"mfaRequired":true,"challenge":"pre-auth-challenge"}"""
                .toByteArray()
            exchange.sendResponseHeaders(200, body.size.toLong())
            exchange.responseBody.use { it.write(body) }
        }
        server.start()

        try {
            val result = MobileApiClient("http://127.0.0.1:${server.address.port}")
                .signIn("quiet-fox", "fictional-password")
            val error = result.exceptionOrNull() as? MobileApiException

            assertTrue("An MFA marker must not produce a member session", result.isFailure)
            assertEquals(202, error?.statusCode)
            assertTrue(error?.message.orEmpty().contains("browser", ignoreCase = true))
        } finally {
            server.stop(0)
        }
    }

    @Test
    fun selectsMemberSessionFromMultipleResponseCookies() {
        val sessionCookie = sessionCookieFrom(
            mapOf(
                "set-cookie" to listOf(
                    "_passenger_route=route-value; Path=/; Secure",
                    "connect.sid=session-value; Path=/; HttpOnly",
                ),
            ),
        )

        assertEquals("connect.sid=session-value", sessionCookie)
    }

    @Test
    fun usesUsernameWhenDisplayNameIsAbsent() {
        val member = mobileMemberFrom(JSONObject("""{"username":"quiet-fox"}"""))

        assertEquals("quiet-fox", member.username)
        assertEquals("quiet-fox", member.displayName)
    }

    @Test
    fun usesUsernameWhenDisplayNameIsBlank() {
        val member = mobileMemberFrom(
            JSONObject("""{"username":"steady-heron","displayName":""}"""),
        )

        assertEquals("steady-heron", member.displayName)
    }

    @Test
    fun acceptsHttpsAndLocalEmulatorApiOrigins() {
        assertEquals(
            "https://www.trustroots.org",
            secureApiBaseURL("https://www.trustroots.org/"),
        )
        assertEquals(
            "http://10.0.2.2:13001",
            secureApiBaseURL("http://10.0.2.2:13001"),
        )
    }

    @Test
    fun rejectsRemoteCleartextAndNonOriginApiAddresses() {
        assertThrows(IllegalArgumentException::class.java) {
            secureApiBaseURL("http://api.example.test")
        }
        assertThrows(IllegalArgumentException::class.java) {
            secureApiBaseURL("https://member:secret@api.example.test")
        }
        assertThrows(IllegalArgumentException::class.java) {
            secureApiBaseURL("https://api.example.test/mobile?token=secret")
        }
        assertThrows(IllegalArgumentException::class.java) {
            secureApiBaseURL("https://api.example.test/mobile")
        }
    }

    @Test fun encodesAvatarIdentifiersAndUsesTheDefaultThumbnailSize() {
        val api = MobileApiClient("https://api.example.test/")
        assertEquals(
            "https://api.example.test/api/users/member%2Fone/avatar?size=128",
            api.avatarURL("member/one").toString(),
        )
    }

    @Test fun readsCircleMembershipIdentifiersAndSkipsIncompleteReferences() {
        val session = MemberSession("connect.sid=fictional", MobileMember("quiet-fox", "Quiet Fox"))
        val (result, request) = withApiResponse(
            200,
            """[{"tribe":{"_id":"circle-one"}},{"tribe":{"id":"circle-two"}},{"tribe":{}},{"tribe":null},{}]""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).circleMemberships(session) } }
        assertEquals(setOf("circle-one", "circle-two"), result.getOrThrow())
        assertEquals("GET /api/users/memberships HTTP/1.1", request.line)
    }

    @Test
    fun signsInWithJsonAndKeepsOnlyTheMemberSessionCookie() {
        val (result, request) = withApiResponse(
            status = 200,
            responseBody = """{"username":"quiet-fox","displayName":"Quiet Fox"}""",
            responseHeaders = listOf(
                "Set-Cookie: _passenger_route=route-value; Path=/; Secure",
                "Set-Cookie: connect.sid=session-value; Path=/; HttpOnly",
            ),
        ) { baseURL ->
            runBlocking { MobileApiClient(baseURL).signIn("quiet-fox", "fictional password") }
        }

        val session = result.getOrThrow()
        assertEquals("connect.sid=session-value", session.cookieHeader)
        assertEquals("Quiet Fox", session.member.displayName)
        assertEquals("POST /api/mobile/v0/auth/signin HTTP/1.1", request.line)
        assertTrue(request.headers.any { it.equals("X-Trustroots-Request: 1", ignoreCase = true) })
        assertTrue(request.headers.any { it.equals("Content-Type: application/json", ignoreCase = true) })
        assertEquals(
            "quiet-fox",
            JSONObject(request.body).getString("username"),
        )
        assertEquals("fictional password", JSONObject(request.body).getString("password"))
    }

    @Test
    fun signsInWithBearerCredentialsWithoutKeepingBrowserCookies() {
        val (result, request) = withApiResponse(
            status = 200,
            responseBody = """{"accessToken":"access-value","refreshToken":"refresh-value","member":{"username":"examplemember","displayName":"Example Member"}}""",
            responseHeaders = listOf("Set-Cookie: connect.sid=unused; Path=/; HttpOnly"),
        ) { baseURL ->
            runBlocking { MobileApiClient(baseURL).signIn("examplemember", "fictional password") }
        }

        val session = result.getOrThrow()
        assertEquals("", session.cookieHeader)
        assertEquals("access-value", session.accessToken)
        assertEquals("refresh-value", session.refreshToken)
        assertEquals("Example Member", session.member.displayName)
        assertEquals("POST /api/mobile/v0/auth/signin HTTP/1.1", request.line)
    }

    @Test fun preservesTheStructuredBrowserSignInRequirement() {
        val (result, request) = withApiResponse(
            403,
            """{"code":"web_sign_in_required","message":"Complete authentication on the web.","mfaRequired":true}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).signIn("fictional-owl", "fictional-password") } }
        val error = result.exceptionOrNull() as MobileApiException
        assertEquals("POST /api/mobile/v0/auth/signin HTTP/1.1", request.line)
        assertEquals(403, error.statusCode)
        assertEquals("web_sign_in_required", error.code)
        assertEquals("Complete authentication on the web.", error.serverMessage)
    }

    @Test fun retainsNativeMfaChallengeWithoutCreatingASession() {
        val challenge = "a".repeat(64)
        val (result, request) = withApiResponse(
            409,
            """{"code":"native_mfa_required","challenge":"$challenge","passkeyAvailable":true}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).signIn("fictional-owl", "fictional-password") } }
        val pending = result.exceptionOrNull() as NativeMfaRequired
        assertEquals(challenge, pending.challenge)
        assertTrue(pending.passkeyAvailable)
        assertEquals("android", JSONObject(request.body).getString("nativeMfaPlatform"))
    }

    @Test fun rejectsUnrecognisedOrMalformedNativeMfaChallenges() {
        for ((code, challenge) in listOf(
            "native_mfa_required" to "invalid",
            "unrelated_conflict" to "a".repeat(64),
        )) {
            val (result, _) = withApiResponse(
                409,
                """{"code":"$code","challenge":"$challenge","passkeyAvailable":true}""",
            ) { baseURL -> runBlocking { MobileApiClient(baseURL).signIn("fictional-owl", "fictional-password") } }
            assertEquals(409, (result.exceptionOrNull() as MobileApiException).statusCode)
        }
    }

    @Test fun opensPasskeyOptionsAndVerifiesOnlyCompleteBearerSessions() {
        val challenge = "a".repeat(64)
        val (options, optionsRequest) = withApiResponse(
            200,
            """{"ceremonyId":"fictional-ceremony","options":{"challenge":"fictional-passkey-challenge"}}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).mobilePasskeyOptions(challenge) } }
        assertEquals("fictional-ceremony", options.getString("ceremonyId"))
        assertEquals("POST /api/mobile/v0/auth/mfa/options HTTP/1.1", optionsRequest.line)
        assertEquals(challenge, JSONObject(optionsRequest.body).getString("challenge"))

        val payload = JSONObject().put("ceremonyId", "fictional-ceremony")
            .put("response", JSONObject().put("id", "fictional-key"))
        for (incomplete in listOf(
            """{"refreshToken":"fictional-refresh","member":{"username":"fictional-owl"}}""",
            """{"accessToken":"","refreshToken":"fictional-refresh","member":{"username":"fictional-owl"}}""",
            """{"accessToken":"fictional-access","member":{"username":"fictional-owl"}}""",
            """{"accessToken":"fictional-access","refreshToken":"","member":{"username":"fictional-owl"}}""",
        )) {
            val (result, verification) = withApiResponse(
                200,
                incomplete,
            ) { baseURL -> runBlocking { MobileApiClient(baseURL).verifyMobileMfa(challenge, "passkey", payload) } }
            assertEquals(ApiFailureKind.MISSING_SESSION, (result.exceptionOrNull() as MobileApiException).failureKind)
            assertEquals("POST /api/mobile/v0/auth/mfa/passkey HTTP/1.1", verification.line)
            assertEquals(challenge, JSONObject(verification.body).getString("challenge"))
        }

        val (success, codeRequest) = withApiResponse(
            200,
            """{"accessToken":"fictional-access","refreshToken":"fictional-refresh","member":{"username":"fictional-owl"}}""",
        ) { baseURL -> runBlocking {
            MobileApiClient(baseURL).verifyMobileMfa(challenge, "code", JSONObject().put("code", "123456"))
        } }
        assertEquals("fictional-access", success.getOrThrow().accessToken)
        assertEquals("POST /api/mobile/v0/auth/mfa/code HTTP/1.1", codeRequest.line)
        assertEquals("123456", JSONObject(codeRequest.body).getString("code"))
    }

    @Test fun exchangesTheBrowserCodeForAScopedBearerSession() {
        val (result, request) = withApiResponse(
            200,
            """{"accessToken":"fictional-access","refreshToken":"fictional-refresh","member":{"username":"fictional-owl"}}""",
            responseHeaders = listOf("Set-Cookie: connect.sid=unneeded; Path=/"),
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).exchangeBrowserSignInCode("fictional-code", "fictional-verifier") } }
        val session = result.getOrThrow()
        assertEquals("POST /api/mobile/v0/auth/browser/exchange HTTP/1.1", request.line)
        val body = JSONObject(request.body)
        assertEquals("fictional-code", body.getString("code"))
        assertEquals("fictional-verifier", body.getString("codeVerifier"))
        assertEquals("android", body.getString("platform"))
        assertEquals("fictional-access", session.accessToken)
        assertEquals("fictional-refresh", session.refreshToken)
        assertEquals("", session.cookieHeader)
        assertNotNull(session.localSessionId)
    }

    @Test fun browserCodeExchangeRejectsIncompleteSessionsAndRedirects() {
        for (incomplete in listOf(
            """{"accessToken":"","refreshToken":"fictional-refresh","member":{"username":"fictional-owl"}}""",
            """{"accessToken":null,"refreshToken":"fictional-refresh","member":{"username":"fictional-owl"}}""",
            """{"accessToken":"fictional-access","refreshToken":"","member":{"username":"fictional-owl"}}""",
            """{"accessToken":"fictional-access","member":{"username":"fictional-owl"}}""",
        )) {
            val (result, _) = withApiResponse(200, incomplete) { baseURL ->
                runBlocking { MobileApiClient(baseURL).exchangeBrowserSignInCode("fictional-code", "fictional-verifier") }
            }
            assertEquals(ApiFailureKind.MISSING_SESSION, (result.exceptionOrNull() as MobileApiException).failureKind)
        }
        MockWebServer().use { server ->
            server.enqueue(MockResponse(code = 307, headers = okhttp3.Headers.headersOf("Location", "/other")))
            server.start()
            val result = runBlocking {
                MobileApiClient(server.url("/").toString()).exchangeBrowserSignInCode("fictional-code", "fictional-verifier")
            }
            assertEquals(307, (result.exceptionOrNull() as MobileApiException).statusCode)
            assertEquals(1, server.requestCount)
        }
    }

    @Test
    fun solvesTheSignInChallengeAndRetriesTheBearerEndpointOnce() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse(code = 429, body = signInChallengeResponse))
            server.enqueue(MockResponse(
                body = """{"accessToken":"example-access","refreshToken":"example-refresh","member":{"username":"quiet-fox","displayName":"Quiet Fox"}}""",
            ))
            server.start()
            val session = runBlocking {
                MobileApiClient(server.url("/").toString()).signIn("quiet-fox", "fictional password")
            }.getOrThrow()

            assertEquals("example-access", session.accessToken)
            assertEquals("example-refresh", session.refreshToken)
            val initial = requireNotNull(server.takeRequest(5, TimeUnit.SECONDS))
            val retried = requireNotNull(server.takeRequest(5, TimeUnit.SECONDS))
            assertEquals("/api/mobile/v0/auth/signin", initial.target)
            assertEquals(initial.target, retried.target)
            assertFalse(JSONObject(requireNotNull(initial.body).utf8()).has("signinProof"))
            val body = JSONObject(requireNotNull(retried.body).utf8())
            assertEquals("quiet-fox", body.getString("username"))
            assertEquals("fictional password", body.getString("password"))
            assertEquals("fictional-challenge", body.getJSONObject("signinProof").getString("token"))
            assertEquals(13049L, body.getJSONObject("signinProof").getLong("solution"))
        }
    }

    @Test
    fun doesNotRetryAgainWhenTheChallengeResponseRepeats() {
        MockWebServer().use { server ->
            repeat(2) { server.enqueue(MockResponse(code = 429, body = signInChallengeResponse)) }
            server.start()
            val result = runBlocking {
                MobileApiClient(server.url("/").toString()).signIn("quiet-fox", "fictional password")
            }

            val error = result.exceptionOrNull() as MobileApiException
            assertEquals(429, error.statusCode)
            assertEquals(ApiFailureKind.SIGN_IN_REJECTED, error.failureKind)
            assertEquals(2, server.requestCount)
        }
    }

    @Test
    fun keepsOrdinaryRateLimitErrorsWithoutRetrying() {
        for ((body, message) in listOf(
            """{"message":"Try again later."}""" to "Try again later.",
            "not JSON" to null,
        )) {
            val (result, _) = withApiResponse(status = 429, responseBody = body) { baseURL ->
                runBlocking { MobileApiClient(baseURL).signIn("quiet-fox", "fictional password") }
            }

            val error = result.exceptionOrNull() as MobileApiException
            assertEquals(429, error.statusCode)
            assertEquals(ApiFailureKind.SIGN_IN_REJECTED, error.failureKind)
            assertEquals(message, error.serverMessage)
        }
    }

    @Test
    fun rejectsSignInChallengesOutsideTheSupportedFormat() {
        for ((token, difficulty) in listOf("" to 14, "x".repeat(2049) to 14, "token" to 13)) {
            val error = assertThrows(MobileApiException::class.java) {
                runBlocking { solveSigninChallenge(token, difficulty) }
            }
            assertEquals("Sign-in check was invalid. Please try again later.", error.serverMessage)
        }
    }

    @Test
    fun boundsTheSignInChallengeByTheSearchSpaceAndTimeLimit() {
        val exhausted = assertThrows(MobileApiException::class.java) {
            runBlocking { solveSigninChallenge("fictional-challenge", 14, maximumSolution = 0) }
        }
        assertEquals("Sign-in check could not be completed. Please try again.", exhausted.serverMessage)

        val timeout = assertThrows(MobileApiException::class.java) {
            runBlocking { solveSigninChallenge("fictional-challenge", 14, timeoutMillis = 0) }
        }
        assertEquals("Sign-in check timed out. Please try again.", timeout.serverMessage)
    }

    private val signInChallengeResponse =
        """{"signinChallenge":{"token":"fictional-challenge","difficulty":14}}"""

    @Test
    fun sendsBearerCredentialsOnMappedResourcesWithoutBrowserCookies() {
        val session = MemberSession(
            cookieHeader = "connect.sid=unused",
            member = MobileMember("examplemember", "Example Member"),
            accessToken = "access-value",
            refreshToken = "refresh-value",
        )
        val (result, request) = withApiResponse(200, "[]") { baseURL ->
            runBlocking { MobileApiClient(baseURL).circleMemberships(session) }
        }

        assertTrue(result.getOrThrow().isEmpty())
        assertEquals("GET /api/mobile/v0/memberships HTTP/1.1", request.line)
        assertTrue(request.headers.any { it.equals("Authorization: Bearer access-value", ignoreCase = true) })
        assertFalse(request.headers.any { it.startsWith("Cookie:", ignoreCase = true) })
    }

    @Test
    fun refreshesAndReturnsRotatedBearerCredentials() {
        val session = MemberSession(
            cookieHeader = "",
            member = MobileMember("examplemember", "Example Member"),
            accessToken = "old-access",
            refreshToken = "old-refresh",
        )
        val (result, request) = withApiResponse(
            200,
            """{"accessToken":"new-access","refreshToken":"new-refresh","member":{"username":"examplemember","displayName":"Example Member"}}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).refresh(session) } }

        assertEquals("new-access", result.getOrThrow().accessToken)
        assertEquals("new-refresh", result.getOrThrow().refreshToken)
        assertEquals("POST /api/mobile/v0/auth/refresh HTTP/1.1", request.line)
        assertEquals("old-refresh", JSONObject(request.body).getString("refreshToken"))
        assertFalse(request.headers.any { it.startsWith("Cookie:", ignoreCase = true) })
    }

    @Test
    fun reportsSignInRejectionKindWithoutInventingFallbackMessage() {
        val (result, _) = withApiResponse(
            status = 401,
            responseBody = "not JSON",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).signIn("quiet-fox", "fictional password") } }

        val error = result.exceptionOrNull() as MobileApiException
        assertEquals(ApiFailureKind.SIGN_IN_REJECTED, error.failureKind)
        assertNull(error.serverMessage)
        assertNull(error.message)
    }

    @Test
    fun preservesSignInServerMessageWithSignInFailureKind() {
        val (result, _) = withApiResponse(
            status = 401,
            responseBody = """{"message":"A fictional sign-in response."}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).signIn("quiet-fox", "fictional password") } }

        val error = result.exceptionOrNull() as MobileApiException
        assertEquals(ApiFailureKind.SIGN_IN_REJECTED, error.failureKind)
        assertEquals("A fictional sign-in response.", error.serverMessage)
        assertEquals("A fictional sign-in response.", error.message)
    }

    @Test
    fun reportsMissingSessionAsContextFreeFailure() {
        val (result, _) = withApiResponse(
            status = 200,
            responseBody = """{"username":"quiet-fox","displayName":"Quiet Fox"}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).signIn("quiet-fox", "fictional password") } }

        val error = result.exceptionOrNull() as MobileApiException
        assertEquals(ApiFailureKind.MISSING_SESSION, error.failureKind)
        assertNull(error.serverMessage)
        assertNull(error.message)
    }

    @Test
    fun reportsAuthenticationStatusAndContextFreeFailureKindFromMalformedErrorBody() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (result, request) = withApiResponse(status = 401, responseBody = "not JSON") { baseURL ->
            runBlocking { MobileApiClient(baseURL).accountDetails(session) }
        }

        val error = result.exceptionOrNull() as MobileApiException
        assertTrue(error.isAuthenticationFailure)
        assertNull(error.serverMessage)
        assertEquals(ApiFailureKind.REQUEST_REJECTED, error.failureKind)
        assertNull(error.message)
        assertEquals("GET /api/users/quiet-fox HTTP/1.1", request.line)
        assertTrue(request.headers.any { it.equals("Cookie: connect.sid=session-value", ignoreCase = true) })
        assertFalse(request.headers.any { it.startsWith("X-Trustroots-Request:", ignoreCase = true) })
    }

    @Test
    fun preservesServerErrorMessagesAndUsesKindForBlankMessages() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (specificResult, _) = withApiResponse(
            status = 403,
            responseBody = """{"message":"This fictional account cannot access the page."}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).accountDetails(session) } }
        val (blankResult, _) = withApiResponse(
            status = 503,
            responseBody = """{"message":"   "}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).accountDetails(session) } }

        val specificError = specificResult.exceptionOrNull() as MobileApiException
        val blankError = blankResult.exceptionOrNull() as MobileApiException
        assertEquals(403, specificError.statusCode)
        assertEquals("This fictional account cannot access the page.", specificError.serverMessage)
        assertEquals(ApiFailureKind.REQUEST_REJECTED, specificError.failureKind)
        assertEquals(503, blankError.statusCode)
        assertNull(blankError.serverMessage)
        assertEquals(ApiFailureKind.REQUEST_REJECTED, blankError.failureKind)
        assertNull(blankError.message)
    }

    @Test
    fun emptyErrorResponsePreservesStatusWithoutInventingAServerMessage() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (result, request) = withApiResponse(status = 503, responseBody = "") { baseURL ->
            runBlocking { MobileApiClient(baseURL).accountDetails(session) }
        }

        val error = result.exceptionOrNull() as MobileApiException
        assertEquals(503, error.statusCode)
        assertNull(error.serverMessage)
        assertNull(error.message)
        assertEquals("GET /api/users/quiet-fox HTTP/1.1", request.line)
    }

    @Test
    fun rejectsMalformedOrIncompleteSuccessfulJsonResponses() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val malformed = withApiResponse(status = 200, responseBody = "not JSON") { baseURL ->
            runBlocking { MobileApiClient(baseURL).profile(session, "calm-lynx") }
        }.first
        val incomplete = withApiResponse(status = 200, responseBody = "{}") { baseURL ->
            runBlocking { MobileApiClient(baseURL).profile(session, "calm-lynx") }
        }.first

        assertFalse(malformed.isSuccess)
        assertFalse(malformed.exceptionOrNull() is MobileApiException)
        assertFalse(incomplete.isSuccess)
        assertFalse(incomplete.exceptionOrNull() is MobileApiException)
    }

    @Test
    fun rejectsUnexpectedSuccessfulResponseShapes() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val contacts = withApiResponse(status = 200, responseBody = "{}") { baseURL ->
            runBlocking { MobileApiClient(baseURL).contacts(session, "member-one") }
        }.first
        val nostrVisibility = withApiResponse(status = 200, responseBody = """{"linkedPubkeys":"unexpected"}""") { baseURL ->
            runBlocking {
                MobileApiClient(baseURL).visibleNostrAuthors(
                    session,
                    setOf("a".repeat(64)),
                )
            }
        }.first

        assertFalse(contacts.isSuccess)
        assertFalse(contacts.exceptionOrNull() is MobileApiException)
        assertFalse(nostrVisibility.isSuccess)
        assertFalse(nostrVisibility.exceptionOrNull() is MobileApiException)
    }

    @Test
    fun rejectsInvalidMapCoordinatesInSuccessfulResponses() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val result = withApiResponse(
            status = 200,
            responseBody = """{"features":[{"properties":{"id":"offer-one"},"geometry":{"coordinates":["unexpected",38.7]}}]}""",
        ) { baseURL ->
            runBlocking {
                MobileApiClient(baseURL).searchOffers(session, -10.0, -15.0, 60.0, 5.0)
            }
        }.first

        assertFalse(result.isSuccess)
        assertFalse(result.exceptionOrNull() is MobileApiException)
    }

    @Test
    fun requiresAMemberSessionCookieAfterSuccessfulSignIn() {
        val (result, request) = withApiResponse(
            status = 200,
            responseBody = """{"username":"quiet-fox","displayName":"Quiet Fox"}""",
            responseHeaders = listOf("Set-Cookie: _passenger_route=route-value; Path=/; Secure"),
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).signIn("quiet-fox", "fictional password") } }

        val failure = result.exceptionOrNull() as? MobileApiException
        assertNotNull(failure)
        assertEquals(ApiFailureKind.MISSING_SESSION, failure?.failureKind)
        assertNull(failure?.serverMessage)
        assertNull(failure?.message)
        assertEquals("POST /api/mobile/v0/auth/signin HTTP/1.1", request.line)
    }

    @Test
    fun treatsMissingContactRelationshipAsAnUnconfirmedContact() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (result, request) = withApiResponse(status = 404, responseBody = "{}") { baseURL ->
            runBlocking { MobileApiClient(baseURL).contactWith(session, "member two") }
        }

        assertEquals(ContactRelationship(id = null, confirmed = false), result.getOrThrow())
        assertEquals("GET /api/contact-by/member+two HTTP/1.1", request.line)
    }

    @Test
    fun propagatesContactLookupFailuresOtherThanNotFound() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val result = withApiResponse(
            status = 503,
            responseBody = """{"message":"The fictional contact service is unavailable."}""",
        ) { baseURL ->
            runBlocking { MobileApiClient(baseURL).contactWith(session, "member-one") }
        }.first

        val error = result.exceptionOrNull() as MobileApiException
        assertEquals(503, error.statusCode)
        assertEquals("The fictional contact service is unavailable.", error.message)
    }

    @Test
    fun signsOutWithTheExplicitCsrfHeaderAndSessionCookie() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (result, request) = withApiResponse(status = 204, responseBody = "") { baseURL ->
            runBlocking { MobileApiClient(baseURL).signOut(session) }
        }

        assertTrue(result.isSuccess)
        assertEquals("POST /api/auth/signout HTTP/1.1", request.line)
        assertTrue(request.headers.any { it.equals("X-Trustroots-Request: 1", ignoreCase = true) })
        assertTrue(request.headers.any { it.equals("Cookie: connect.sid=session-value", ignoreCase = true) })
    }

    @Test
    fun readsEnabledAndDisabledMessagePushConfiguration() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (disabled, disabledRequest) = withApiResponse(
            status = 200,
            responseBody = """{"enabled":false,"publicKey":"unused-key"}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).messagePushConfiguration(session) } }
        val (enabled, enabledRequest) = withApiResponse(
            status = 200,
            responseBody = """{"enabled":true,"publicKey":"fictional-public-key"}""",
        ) { baseURL -> runBlocking { MobileApiClient(baseURL).messagePushConfiguration(session) } }

        assertEquals(null, disabled.getOrThrow())
        assertEquals("fictional-public-key", enabled.getOrThrow())
        assertEquals("GET /api/users/unified-push HTTP/1.1", disabledRequest.line)
        assertEquals(disabledRequest.line, enabledRequest.line)
        assertTrue(enabledRequest.headers.any { it.equals("Cookie: connect.sid=session-value", ignoreCase = true) })
    }

    @Test
    fun registersAndUnregistersMessagePushEndpoints() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (registered, registerRequest) = withApiResponse(status = 200, responseBody = "{}") { baseURL ->
            runBlocking {
                MobileApiClient(baseURL).registerMessagePush(
                    session,
                    "https://push.example.test/fictional-endpoint",
                    "fictional-public-key",
                    "fictional-auth",
                )
            }
        }
        val (unregistered, unregisterRequest) = withApiResponse(status = 200, responseBody = "{}") { baseURL ->
            runBlocking {
                MobileApiClient(baseURL).unregisterMessagePush(
                    session,
                    "https://push.example.test/fictional-endpoint",
                )
            }
        }

        assertTrue(registered.isSuccess)
        assertEquals("POST /api/users/unified-push HTTP/1.1", registerRequest.line)
        assertEquals(
            "fictional-public-key",
            JSONObject(registerRequest.body).getString("publicKey"),
        )
        assertTrue(unregistered.isSuccess)
        assertEquals("DELETE /api/users/unified-push HTTP/1.1", unregisterRequest.line)
        assertTrue(unregisterRequest.headers.any { it.equals("Cookie: connect.sid=session-value", ignoreCase = true) })
        assertEquals(
            "https://push.example.test/fictional-endpoint",
            JSONObject(unregisterRequest.body).getString("endpoint"),
        )
    }

    @Test
    fun registersNostranslationAlertsWithTheSignedChallengeAndDeletesByTransport() {
        MockWebServer().use { server ->
            val path = "/api/mobile/v0/nostranslation/alerts"
            val registration = JSONObject()
                .put("author", "example-author")
                .put("transport", "example-transport")
                .put("destination", JSONObject().put("platform", "android"))
            server.enqueue(MockResponse(body = """{"event":{"kind":27235,"id":"challenge"}}"""))
            server.enqueue(MockResponse(code = 204))
            server.enqueue(MockResponse(code = 204))
            server.start()
            val api = MobileApiClient(server.url("/").toString())
            val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), "example-access")

            runBlocking {
                api.registerTranslationAlert(session, registration) { event ->
                    assertEquals(27235, event.getInt("kind"))
                    assertEquals("challenge", event.getString("id"))
                    event.put("sig", "example-signature")
                }
                api.unregisterTranslationAlert(session, "example-transport")
            }

            val challenge = requireNotNull(server.takeRequest(5, TimeUnit.SECONDS))
            val registered = requireNotNull(server.takeRequest(5, TimeUnit.SECONDS))
            val removed = requireNotNull(server.takeRequest(5, TimeUnit.SECONDS))
            assertEquals(listOf("POST", "PUT", "DELETE"), listOf(challenge.method, registered.method, removed.method))
            assertEquals(listOf("$path/challenge", path, path), listOf(challenge.target, registered.target, removed.target))
            listOf(challenge, registered, removed).forEach {
                assertEquals("Bearer example-access", it.headers["Authorization"])
            }
            val challengeBody = JSONObject(requireNotNull(challenge.body).utf8())
            val registeredBody = JSONObject(requireNotNull(registered.body).utf8())
            for (body in listOf(challengeBody, registeredBody)) {
                assertEquals("example-author", body.getString("author"))
                assertEquals("example-transport", body.getString("transport"))
                assertEquals("android", body.getJSONObject("destination").getString("platform"))
            }
            assertFalse(challengeBody.has("proof"))
            val proof = registeredBody.getJSONObject("proof")
            assertEquals("challenge", proof.getString("id"))
            assertEquals("example-signature", proof.getString("sig"))
            val removedBody = JSONObject(requireNotNull(removed.body).utf8())
            assertEquals("example-transport", removedBody.getString("transport"))
        }
    }

    @Test
    fun fetchesPendingNostranslationAlertsForTheRequestedTransport() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse(body = """{"events":[{"id":"fixture-envelope"}]}"""))
            server.start()
            val api = MobileApiClient(server.url("/").toString())
            val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), "example-access")

            val events = runBlocking { api.pendingTranslationAlerts(session, "example-transport") }
            assertEquals("fixture-envelope", events.getJSONObject(0).getString("id"))
            val request = requireNotNull(server.takeRequest(5, TimeUnit.SECONDS))
            assertEquals("POST", request.method)
            assertEquals("/api/mobile/v0/nostranslation/alerts/pending", request.target)
            assertEquals("Bearer example-access", request.headers["Authorization"])
            assertEquals("example-transport", JSONObject(requireNotNull(request.body).utf8()).getString("transport"))
        }
    }

    @Test
    fun onlyUsesAStringNostranslationVapidKey() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse(body = """{"androidVapidKey":"example-vapid"}"""))
            server.enqueue(MockResponse(body = """{"androidVapidKey":42}"""))
            server.start()
            val api = MobileApiClient(server.url("/").toString())
            val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), "example-access")

            runBlocking {
                assertEquals("example-vapid", api.translationAlertVapidKey(session))
                assertNull(api.translationAlertVapidKey(session))
            }
            repeat(2) {
                val request = requireNotNull(server.takeRequest(5, TimeUnit.SECONDS))
                assertEquals("GET", request.method)
                assertEquals("/api/mobile/v0/nostranslation/alerts", request.target)
                assertEquals("Bearer example-access", request.headers["Authorization"])
            }
        }
    }

    @Test
    fun reportsBearerRejectionWhenNoSessionStoreIsAvailable() {
        val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), "example-access", "example-refresh")
        val (result, request) = withApiResponse(status = 401, responseBody = "{}") { baseURL ->
            runBlocking { MobileApiClient(baseURL).accountDetails(session) }
        }

        assertEquals(401, (result.exceptionOrNull() as MobileApiException).statusCode)
        assertTrue(request.headers.any { it.equals("Authorization: Bearer example-access", ignoreCase = true) })
    }

    @Test
    fun sendsATestPushUsingTheMobileEndpointForBearerSessions() {
        val session = MemberSession("", MobileMember("quiet-fox", "Quiet Fox"), "example-access", "example-refresh")
        val endpoint = "https://push.example.test/fictional-endpoint"
        val (result, request) = withApiResponse(status = 200, responseBody = "{}") { baseURL ->
            runBlocking { MobileApiClient(baseURL).testMessagePush(session, endpoint) }
        }

        result.getOrThrow()
        assertEquals("POST /api/mobile/v0/users/unified-push/test HTTP/1.1", request.line)
        assertEquals(endpoint, JSONObject(request.body).getString("endpoint"))
    }

    @Test
    fun removesAContactUsingItsEncodedIdentifier() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        val (result, request) = withApiResponse(status = 200, responseBody = "{}") { baseURL ->
            runBlocking { MobileApiClient(baseURL).removeContact(session, "member two") }
        }

        assertTrue(result.isSuccess)
        assertEquals("DELETE /api/contact/member+two HTTP/1.1", request.line)
        assertTrue(request.headers.any { it.equals("Cookie: connect.sid=session-value", ignoreCase = true) })
    }

    @Test
    fun filtersNostrAuthorsAcrossMultipleVisibilityBatches() {
        val authors = (0..100).map { index -> index.toString(16).padStart(64, '0') }.toSet()
        val linked = authors.first()
        val visibleLinked = authors.drop(1).first()
        val server = ServerSocket(0)
        val requests = LinkedBlockingQueue<String>()
        val worker = thread(isDaemon = true) {
            repeat(2) {
                val socket = runCatching { server.accept() }.getOrNull() ?: return@thread
                socket.use {
                    val reader = socket.getInputStream().bufferedReader()
                    requests.put(reader.readLine().orEmpty())
                    while (reader.readLine()?.isNotEmpty() == true) { }
                    val body = """{"linkedPubkeys":["$linked","$visibleLinked"],"pubkeys":["$visibleLinked"]}"""
                    val bytes = body.toByteArray(Charsets.UTF_8)
                    socket.getOutputStream().write(
                        "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n".toByteArray(),
                    )
                    socket.getOutputStream().write(bytes)
                }
            }
        }
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))
        try {
            val result = runBlocking {
                MobileApiClient("http://127.0.0.1:${server.localPort}").visibleNostrAuthors(session, authors)
            }
            val requestLines = listOf(
                requests.poll(5, TimeUnit.SECONDS),
                requests.poll(5, TimeUnit.SECONDS),
            )
            worker.join(1_000)

            assertEquals(authors - linked, result.getOrThrow())
            assertEquals(2, requestLines.size)
            assertTrue(requestLines.all { it?.startsWith("GET /api/nostr/author-visibility?") == true })
            assertTrue(requestLines.any { it?.contains("pubkey=$linked") == true })
            assertTrue(requestLines.any { it?.contains("pubkey=$visibleLinked") == true })
        } finally {
            server.close()
            worker.join(1_000)
        }
    }

    @Test
    fun returnsImmediatelyWhenThereAreNoNostrAuthorsToCheck() {
        val session = MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox"))

        val result = runBlocking {
            MobileApiClient("http://127.0.0.1:1").visibleNostrAuthors(session, emptySet())
        }

        assertEquals(emptySet<String>(), result.getOrThrow())
    }

    @Test
    fun memberSearchSendsTheWebFiltersOnTheProtectedMobileRoute() {
        MockWebServer().use { server ->
            server.enqueue(MockResponse(code = 200, body = """[{"_id":"member-one","username":"quiet-fox","displayName":"Quiet Fox"}]"""))
            server.start()
            val session = MemberSession(
                cookieHeader = "",
                member = MobileMember("steady-heron", "Steady Heron"),
                accessToken = "fixture-access",
            )
            val filters = MemberSearchFilters(
                hosts = true,
                meetings = true,
                volunteering = true,
                connectionsOnly = true,
                onlineRecently = true,
                circleIDs = setOf("000000000000000000000001"),
                languages = setOf("por", "eng"),
            )
            val result = runBlocking {
                MobileApiClient(server.url("/").toString()).searchMembers(session, "imaginary coast", filters)
            }
            val request = requireNotNull(server.takeRequest(5, TimeUnit.SECONDS))
            val url = requireNotNull(request.url)
            assertEquals("/api/mobile/v0/members", url.encodedPath)
            assertEquals("imaginary coast", url.queryParameter("search"))
            assertEquals("host,meet", url.queryParameter("types"))
            assertEquals("true", url.queryParameter("volunteering"))
            assertEquals("true", url.queryParameter("connectionsOnly"))
            assertEquals("true", url.queryParameter("onlineRecently"))
            assertEquals("000000000000000000000001", url.queryParameter("tribes"))
            assertEquals("eng,por", url.queryParameter("languages"))
            assertEquals("quiet-fox", result.getOrThrow().single().username)
        }
    }

    @Test
    fun rejectsInvalidSearchInputBeforeOpeningAConnection() {
        val result = runBlocking {
            MobileApiClient("http://127.0.0.1:1").searchMembers(
                MemberSession("connect.sid=session-value", MobileMember("quiet-fox", "Quiet Fox")),
                "  ab  ",
            )
        }

        assertTrue(result.exceptionOrNull() is IllegalArgumentException)
    }
}

private data class CapturedApiRequest(val line: String, val headers: List<String>, val body: String)

private fun <T> withApiResponse(
    status: Int,
    responseBody: String,
    responseHeaders: List<String> = emptyList(),
    call: (String) -> T,
): Pair<T, CapturedApiRequest> = ServerSocket(0).use { server ->
    val capturedRequests = LinkedBlockingQueue<CapturedApiRequest>()
    val worker = thread(isDaemon = true) {
        val socket = runCatching { server.accept() }.getOrNull() ?: return@thread
        socket.use {
            val reader = socket.getInputStream().bufferedReader()
            val requestLine = reader.readLine()
            val headers = mutableListOf<String>()
            while (true) {
                val line = reader.readLine() ?: break
                if (line.isEmpty()) break
                headers += line
            }
            val contentLength = headers.firstOrNull { it.startsWith("Content-Length:", ignoreCase = true) }
                ?.substringAfter(':')?.trim()?.toIntOrNull() ?: 0
            val body = CharArray(contentLength)
            var offset = 0
            while (offset < body.size) {
                val count = reader.read(body, offset, body.size - offset)
                if (count < 0) break
                offset += count
            }
            capturedRequests.put(CapturedApiRequest(requestLine.orEmpty(), headers, String(body, 0, offset)))

            val encodedBody = responseBody.toByteArray(Charsets.UTF_8)
            val response = buildString {
                append("HTTP/1.1 ").append(status).append(if (status in 200..299) " OK\r\n" else " Error\r\n")
                append("Content-Type: application/json\r\n")
                responseHeaders.forEach { append(it).append("\r\n") }
                append("Content-Length: ").append(encodedBody.size).append("\r\n")
                append("Connection: close\r\n\r\n")
            }.toByteArray(Charsets.UTF_8)
            socket.getOutputStream().use { output ->
                output.write(response)
                output.write(encodedBody)
            }
        }
    }
    try {
        val result = call("http://127.0.0.1:${server.localPort}")
        val request = capturedRequests.poll(5, TimeUnit.SECONDS)
        worker.join(1_000)
        result to requireNotNull(request) { "Expected the API request to reach the local server" }
    } finally {
        server.close()
        worker.join(1_000)
    }
}
