package org.trustroots.android.api

import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.io.IOException
import java.time.Instant
import java.util.UUID
import java.security.MessageDigest
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import org.json.JSONArray
import org.json.JSONObject
import org.trustroots.shared.ui.PilotConnection
import org.trustroots.shared.ui.PilotConnections
import org.trustroots.shared.ui.PilotMapPin
import org.trustroots.shared.ui.PilotNote

data class MobileMember(
    val username: String,
    val displayName: String,
)

internal data class MemberSearchFilters(
    val hosts: Boolean = false,
    val meetings: Boolean = false,
    val volunteering: Boolean = false,
    val connectionsOnly: Boolean = false,
    val onlineRecently: Boolean = false,
    val circleIDs: Set<String> = emptySet(),
    val languages: Set<String> = emptySet(),
)

data class AccountDetails(
    val username: String,
    val displayName: String,
    val email: String,
    val emailTemporary: String? = null,
    val newsletter: Boolean = false,
)

internal class SignUpDetails(
    val firstName: String,
    val lastName: String,
    val username: String,
    val email: String,
    val password: String,
    val ageConfirmed: Boolean,
    val newsletter: Boolean,
    val acquisitionStory: String,
    val locale: String,
    val hostingExperience: SignUpExperience?,
    val stayingExperience: SignUpExperience?,
)

internal enum class SignUpExperience(val apiValue: String) {
    NONE("none"),
    ONCE("once"),
    FEW("few"),
    MANY("many"),
}

data class MemberSession(
    val cookieHeader: String,
    val member: MobileMember,
    val accessToken: String? = null,
    val refreshToken: String? = null,
    internal val localSessionId: UUID? = null,
) {
    // Older saved sessions acquire a stable local identity on their first rotation.
    internal val sessionId: UUID?
        get() = localSessionId ?: accessToken?.let { UUID.nameUUIDFromBytes(it.toByteArray()) }

    val credentialKey: String get() = accessToken ?: cookieHeader
}

data class MemberProfile(
    val id: String?,
    val username: String,
    val displayName: String,
    val tagline: String?,
    val description: String?,
    val location: String?,
    val locationLiving: String? = null,
    val locationFrom: String? = null,
    val languages: List<String>,
    val circles: List<TrustrootsCircle> = emptyList(),
    val lastActiveAtMillis: Long? = null,
    // Optional text is trimmed and blank values become null when API responses are parsed.
    val replyRate: String? = null,
    val replyTime: String? = null,
)

data class ProfileUpdate(
    val displayName: String,
    val tagline: String,
    val description: String,
    val locationLiving: String,
    val locationFrom: String,
    val languages: List<String>,
)

data class MessageMember(
    val id: String?,
    val username: String?,
    val displayName: String,
    val hasConversation: Boolean = false,
)

data class MessageThread(
    val id: String,
    val otherMember: MessageMember,
    val excerpt: String,
    val read: Boolean,
    val updatedAt: Long? = null,
    val readOnly: Boolean = false,
)

data class HostingDetails(val guests: Int, val arrival: String? = null, val departure: String? = null)
data class HostingContext(val description: String, val acknowledgementRequired: Boolean)
data class ConversationPage(
    val messages: List<DirectMessage>,
    val hasUnansweredHostingMessage: Boolean? = null,
    val readOnly: Boolean = false,
    val nextPage: Int? = null,
    val profileMinimumLength: Int? = null,
)
data class DirectMessage(
    val id: String,
    val content: String,
    val sender: MessageMember,
    val createdAt: Long? = null,
    val plainText: String? = null,
    val hostingDetails: HostingDetails? = null,
    val recipient: MessageMember? = null,
)

data class MapOffer(val id: String, val latitude: Double, val longitude: Double, val type: String = "host", val status: String = "yes")

data class HostOffer(
    val id: String,
    val status: String?,
    val description: String?,
    val maxGuests: Int?,
    val user: MessageMember,
    val meetingStatus: String? = null,
    val volunteering: Boolean = false,
)

data class AccommodationOffer(
    val id: String? = null,
    val status: String?,
    val description: String?,
    val noOfferDescription: String?,
    val maxGuests: Int?,
    val showOnlyInMyCircles: Boolean = false,
    val latitude: Double? = null,
    val longitude: Double? = null,
    val meetingStatus: String? = null,
    val volunteering: Boolean = false,
)

data class HostOfferUpdate(
    val id: String? = null,
    val status: String,
    val description: String,
    val noOfferDescription: String,
    val maxGuests: Int,
    val showOnlyInMyCircles: Boolean,
    val latitude: Double,
    val longitude: Double,
    val meetingStatus: String = "not-set",
    val volunteering: Boolean = false,
)

data class ExperienceCreate(
    val userTo: String,
    val met: Boolean,
    val guest: Boolean,
    val host: Boolean,
    val recommend: String,
    val feedbackPublic: String,
)

data class ProfileContact(val id: String, val user: MessageMember)

data class CircleMemberGroups(
    val contacts: List<MessageMember>,
    val recommenders: List<MessageMember>,
    val active: List<MessageMember>,
)

data class ContactRelationship(
    val id: String?,
    val confirmed: Boolean,
)

data class ProfileReference(
    val id: String,
    val author: MessageMember,
    val feedback: String?,
    val recommendation: String?,
    val response: String?,
    val authorWasGuest: Boolean = false,
    val authorWasHost: Boolean = false,
)

data class TrustrootsCircle(
    val id: String,
    val slug: String,
    val label: String,
    val description: String?,
    val count: Int,
    val image: Boolean,
    val color: String?,
)

enum class ApiFailureKind { SIGN_IN_REJECTED, MISSING_SESSION, REQUEST_REJECTED }

internal class NativeMfaRequired(val challenge: String, val passkeyAvailable: Boolean) : Exception()

class MobileApiException(
    val statusCode: Int,
    serverMessage: String? = null,
    val failureKind: ApiFailureKind? = null,
    val code: String? = null,
    val limit: Int? = null,
) : Exception(serverMessage?.takeIf(String::isNotBlank)) {
    val serverMessage: String? get() = message

    val isAuthenticationFailure: Boolean
        get() = statusCode == HttpURLConnection.HTTP_UNAUTHORIZED
}

