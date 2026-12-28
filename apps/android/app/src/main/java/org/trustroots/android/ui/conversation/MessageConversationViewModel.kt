package org.trustroots.android.ui.conversation

import android.content.Context
import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import org.trustroots.android.api.ConversationPage
import org.trustroots.android.api.ConversationRecipient
import org.trustroots.android.api.DirectMessage
import org.trustroots.android.api.HostingContext
import org.trustroots.android.api.HostingDetails
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MessageDraftStore
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.MobileApiException
import org.trustroots.android.api.asHtmlText
import org.trustroots.android.api.hostingDetailsValidationMessage
import org.trustroots.android.ui.common.requestResult
import org.trustroots.android.ui.common.UiFailure
import org.trustroots.android.ui.common.UiFailureFallback
import org.trustroots.android.ui.common.isAuthenticationFailure
import org.trustroots.android.ui.common.LatestRequest
import org.trustroots.android.ui.common.toUiFailure

internal interface MessageConversationRepository {
    fun updateSession(session: MemberSession): Boolean = false
    fun updateApi(api: MobileApiClient): Boolean = false
    suspend fun member(memberID: String): Result<ConversationRecipient>
    suspend fun messages(memberID: String, page: Int = 1): Result<ConversationPage>
    suspend fun report(username: String, message: String): Result<Unit>
    suspend fun hostingContext(memberID: String): Result<HostingContext> =
        Result.failure(UnsupportedOperationException("Hosting context is unavailable."))
    suspend fun send(
        memberID: String,
        content: String,
        hostingDetails: HostingDetails?,
        hostingDescriptionAcknowledged: Boolean,
    ): Result<DirectMessage>
    fun loadDraft(selfUsername: String, otherKey: String): String
    fun saveDraft(selfUsername: String, otherKey: String, value: String)
    fun clearDraft(selfUsername: String, otherKey: String)
}

internal class MobileApiMessageConversationRepository(
    api: MobileApiClient,
    session: MemberSession,
    context: Context,
) : MessageConversationRepository {
    private var api = api
    private var blockRevision = api.blockRevision.value
    private var session = session
    private val drafts = MessageDraftStore(context.applicationContext)

    override fun updateSession(session: MemberSession): Boolean {
        val changed = this.session.credentialKey != session.credentialKey ||
            this.session.member.username != session.member.username
        this.session = session
        return changed
    }

    override fun updateApi(api: MobileApiClient): Boolean {
        val revision = api.blockRevision.value
        val changed = this.api.backendURL != api.backendURL || blockRevision != revision
        blockRevision = revision
        this.api = api
        return changed
    }

    override suspend fun member(memberID: String) = api.messageMember(session, memberID)
    override suspend fun messages(memberID: String, page: Int) = api.conversation(session, memberID, page)
    override suspend fun report(username: String, message: String) = api.reportMember(session, username, message)
    override suspend fun hostingContext(memberID: String) = api.hostingContext(session, memberID)
    override suspend fun send(
        memberID: String,
        content: String,
        hostingDetails: HostingDetails?,
        hostingDescriptionAcknowledged: Boolean,
    ) = api.sendMessage(session, memberID, content, hostingDetails, hostingDescriptionAcknowledged)
    override fun loadDraft(selfUsername: String, otherKey: String) = drafts.load(selfUsername, otherKey)
    override fun saveDraft(selfUsername: String, otherKey: String, value: String) =
        drafts.save(selfUsername, otherKey, value)
    override fun clearDraft(selfUsername: String, otherKey: String) = drafts.clear(selfUsername, otherKey)
}

internal data class ConversationSessionInvalidation(val id: Long)