class MobileApiClient(
    baseURL: String,
    responseCache: SecureResponseCache? = null,
    cacheAccount: String? = null,
    private val sessionStore: SecureMobileSessionStore? = null,
) {
    private class ResponseCacheScope(val cache: SecureResponseCache, val account: String)

    internal val backendURL = secureApiBaseURL(baseURL)
    private val baseURL get() = backendURL
    private val responseCacheScope = if (responseCache != null && cacheAccount != null) {
        ResponseCacheScope(responseCache, cacheAccount)
    } else null
    private val mutableOfflineSavedAt = MutableStateFlow<Long?>(null)
    val offlineSavedAt = mutableOfflineSavedAt.asStateFlow()

    // Cached inbox rows and open conversations must revalidate after a local block or unblock.
    private val mutableBlockRevision = MutableStateFlow(0L)
    internal val blockRevision = mutableBlockRevision.asStateFlow()

    fun clearCachedAccount() {
        responseCacheScope?.let { it.cache.clear(baseURL, it.account) }
        mutableOfflineSavedAt.value = null
    }
    fun circleImageURL(slug: String): URL =
        URL("$baseURL/uploads-circle/${encode(slug).replace("+", "%20")}/120x120.jpg")
    fun circleHeroURL(slug: String): URL =
        URL("$baseURL/uploads-circle/${encode(slug).replace("+", "%20")}/742x496.jpg")
    fun avatarURL(memberID: String, size: Int = 128, session: MemberSession? = null): URL =
        URL("$baseURL${if (session?.accessToken != null) "/api/mobile/v0/members" else "/api/users"}/${encode(memberID)}/avatar?size=$size")
    internal suspend fun emailConfirmation(link: EmailConfirmationLink, action: EmailAction): Result<EmailResult> =
        withContext(Dispatchers.IO) {
            runCatching {
                val response = jsonRequest(
                    path = "/api/auth/confirm-email/${link.token}${action.suffix}",
                    method = action.method,
                    allowRedirects = false,
                    allowResponseCache = false,
                )
                emailResult(action, JSONObject(response.body))
            }
        }

    internal suspend fun signUp(details: SignUpDetails): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                jsonRequest(
                    path = "/api/auth/signup",
                    method = "POST",
                    body = JSONObject()
                        .put("firstName", details.firstName)
                        .put("lastName", details.lastName)
                        .put("username", details.username)
                        .put("email", details.email)
                        .put("password", details.password)
                        .put("ageConfirmed", details.ageConfirmed)
                        .put("newsletter", details.newsletter)
                        .put("acquisitionStory", details.acquisitionStory)
                        .put("locale", details.locale)
                        .put("hostingExperience", details.hostingExperience?.apiValue)
                        .put("stayingExperience", details.stayingExperience?.apiValue)
                        .toString(),
                )
                Unit
            }
        }

    suspend fun signIn(usernameOrEmail: String, password: String): Result<MemberSession> =
        withContext(Dispatchers.IO) {
            runCatching {
                val request = JSONObject()
                    .put("username", usernameOrEmail)
                    .put("password", password)
                    .put("nativeMfaPlatform", "android")
                fun send(vararg acceptedStatusCodes: Int) = jsonRequest(
                    path = "/api/mobile/v0/auth/signin",
                    method = "POST",
                    body = request.toString(),
                    failureKind = ApiFailureKind.SIGN_IN_REJECTED,
                    acceptedStatusCodes = acceptedStatusCodes.toSet(),
                )
                val initial = send(409, 429)
                val response = if (initial.statusCode == 429) {
                    val payload = runCatching { JSONObject(initial.body) }.getOrNull()
                    val challenge = payload?.optJSONObject("signinChallenge") ?: throw MobileApiException(
                        statusCode = 429,
                        serverMessage = payload?.optString("message"),
                        failureKind = ApiFailureKind.SIGN_IN_REJECTED,
                    )
                    val token = challenge.optString("token")
                    val solution = solveSigninChallenge(token, challenge.optInt("difficulty", -1))
                    request.put("signinProof", JSONObject().put("token", token).put("solution", solution))
                    send(409)
                } else {
                    initial
                }
                if (response.statusCode == 409) {
                    val payload = JSONObject(response.body)
                    val challenge = payload.optString("challenge")
                    if (payload.optString("code") == "native_mfa_required" && challenge.matches(Regex("[a-f0-9]{64}"))) {
                        throw NativeMfaRequired(challenge, payload.optBoolean("passkeyAvailable"))
                    }
                    throw MobileApiException(response.statusCode, failureKind = ApiFailureKind.SIGN_IN_REJECTED)
                }
                val bearerSession = if (response.statusCode == 202) null else JSONObject(response.body)
                if (bearerSession == null || bearerSession.optBoolean("mfaRequired", false)) {
                    throw MobileApiException(
                        statusCode = 202,
                        serverMessage = "Sign-in is incomplete. Start again to continue in your browser.",
                    )
                }
                val accessToken = bearerSession.optString("accessToken").takeIf(String::isNotBlank)
                if (accessToken != null) {
                    return@runCatching mobileSessionFrom(bearerSession).copy(localSessionId = UUID.randomUUID())
                }
                MemberSession(
                    cookieHeader = response.sessionCookie ?: throw MobileApiException(
                        statusCode = HttpURLConnection.HTTP_OK,
                        failureKind = ApiFailureKind.MISSING_SESSION,
                    ),
                    member = mobileMemberFrom(bearerSession),
                )
            }
        }

    internal suspend fun mobilePasskeyOptions(challenge: String): JSONObject = withContext(Dispatchers.IO) {
        mobileMfaRequest("options", JSONObject().put("challenge", challenge))
    }

    internal suspend fun verifyMobileMfa(
        challenge: String,
        operation: String,
        factor: JSONObject,
    ): Result<MemberSession> = withContext(Dispatchers.IO) {
        runCatching {
            val payload = mobileMfaRequest(operation, factor.put("challenge", challenge))
            if ((payload.opt("accessToken") as? String).isNullOrBlank() ||
                (payload.opt("refreshToken") as? String).isNullOrBlank()
            ) {
                throw MobileApiException(200, failureKind = ApiFailureKind.MISSING_SESSION)
            }
            mobileSessionFrom(payload).copy(localSessionId = UUID.randomUUID())
        }
    }

    private fun mobileMfaRequest(operation: String, body: JSONObject): JSONObject = JSONObject(jsonRequest(
        path = "/api/mobile/v0/auth/mfa/$operation",
        method = "POST",
        body = body.toString(),
        failureKind = ApiFailureKind.SIGN_IN_REJECTED,
        allowRedirects = false,
    ).body)

    internal suspend fun exchangeBrowserSignInCode(code: String, codeVerifier: String): Result<MemberSession> =
        withContext(Dispatchers.IO) {
            runCatching {
                val request = JSONObject()
                    .put("code", code)
                    .put("codeVerifier", codeVerifier)
                    .put("platform", "android")
                val response = jsonRequest(
                    path = "/api/mobile/v0/auth/browser/exchange",
                    method = "POST",
                    body = request.toString(),
                    failureKind = ApiFailureKind.SIGN_IN_REJECTED,
                    allowRedirects = false,
                )
                val payload = JSONObject(response.body)
                if ((payload.opt("accessToken") as? String).isNullOrBlank() ||
                    (payload.opt("refreshToken") as? String).isNullOrBlank()
                ) {
                    throw MobileApiException(response.statusCode, failureKind = ApiFailureKind.MISSING_SESSION)
                }
                mobileSessionFrom(payload).copy(localSessionId = UUID.randomUUID())
            }
        }

    suspend fun refresh(session: MemberSession): Result<MemberSession> = withContext(Dispatchers.IO) {
        runCatching {
            if (session.refreshToken == null) return@runCatching session
            sessionStore?.rotateBearerSession(session, ::refreshCredentials) ?: refreshCredentials(session)
        }
    }

    private fun refreshCredentials(session: MemberSession): MemberSession {
        val response = JSONObject(jsonRequest(
            path = "/api/mobile/v0/auth/refresh",
            method = "POST",
            body = JSONObject().put("refreshToken", session.refreshToken).toString(),
        ).body)
        return mobileSessionFrom(response).copy(localSessionId = session.sessionId)
    }

    suspend fun accountDetails(session: MemberSession): Result<AccountDetails> =
        withContext(Dispatchers.IO) {
            runCatching {
                parseAccountDetails(JSONObject(jsonRequest(
                    "/api/users/${encode(session.member.username)}", "GET",
                    session = session,
                ).body))
            }
        }

    suspend fun updateAccount(
        session: MemberSession,
        email: String,
        newsletter: Boolean,
    ): Result<AccountDetails> = withContext(Dispatchers.IO) {
        runCatching {
            require(email.isNotBlank())
            val body = JSONObject()
                .put("email", email.trim())
                .put("newsletter", newsletter)
                .toString()
            parseAccountDetails(JSONObject(jsonRequest(
                "/api/users", "PUT", body, session,
            ).body))
        }
    }

    suspend fun changePassword(
        session: MemberSession,
        currentPassword: String,
        newPassword: String,
        verifyPassword: String,
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            require(currentPassword.isNotBlank() && newPassword.isNotBlank())
            require(newPassword == verifyPassword)
            val body = JSONObject()
                .put("currentPassword", currentPassword)
                .put("newPassword", newPassword)
                .put("verifyPassword", verifyPassword)
                .toString()
            jsonRequest("/api/users/password", "POST", body, session)
            Unit
        }
    }

    suspend fun contacts(session: MemberSession, memberID: String): Result<List<ProfileContact>> =
        withContext(Dispatchers.IO) {
            runCatching {
                parseContacts(JSONArray(jsonRequest(
                    "/api/contacts/${encode(memberID)}", "GET", session = session,
                ).body))
            }
        }

    suspend fun contactWith(session: MemberSession, memberID: String): Result<ContactRelationship> =
        withContext(Dispatchers.IO) {
            runCatching {
                val response = runCatching {
                    jsonRequest(
                        "/api/contact-by/${encode(memberID)}", "GET",
                        session = session,
                    )
                }
                val body = response.getOrElse { error ->
                    if ((error as? MobileApiException)?.statusCode == HttpURLConnection.HTTP_NOT_FOUND) {
                        return@runCatching ContactRelationship(id = null, confirmed = false)
                    }
                    throw error
                }
                parseContactRelationship(JSONObject(body.body))
            }
        }

    /** A conflict means the pair already has a pending or confirmed contact. */
    suspend fun requestContact(session: MemberSession, memberID: String, message: String): Result<Boolean> =
        withContext(Dispatchers.IO) {
            runCatching {
                val body = JSONObject()
                    .put("friendUserId", memberID)
                    .put("message", android.text.TextUtils.htmlEncode(message).replace("\n", "<br>"))
                jsonRequest(
                    "/api/contact", "POST", body.toString(), session,
                    acceptedStatusCodes = setOf(HttpURLConnection.HTTP_CONFLICT),
                ).statusCode != HttpURLConnection.HTTP_CONFLICT
            }
        }

    suspend fun removeContact(session: MemberSession, contactID: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                jsonRequest(
                    "/api/contact/${encode(contactID)}", "DELETE",
                    session = session,
                )
                Unit
            }
        }

    suspend fun references(session: MemberSession, memberID: String): Result<List<ProfileReference>> =
        withContext(Dispatchers.IO) {
            runCatching {
                parseReferences(JSONArray(jsonRequest(
                    "/api/experiences?userTo=${encode(memberID)}", "GET", session = session,
                ).body))
            }
        }

    suspend fun visibleNostrAuthors(session: MemberSession, authors: Set<String>): Result<Set<String>> =
        withContext(Dispatchers.IO) {
            runCatching {
                if (authors.isEmpty()) return@runCatching emptySet()
                authors.chunked(100).flatMap { batch ->
                    val query = batch.joinToString("&") { "pubkey=${encode(it)}" }
                    val payload = JSONObject(jsonRequest(
                        "/api/nostr/author-visibility?$query", "GET", session = session,
                    ).body)
                    val linked = payload.getJSONArray("linkedPubkeys").let { array ->
                        (0 until array.length()).map { array.getString(it).lowercase() }.toSet()
                    }
                    val visible = payload.getJSONArray("pubkeys").let { array ->
                        (0 until array.length()).map { array.getString(it).lowercase() }.toSet()
                    }
                    batch.filter { it !in linked || it in visible }
                }
                    .toSet()
            }
        }

    suspend fun signOut(session: MemberSession): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                jsonRequest(
                    path = if (session.accessToken != null) "/api/mobile/v0/auth/signout" else "/api/auth/signout",
                    method = "POST",
                    session = session,
                    requestHeaders = mapOf("X-Trustroots-Request" to "1"),
                )
                Unit
            }
        }

    suspend fun messagePushConfiguration(session: MemberSession): Result<String?> =
        withContext(Dispatchers.IO) {
            runCatching {
                val response = JSONObject(jsonRequest(
                    "/api/users/unified-push", "GET", session = session,
                ).body)
                if (response.optBoolean("enabled")) response.getString("publicKey") else null
            }
        }

    suspend fun registerMessagePush(
        session: MemberSession,
        endpoint: String,
        publicKey: String,
        auth: String,
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val body = JSONObject().put("endpoint", endpoint)
                .put("publicKey", publicKey).put("auth", auth).toString()
            jsonRequest("/api/users/unified-push", "POST", body, session)
            Unit
        }
    }

    suspend fun testMessagePush(session: MemberSession, endpoint: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                jsonRequest(
                    "/api/users/unified-push/test", "POST",
                    JSONObject().put("endpoint", endpoint).toString(), session,
                )
                Unit
            }
        }

    suspend fun unregisterMessagePush(session: MemberSession, endpoint: String): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                jsonRequest(
                    "/api/users/unified-push", "DELETE",
                    JSONObject().put("endpoint", endpoint).toString(), session,
                )
                Unit
            }
        }

    internal suspend fun registerTranslationAlert(
        session: MemberSession,
        registration: JSONObject,
        sign: (JSONObject) -> JSONObject,
    ): Unit = withContext(Dispatchers.IO) {
        val challenge = JSONObject(jsonRequest(
            "/api/mobile/v0/nostranslation/alerts/challenge", "POST", registration.toString(), session,
        ).body).getJSONObject("event")
        val body = JSONObject(registration.toString()).put("proof", sign(challenge))
        jsonRequest("/api/mobile/v0/nostranslation/alerts", "PUT", body.toString(), session)
        Unit
    }

    internal suspend fun translationAlertVapidKey(session: MemberSession): String? = withContext(Dispatchers.IO) {
        val response = JSONObject(jsonRequest("/api/mobile/v0/nostranslation/alerts", "GET", session = session).body)
        response.opt("androidVapidKey") as? String
    }

    internal suspend fun pendingTranslationAlerts(session: MemberSession, transport: String): JSONArray =
        withContext(Dispatchers.IO) {
            val response = jsonRequest(
                "/api/mobile/v0/nostranslation/alerts/pending", "POST",
                JSONObject().put("transport", transport).toString(), session,
            )
            JSONObject(response.body).getJSONArray("events")
        }

    internal suspend fun unregisterTranslationAlert(session: MemberSession, transport: String): Unit =
        withContext(Dispatchers.IO) {
            jsonRequest(
                "/api/mobile/v0/nostranslation/alerts", "DELETE",
                JSONObject().put("transport", transport).toString(), session,
            )
            Unit
        }

    internal suspend fun searchMembers(
        session: MemberSession,
        query: String,
        filters: MemberSearchFilters = MemberSearchFilters(),
    ): Result<List<MemberProfile>> =
        withContext(Dispatchers.IO) {
            runCatching {
                require(query.trim().length >= 3)
                val params = buildList {
                    add("search=${encode(query.trim())}")
                    add("limit=50")
                    val types = listOfNotNull("host".takeIf { filters.hosts }, "meet".takeIf { filters.meetings })
                    if (types.isNotEmpty()) add("types=${encode(types.joinToString(","))}")
                    if (filters.volunteering) add("volunteering=true")
                    if (filters.connectionsOnly) add("connectionsOnly=true")
                    if (filters.onlineRecently) add("onlineRecently=true")
                    if (filters.circleIDs.isNotEmpty()) add("tribes=${encode(filters.circleIDs.sorted().joinToString(","))}")
                    if (filters.languages.isNotEmpty()) add("languages=${encode(filters.languages.sorted().joinToString(","))}")
                }
                val path = "/api/users?${params.joinToString("&")}"
                val body = jsonRequest(path, "GET", session = session).body
                parseMembers(JSONArray(body))
            }
        }

    suspend fun profile(session: MemberSession, username: String): Result<MemberProfile> =
        withContext(Dispatchers.IO) {
            runCatching {
                parseMember(JSONObject(jsonRequest(
                    "/api/users/${encode(username)}", "GET", session = session,
                ).body))
            }
        }

    internal suspend fun linkedNostrKey(session: MemberSession): Result<String?> = withContext(Dispatchers.IO) {
        runCatching {
            val username = session.member.username
            val profile = JSONObject(jsonRequest(
                "/api/users/${encode(username)}", "GET", session = session, allowResponseCache = false,
            ).body)
            check(profile.getString("username").equals(username, ignoreCase = true) && profile.has("nostrNpub"))
            profile.optionalStringText("nostrNpub")
        }
    }

    internal suspend fun nostrProfileChallenge(session: MemberSession, npub: String): JSONObject =
        withContext(Dispatchers.IO) {
            JSONObject(jsonRequest(
                "/api/mobile/v0/profile/nostr/challenge", "POST",
                JSONObject().put("nostrNpub", npub).toString(), session = session,
            ).body).getJSONObject("event")
        }

    internal suspend fun updateNostrProfile(session: MemberSession, npub: String?, proof: JSONObject?): String? =
        withContext(Dispatchers.IO) {
            val body = JSONObject().put("nostrNpub", npub.orEmpty())
            if (proof != null) body.put("nostrProof", proof)
            val profile = JSONObject(jsonRequest(
                "/api/mobile/v0/profile", "PUT", body.toString(), session = session,
            ).body)
            check(profile.getString("username").equals(session.member.username, ignoreCase = true))
            profile.optionalStringText("nostrNpub")
        }

    /** Resolves the small, authenticated member record needed by an alert-opened conversation. */
    suspend fun messageMember(session: MemberSession, memberID: String): Result<ConversationRecipient> =
        withContext(Dispatchers.IO) {
            runCatching {
                require(memberID.isNotBlank())
                val member = parseMessageMember(JSONObject(jsonRequest(
                    "/api/users/mini/${encode(memberID)}", "GET", session = session,
                ).body))
                ConversationRecipient(requireNotNull(member.id), member.username, member.displayName)
            }
        }

    /** Loads the viewer's block list directly from the server; block state is never cached offline. */
    suspend fun blockedMembers(session: MemberSession): Result<List<MessageMember>> =
        withContext(Dispatchers.IO) {
            runCatching {
                val response = jsonRequest(
                    "/api/blocked-users", "GET", session = session,
                    allowResponseCache = false,
                )
                val values = JSONArray(response.body)
                (0 until values.length()).map { index ->
                    val member = values.getJSONObject(index)
                    parseMessageMember(member).copy(hasConversation = member.optBoolean("hasConversation"))
                }
            }
        }

    suspend fun setMemberBlocked(
        session: MemberSession,
        username: String,
        blocked: Boolean,
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            require(username.isNotBlank())
            jsonRequest(
                "/api/blocked-users/${encode(username).replace("+", "%20")}",
                if (blocked) "PUT" else "DELETE",
                session = session,
            )
            mutableBlockRevision.update { it + 1 }
        }
    }

    suspend fun reportMember(
        session: MemberSession,
        username: String,
        message: String,
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            require(username.isNotBlank())
            require(message.isNotBlank())
            val body = JSONObject()
                .put("reportMember", username)
                .put("message", message.trim())
                .toString()
            jsonRequest("/api/support", "POST", body, session)
            Unit
        }
    }

    suspend fun updateProfile(session: MemberSession, update: ProfileUpdate): Result<MemberProfile> =
        withContext(Dispatchers.IO) {
            runCatching {
                require(update.displayName.isNotBlank())
                val body = JSONObject()
                    .put("displayName", update.displayName.trim())
                    .put("tagline", update.tagline.trim())
                    .put("description", update.description.trim())
                    .put("locationLiving", update.locationLiving.trim())
                    .put("locationFrom", update.locationFrom.trim())
                    .put("languages", JSONArray(update.languages.distinct().sorted()))
                    .toString()
                parseMember(JSONObject(jsonRequest(
                    "/api/users", "PUT", body, session,
                ).body))
            }
        }

    suspend fun inbox(session: MemberSession, page: Int = 1): Result<List<MessageThread>> =
        withContext(Dispatchers.IO) {
            runCatching {
                parseThreads(
                    JSONArray(jsonRequest(
                        "/api/messages?page=$page&limit=50", "GET", session = session,
                    ).body),
                    session.member.username,
                )
            }
        }

    suspend fun conversation(session: MemberSession, memberID: String, pageNumber: Int = 1): Result<ConversationPage> =
        withContext(Dispatchers.IO) {
            runCatching {
                val response = jsonRequest(
                    "/api/messages/${encode(memberID)}?$THREAD_WITH_HOSTING_REPLY_QUERY" +
                        if (pageNumber == 1) "" else "&page=$pageNumber", "GET",
                    session = session,
                )
                when (val page = org.json.JSONTokener(response.body).nextValue()) {
                    is JSONArray -> ConversationPage(parseMessages(page))
                    is JSONObject -> ConversationPage(
                        parseMessages(page.getJSONArray("messages")),
                        page.getBoolean("hasUnansweredHostingMessage"),
                        readOnly = page.optBoolean("readOnly"),
                        nextPage = if (response.hasNext) pageNumber + 1 else null,
                        profileMinimumLength = page.optionalInt("profileMinimumLength"),
                    )
                    else -> throw org.json.JSONException("Invalid conversation page")
                }
            }
        }

    suspend fun sendMessage(
        session: MemberSession,
        memberID: String,
        content: String,
        hostingDetails: HostingDetails? = null,
        hostingDescriptionAcknowledged: Boolean = false,
    ): Result<DirectMessage> =
        withContext(Dispatchers.IO) {
            runCatching {
                require(content.isNotBlank())
                hostingDetails?.let(::hostingDetailsValidationMessage)?.let { message ->
                    throw IllegalArgumentException(message)
                }
                val bodyObject = JSONObject().put("userTo", memberID).put("content", content.trim())
                hostingDetails?.let { details ->
                    val hosting = JSONObject().put("guests", details.guests)
                    details.arrival?.let { hosting.put("arrival", it) }
                    details.departure?.let { hosting.put("departure", it) }
                    bodyObject.put("hostingDetails", hosting)
                    if (hostingDescriptionAcknowledged) bodyObject.put("hostingDescriptionAcknowledged", true)
                }
                val body = bodyObject.toString()
                parseMessage(JSONObject(jsonRequest(
                    "/api/messages", "POST", body, session,
                ).body))
            }
        }

    suspend fun hostingContext(session: MemberSession, memberID: String): Result<HostingContext> =
        withContext(Dispatchers.IO) {
            runCatching {
                val response = jsonRequest(
                    "/api/messages-hosting?userTo=${encode(memberID)}", "GET",
                    session = session,
                )
                val value = JSONObject(response.body)
                HostingContext(
                    description = value.optString("description"),
                    acknowledgementRequired = value.optBoolean("acknowledgementRequired", false),
                )
            }
        }

    suspend fun searchOffers(
        session: MemberSession,
        south: Double,
        west: Double,
        north: Double,
        east: Double,
        types: Set<String> = setOf("host"),
        circleIDs: Set<String> = emptySet(),
        seenMonths: Int? = 6,
        languages: Set<String> = emptySet(),
        volunteering: Boolean = false,
        connectionsOnly: Boolean = false,
    ): Result<List<MapOffer>> = withContext(Dispatchers.IO) {
        runCatching {
            require(south < north && west < east)
            require(types.isNotEmpty() && types.all { it in setOf("host", "meet") })
            require(seenMonths == null || seenMonths in 1..24)
            val filterObject = JSONObject()
                .put("types", JSONArray(types.sorted()))
                .put("tribes", JSONArray(circleIDs.sorted()))
            if (seenMonths != null) filterObject.put("seen", JSONObject().put("months", seenMonths))
            if (languages.isNotEmpty()) filterObject.put("languages", JSONArray(languages.sorted()))
            if (volunteering) filterObject.put("volunteering", true)
            if (connectionsOnly) filterObject.put("connectionsOnly", true)
            val filters = encode(filterObject.toString())
            val path = "/api/offers?southWestLat=$south&southWestLng=$west" +
                "&northEastLat=$north&northEastLng=$east&filters=$filters"
            parseMapOffers(JSONObject(jsonRequest(path, "GET", session = session).body))
        }
    }

    suspend fun hostOffer(session: MemberSession, offerID: String): Result<HostOffer> =
        withContext(Dispatchers.IO) {
            runCatching {
                parseHostOffer(JSONObject(jsonRequest(
                    "/api/offers/${encode(offerID)}", "GET", session = session,
                ).body))
            }
        }

    suspend fun accommodationOffer(
        session: MemberSession,
        memberID: String,
        allowSaved: Boolean = true,
    ): Result<AccommodationOffer?> =
        withContext(Dispatchers.IO) {
            runCatching {
                val body = try {
                    jsonRequest(
                        "/api/offers-by/${encode(memberID)}?types=host",
                        "GET",
                        session = session,
                        allowResponseCache = allowSaved,
                    ).body
                } catch (error: MobileApiException) {
                    if (error.statusCode == HttpURLConnection.HTTP_NOT_FOUND) return@runCatching null
                    throw error
                }
                val offers = JSONArray(body)
                if (offers.length() == 0) null else parseAccommodationOffer(offers.getJSONObject(0))
            }
        }

    suspend fun saveHostOffer(session: MemberSession, update: HostOfferUpdate): Result<AccommodationOffer> =
        withContext(Dispatchers.IO) {
            runCatching {
                require(update.status in setOf("yes", "maybe", "no"))
                require(update.maxGuests in 0..99)
                require(update.meetingStatus in setOf("yes", "maybe", "no", "not-set"))
                require(isValidHostOfferLocation(update.latitude, update.longitude))
                val body = JSONObject()
                    .put("type", "host")
                    .put("status", update.status)
                    .put("description", update.description.trim())
                    .put("noOfferDescription", update.noOfferDescription.trim())
                    .put("maxGuests", update.maxGuests)
                    .put("meetingStatus", update.meetingStatus)
                    .put("volunteering", update.volunteering)
                    .put("showOnlyInMyCircles", update.showOnlyInMyCircles)
                    .put("location", JSONArray(listOf(update.latitude, update.longitude)))
                    .toString()
                val path = if (update.id.isNullOrBlank()) "/api/offers" else "/api/offers/${encode(update.id)}"
                val method = if (update.id.isNullOrBlank()) "POST" else "PUT"
                parseAccommodationOffer(JSONObject(jsonRequest(path, method, body, session).body))
            }
        }

    suspend fun createExperience(session: MemberSession, experience: ExperienceCreate): Result<Unit> =
        withContext(Dispatchers.IO) {
            runCatching {
                require(experience.userTo.isNotBlank())
                require(experience.met || experience.guest || experience.host)
                require(experience.recommend in setOf("yes", "no", "unknown"))
                val body = JSONObject()
                    .put("userTo", experience.userTo)
                    .put(
                        "interactions",
                        JSONObject()
                            .put("met", experience.met)
                            .put("guest", experience.guest)
                            .put("host", experience.host),
                    )
                    .put("recommend", experience.recommend)
                    .put("feedbackPublic", experience.feedbackPublic.trim())
                    .toString()
                jsonRequest("/api/experiences", "POST", body, session)
                Unit
            }
        }

    suspend fun circles(session: MemberSession): Result<List<TrustrootsCircle>> =
        withContext(Dispatchers.IO) {
            runCatching {
                parseCircles(JSONArray(jsonRequest(
                    "/api/tribes?limit=150", "GET", session = session,
                ).body))
            }
        }

    suspend fun circle(session: MemberSession, slug: String): Result<TrustrootsCircle> =
        withContext(Dispatchers.IO) {
            runCatching {
                parseCircle(JSONObject(jsonRequest(
                    "/api/tribes/${encode(slug)}", "GET", session = session,
                ).body))
            }
        }

    suspend fun circleMembers(session: MemberSession, slug: String): Result<CircleMemberGroups> =
        withContext(Dispatchers.IO) {
            runCatching {
                parseCircleMemberGroups(JSONObject(jsonRequest(
                    "/api/tribes/${encode(slug)}/members", "GET", session = session,
                ).body))
            }
        }

    internal suspend fun featuredNotes(): Result<List<PilotNote>> = withContext(Dispatchers.IO) {
        runCatching {
            val notes = JSONArray(jsonRequest("/api/nostr/featured-notes", "GET").body)
            notes.objects().map { note ->
                PilotNote(
                    content = note.getString("content"),
                    authorUsername = note.optionalText("authorUsername"),
                    publishedAt = note.getString("publishedAt"),
                )
            }
        }
    }

    internal suspend fun dashboardConnections(session: MemberSession): Result<PilotConnections> =
        withContext(Dispatchers.IO) {
            runCatching {
                val connections = JSONObject(jsonRequest(
                    "/api/tribes/discovery/connections", "GET",
                    session = session, allowResponseCache = false,
                ).body)
                parseDashboardConnections(connections)
            }
        }

    suspend fun circleMemberships(session: MemberSession): Result<Set<String>> =
        withContext(Dispatchers.IO) {
            runCatching {
                val memberships = JSONArray(jsonRequest(
                    "/api/users/memberships", "GET", session = session,
                ).body)
                (0 until memberships.length()).mapNotNull { index ->
                    memberships.getJSONObject(index).optJSONObject("tribe")?.let {
                        it.optionalID()
                    }
                }.toSet()
            }
        }

    suspend fun setCircleMembership(
        session: MemberSession,
        circleID: String,
        isMember: Boolean,
        joinReason: String? = null,
    ): Result<Unit> = withContext(Dispatchers.IO) {
        runCatching {
            val reason = if (isMember) null else joinReason?.trim()?.takeIf(String::isNotEmpty)
            jsonRequest(
                "/api/users/memberships/${encode(circleID)}",
                if (isMember) "DELETE" else "POST",
                body = reason?.let { JSONObject().put("joinReason", it).toString() },
                session = session,
            )
            Unit
        }
    }

    private data class JsonResponse(
        val body: String,
        val sessionCookie: String?,
        val statusCode: Int,
        val hasNext: Boolean = false,
    )

    private fun jsonRequest(
        path: String,
        method: String,
        body: String? = null,
        session: MemberSession? = null,
        requestHeaders: Map<String, String> = emptyMap(),
        failureKind: ApiFailureKind = ApiFailureKind.REQUEST_REJECTED,
        allowResponseCache: Boolean = true,
        acceptedStatusCodes: Set<Int> = emptySet(),
        allowRedirects: Boolean = true,
    ): JsonResponse {
        val current = if (session?.refreshToken != null && sessionStore != null) {
            sessionStore.currentBearerSession(session)
        } else session
        fun send(credentials: MemberSession?) = sendJsonRequest(
            path, method, body, credentials?.cookieHeader, credentials?.accessToken,
            requestHeaders, failureKind, allowResponseCache, acceptedStatusCodes, allowRedirects,
        )
        return try {
            send(current)
        } catch (error: MobileApiException) {
            if (!error.isAuthenticationFailure || current?.refreshToken == null || sessionStore == null) throw error
            val refreshed = sessionStore.rotateBearerSession(current, ::refreshCredentials)
            send(refreshed)
        }
    }

    private fun sendJsonRequest(
        path: String,
        method: String,
        body: String?,
        sessionCookie: String?,
        accessToken: String?,
        requestHeaders: Map<String, String>,
        failureKind: ApiFailureKind,
        allowResponseCache: Boolean,
        acceptedStatusCodes: Set<Int>,
        allowRedirects: Boolean,
    ): JsonResponse {
        val requestPath = if (accessToken != null) mobileApiPath(path, method, body) else path
        val endpoint = URL("$baseURL$requestPath")
        val authenticatedCacheScope = responseCacheScope?.takeIf { (accessToken ?: sessionCookie) != null }
        val readCacheScope = authenticatedCacheScope?.takeIf { allowResponseCache && method == "GET" }
        val mutationCacheScope = authenticatedCacheScope?.takeIf { method != "GET" }
        val connection = endpoint.openConnection() as HttpURLConnection
        try {
            connection.instanceFollowRedirects = allowRedirects
            connection.requestMethod = method
            connection.connectTimeout = 10_000
            connection.readTimeout = 15_000
            connection.setRequestProperty("Accept", "application/json")
            connection.setRequestProperty("User-Agent", "TrustrootsAndroid/0.1")
            if (method != "GET") {
                connection.setRequestProperty("X-Trustroots-Request", "1")
            }
            requestHeaders.forEach { (name, value) -> connection.setRequestProperty(name, value) }
            if (accessToken != null) {
                connection.setRequestProperty("Authorization", "Bearer $accessToken")
            } else {
                sessionCookie?.let { connection.setRequestProperty("Cookie", it) }
            }
            body?.let {
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.outputStream.use { output -> output.write(it.toByteArray()) }
            }
            val responseCode = connection.responseCode
            val successful = responseCode in 200..299
            val responseStream = if (successful) {
                connection.inputStream
            } else {
                connection.errorStream
            }
            var responseBody = responseStream?.use { it.reader().readText() }.orEmpty()
            if (!successful && responseCode !in acceptedStatusCodes) {
                val error = runCatching { JSONObject(responseBody) }.getOrNull()
                throw MobileApiException(
                    statusCode = responseCode,
                    serverMessage = error?.optString("message"),
                    failureKind = failureKind,
                    code = error?.optionalText("code") ?: error?.optionalText("error"),
                    limit = error?.optionalInt("limit"),
                )
            }
            if (accessToken != null && path.startsWith("/api/users/") && !path.startsWith("/api/users/mini/")) {
                responseBody = runCatching {
                    JSONObject(responseBody).optJSONObject("profile")?.toString() ?: responseBody
                }.getOrDefault(responseBody)
            }
            when {
                readCacheScope != null -> readCacheScope.cache.save(
                    baseURL, readCacheScope.account, path, responseBody,
                )
                mutationCacheScope != null -> {
                    when {
                        path == "/api/messages" -> mutationCacheScope.cache.clearCategories(
                            baseURL, mutationCacheScope.account, setOf("inbox", "thread"),
                        )
                        path.startsWith("/api/users/memberships/") -> mutationCacheScope.cache.clearCategories(
                            baseURL, mutationCacheScope.account, setOf("own-profile", "profile"),
                        )
                        path == "/api/users" -> mutationCacheScope.cache.clearCategories(
                            baseURL, mutationCacheScope.account, setOf("own-profile"),
                        )
                        path.startsWith("/api/blocked-users/") -> mutationCacheScope.cache.clearCategories(
                            baseURL, mutationCacheScope.account, setOf("profile", "profile-detail", "thread", "inbox"),
                        )
                    }
                }
            }
            mutableOfflineSavedAt.value = null
            return JsonResponse(
                body = responseBody.ifBlank { "{}" },
                sessionCookie = sessionCookieFrom(connection.headerFields),
                statusCode = responseCode,
                hasNext = connection.getHeaderField("Link").orEmpty().contains("rel=\"next\""),
            )
        } catch (error: IOException) {
            val cached = readCacheScope?.let { it.cache.load(baseURL, it.account, path) }
            if (cached != null) {
                mutableOfflineSavedAt.value = cached.savedAt
                return JsonResponse(cached.body, null, HttpURLConnection.HTTP_OK)
            }
            throw error
        } finally {
            connection.disconnect()
        }
    }

}

internal suspend fun solveSigninChallenge(
    token: String,
    difficulty: Int,
    maximumSolution: Long = 4_194_304,
    timeoutMillis: Long = 25_000,
): Long {
    if (token.isBlank() || token.length > 2048 || difficulty != 14) {
        throw MobileApiException(429, "Sign-in check was invalid. Please try again later.")
    }
    return withContext(Dispatchers.Default) {
        withTimeoutOrNull(timeoutMillis) {
            val digest = MessageDigest.getInstance("SHA-256")
            var solution = 0L
            do {
                currentCoroutineContext().ensureActive()
                val hash = digest.digest("$token:$solution".toByteArray(Charsets.UTF_8))
                if (hash[0].toInt() == 0 && (hash[1].toInt() and 0xfc) == 0) {
                    return@withTimeoutOrNull solution
                }
                solution++
            } while (solution <= maximumSolution)
            throw MobileApiException(429, "Sign-in check could not be completed. Please try again.")
        } ?: throw MobileApiException(429, "Sign-in check timed out. Please try again.")
    }
}

internal fun sessionCookieFrom(headers: Map<String?, List<String>>): String? =
    headers.entries
        .asSequence()
        .filter { (name) -> name.equals("Set-Cookie", ignoreCase = true) }
        .flatMap { (_, values) -> values.asSequence() }
        .map { it.substringBefore(';') }
        .firstOrNull { it.startsWith("connect.sid=") }