internal data class MessageConversationUiState(
    val member: ConversationRecipient? = null,
    val messages: List<DirectMessage> = emptyList(),
    val readOnly: Boolean = false,
    val nextPage: Int? = null,
    val loadingOlder: Boolean = false,
    val olderFailed: Boolean = false,
    val report: ConversationReport? = null,
    val draft: String = "",
    val isLoading: Boolean = true,
    val messagesLoaded: Boolean = false,
    val profileMinimumLength: Int? = null,
    val loadFailed: Boolean = false,
    val isSending: Boolean = false,
    val lastSentMessageID: String? = null,
    val failure: UiFailure? = null,
    val pendingSessionInvalidation: ConversationSessionInvalidation? = null,
    val currentUsername: String = "",
    val hasUnansweredHostingMessage: Boolean? = null,
    val hostingMode: Boolean = false,
    val hostingDescription: String = "",
    val hostingContextLoaded: Boolean = false,
    val hostingContextLoading: Boolean = false,
    val hostingContextError: Boolean = false,
    val hostingAckRequired: Boolean = false,
    val hostingDescriptionAcknowledged: Boolean = false,
    val hostingGuests: String = "1",
    val hostingArrival: String = "",
    val hostingDeparture: String = "",
    val hostingAcknowledgementStale: Boolean = false,
) {
    val showQuickReply: Boolean
        get() {
            if (readOnly || !messagesLoaded || loadFailed || failure != null) return false
            return hasUnansweredHostingMessage ?: messages
                .takeWhile { it.sender.username != currentUsername }
                .any { it.hostingDetails != null }
        }
    val hostingDetailsError: String?
        get() = hostingDetailsValidationMessage(hostingGuests, hostingArrival, hostingDeparture)
    val hostingComposerReady: Boolean
        get() = hostingContextLoaded && !hostingContextLoading && !hostingContextError &&
            (!hostingAckRequired || hostingDescriptionAcknowledged) && hostingDetailsError == null
}

internal data class ConversationReport(
    val draft: String = "",
    val sending: Boolean = false,
    val submitted: Boolean = false,
    val failed: Boolean = false,
)

internal sealed interface MessageConversationEvent {
    data object LoadOlder : MessageConversationEvent
    data object OpenReport : MessageConversationEvent
    data class ReportChanged(val value: String) : MessageConversationEvent
    data object SubmitReport : MessageConversationEvent
    data object DismissReport : MessageConversationEvent
    data object Retry : MessageConversationEvent
    data class DraftChanged(val value: String) : MessageConversationEvent
    data class Send(val content: String) : MessageConversationEvent
    data class QuickReply(val content: String) : MessageConversationEvent
    data class HostingModeChanged(val enabled: Boolean) : MessageConversationEvent
    data object RetryHostingContext : MessageConversationEvent
    data class HostingAcknowledgementChanged(val acknowledged: Boolean) : MessageConversationEvent
    data class HostingGuestsChanged(val value: String) : MessageConversationEvent
    data class HostingArrivalChanged(val value: String) : MessageConversationEvent
    data class HostingDepartureChanged(val value: String) : MessageConversationEvent
    data class SessionChanged(val session: MemberSession) : MessageConversationEvent
    data class SessionInvalidationDelivered(val id: Long) : MessageConversationEvent
}