internal fun mobileSessionFrom(response: JSONObject) = MemberSession(
    cookieHeader = "",
    accessToken = response.getString("accessToken"),
    refreshToken = response.getString("refreshToken"),
    member = mobileMemberFrom(response.getJSONObject("member")),
)

internal fun mobileApiPath(path: String, method: String, body: String?): String {
    val query = path.substringAfter('?', "").let { if (it.isEmpty()) "" else "?$it" }
    val route = path.substringBefore('?')
    val mapped = when {
        route.startsWith("/api/mobile/v0/") -> route
        route == "/api/users" && method == "GET" && query.startsWith("?search=") -> "/api/mobile/v0/members"
        route == "/api/users" && method == "PUT" -> {
            val hasAccountFields = runCatching {
                val json = JSONObject(body ?: "{}")
                json.has("email") || json.has("newsletter")
            }.getOrDefault(false)
            if (hasAccountFields) "/api/mobile/v0/account" else "/api/mobile/v0/profile"
        }
        route == "/api/users/memberships" -> "/api/mobile/v0/memberships"
        route.startsWith("/api/users/memberships/") -> route.replaceFirst("/api/users/memberships/", "/api/mobile/v0/memberships/")
        route == "/api/users/password" -> "/api/mobile/v0/account/password"
        route == "/api/users/unified-push" || route == "/api/users/unified-push/test" -> route.replaceFirst("/api/", "/api/mobile/v0/")
        route.startsWith("/api/users/mini/") -> route.replaceFirst("/api/users/mini/", "/api/mobile/v0/members/")
        route.startsWith("/api/users/") -> route.replaceFirst("/api/users/", "/api/mobile/v0/profiles/")
        route == "/api/tribes/discovery/connections" -> "/api/mobile/v0/connections"
        route.startsWith("/api/tribes") -> route.replaceFirst("/api/tribes", "/api/mobile/v0/circles")
        route.startsWith("/api/messages/") -> route.replaceFirst("/api/messages/", "/api/mobile/v0/messages/")
        route == "/api/messages" -> "/api/mobile/v0/messages"
        route.startsWith("/api/offers-by/") -> route.replaceFirst("/api/offers-by/", "/api/mobile/v0/offers-by/")
        route == "/api/offers" || route.startsWith("/api/offers/") -> route.replaceFirst("/api/offers", "/api/mobile/v0/offers")
        route == "/api/blocked-users" || route.startsWith("/api/blocked-users/") -> route.replaceFirst("/api/blocked-users", "/api/mobile/v0/blocked-users")
        route.startsWith("/api/contacts/") -> route.replaceFirst("/api/contacts/", "/api/mobile/v0/contacts/")
        route == "/api/experiences" -> "/api/mobile/v0/experiences"
        route == "/api/nostr/author-visibility" -> route
        route == "/api/support" -> "/api/mobile/v0/support"
        else -> route.replaceFirst("/api/", "/api/mobile/v0/")
    }
    return mapped + query
}

internal fun secureApiBaseURL(value: String): String {
    val url = URL(value.trim())
    val isSecure = url.protocol.equals("https", ignoreCase = true)
    val isLoopbackDevelopment =
        url.protocol.equals("http", ignoreCase = true) &&
            url.host.lowercase() in setOf("localhost", "127.0.0.1", "::1", "10.0.2.2")
    require(isSecure || isLoopbackDevelopment) {
        "The Trustroots API must use HTTPS except for a local emulator endpoint."
    }
    require(url.userInfo == null && url.query == null && url.ref == null) {
        "The Trustroots API address must not contain credentials, a query or a fragment."
    }
    require(url.path.isEmpty() || url.path == "/") {
        "The Trustroots API address must be an origin without a path."
    }
    return value.trim().trimEnd('/')
}

internal fun mobileMemberFrom(member: JSONObject): MobileMember {
    val username = member.getString("username")
    return MobileMember(
        username = username,
        displayName = member.optString("displayName").ifBlank { username },
    )
}

internal fun parseAccountDetails(value: JSONObject): AccountDetails {
    val username = value.getString("username")
    return AccountDetails(
        username = username,
        displayName = value.optionalText("displayName") ?: username,
        email = value.optionalText("email").orEmpty(),
        emailTemporary = value.optionalText("emailTemporary"),
        newsletter = value.optBoolean("newsletter", false),
    )
}