internal class MessageConversationViewModel(
    private val memberID: String,
    private val repository: MessageConversationRepository,
    initialSession: MemberSession,
    scope: CoroutineScope? = null,
    private val historyOnly: Boolean = false,
) : ViewModel() {
    private val requestScope = scope ?: viewModelScope
    private val loadRequest = LatestRequest(requestScope)
    private val sendRequest = LatestRequest(requestScope)
    private val hostingRequest = LatestRequest(requestScope)
    private val olderRequest = LatestRequest(requestScope)
    private val reportRequest = LatestRequest(requestScope)
    private val mutableState = MutableStateFlow(
        MessageConversationUiState(currentUsername = initialSession.member.username, readOnly = historyOnly),
    )
    val state = mutableState.asStateFlow()

    private var session = initialSession
    private var invalidationID = 0L
    private var invalidationEmitted = false

    init { load() }

    fun onEvent(event: MessageConversationEvent) {
        when (event) {
            MessageConversationEvent.LoadOlder -> loadOlder()
            MessageConversationEvent.OpenReport -> mutableState.update {
                if (it.readOnly && it.report == null) it.copy(report = ConversationReport()) else it
            }
            is MessageConversationEvent.ReportChanged -> mutableState.update {
                if (it.report?.sending == false) it.copy(report = ConversationReport(draft = event.value)) else it
            }
            MessageConversationEvent.SubmitReport -> submitReport()
            MessageConversationEvent.DismissReport -> mutableState.update {
                if (it.report?.sending == true) it else it.copy(report = null)
            }
            MessageConversationEvent.Retry -> if (!mutableState.value.isSending) load()
            is MessageConversationEvent.DraftChanged -> updateDraft(event.value)
            is MessageConversationEvent.Send -> send(event.content)
            is MessageConversationEvent.QuickReply -> send(event.content, fromComposer = false)
            is MessageConversationEvent.HostingModeChanged -> setHostingMode(event.enabled)
            MessageConversationEvent.RetryHostingContext -> loadHostingContext()
            is MessageConversationEvent.HostingAcknowledgementChanged -> mutableState.update {
                it.copy(hostingDescriptionAcknowledged = event.acknowledged, hostingAcknowledgementStale = false)
            }
            is MessageConversationEvent.HostingGuestsChanged -> mutableState.update {
                it.copy(hostingGuests = event.value.filter(Char::isDigit).take(3))
            }
            is MessageConversationEvent.HostingArrivalChanged -> mutableState.update { it.copy(hostingArrival = event.value) }
            is MessageConversationEvent.HostingDepartureChanged -> mutableState.update { it.copy(hostingDeparture = event.value) }
            is MessageConversationEvent.SessionChanged -> updateSession(event.session)
            is MessageConversationEvent.SessionInvalidationDelivered -> mutableState.update {
                if (it.pendingSessionInvalidation?.id == event.id) it.copy(pendingSessionInvalidation = null) else it
            }
        }
    }

    fun updateApi(api: MobileApiClient) {
        if (repository.updateApi(api)) refreshForEnvironmentChange()
    }

    private fun updateSession(value: MemberSession) {
        if (session.credentialKey == value.credentialKey && session.member.username == value.member.username) return
        session = value
        repository.updateSession(value)
        refreshForEnvironmentChange()
    }

    private fun refreshForEnvironmentChange() {
        loadRequest.cancel()
        sendRequest.cancel()
        hostingRequest.cancel()
        olderRequest.cancel()
        reportRequest.cancel()
        invalidationEmitted = false
        mutableState.value = MessageConversationUiState(currentUsername = session.member.username, readOnly = historyOnly)
        load()
    }

    private fun updateDraft(value: String) {
        if (mutableState.value.readOnly) return
        val member = mutableState.value.member ?: return
        val draftKey = member.username ?: member.id
        mutableState.update { it.copy(draft = value) }
        repository.saveDraft(session.member.username, draftKey, value)
    }

    private fun setHostingMode(enabled: Boolean) {
        if (mutableState.value.readOnly) return
        mutableState.update {
            it.copy(
                hostingMode = enabled,
                hostingDescriptionAcknowledged = false,
                hostingAcknowledgementStale = false,
            )
        }
        if (enabled && !mutableState.value.hostingContextLoaded) loadHostingContext()
    }

    private fun loadHostingContext() {
        val member = mutableState.value.member ?: return
        if (mutableState.value.readOnly || mutableState.value.hostingContextLoading) return
        hostingRequest.launch {
            mutableState.update { it.copy(hostingContextLoading = true, hostingContextError = false) }
            val result = requestResult { repository.hostingContext(member.id) }
            val error = result.exceptionOrNull()
            if (error != null) {
                if (error.isAuthenticationFailure()) emitSessionInvalidation()
                else mutableState.update { it.copy(hostingContextLoading = false, hostingContextError = true) }
            } else {
                val context = result.getOrThrow()
                mutableState.update {
                    it.copy(
                        hostingDescription = context.description,
                        hostingAckRequired = context.acknowledgementRequired,
                        hostingContextLoaded = true,
                        hostingContextLoading = false,
                        hostingContextError = false,
                    )
                }
            }
        }
    }

    private fun load() {
        if (invalidationEmitted) return
        loadRequest.launch {
            val messageIDsAtLoadStart = mutableState.value.messages.mapTo(mutableSetOf()) { it.id }
            mutableState.update { it.copy(isLoading = true, messagesLoaded = false, loadFailed = false, failure = null, pendingSessionInvalidation = null) }
            currentCoroutineContext().ensureActive()
            // Inbox and settings hints can be stale after an unblock. Check the thread first
            // for those routes and only fetch a live profile if the server allows composing.
            val history = if (historyOnly) {
                requestResult { repository.messages(memberID) }.getOrElse {
                    fail(it, UiFailureFallback.LOAD_CONVERSATION)
                    return@launch
                }
            } else null
            val memberResult = if (history?.readOnly == true) null else requestResult { repository.member(memberID) }
            val memberError = memberResult?.exceptionOrNull()
            // Older links may start with a hidden profile. Only verified history can recover it.
            if (memberError != null && (memberError as? MobileApiException)?.statusCode != 404) {
                fail(memberError, UiFailureFallback.LOAD_CONVERSATION)
                return@launch
            }
            val member = memberResult?.getOrNull()
            if (member != null) {
                val draft = repository.loadDraft(session.member.username, member.username ?: member.id)
                currentCoroutineContext().ensureActive()
                mutableState.update { it.copy(member = member, draft = draft, readOnly = false) }
            }
            currentCoroutineContext().ensureActive()
            val page = history ?: requestResult { repository.messages(memberID) }.getOrElse {
                fail(it, UiFailureFallback.LOAD_CONVERSATION)
                return@launch
            }
            val participant = if (page.readOnly) page.participant(memberID) else member
            if (participant == null) {
                if (page.readOnly) mutableState.update { it.copy(member = null, readOnly = true) }
                fail(memberError ?: MobileApiException(404), UiFailureFallback.LOAD_CONVERSATION)
                return@launch
            }
            mutableState.update {
                val messagesAddedWhileLoading = it.messages.filterNot { message -> message.id in messageIDsAtLoadStart }
                val addedIDs = messagesAddedWhileLoading.mapTo(mutableSetOf()) { message -> message.id }
                it.copy(
                    member = participant,
                    readOnly = page.readOnly || it.readOnly,
                    nextPage = page.nextPage,
                    messages = messagesAddedWhileLoading + page.messages.filterNot { message -> message.id in addedIDs },
                    profileMinimumLength = if (messagesAddedWhileLoading.isEmpty()) page.profileMinimumLength else null,
                    hasUnansweredHostingMessage = if (messagesAddedWhileLoading.isEmpty()) page.hasUnansweredHostingMessage else false,
                    isLoading = false,
                    messagesLoaded = true,
                    loadFailed = false,
                )
            }
        }
    }

    private fun ConversationPage.participant(id: String): ConversationRecipient? {
        val peer = messages.asSequence().flatMap { sequenceOf(it.sender, it.recipient) }
            .filterNotNull().firstOrNull { it.id == id } ?: return null
        return ConversationRecipient(id, peer.username, peer.displayName)
    }

    private fun canRefresh(state: MessageConversationUiState) =
        state.messagesLoaded && !state.loadFailed && !state.readOnly && !state.isSending && !invalidationEmitted

    /** Refresh the visible page without resetting drafts, pagination or the composer. */
    suspend fun refreshMessages() {
        val before = mutableState.value
        if (!canRefresh(before)) return
        val credentials = session.credentialKey
        val result = requestResult { repository.messages(memberID) }
        val current = mutableState.value
        if (credentials != session.credentialKey || current.messages !== before.messages || !canRefresh(current)) return
        val page = result.getOrElse {
            if (it.isAuthenticationFailure()) emitSessionInvalidation()
            return
        }
        val overlap = page.messages.any { new -> current.messages.any { it.id == new.id } }
        mutableState.update {
            it.copy(
                messages = if (overlap) (page.messages + it.messages).distinctBy { message -> message.id } else page.messages,
                nextPage = if (overlap) it.nextPage else page.nextPage,
                readOnly = page.readOnly,
                hasUnansweredHostingMessage = page.hasUnansweredHostingMessage,
                profileMinimumLength = page.profileMinimumLength,
            )
        }
    }

    private fun loadOlder() {
        val current = mutableState.value
        val page = current.nextPage ?: return
        if (current.loadingOlder || invalidationEmitted) return
        olderRequest.launch {
            mutableState.update { it.copy(loadingOlder = true, olderFailed = false) }
            val result = requestResult { repository.messages(memberID, page) }
            result.fold(
                onSuccess = { older ->
                    mutableState.update {
                        it.copy(
                            loadingOlder = false,
                            nextPage = older.nextPage,
                            readOnly = it.readOnly || older.readOnly,
                            messages = (it.messages + older.messages).distinctBy { message -> message.id },
                        )
                    }
                },
                onFailure = { error ->
                    if (error.isAuthenticationFailure()) emitSessionInvalidation()
                    else mutableState.update { it.copy(loadingOlder = false, olderFailed = true) }
                },
            )
        }
    }

    private fun submitReport() {
        val current = mutableState.value
        val report = current.report ?: return
        val username = current.member?.username ?: return
        if (!current.readOnly || username == current.currentUsername || invalidationEmitted) return
        if (report.sending || report.submitted || report.draft.isBlank()) return
        reportRequest.launch {
            mutableState.update { it.copy(report = report.copy(sending = true, failed = false)) }
            val result = requestResult { repository.report(username, report.draft.trim()) }
            if (result.exceptionOrNull()?.isAuthenticationFailure() == true) {
                emitSessionInvalidation()
                return@launch
            }
            mutableState.update {
                it.copy(report = if (result.isSuccess) ConversationReport(submitted = true) else report.copy(failed = true))
            }
        }
    }

    private fun send(content: String, fromComposer: Boolean = true) {
        val current = mutableState.value
        val member = current.member ?: return
        val trimmed = content.trim()
        if (current.readOnly || current.profileMinimumLength != null || trimmed.isBlank() || current.isSending || invalidationEmitted) return
        val attachHostingDetails = fromComposer && current.hostingMode
        if (attachHostingDetails && !current.hostingComposerReady) return
        sendRequest.launch {
            mutableState.update { it.copy(isSending = true, failure = null) }
            currentCoroutineContext().ensureActive()
            val details = if (attachHostingDetails) HostingDetails(
                guests = current.hostingGuests.toInt(),
                arrival = current.hostingArrival.trim().takeIf { it.isNotBlank() },
                departure = current.hostingDeparture.trim().takeIf { it.isNotBlank() },
            ) else null
            val result = requestResult {
                repository.send(
                    member.id,
                    // Quick replies already contain the hosting response markup.
                    if (fromComposer) trimmed.asHtmlText() else trimmed,
                    details,
                    attachHostingDetails && current.hostingDescriptionAcknowledged,
                )
            }
            val error = result.exceptionOrNull()
            if (error != null) {
                if (error.isAuthenticationFailure()) emitSessionInvalidation()
                else if (error is MobileApiException && error.code == "empty-profile" && error.limit != null) {
                    // The sender's profile may have changed since the conversation was opened.
                    mutableState.update { it.copy(isSending = false, profileMinimumLength = error.limit) }
                } else if ((error as? MobileApiException)?.code == "conversation-read-only") {
                    hostingRequest.cancel()
                    mutableState.update {
                        it.copy(isSending = false, readOnly = true, hostingMode = false, hostingDescription = "",
                            hostingContextLoading = false, hasUnansweredHostingMessage = false)
                    }
                } else if ((error as? MobileApiException)?.code == "hosting-description-acknowledgement-required") {
                    mutableState.update {
                        it.copy(
                            isSending = false,
                            hostingDescriptionAcknowledged = false,
                            hostingContextLoaded = false,
                            hostingContextError = false,
                            hostingAcknowledgementStale = true,
                        )
                    }
                    loadHostingContext()
                } else {
                    mutableState.update { it.copy(isSending = false, failure = error.toUiFailure(UiFailureFallback.SEND_MESSAGE)) }
                }
            } else {
                if (fromComposer) repository.clearDraft(session.member.username, member.username ?: member.id)
                currentCoroutineContext().ensureActive()
                mutableState.update {
                    val message = result.getOrThrow()
                    val sent = it.copy(
                        messages = listOf(message) + it.messages,
                        isSending = false,
                        lastSentMessageID = message.id,
                        hasUnansweredHostingMessage = false,
                        failure = null,
                    )
                    if (!fromComposer) return@update sent
                    sent.copy(
                        draft = "",
                        hostingMode = false,
                        hostingDescription = "",
                        hostingContextLoaded = false,
                        hostingContextError = false,
                        hostingAckRequired = false,
                        hostingDescriptionAcknowledged = false,
                        hostingGuests = "1",
                        hostingArrival = "",
                        hostingDeparture = "",
                        hostingAcknowledgementStale = false,
                    )
                }
            }
        }
    }

    private suspend fun fail(error: Throwable, fallback: UiFailureFallback) {
        if (error.isAuthenticationFailure()) emitSessionInvalidation()
        else mutableState.update {
            it.copy(isLoading = false, messagesLoaded = true, loadFailed = true, failure = error.toUiFailure(fallback))
        }
    }

    private suspend fun emitSessionInvalidation() {
        currentCoroutineContext().ensureActive()
        if (invalidationEmitted) return
        invalidationEmitted = true
        mutableState.update {
            it.copy(isLoading = false, messagesLoaded = true, loadFailed = false, isSending = false,
                hostingContextLoading = false,
                pendingSessionInvalidation = ConversationSessionInvalidation(++invalidationID))
        }
    }


    override fun onCleared() {
        loadRequest.cancel()
        sendRequest.cancel()
        hostingRequest.cancel()
        olderRequest.cancel()
        reportRequest.cancel()
        mutableState.value = MessageConversationUiState(isLoading = false)
        super.onCleared()
    }
}

internal fun ViewModelStoreOwner.messageConversationViewModel(
    memberID: String,
    api: MobileApiClient,
    session: MemberSession,
    context: Context,
    historyOnly: Boolean,
): MessageConversationViewModel = ViewModelProvider(this, MessageConversationViewModelFactory(
    memberID, MobileApiMessageConversationRepository(api, session, context), session, historyOnly,
)).get(MessageConversationViewModel::class.java)

internal class MessageConversationViewModelFactory(
    private val memberID: String,
    private val repository: MessageConversationRepository,
    private val session: MemberSession,
    private val historyOnly: Boolean = false,
) : ViewModelProvider.Factory {
    override fun <T : ViewModel> create(modelClass: Class<T>): T {
        require(modelClass.isAssignableFrom(MessageConversationViewModel::class.java))
        @Suppress("UNCHECKED_CAST")
        return MessageConversationViewModel(memberID, repository, session, historyOnly = historyOnly) as T
    }
}