private fun encode(value: String): String = URLEncoder.encode(value, Charsets.UTF_8.name())

private fun JSONObject.optionalText(key: String): String? =
    if (isNull(key)) null else optString(key).trim().takeIf { it.isNotEmpty() }

/** Public responses accept both MongoDB and serialised identity field names. */
private fun JSONObject.optionalID(): String? = optionalText("_id") ?: optionalText("id")

private fun JSONArray?.objects(): List<JSONObject> =
    if (this == null) emptyList() else (0 until length()).mapNotNull { optJSONObject(it) }

internal fun parseDashboardConnections(connections: JSONObject): PilotConnections =
    PilotConnections(
        recent = connections.optJSONArray("recent").objects().map(::parseDashboardConnection),
        pins = parseDashboardPins(connections.optJSONArray("hosts"), hosting = true) +
            parseDashboardPins(connections.optJSONArray("meetings"), hosting = false),
    )

private fun parseDashboardConnection(member: JSONObject): PilotConnection {
    val username = member.getString("username")
    return PilotConnection(
        username = username,
        name = member.optionalText("displayName") ?: username,
        activity = member.optionalText("activity"),
    )
}

private fun parseDashboardPins(members: JSONArray?, hosting: Boolean): List<PilotMapPin> =
    members.objects().mapNotNull { member ->
        val location = member.optJSONArray("location") ?: return@mapNotNull null
        val latitude = (location.opt(0) as? Number)?.toDouble() ?: return@mapNotNull null
        val longitude = (location.opt(1) as? Number)?.toDouble() ?: return@mapNotNull null
        if (latitude !in -85.0..85.0 || longitude !in -180.0..180.0) return@mapNotNull null
        PilotMapPin(parseDashboardConnection(member), latitude, longitude, hosting)
    }

private fun JSONObject.optionalTimestamp(key: String): Long? =
    optionalText(key)?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() }

private fun JSONObject.optionalInt(key: String): Int? =
    if (isNull(key)) null else optInt(key)

private fun JSONObject.optionalStringText(key: String): String? =
    (opt(key) as? String)?.trim()?.takeIf(String::isNotEmpty)

internal fun parseMember(value: JSONObject): MemberProfile {
    val username = value.getString("username")
    val languages = value.optJSONArray("languages")
    val memberships = value.optJSONArray("member")
    return MemberProfile(
        id = value.optionalID(),
        username = username,
        displayName = value.optionalText("displayName") ?: username,
        tagline = value.optionalText("tagline"),
        description = value.optionalText("description"),
        location = value.optionalText("locationLiving") ?: value.optionalText("locationFrom"),
        locationLiving = value.optionalText("locationLiving"),
        locationFrom = value.optionalText("locationFrom"),
        languages = if (languages == null) emptyList() else (0 until languages.length())
            .mapNotNull { languages.optString(it).takeIf(String::isNotBlank) },
        circles = if (memberships == null) emptyList() else (0 until memberships.length())
            .mapNotNull { memberships.optJSONObject(it)?.optJSONObject("tribe") }
            .mapNotNull { parseCircleOrNull(it) },
        lastActiveAtMillis = value.optionalTimestamp("seen"),
        replyRate = value.optionalStringText("replyRate"),
        replyTime = value.optionalStringText("replyTime"),
    )
}

internal fun parseMembers(values: JSONArray): List<MemberProfile> =
    (0 until values.length()).map { parseMember(values.getJSONObject(it)) }

private fun parseMessageMember(value: JSONObject): MessageMember = MessageMember(
    id = value.optionalID(),
    username = value.optionalText("username"),
    displayName = value.optionalText("displayName").orEmpty(),
)

internal fun parseThreads(values: JSONArray, currentUsername: String): List<MessageThread> =
    (0 until values.length()).map { index ->
        val value = values.getJSONObject(index)
        val from = parseMessageMember(value.getJSONObject("userFrom"))
        val to = parseMessageMember(value.getJSONObject("userTo"))
        MessageThread(
            id = value.getString("_id"),
            otherMember = if (from.username == currentUsername) to else from,
            excerpt = value.optJSONObject("message")?.optionalText("excerpt").orEmpty(),
            read = value.optBoolean("read", true),
            readOnly = value.optBoolean("readOnly"),
            updatedAt = value.optionalText("updated")?.let { runCatching { Instant.parse(it).toEpochMilli() }.getOrNull() },
        )
    }

internal fun parseMessage(value: JSONObject): DirectMessage = DirectMessage(
    id = value.getString("_id"),
    content = value.getString("content"),
    sender = parseMessageMember(value.getJSONObject("userFrom")),
    recipient = value.optJSONObject("userTo")?.let(::parseMessageMember),
    createdAt = value.optionalTimestamp("created"),
    plainText = value.optionalText("plainText"),
    hostingDetails = value.optJSONObject("hostingDetails")?.let { details ->
        HostingDetails(details.optInt("guests", 1), details.optionalText("arrival"), details.optionalText("departure"))
    },
)

internal fun hostingDetailsValidationMessage(details: HostingDetails): String? {
    if (details.guests !in 1..100) return "Enter a guest count from 1 to 100."
    val arrival = details.arrival
    val departure = details.departure
    if (arrival == null && departure == null) return null
    if (arrival == null || departure == null) return "Enter both arrival and departure dates, or leave both blank."
    val calendarDate = Regex("(?!0000)\\d{4}-\\d{2}-\\d{2}")
    if (!arrival.matches(calendarDate) || !departure.matches(calendarDate)) {
        return "Enter dates in YYYY-MM-DD format."
    }
    val arrivalDate = runCatching { java.time.LocalDate.parse(arrival) }.getOrNull()
        ?: return "Enter dates in YYYY-MM-DD format."
    val departureDate = runCatching { java.time.LocalDate.parse(departure) }.getOrNull()
        ?: return "Enter dates in YYYY-MM-DD format."
    if (!departureDate.isAfter(arrivalDate)) return "Departure must be after arrival."
    return null
}

internal fun hostingDetailsValidationMessage(guests: String, arrival: String, departure: String): String? {
    val count = guests.toIntOrNull() ?: return "Enter the number of guests."
    return hostingDetailsValidationMessage(
        HostingDetails(
            count,
            arrival.trim().takeIf { it.isNotEmpty() },
            departure.trim().takeIf { it.isNotEmpty() },
        ),
    )
}

internal fun parseMessages(values: JSONArray): List<DirectMessage> =
    (0 until values.length()).map { parseMessage(values.getJSONObject(it)) }

internal fun parseContacts(values: JSONArray): List<ProfileContact> =
    (0 until values.length()).mapNotNull { index ->
        val item = values.optJSONObject(index) ?: return@mapNotNull null
        val user = item.optJSONObject("user") ?: return@mapNotNull null
        ProfileContact(item.optionalText("_id") ?: return@mapNotNull null, parseMessageMember(user))
    }

internal fun parseCircleMemberGroups(value: JSONObject): CircleMemberGroups = CircleMemberGroups(
    contacts = parseCircleMemberGroup(value.optJSONArray("contacts")),
    recommenders = parseCircleMemberGroup(value.optJSONArray("recommenders")),
    active = parseCircleMemberGroup(value.optJSONArray("active")),
)

private fun parseCircleMemberGroup(values: JSONArray?): List<MessageMember> =
    if (values == null) emptyList() else (0 until values.length()).mapNotNull { index ->
        values.optJSONObject(index)?.let(::parseMessageMember)
            ?.takeIf { it.username != null }
    }

internal fun parseContactRelationship(value: JSONObject): ContactRelationship =
    ContactRelationship(
        id = value.optionalText("_id"),
        confirmed = value.optBoolean("confirmed", false),
    )

internal fun parseReferences(values: JSONArray): List<ProfileReference> =
    (0 until values.length()).mapNotNull { index ->
        val item = values.optJSONObject(index) ?: return@mapNotNull null
        val author = item.optJSONObject("userFrom") ?: return@mapNotNull null
        ProfileReference(
            id = item.optionalText("_id") ?: return@mapNotNull null,
            author = parseMessageMember(author),
            feedback = item.optionalText("feedbackPublic"),
            recommendation = item.optionalText("recommend"),
            response = item.optJSONObject("response")?.optionalText("feedbackPublic"),
            authorWasGuest = item.optJSONObject("interactions")?.optBoolean("guest", false) == true,
            authorWasHost = item.optJSONObject("interactions")?.optBoolean("host", false) == true,
        )
    }

internal fun parseMapOffers(value: JSONObject): List<MapOffer> {
    val features = value.getJSONArray("features")
    return (0 until features.length()).mapNotNull { index ->
        val feature = features.getJSONObject(index)
        val coordinates = feature.getJSONObject("geometry").getJSONArray("coordinates")
        if (coordinates.length() != 2) return@mapNotNull null
        val longitude = coordinates.getDouble(0)
        val latitude = coordinates.getDouble(1)
        if (!isValidWorldCoordinates(latitude, longitude)) {
            return@mapNotNull null
        }
        val properties = feature.getJSONObject("properties")
        MapOffer(
            properties.getString("id"), latitude, longitude,
            properties.optString("type", "host"),
            properties.optString("status", "yes"),
        )
    }
}

internal fun parseHostOffer(value: JSONObject): HostOffer = HostOffer(
    id = value.getString("_id"),
    status = value.optionalText("status"),
    description = value.optionalText("description") ?: value.optionalText("noOfferDescription"),
    maxGuests = value.optionalInt("maxGuests"),
    user = parseMessageMember(value.getJSONObject("user")),
    meetingStatus = value.optionalText("meetingStatus"),
    volunteering = value.optBoolean("volunteering"),
)

internal fun parseAccommodationOffer(value: JSONObject): AccommodationOffer {
    val location = value.optJSONArray("location")
    val latitude = location?.optDouble(0)?.takeIf { it.isFinite() }
    val longitude = location?.optDouble(1)?.takeIf { it.isFinite() }
    return AccommodationOffer(
        id = value.optionalID(),
        status = value.optionalText("status"),
        description = value.optionalText("description"),
        noOfferDescription = value.optionalText("noOfferDescription"),
        maxGuests = value.optionalInt("maxGuests"),
        showOnlyInMyCircles = value.optBoolean("showOnlyInMyCircles", false),
        latitude = latitude,
        longitude = longitude,
        meetingStatus = value.optionalText("meetingStatus"),
        volunteering = value.optBoolean("volunteering", false),
    )
}

internal fun parseCircles(values: JSONArray): List<TrustrootsCircle> =
    (0 until values.length()).mapNotNull { parseCircleOrNull(values.getJSONObject(it)) }

internal fun parseCircle(value: JSONObject): TrustrootsCircle =
    requireNotNull(parseCircleOrNull(value)) { "Circle response is missing its public identity." }

private fun parseCircleOrNull(value: JSONObject): TrustrootsCircle? {
    val id = value.optionalID() ?: return null
    val slug = value.optionalText("slug") ?: return null
    val label = value.optionalText("label") ?: return null
    return TrustrootsCircle(
        id = id,
        slug = slug,
        label = label,
        description = value.optionalText("description"),
        count = value.optInt("count"),
        image = value.optBoolean("image"),
        color = value.optionalText("color"),
    )
}
