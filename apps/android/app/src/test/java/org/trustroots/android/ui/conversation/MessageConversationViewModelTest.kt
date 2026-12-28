package org.trustroots.android.ui.conversation

import android.content.Context
import android.os.Looper
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleOwner
import androidx.lifecycle.LifecycleRegistry
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.trustroots.android.api.DirectMessage
import org.trustroots.android.api.HostingDetails
import org.trustroots.android.api.HostingContext
import org.trustroots.android.api.ConversationPage
import org.trustroots.android.api.ConversationRecipient
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MessageMember
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.MobileApiException
import org.trustroots.android.api.MobileMember
import org.trustroots.android.ui.common.UiFailureFallback
import org.trustroots.android.ui.common.UiFailure

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class MessageConversationViewModelTest {
    @Test
    fun escapesComposerTextButPreservesQuickReplyMarkup() = withScope { scope ->
        val repository = FakeConversationRepository(Result.success(member), Result.success(emptyList()), "")
        val model = MessageConversationViewModel(member.id, repository, session(), scope)
        model.onEvent(MessageConversationEvent.Send("Pack <gear> & &lt;"))
        assertEquals("Pack &lt;gear&gt; &amp; &amp;lt;", repository.sentContent)
        model.onEvent(MessageConversationEvent.QuickReply("<p>Yes</p>"))
        assertEquals("<p>Yes</p>", repository.sentContent)
    }

    @Test
    fun refreshMergesRepliesWithoutLosingDraftOrOlderMessages() = withScope { scope ->
        val repository = FakeConversationRepository(Result.success(member), Result.success(listOf(sent, incoming)), "")
        val model = MessageConversationViewModel(member.id, repository, session(), scope)
        model.onEvent(MessageConversationEvent.DraftChanged("Still typing"))
        val reply = incoming.copy(id = "another-reply")
        repository.messagesHandler = { Result.success(listOf(reply, sent)) }
        kotlinx.coroutines.runBlocking { model.refreshMessages() }
        assertEquals(listOf(reply, sent, incoming), model.state.value.messages)
        assertEquals("Still typing", model.state.value.draft)
    }

    @Test
    fun pollsOnlyWhileResumedAndRefreshesImmediatelyOnReturn() = withScope { scope ->
        val repository = FakeConversationRepository(Result.success(member), Result.success(listOf(incoming)), "")
        val model = MessageConversationViewModel(member.id, repository, session(), scope)
        val owner = object : LifecycleOwner {
            override val lifecycle = LifecycleRegistry(this)
        }
        val clock = shadowOf(Looper.getMainLooper())
        val polling = scope.launch(Dispatchers.Main.immediate) { model.refreshWhileResumed(owner.lifecycle) }
        owner.lifecycle.currentState = Lifecycle.State.RESUMED
        clock.idleFor(29, java.util.concurrent.TimeUnit.SECONDS)
        assertEquals(1, repository.messageLookups.size)
        clock.idleFor(1, java.util.concurrent.TimeUnit.SECONDS)
        assertEquals(2, repository.messageLookups.size)
        clock.idleFor(30, java.util.concurrent.TimeUnit.SECONDS)
        assertEquals(3, repository.messageLookups.size)
        owner.lifecycle.currentState = Lifecycle.State.STARTED
        clock.idleFor(60, java.util.concurrent.TimeUnit.SECONDS)
        assertEquals(3, repository.messageLookups.size)
        owner.lifecycle.currentState = Lifecycle.State.RESUMED
        clock.idle()
        assertEquals(4, repository.messageLookups.size)
        owner.lifecycle.currentState = Lifecycle.State.DESTROYED
        clock.idle()
        assertTrue(polling.isCompleted)

        // Navigation can dispose the entry before its launch effect starts.
        runBlocking { model.refreshWhileResumed(owner.lifecycle) }
        clock.idleFor(30, java.util.concurrent.TimeUnit.SECONDS)
        assertEquals(4, repository.messageLookups.size)
    }

    @Test
    fun refreshReplacesDisjointHistoryAndStopsWhenReadOnly() = withScope { scope ->
        val repository = FakeConversationRepository(Result.success(member), Result.success(listOf(sent)), "")
        val model = MessageConversationViewModel(member.id, repository, session(), scope)
        repository.pageHandler = { Result.success(ConversationPage(listOf(incoming), false, true, 2)) }
        runBlocking { model.refreshMessages() }
        assertEquals(listOf(incoming), model.state.value.messages)
        assertEquals(2, model.state.value.nextPage)
        assertTrue(model.state.value.readOnly)
        runBlocking { model.refreshMessages() }
        assertEquals(2, repository.messageLookups.size)
    }

    @Test
    fun refreshKeepsHistoryOnNetworkFailureAndStopsAfterAuthenticationFailure() = withScope { scope ->
        val repository = FakeConversationRepository(Result.success(member), Result.success(listOf(incoming)), "")
        val model = MessageConversationViewModel(member.id, repository, session(), scope)
        repository.messagesHandler = { Result.failure(IOException("offline")) }
        runBlocking { model.refreshMessages() }
        assertEquals(listOf(incoming), model.state.value.messages)
        assertNull(model.state.value.pendingSessionInvalidation)
        repository.messagesHandler = { Result.failure(MobileApiException(401)) }
        runBlocking { model.refreshMessages() }
        assertTrue(model.state.value.pendingSessionInvalidation != null)
        runBlocking { model.refreshMessages() }
        assertEquals(3, repository.messageLookups.size)
    }

    @Test
    fun refreshWaitsForSuccessfulInitialLoad() = withScope { scope ->
        val pending = CompletableDeferred<Result<List<DirectMessage>>>()
        val repository = FakeConversationRepository(Result.success(member), Result.success(emptyList()), "")
        repository.messagesHandler = { pending.await() }
        val model = MessageConversationViewModel(member.id, repository, session(), scope)
        assertFalse(model.state.value.messagesLoaded)
        runBlocking { model.refreshMessages() }
        pending.complete(Result.failure(IOException("offline")))
        assertTrue(model.state.value.loadFailed)
        runBlocking { model.refreshMessages() }
        assertEquals(1, repository.messageLookups.size)
    }

    @Test
    fun staleRefreshCannotOverwriteASendOrAnotherSession() = withScope { scope ->
        val repository = FakeConversationRepository(Result.success(member), Result.success(listOf(incoming)), "")
        val model = MessageConversationViewModel(member.id, repository, session(), scope)
        fun startRefresh(): CompletableDeferred<Result<List<DirectMessage>>> {
            val response = CompletableDeferred<Result<List<DirectMessage>>>()
            repository.messagesHandler = { response.await() }
            scope.launch { model.refreshMessages() }
            return response
        }
        val pendingSend = CompletableDeferred<Result<DirectMessage>>()
        repository.sendHandler = { _, _ -> pendingSend.await() }
        val duringSend = startRefresh()
        model.onEvent(MessageConversationEvent.Send("A new note"))
        assertTrue(model.state.value.isSending)
        duringSend.complete(Result.success(emptyList()))
        assertEquals(listOf(incoming), model.state.value.messages)
        pendingSend.complete(Result.success(sent))
        val beforeSend = startRefresh()
        val another = sent.copy(id = "another-note")
        repository.sendHandler = { _, _ -> Result.success(another) }
        model.onEvent(MessageConversationEvent.Send("Another note"))
        beforeSend.complete(Result.success(emptyList()))
        assertEquals(another, model.state.value.messages.first())
        val oldSession = startRefresh()
        repository.messagesHandler = { Result.success(listOf(incoming)) }
        model.onEvent(MessageConversationEvent.SessionChanged(session("connect.sid=another-session")))
        oldSession.complete(Result.failure(MobileApiException(401)))
        assertNull(model.state.value.pendingSessionInvalidation)
        assertEquals(listOf(incoming), model.state.value.messages)
    }

    @Test
    fun repositoryDefaultHostingContextFailsClosed() = withScope { _ ->
        val repository = object : MessageConversationRepository by FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        ) {
            override suspend fun hostingContext(memberID: String) =
                super<MessageConversationRepository>.hostingContext(memberID)
        }

        val result = kotlinx.coroutines.runBlocking { repository.hostingContext("member-owl") }
        assertTrue(result.exceptionOrNull() is UnsupportedOperationException)
    }

    @Test
    fun quickReplyVisibilityShortCircuitsForUnloadedFailedOrOutgoingThreads() {
        assertFalse(
            MessageConversationUiState(messages = listOf(incoming), currentUsername = "steady-heron")
                .showQuickReply,
        )
        assertFalse(
            MessageConversationUiState(
                messages = listOf(incoming),
                messagesLoaded = true,
                loadFailed = true,
                currentUsername = "steady-heron",
            ).showQuickReply,
        )
        assertFalse(
            MessageConversationUiState(
                messages = listOf(incoming),
                messagesLoaded = true,
                failure = UiFailure(fallback = UiFailureFallback.LOAD_CONVERSATION),
                currentUsername = "steady-heron",
            ).showQuickReply,
        )
        assertFalse(
            MessageConversationUiState(
                messages = listOf(sent, incoming),
                messagesLoaded = true,
                currentUsername = "steady-heron",
            ).showQuickReply,
        )
    }

    @Test
    fun serverHostingReplyStatusCanReferToMessagesOutsideTheLoadedPage() {
        assertTrue(
            MessageConversationUiState(messagesLoaded = true, hasUnansweredHostingMessage = true)
                .showQuickReply,
        )
    }

    @Test
    fun hostingComposerReadinessRejectsEachIncompleteRequirement() {
        assertFalse(MessageConversationUiState(hostingContextLoaded = false).hostingComposerReady)
        assertFalse(
            MessageConversationUiState(hostingContextLoaded = true, hostingContextLoading = true)
                .hostingComposerReady,
        )
        assertFalse(
            MessageConversationUiState(hostingContextLoaded = true, hostingContextError = true)
                .hostingComposerReady,
        )
        assertFalse(
            MessageConversationUiState(
                hostingContextLoaded = true,
                hostingAckRequired = true,
                hostingDescriptionAcknowledged = false,
            ).hostingComposerReady,
        )
        assertFalse(
            MessageConversationUiState(hostingContextLoaded = true, hostingGuests = "0")
                .hostingComposerReady,
        )
        assertTrue(
            MessageConversationUiState(
                hostingContextLoaded = true,
                hostingAckRequired = true,
                hostingDescriptionAcknowledged = true,
                hostingGuests = "2",
                hostingArrival = "2027-05-01",
                hostingDeparture = "2027-05-04",
            ).hostingComposerReady,
        )
    }

    @Test
    fun factoryRejectsAnUnrelatedViewModelType() {
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        )
        val failure = runCatching {
            MessageConversationViewModelFactory("member-owl", repository, session())
                .create(OtherViewModel::class.java)
        }.exceptionOrNull()

        assertTrue(failure is IllegalArgumentException)
    }

    @Test
    fun repositoryDefaultApiUpdateKeepsAStaticConversationRepository() {
        val repository = object : MessageConversationRepository by FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        ) {
            override fun updateApi(api: MobileApiClient): Boolean =
                super<MessageConversationRepository>.updateApi(api)
        }

        assertFalse(repository.updateApi(MobileApiClient("https://api.example.test")))
    }

    @Test
    fun resolvesRecipientWithoutAnInboxAndLoadsMessagesAndSavedDraft() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(listOf(incoming)),
            initialDraft = "A fictional saved draft",
        )
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        assertEquals(listOf("member-owl"), repository.memberLookups)
        assertEquals(listOf("member-owl"), repository.messageLookups)
        assertEquals("steady-owl", repository.loadedDraftKey)
        assertEquals("A fictional saved draft", model.state.value.draft)
        assertEquals(member, model.state.value.member)
        assertTrue(model.state.value.showQuickReply)
    }

    @Test
    fun profileMinimumBlocksSendingUntilTheEditorRefreshesTheThread() = withScope { scope ->
        val repository = FakeConversationRepository(Result.success(member), Result.success(emptyList()), "Saved draft")
        repository.pageHandler = { Result.success(ConversationPage(emptyList(), profileMinimumLength = 175)) }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        assertEquals(175, model.state.value.profileMinimumLength)
        model.onEvent(MessageConversationEvent.Send("Saved draft"))
        assertEquals(0, repository.sendCalls)
        repository.pageHandler = null
        model.onEvent(MessageConversationEvent.Retry)
        assertNull(model.state.value.profileMinimumLength)
        assertEquals("Saved draft", model.state.value.draft)
        model.onEvent(MessageConversationEvent.Send("Saved draft"))
        assertEquals(1, repository.sendCalls)
    }

    @Test
    fun profileErrorWithoutALimitKeepsTheOriginalServerMessage() = withScope { scope ->
        val repository = FakeConversationRepository(
            Result.success(member), Result.success(emptyList()), "Saved draft",
            sendResult = Result.failure(MobileApiException(400, "Extend your profile", code = "empty-profile")),
        )
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        model.onEvent(MessageConversationEvent.Send("Saved draft"))
        assertNull(model.state.value.profileMinimumLength)
        assertEquals("Extend your profile", model.state.value.failure?.serverMessage)
    }

    @Test
    fun profileChangedSinceLoadingPreservesDraftAndShowsTheReturnedMinimum() = withScope { scope ->
        val repository = FakeConversationRepository(
            Result.success(member), Result.success(emptyList()), "Saved draft",
            sendResult = Result.failure(MobileApiException(400, code = "empty-profile", limit = 180)),
        )
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        model.onEvent(MessageConversationEvent.Send("Saved draft"))
        assertEquals(180, model.state.value.profileMinimumLength)
        assertEquals("Saved draft", model.state.value.draft)
        assertFalse(model.state.value.isSending)
        assertNull(repository.clearedDraftKey)
    }

    @Test
    fun draftAndSendAreIgnoredUntilTheRecipientLoads() = withScope { scope ->
        val lookupStarted = CompletableDeferred<Unit>()
        val loadedMember = CompletableDeferred<Result<ConversationRecipient>>()
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "A fictional saved draft",
        ).apply {
            memberHandler = {
                lookupStarted.complete(Unit)
                loadedMember.await()
            }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        assertTrue("The recipient lookup should be waiting", lookupStarted.isCompleted)

        model.onEvent(MessageConversationEvent.DraftChanged("A fictional early draft"))
        model.onEvent(MessageConversationEvent.Send("A fictional early message"))

        assertEquals("", model.state.value.draft)
        assertNull(repository.savedDraftKey)
        assertEquals(0, repository.sendCalls)

        loadedMember.complete(Result.success(member))

        assertEquals("A fictional saved draft", model.state.value.draft)
        assertEquals(member, model.state.value.member)
        assertEquals(0, repository.sendCalls)
    }

    @Test
    fun messageLoadFinishingAfterSendKeepsTheNewOutgoingMessage() = withScope { scope ->
        val loadStarted = CompletableDeferred<Unit>()
        val loadedMessages = CompletableDeferred<Result<List<DirectMessage>>>()
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        ).apply {
            messagesHandler = {
                loadStarted.complete(Unit)
                loadedMessages.await()
            }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        assertTrue("The initial conversation load should be waiting", loadStarted.isCompleted)

        model.onEvent(MessageConversationEvent.Send("A fictional new note"))

        assertEquals(listOf(sent), model.state.value.messages)
        loadedMessages.complete(Result.success(listOf(incoming)))

        assertEquals(listOf(sent, incoming), model.state.value.messages)
        assertTrue(model.state.value.messagesLoaded)
    }

    @Test
    fun messageLoadDoesNotDuplicateAnOutgoingMessageAlreadyReturnedByTheServer() = withScope { scope ->
        val loadStarted = CompletableDeferred<Unit>()
        val loadedMessages = CompletableDeferred<Result<List<DirectMessage>>>()
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        ).apply {
            messagesHandler = {
                loadStarted.complete(Unit)
                loadedMessages.await()
            }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        assertTrue("The initial conversation load should be waiting", loadStarted.isCompleted)

        model.onEvent(MessageConversationEvent.Send("A fictional new note"))
        loadedMessages.complete(Result.success(listOf(sent, incoming)))

        assertEquals(listOf(sent, incoming), model.state.value.messages)
    }

    @Test
    fun refreshedMessagesReplaceOldMessagesButKeepMessagesSentDuringTheRefresh() = withScope { scope ->
        val oldMessage = DirectMessage("old-message", "A fictional old note", incomingSender)
        val refreshStarted = CompletableDeferred<Unit>()
        val refreshedMessages = CompletableDeferred<Result<List<DirectMessage>>>()
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(listOf(oldMessage)),
            initialDraft = "",
        ).apply {
            messagesHandler = {
                if (messageLookups.size == 1) Result.success(listOf(oldMessage))
                else {
                    refreshStarted.complete(Unit)
                    refreshedMessages.await()
                }
            }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        assertEquals(listOf(oldMessage), model.state.value.messages)

        model.onEvent(MessageConversationEvent.Retry)
        assertTrue("The refresh should be waiting", refreshStarted.isCompleted)
        model.onEvent(MessageConversationEvent.Send("A fictional new note"))
        refreshedMessages.complete(Result.success(listOf(incoming)))

        assertEquals(listOf(sent, incoming), model.state.value.messages)
    }

    @Test
    fun missingRecipientCanRetryWithoutReadingInboxState() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.failure(MobileApiException(404, "Fictional member unavailable.")),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        )
        val model = MessageConversationViewModel("missing-member", repository, session(), scope)
        assertTrue(model.state.value.loadFailed)
        assertNull(model.state.value.member)
        assertEquals("Fictional member unavailable.", model.state.value.failure?.serverMessage)

        repository.memberResult = Result.success(member)
        model.onEvent(MessageConversationEvent.Retry)

        assertEquals(listOf("missing-member", "missing-member"), repository.memberLookups)
        assertEquals(listOf("missing-member", "missing-member"), repository.messageLookups)
        assertTrue(model.state.value.messagesLoaded)
        assertFalse(model.state.value.loadFailed)
    }

    @Test
    fun hiddenProfileAllowsReadingAndReportingTheVerifiedWelcomeRecipient() = withScope { scope ->
        val welcome = sent.copy(recipient = incomingSender)
        val repository = FakeConversationRepository(
            memberResult = Result.failure(MobileApiException(404)),
            messagesResult = Result.success(emptyList()),
            initialDraft = "draft",
        ).apply {
            pageHandler = { Result.success(ConversationPage(listOf(welcome), true, readOnly = true)) }
        }
        val model = MessageConversationViewModel(member.id, repository, session(), scope)
        assertTrue(model.state.value.readOnly)
        assertEquals(member, model.state.value.member)
        assertEquals(listOf(welcome), model.state.value.messages)
        assertFalse(model.state.value.showQuickReply)
        assertNull(repository.loadedDraftKey)
        model.onEvent(MessageConversationEvent.DraftChanged("ignored"))
        model.onEvent(MessageConversationEvent.Send("ignored"))
        model.onEvent(MessageConversationEvent.QuickReply("ignored"))
        model.onEvent(MessageConversationEvent.HostingModeChanged(true))
        model.onEvent(MessageConversationEvent.RetryHostingContext)
        assertEquals(0, repository.sendCalls)
        assertEquals(0, repository.hostingContextLookups)
        assertNull(repository.savedDraftKey)

        model.onEvent(MessageConversationEvent.OpenReport)
        model.onEvent(MessageConversationEvent.SubmitReport)
        model.onEvent(MessageConversationEvent.DismissReport)
        assertTrue(repository.reports.isEmpty())
        assertNull(model.state.value.report)

        model.onEvent(MessageConversationEvent.OpenReport)
        model.onEvent(MessageConversationEvent.ReportChanged("  A test concern.  "))
        repository.reportResult = Result.failure(IOException())
        model.onEvent(MessageConversationEvent.SubmitReport)
        assertTrue(requireNotNull(model.state.value.report).failed)
        assertEquals("  A test concern.  ", model.state.value.report?.draft)
        repository.reportResult = Result.success(Unit)
        model.onEvent(MessageConversationEvent.SubmitReport)
        assertTrue(requireNotNull(model.state.value.report).submitted)
        model.onEvent(MessageConversationEvent.SubmitReport)
        assertEquals(List(2) { "steady-owl" to "A test concern." }, repository.reports)
        assertTrue(model.state.value.readOnly)
        assertEquals(listOf(welcome), model.state.value.messages)
    }

    @Test
    fun accountHistoryNeedsNoProfileAndCanLoadOlderMessagesWithRetry() = withScope { scope ->
        var attempts = 0
        val repository = FakeConversationRepository(
            memberResult = Result.failure(IOException()),
            messagesResult = Result.success(emptyList()), initialDraft = "",
        ).apply {
            pageHandler = { page ->
                when {
                    page == 1 -> Result.success(ConversationPage(listOf(incoming), false, true, 2))
                    ++attempts == 1 -> Result.failure(IOException())
                    else -> Result.success(ConversationPage(listOf(incoming, sent), false, true))
                }
            }
        }
        val model = MessageConversationViewModel(member.id, repository, session(), scope, historyOnly = true)
        assertTrue(repository.memberLookups.isEmpty())
        assertTrue(model.state.value.readOnly)
        assertEquals(member, model.state.value.member)
        model.onEvent(MessageConversationEvent.LoadOlder)
        assertTrue(model.state.value.olderFailed)
        model.onEvent(MessageConversationEvent.LoadOlder)
        assertFalse(model.state.value.olderFailed)
        assertEquals(listOf(incoming, sent), model.state.value.messages)
        assertNull(model.state.value.nextPage)
        model.onEvent(MessageConversationEvent.LoadOlder)
        assertEquals(2, attempts)
    }

    @Test
    fun staleHistoryHintRestoresComposerAndDraftOnlyAfterAConfirmedUnblock() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(listOf(incoming)),
            initialDraft = "saved",
        )
        val model = MessageConversationViewModel(member.id, repository, session(), scope, historyOnly = true)
        assertFalse(model.state.value.readOnly)
        assertEquals(listOf(member.id), repository.memberLookups)
        assertEquals(listOf(member.id), repository.messageLookups)
        assertEquals("saved", model.state.value.draft)
        model.onEvent(MessageConversationEvent.Send("saved"))
        assertEquals(1, repository.sendCalls)
    }

    @Test
    fun noHistoryOrMismatchedParticipantCannotOpenAReportTarget() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.failure(MobileApiException(404)),
            messagesResult = Result.success(emptyList()), initialDraft = "",
        ).apply {
            pageHandler = { Result.success(ConversationPage(listOf(sent), false, readOnly = true)) }
        }
        val model = MessageConversationViewModel(member.id, repository, session(), scope, historyOnly = true)
        assertTrue(model.state.value.loadFailed)
        assertNull(model.state.value.member)
    }

    @Test
    fun expiredSessionWhileReportingOrPagingInvalidatesTheSessionOnlyOnce() = withScope { scope ->
        for (reporting in listOf(false, true)) {
            val repository = FakeConversationRepository(
                memberResult = Result.failure(MobileApiException(404)),
                messagesResult = Result.success(emptyList()), initialDraft = "",
            ).apply {
                pageHandler = { page ->
                    if (page == 1) Result.success(ConversationPage(listOf(incoming), false, true, 2))
                    else Result.failure(MobileApiException(401))
                }
                reportResult = Result.failure(MobileApiException(401))
            }
            val model = MessageConversationViewModel(member.id, repository, session(), scope, historyOnly = true)
            model.onEvent(MessageConversationEvent.OpenReport)
            model.onEvent(MessageConversationEvent.ReportChanged("Test concern"))
            val event = if (reporting) MessageConversationEvent.SubmitReport else MessageConversationEvent.LoadOlder
            model.onEvent(event)
            assertTrue(model.state.value.pendingSessionInvalidation != null)
            model.onEvent(event)
            assertEquals(if (reporting) 1 else 0, repository.reports.size)
            assertEquals(if (reporting) 1 else 2, repository.messageLookups.size)
        }
    }

    @Test
    fun historyFailureCanRetryWithoutOpeningContactOrReportingAnUnverifiedMember() = withScope { scope ->
        val repository = FakeConversationRepository(Result.success(member), Result.success(emptyList()), "")
        repository.pageHandler = { Result.failure(IOException()) }
        val model = MessageConversationViewModel(member.id, repository, session(), scope, historyOnly = true)
        assertTrue(model.state.value.loadFailed)
        model.onEvent(MessageConversationEvent.OpenReport)
        model.onEvent(MessageConversationEvent.ReportChanged("unverified"))
        model.onEvent(MessageConversationEvent.SubmitReport)
        model.onEvent(MessageConversationEvent.DismissReport)
        for (username in listOf(null, "steady-heron")) {
            val unknown = incoming.copy(sender = incomingSender.copy(username = username))
            repository.pageHandler = { Result.success(ConversationPage(listOf(unknown), false, true)) }
            model.onEvent(MessageConversationEvent.Retry)
            assertFalse(model.state.value.loadFailed)
            assertEquals(listOf(unknown), model.state.value.messages)
            model.onEvent(MessageConversationEvent.OpenReport)
            model.onEvent(MessageConversationEvent.ReportChanged("unverified"))
            model.onEvent(MessageConversationEvent.SubmitReport)
            model.onEvent(MessageConversationEvent.DismissReport)
        }
        assertTrue(repository.reports.isEmpty())
        assertTrue(repository.memberLookups.isEmpty())
    }

    @Test
    fun pendingReportCannotBeDismissedOverwrittenOrDuplicated() = withScope { scope ->
        val waiting = CompletableDeferred<Result<Unit>>()
        val repository = FakeConversationRepository(Result.success(member), Result.success(emptyList()), "").apply {
            pageHandler = { Result.success(ConversationPage(listOf(incoming), false, true, 2)) }
            pendingReport = waiting
        }
        val model = MessageConversationViewModel(member.id, repository, session(), scope, historyOnly = true)
        model.onEvent(MessageConversationEvent.ReportChanged("no dialog"))
        model.onEvent(MessageConversationEvent.DismissReport)
        model.onEvent(MessageConversationEvent.SubmitReport)
        assertNull(model.state.value.report)
        model.onEvent(MessageConversationEvent.OpenReport)
        model.onEvent(MessageConversationEvent.ReportChanged("first"))
        model.onEvent(MessageConversationEvent.SubmitReport)
        model.onEvent(MessageConversationEvent.OpenReport)
        model.onEvent(MessageConversationEvent.ReportChanged("second"))
        model.onEvent(MessageConversationEvent.DismissReport)
        model.onEvent(MessageConversationEvent.SubmitReport)
        assertEquals(ConversationReport(draft = "first", sending = true), model.state.value.report)
        waiting.complete(Result.failure(MobileApiException(401)))
        model.onEvent(MessageConversationEvent.LoadOlder)
        assertEquals(listOf("steady-owl" to "first"), repository.reports)
        assertEquals(listOf(member.id), repository.messageLookups)
        assertTrue(model.state.value.pendingSessionInvalidation != null)
    }

    @Test
    fun reportNeedsAnActiveSessionAndReadOnlyConversation() = withScope { scope ->
        val repository = FakeConversationRepository(Result.success(member), Result.success(emptyList()), "").apply {
            pageHandler = { Result.success(ConversationPage(listOf(incoming), false, true, 2)) }
        }
        val model = MessageConversationViewModel(member.id, repository, session(), scope, historyOnly = true)
        model.onEvent(MessageConversationEvent.OpenReport)
        model.onEvent(MessageConversationEvent.ReportChanged("new report"))
        repository.pageHandler = { Result.failure(MobileApiException(401)) }
        model.onEvent(MessageConversationEvent.LoadOlder)
        model.onEvent(MessageConversationEvent.SubmitReport)
        assertTrue(repository.reports.isEmpty())
        assertTrue(model.state.value.pendingSessionInvalidation != null)

        repository.pageHandler = { Result.success(ConversationPage(listOf(incoming), false, true)) }
        model.onEvent(MessageConversationEvent.SessionChanged(session("connect.sid=new")))
        assertNull(model.state.value.report)
        model.onEvent(MessageConversationEvent.OpenReport)
        model.onEvent(MessageConversationEvent.ReportChanged("saved concern"))
        repository.pageHandler = { Result.success(ConversationPage(listOf(incoming), false)) }
        model.onEvent(MessageConversationEvent.Retry)
        model.onEvent(MessageConversationEvent.SubmitReport)
        model.onEvent(MessageConversationEvent.DismissReport)
        model.onEvent(MessageConversationEvent.OpenReport)
        assertFalse(model.state.value.readOnly)
        assertNull(model.state.value.report)
        assertTrue(repository.reports.isEmpty())
    }

    @Test
    fun olderPageChecksForANewBlockAndIgnoresConcurrentLoads() = withScope { scope ->
        for (newBlock in listOf(false, true)) {
            val pending = CompletableDeferred<Result<ConversationPage>>()
            val repository = FakeConversationRepository(Result.success(member), Result.success(emptyList()), "").apply {
                pageHandler = { page ->
                    if (page == 1) Result.success(ConversationPage(listOf(incoming), false, false, 2))
                    else pending.await()
                }
            }
            val model = MessageConversationViewModel(member.id, repository, session(), scope)
            model.onEvent(MessageConversationEvent.LoadOlder)
            model.onEvent(MessageConversationEvent.LoadOlder)
            assertTrue(model.state.value.loadingOlder)
            assertEquals(listOf(member.id, member.id), repository.messageLookups)
            pending.complete(Result.success(ConversationPage(listOf(sent), false, newBlock)))
            assertEquals(newBlock, model.state.value.readOnly)
            assertFalse(model.state.value.loadingOlder)
            assertEquals(listOf(incoming, sent), model.state.value.messages)
        }
    }

    @Test
    fun staleHistoryCannotReopenComposerAfterRejectedSend() = withScope { scope ->
        val pending = CompletableDeferred<Result<ConversationPage>>()
        val repository = FakeConversationRepository(
            Result.success(member), Result.success(emptyList()), "saved",
            sendResult = Result.failure(MobileApiException(409, code = "conversation-read-only")),
        ).apply { pageHandler = { pending.await() } }
        val model = MessageConversationViewModel(member.id, repository, session(), scope)
        model.onEvent(MessageConversationEvent.Send("saved"))
        pending.complete(Result.success(ConversationPage(listOf(incoming), true)))
        assertTrue(model.state.value.readOnly)
        assertFalse(model.state.value.showQuickReply)
        assertEquals(listOf(incoming), model.state.value.messages)
    }

    @Test
    fun staleSendSwitchesToReadOnlyWithoutSigningOutOrLosingDraft() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(listOf(incoming)),
            initialDraft = "kept",
            sendResult = Result.failure(MobileApiException(409, code = "conversation-read-only")),
        )
        val model = MessageConversationViewModel(member.id, repository, session(), scope)
        assertTrue(model.state.value.showQuickReply)
        model.onEvent(MessageConversationEvent.Send("kept"))
        val state = model.state.value
        assertTrue(state.readOnly)
        assertFalse(state.showQuickReply)
        assertFalse(state.isSending)
        assertNull(state.pendingSessionInvalidation)
        assertNull(state.failure)
        assertEquals(listOf(incoming), state.messages)
        assertEquals("kept", state.draft)
        model.onEvent(MessageConversationEvent.Send("again"))
        assertEquals(1, repository.sendCalls)
    }

    @Test
    fun messageLoadFailureKeepsRecipientAndRetryRestoresQuickReply() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(listOf(incoming)),
            initialDraft = "A fictional saved draft",
        ).apply {
            messagesHandler = {
                if (messageLookups.size == 1) Result.failure(IOException("A fictional conversation outage."))
                else Result.success(listOf(incoming))
            }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        assertEquals(member, model.state.value.member)
        assertTrue(model.state.value.loadFailed)
        assertFalse(model.state.value.showQuickReply)
        assertEquals("A fictional saved draft", model.state.value.draft)

        model.onEvent(MessageConversationEvent.Retry)

        assertEquals(2, repository.messageLookups.size)
        assertTrue(model.state.value.messagesLoaded)
        assertFalse(model.state.value.loadFailed)
        assertTrue(model.state.value.showQuickReply)
    }

    @Test
    fun thrownMessageLoadFailureKeepsRecipientAndCanBeRetried() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(listOf(incoming)),
            initialDraft = "A fictional saved draft",
        ).apply {
            messagesHandler = {
                if (messageLookups.size == 1) throw IOException("A fictional conversation outage.")
                Result.success(listOf(incoming))
            }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        assertEquals(member, model.state.value.member)
        assertEquals("A fictional saved draft", model.state.value.draft)
        assertTrue(model.state.value.loadFailed)
        assertEquals(UiFailureFallback.LOAD_CONVERSATION, model.state.value.failure?.fallback)

        model.onEvent(MessageConversationEvent.Retry)

        assertEquals(2, repository.messageLookups.size)
        assertTrue(model.state.value.messagesLoaded)
        assertFalse(model.state.value.loadFailed)
        assertEquals(listOf(incoming), model.state.value.messages)
    }

    @Test
    fun recipientAuthenticationFailureWaitsForRenewedSessionBeforeRetrying() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(listOf(incoming)),
            initialDraft = "",
        ).apply {
            memberHandler = {
                if (memberLookups.size == 1) {
                    Result.failure(MobileApiException(401, "Fictional session expired."))
                } else {
                    Result.success(member)
                }
            }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        val pending = requireNotNull(model.state.value.pendingSessionInvalidation)
        assertEquals(1, repository.memberLookups.size)
        assertTrue(repository.messageLookups.isEmpty())
        model.onEvent(MessageConversationEvent.Retry)
        assertEquals(1, repository.memberLookups.size)
        model.onEvent(MessageConversationEvent.SessionInvalidationDelivered(pending.id))
        model.onEvent(MessageConversationEvent.Retry)
        assertEquals(1, repository.memberLookups.size)

        model.onEvent(MessageConversationEvent.SessionChanged(session("connect.sid=renewed-fictional-session")))

        assertEquals(2, repository.memberLookups.size)
        assertEquals(1, repository.messageLookups.size)
        assertNull(model.state.value.pendingSessionInvalidation)
        assertTrue(model.state.value.messagesLoaded)
        assertFalse(model.state.value.loadFailed)
    }

    @Test
    fun reentrantCredentialRefreshDuringRecipientLoadRejectsTheOldResponse() = withScope { scope ->
        lateinit var model: MessageConversationViewModel
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(listOf(incoming)),
            initialDraft = "",
        )
        var memberCalls = 0
        repository.memberHandler = {
            if (++memberCalls == 2) {
                model.onEvent(MessageConversationEvent.SessionChanged(session("connect.sid=renewed-session")))
            }
            Result.success(member)
        }
        model = MessageConversationViewModel("member-owl", repository, session(), scope)

        model.onEvent(MessageConversationEvent.Retry)

        assertEquals(listOf("member-owl", "member-owl", "member-owl"), repository.memberLookups)
        assertEquals(listOf("member-owl", "member-owl"), repository.messageLookups)
        assertEquals("steady-heron", model.state.value.currentUsername)
        assertEquals(listOf(incoming), model.state.value.messages)
        assertFalse(model.state.value.isLoading)
    }

    @Test
    fun missingRecipientIDIsARejectedLookupAndCannotBeSent() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.failure(IllegalArgumentException("A resolved conversation recipient must have an ID.")),
            messagesResult = Result.success(emptyList()),
            initialDraft = "A fictional saved draft",
        )
        val model = MessageConversationViewModel("requested-member-id", repository, session(), scope)

        assertNull(repository.loadedDraftKey)
        assertTrue(model.state.value.loadFailed)
        model.onEvent(MessageConversationEvent.DraftChanged("A draft for the unresolved recipient"))
        model.onEvent(MessageConversationEvent.Send("   "))
        model.onEvent(MessageConversationEvent.Send("A message that must not be sent without a recipient ID"))

        assertEquals("", model.state.value.draft)
        assertNull(repository.savedDraftKey)
        assertNull(repository.sentContent)
        assertNull(repository.clearedDraftKey)
        assertFalse(model.state.value.isSending)
    }

    @Test
    fun blankMessageIsNotSentWhenTheCanonicalRecipientIsLoaded() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "A fictional saved draft",
        )
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        assertEquals(member, model.state.value.member)
        assertEquals("A fictional saved draft", model.state.value.draft)
        model.onEvent(MessageConversationEvent.Send("   "))
        model.onEvent(MessageConversationEvent.Send(""))

        assertEquals(0, repository.sendCalls)
        assertEquals("A fictional saved draft", model.state.value.draft)
        assertEquals("A fictional saved draft", repository.savedDraft)
        assertNull(repository.clearedDraftKey)
        assertFalse(model.state.value.isSending)
    }

    @Test
    fun draftPersistsAndSuccessfulSendClearsTheSameAccountCounterpartKey() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member), messagesResult = Result.success(listOf(incoming)),
            initialDraft = "",
        )
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        model.onEvent(MessageConversationEvent.DraftChanged("  A new fictional note  "))
        assertEquals("  A new fictional note  ", repository.savedDraft)
        assertEquals("  A new fictional note  ", model.state.value.draft)
        model.onEvent(MessageConversationEvent.Send("  A new fictional note  "))

        assertEquals("A new fictional note", repository.sentContent)
        assertEquals("steady-heron" to "steady-owl", repository.clearedDraftKey)
        assertEquals("", model.state.value.draft)
        assertEquals("sent-message", model.state.value.messages.first().id)
        assertEquals("sent-message", model.state.value.lastSentMessageID)
        assertFalse(model.state.value.showQuickReply)
        assertFalse(model.state.value.isSending)
    }

    @Test
    fun quickReplyUsesTheUiSuppliedLocalizedPayload() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member), messagesResult = Result.success(listOf(incoming)), initialDraft = "",
        )
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        val localizedPayload = "<p>A fictional quick reply.</p>"

        model.onEvent(MessageConversationEvent.QuickReply(localizedPayload))

        assertEquals(localizedPayload, repository.sentContent)
        assertNull(repository.sentHostingDetails)
        assertFalse(repository.sentHostingDescriptionAcknowledged)
    }

    @Test
    fun hostingModeLoadsContextAndSendsValidatedVisitDetails() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        ).apply {
            hostingContextHandler = {
                Result.success(HostingContext("A fictional hosting description.", true))
            }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        model.onEvent(MessageConversationEvent.HostingModeChanged(true))
        assertEquals("A fictional hosting description.", model.state.value.hostingDescription)
        model.onEvent(MessageConversationEvent.HostingAcknowledgementChanged(true))
        model.onEvent(MessageConversationEvent.HostingGuestsChanged("2"))
        model.onEvent(MessageConversationEvent.HostingArrivalChanged("2027-05-01"))
        model.onEvent(MessageConversationEvent.HostingDepartureChanged("2027-05-04"))
        model.onEvent(MessageConversationEvent.Send("A fictional visit request."))

        assertEquals(1, repository.sendCalls)
        assertEquals(HostingDetails(2, "2027-05-01", "2027-05-04"), repository.sentHostingDetails)
        assertTrue(repository.sentHostingDescriptionAcknowledged)
        assertFalse(model.state.value.hostingMode)
    }

    @Test
    fun quickReplyWhileHostingModeIsOrdinaryAndDoesNotRequireHostingContext() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(listOf(incoming)),
            initialDraft = "An unfinished visit request.",
        ).apply {
            hostingContextHandler = {
                Result.success(HostingContext("A fictional hosting description.", true))
            }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        model.onEvent(MessageConversationEvent.HostingModeChanged(true))
        model.onEvent(MessageConversationEvent.HostingGuestsChanged("3"))
        model.onEvent(MessageConversationEvent.QuickReply("A fictional ordinary reply."))

        assertEquals("A fictional ordinary reply.", repository.sentContent)
        assertNull(repository.sentHostingDetails)
        assertFalse(repository.sentHostingDescriptionAcknowledged)
        assertNull(repository.clearedDraftKey)
        assertEquals("An unfinished visit request.", model.state.value.draft)
        assertTrue(model.state.value.hostingMode)
        assertEquals("3", model.state.value.hostingGuests)
    }

    @Test
    fun staleHostingAcknowledgementReloadsDescriptionAndKeepsDraftAndVisitDates() = withScope { scope ->
        var contextCalls = 0
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        ).apply {
            hostingContextHandler = {
                contextCalls++
                Result.success(HostingContext("Updated fictional requirements.", true))
            }
            hostingSendHandler = { _, _ ->
                Result.failure(
                    MobileApiException(
                        400,
                        "Please acknowledge.",
                        code = "hosting-description-acknowledgement-required",
                    ),
                )
            }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        model.onEvent(MessageConversationEvent.HostingModeChanged(true))
        model.onEvent(MessageConversationEvent.HostingAcknowledgementChanged(true))
        model.onEvent(MessageConversationEvent.HostingGuestsChanged("3"))
        model.onEvent(MessageConversationEvent.HostingArrivalChanged("2027-06-01"))
        model.onEvent(MessageConversationEvent.HostingDepartureChanged("2027-06-04"))
        model.onEvent(MessageConversationEvent.DraftChanged("Keep the fictional message"))
        model.onEvent(MessageConversationEvent.Send("Keep the fictional message"))

        assertEquals(2, contextCalls)
        assertEquals("Updated fictional requirements.", model.state.value.hostingDescription)
        assertTrue(model.state.value.hostingAcknowledgementStale)
        assertFalse(model.state.value.hostingDescriptionAcknowledged)
        assertEquals("Keep the fictional message", model.state.value.draft)
        assertEquals("3", model.state.value.hostingGuests)
        assertEquals("2027-06-01", model.state.value.hostingArrival)
        assertEquals("2027-06-04", model.state.value.hostingDeparture)
    }

    @Test
    fun hostingContextLoadWaitsForMemberAndReusesAlreadyLoadedContext() = withScope { scope ->
        val memberLookup = CompletableDeferred<Result<ConversationRecipient>>()
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        ).apply {
            memberHandler = { memberLookup.await() }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        model.onEvent(MessageConversationEvent.HostingModeChanged(true))
        assertEquals(0, repository.hostingContextLookups)

        memberLookup.complete(Result.success(member))
        model.onEvent(MessageConversationEvent.HostingModeChanged(true))
        assertEquals(1, repository.hostingContextLookups)
        model.onEvent(MessageConversationEvent.HostingModeChanged(false))
        model.onEvent(MessageConversationEvent.HostingModeChanged(true))
        assertEquals(1, repository.hostingContextLookups)
    }

    @Test
    fun hostingContextRetryIsIgnoredWhileAnotherLoadIsPending() = withScope { scope ->
        val contextResult = CompletableDeferred<Result<HostingContext>>()
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        ).apply {
            hostingContextHandler = { contextResult.await() }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        model.onEvent(MessageConversationEvent.HostingModeChanged(true))
        assertTrue(model.state.value.hostingContextLoading)
        model.onEvent(MessageConversationEvent.RetryHostingContext)
        assertEquals(1, repository.hostingContextLookups)

        contextResult.complete(Result.success(HostingContext("A fictional description.", false)))
        assertTrue(model.state.value.hostingContextLoaded)
        assertFalse(model.state.value.hostingContextLoading)
    }

    @Test
    fun hostingContextAuthenticationFailureInvalidatesTheSession() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        ).apply {
            hostingContextHandler = {
                Result.failure(MobileApiException(401, "A fictional session expired."))
            }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        model.onEvent(MessageConversationEvent.HostingModeChanged(true))

        assertTrue(model.state.value.pendingSessionInvalidation != null)
        assertFalse(model.state.value.hostingContextError)
        assertFalse(model.state.value.hostingContextLoading)
    }

    @Test
    fun invalidHostingDetailsPreventSendingAndBlankDatesRemainOptional() = withScope { scope ->
        val invalidRepository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        )
        val invalidModel = MessageConversationViewModel("member-owl", invalidRepository, session(), scope)
        invalidModel.onEvent(MessageConversationEvent.HostingModeChanged(true))
        invalidModel.onEvent(MessageConversationEvent.HostingGuestsChanged("0"))
        invalidModel.onEvent(MessageConversationEvent.Send("A fictional visit request."))
        assertEquals(0, invalidRepository.sendCalls)

        val optionalDateRepository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        )
        val optionalDateModel = MessageConversationViewModel(
            "member-owl",
            optionalDateRepository,
            session(),
            scope,
        )
        optionalDateModel.onEvent(MessageConversationEvent.HostingModeChanged(true))
        optionalDateModel.onEvent(MessageConversationEvent.Send("A fictional open-ended visit."))
        assertEquals(1, optionalDateRepository.sendCalls)
        assertEquals(HostingDetails(1, null, null), optionalDateRepository.sentHostingDetails)
    }

    @Test
    fun duplicateSendAndRetryAreIgnoredWhileSendIsPendingAndThrownErrorKeepsDraft() = withScope { scope ->
        val pending = CompletableDeferred<Unit>()
        val repository = FakeConversationRepository(
            memberResult = Result.success(member), messagesResult = Result.success(listOf(incoming)), initialDraft = "",
        ).apply {
            sendHandler = { _, _ ->
                pending.await()
                throw IOException("A fictional send outage.")
            }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        model.onEvent(MessageConversationEvent.DraftChanged("Keep this note"))
        model.onEvent(MessageConversationEvent.Send("Keep this note"))
        model.onEvent(MessageConversationEvent.Send("A duplicate"))
        model.onEvent(MessageConversationEvent.Retry)

        assertTrue(model.state.value.isSending)
        assertEquals(1, repository.sendCalls)
        assertEquals(1, repository.memberLookups.size)
        pending.complete(Unit)

        assertFalse(model.state.value.isSending)
        assertEquals(UiFailureFallback.SEND_MESSAGE, model.state.value.failure?.fallback)
        assertEquals("Keep this note", model.state.value.draft)
        assertEquals(null, model.state.value.lastSentMessageID)
        assertEquals(1, repository.sendCalls)
    }

    @Test
    fun recipientIDIsUsedForDraftAndClearWhenUsernameIsUnavailable() = withScope { scope ->
        val recipient = ConversationRecipient(id = "recipient-without-username", username = null, displayName = "Anonymous Recipient")
        val repository = FakeConversationRepository(
            memberResult = Result.success(recipient), messagesResult = Result.success(emptyList()),
            initialDraft = "A saved note",
        )
        val model = MessageConversationViewModel("requested-id", repository, session(), scope)

        assertEquals("recipient-without-username", repository.loadedDraftKey)
        model.onEvent(MessageConversationEvent.DraftChanged("A new note"))
        assertEquals("recipient-without-username", repository.savedDraftKey)
        model.onEvent(MessageConversationEvent.Send("A new note"))

        assertEquals("A new note", repository.sentContent)
        assertEquals("steady-heron" to "recipient-without-username", repository.clearedDraftKey)
        assertEquals("sent-message", model.state.value.messages.first().id)
    }

    @Test
    fun failedSendKeepsDraftAndAuthenticationInvalidationIsAcknowledgedOnce() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member), messagesResult = Result.success(listOf(incoming)),
            initialDraft = "",
            sendResult = Result.failure(MobileApiException(401, "Fictional session expired.")),
        )
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        model.onEvent(MessageConversationEvent.DraftChanged("Keep this fictional note"))
        model.onEvent(MessageConversationEvent.Send("Keep this fictional note"))

        val pending = requireNotNull(model.state.value.pendingSessionInvalidation)
        assertEquals("Keep this fictional note", model.state.value.draft)
        model.onEvent(MessageConversationEvent.SessionInvalidationDelivered(pending.id + 1))
        assertEquals(pending, model.state.value.pendingSessionInvalidation)
        model.onEvent(MessageConversationEvent.SessionInvalidationDelivered(pending.id))
        assertNull(model.state.value.pendingSessionInvalidation)
        model.onEvent(MessageConversationEvent.SessionInvalidationDelivered(pending.id))
        assertNull(model.state.value.pendingSessionInvalidation)
        model.onEvent(MessageConversationEvent.Send("A second note after session expiry"))
        assertEquals(1, repository.sendCalls)
        assertEquals("Keep this fictional note", model.state.value.draft)
        model.onEvent(MessageConversationEvent.Retry)
        assertEquals(1, repository.memberLookups.size)
    }

    @Test
    fun authenticationFailuresFromHistoryAndSendShareOneInvalidation() = withScope { scope ->
        val pendingMessages = CompletableDeferred<Result<List<DirectMessage>>>()
        val pendingSend = CompletableDeferred<Result<DirectMessage>>()
        val repository = FakeConversationRepository(
            memberResult = Result.success(member),
            messagesResult = Result.success(emptyList()),
            initialDraft = "",
        ).apply {
            messagesHandler = { withContext(NonCancellable) { pendingMessages.await() } }
            sendHandler = { _, _ -> withContext(NonCancellable) { pendingSend.await() } }
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        assertTrue(model.state.value.isLoading)
        model.onEvent(MessageConversationEvent.Send("A fictional note"))
        assertTrue(model.state.value.isSending)
        pendingSend.complete(Result.failure(MobileApiException(401, "Fictional send session expired.")))
        val invalidation = requireNotNull(model.state.value.pendingSessionInvalidation)

        pendingMessages.complete(Result.failure(MobileApiException(401, "Fictional history session expired.")))

        assertEquals(invalidation, model.state.value.pendingSessionInvalidation)
        assertFalse(model.state.value.isLoading)
        assertFalse(model.state.value.isSending)
        assertEquals(1, repository.sendCalls)
        assertEquals(1, repository.messageLookups.size)
    }

    @Test
    fun renewingCredentialsReloadsAndDoesNotExposeCookieInState() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member), messagesResult = Result.success(listOf(incoming)),
            initialDraft = "",
        )
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        model.onEvent(MessageConversationEvent.SessionChanged(session("connect.sid=renewed-fictional-session")))

        assertEquals(2, repository.memberLookups.size)
        assertEquals(2, repository.messageLookups.size)
        assertFalse(model.state.value.toString().contains("renewed-fictional-session"))
    }

    @Test
    fun clearingConversationEntryCancelsItsLoadAndClearsEntryState() = withScope { scope ->
        val waiting = CompletableDeferred<Result<ConversationRecipient>>()
        val cancelled = CompletableDeferred<Unit>()
        val repository = FakeConversationRepository(
            memberResult = Result.success(member), messagesResult = Result.success(emptyList()), initialDraft = "",
        )
        repository.memberHandler = {
            try {
                waiting.await()
            } finally {
                cancelled.complete(Unit)
            }
        }
        val store = ViewModelStore()
        val model = ViewModelProvider(
            StoreOwner(store),
            MessageConversationViewModelFactoryForTest("member-owl", repository, session(), scope),
        )[MessageConversationViewModel::class.java]
        assertTrue(model.state.value.isLoading)

        store.clear()

        assertTrue("Clearing the Navigation 3 entry cancels its load", cancelled.isCompleted)
        assertEquals(MessageConversationUiState(isLoading = false), model.state.value)
        waiting.complete(Result.success(member))
        assertEquals(MessageConversationUiState(isLoading = false), model.state.value)
    }

    @Test
    fun clearingConversationEntryCancelsItsSendAndClearsDraftAndMessages() = withScope { scope ->
        val sendStarted = CompletableDeferred<Unit>()
        val sendCancelled = CompletableDeferred<Unit>()
        val repository = FakeConversationRepository(
            memberResult = Result.success(member), messagesResult = Result.success(listOf(incoming)), initialDraft = "",
        )
        repository.sendHandler = { _, _ ->
            sendStarted.complete(Unit)
            try {
                CompletableDeferred<Result<DirectMessage>>().await()
            } finally {
                sendCancelled.complete(Unit)
            }
        }
        val store = ViewModelStore()
        val model = ViewModelProvider(
            StoreOwner(store),
            MessageConversationViewModelFactoryForTest("member-owl", repository, session(), scope),
        )[MessageConversationViewModel::class.java]
        model.onEvent(MessageConversationEvent.DraftChanged("A fictional unsent note"))
        model.onEvent(MessageConversationEvent.Send("A fictional unsent note"))
        assertTrue(sendStarted.isCompleted)
        assertTrue(model.state.value.isSending)

        store.clear()

        assertTrue("Clearing the Navigation 3 entry cancels its send", sendCancelled.isCompleted)
        assertEquals(MessageConversationUiState(isLoading = false), model.state.value)
        assertEquals("A fictional unsent note", repository.savedDraft)
        assertNull(repository.clearedDraftKey)
    }

    @Test
    fun lateSendFromPreviousCredentialsCannotClearTheRetainedDraftOrReplaceMessages() = withScope { scope ->
        val lateSend = CompletableDeferred<Result<DirectMessage>>()
        var sendCalls = 0
        var hostingContextLookups = 0
        val repository = FakeConversationRepository(
            memberResult = Result.success(member), messagesResult = Result.success(listOf(incoming)), initialDraft = "",
        )
        repository.sendHandler = { _, _ ->
            sendCalls++
            if (sendCalls == 1) withContext(NonCancellable) { lateSend.await() }
            else Result.success(sent)
        }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        model.onEvent(MessageConversationEvent.DraftChanged("Keep this fictional note"))
        model.onEvent(MessageConversationEvent.Send("Keep this fictional note"))
        assertTrue(model.state.value.isSending)

        model.onEvent(MessageConversationEvent.SessionChanged(session("connect.sid=renewed-fictional-session")))
        assertEquals("Keep this fictional note", model.state.value.draft)
        assertFalse(model.state.value.isSending)
        lateSend.complete(Result.success(DirectMessage("stale-send", "Stale fictional note", incomingSender)))

        assertEquals(listOf(incoming), model.state.value.messages)
        assertEquals("Keep this fictional note", model.state.value.draft)
        assertNull(repository.clearedDraftKey)
    }

    @Test
    fun lateSendFromPreviousBackendCannotChangeTheCurrentConversation() = withScope { scope ->
        val lateSend = CompletableDeferred<Result<DirectMessage>>()
        val repository = FakeConversationRepository(
            memberResult = Result.success(member), messagesResult = Result.success(listOf(incoming)),
            initialDraft = "", currentApi = MobileApiClient("https://first.example.test"),
        )
        repository.sendHandler = { _, _ -> withContext(NonCancellable) { lateSend.await() } }
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        model.onEvent(MessageConversationEvent.DraftChanged("A draft for the current backend"))
        model.onEvent(MessageConversationEvent.Send("A draft for the current backend"))

        val replacementApi = MobileApiClient("https://second.example.test")
        model.updateApi(replacementApi)
        assertSame(replacementApi, repository.currentApi)
        assertEquals("A draft for the current backend", model.state.value.draft)
        lateSend.complete(Result.success(DirectMessage("old-backend-send", "Stale note", incomingSender)))

        assertEquals(listOf(incoming), model.state.value.messages)
        assertEquals("A draft for the current backend", model.state.value.draft)
        assertNull(repository.clearedDraftKey)
    }

    @Test
    fun sameNormalizedBackendReplacesTheApiWithoutReloadingButDifferentBackendReloads() = withScope { scope ->
        val originalApi = MobileApiClient("https://messages.example.test")
        val repository = FakeConversationRepository(
            memberResult = Result.success(member), messagesResult = Result.success(listOf(incoming)),
            initialDraft = "", currentApi = originalApi,
        )
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)
        val sameBackendApi = MobileApiClient("https://messages.example.test/")

        model.updateApi(sameBackendApi)

        assertSame(sameBackendApi, repository.currentApi)
        assertEquals(listOf("member-owl"), repository.memberLookups)
        assertEquals(listOf("member-owl"), repository.messageLookups)

        val otherBackendApi = MobileApiClient("https://other-messages.example.test")
        model.updateApi(otherBackendApi)

        assertSame(otherBackendApi, repository.currentApi)
        assertEquals(listOf("member-owl", "member-owl"), repository.memberLookups)
        assertEquals(listOf("member-owl", "member-owl"), repository.messageLookups)
    }

    @Test
    fun changingAccountWithTheSameCookieRefreshesConversationIdentity() = withScope { scope ->
        val repository = FakeConversationRepository(
            memberResult = Result.success(member), messagesResult = Result.success(listOf(incoming)), initialDraft = "",
        )
        val model = MessageConversationViewModel("member-owl", repository, session(), scope)

        model.onEvent(
            MessageConversationEvent.SessionChanged(
                MemberSession("connect.sid=fictional-session", MobileMember("calm-lynx", "Calm Lynx")),
            ),
        )

        assertEquals("calm-lynx", model.state.value.currentUsername)
        assertEquals(listOf("member-owl", "member-owl"), repository.memberLookups)
        assertEquals(listOf("member-owl", "member-owl"), repository.messageLookups)
        assertEquals(listOf(incoming), model.state.value.messages)
    }

    @Test
    fun mobileRepositoryComparesNormalizedBackendIdentity() {
        val context = RuntimeEnvironment.getApplication() as Context
        val originalSession = session()
        val repository = MobileApiMessageConversationRepository(
            MobileApiClient("https://messages.example.test/"), originalSession, context,
        )

        assertFalse(repository.updateApi(MobileApiClient("https://messages.example.test")))
        assertTrue(repository.updateApi(MobileApiClient("https://other-messages.example.test")))
        assertFalse(repository.updateSession(originalSession))
        assertTrue(repository.updateSession(session("connect.sid=renewed-fictional-session")))
        assertTrue(
            repository.updateSession(
                MemberSession("connect.sid=renewed-fictional-session", MobileMember("calm-lynx", "Calm Lynx")),
            ),
        )
        assertFalse(
            repository.updateSession(
                MemberSession("connect.sid=renewed-fictional-session", MobileMember("calm-lynx", "Calm Lynx")),
            ),
        )
    }

    private class FakeConversationRepository(
        var memberResult: Result<ConversationRecipient>,
        private val messagesResult: Result<List<DirectMessage>>,
        private val initialDraft: String,
        private val sendResult: Result<DirectMessage> = Result.success(sent),
        var currentApi: MobileApiClient? = null,
    ) : MessageConversationRepository {
        val memberLookups = mutableListOf<String>()
        val messageLookups = mutableListOf<String>()
        var loadedDraftKey: String? = null
        var savedDraftKey: String? = null
        var savedDraftValue: String? = null
        val savedDraft get() = savedDraftValue ?: initialDraft
        var clearedDraftKey: Pair<String, String>? = null
        var sentContent: String? = null
        var sendCalls = 0
        var hostingContextLookups = 0
        var sentHostingDetails: HostingDetails? = null
        var sentHostingDescriptionAcknowledged = false
        var memberHandler: suspend (String) -> Result<ConversationRecipient> = { memberResult }
        var messagesHandler: suspend (String) -> Result<List<DirectMessage>> = { messagesResult }
        var hostingContextHandler: suspend (String) -> Result<HostingContext> = {
            Result.success(HostingContext("A fictional description.", false))
        }
        var sendHandler: suspend (String, String) -> Result<DirectMessage> = { _, _ -> sendResult }
        var hostingSendHandler: suspend (String, String) -> Result<DirectMessage> = { id, content ->
            sendHandler(id, content)
        }

        override fun updateApi(api: MobileApiClient): Boolean {
            val changed = currentApi?.backendURL?.let { it != api.backendURL } ?: false
            currentApi = api
            return changed
        }

        override suspend fun member(memberID: String): Result<ConversationRecipient> {
            memberLookups += memberID
            return memberHandler(memberID)
        }

        val reports = mutableListOf<Pair<String, String>>()
        var reportResult: Result<Unit> = Result.success(Unit)
        var pendingReport: CompletableDeferred<Result<Unit>>? = null
        var pageHandler: (suspend (Int) -> Result<ConversationPage>)? = null

        override suspend fun report(username: String, message: String): Result<Unit> {
            reports += username to message
            return pendingReport?.await() ?: reportResult
        }

        override suspend fun messages(memberID: String, page: Int): Result<ConversationPage> {
            messageLookups += memberID
            pageHandler?.let { return it(page) }
            return messagesHandler(memberID).map { ConversationPage(it) }
        }

        override suspend fun hostingContext(memberID: String): Result<HostingContext> {
            hostingContextLookups++
            return hostingContextHandler(memberID)
        }

        override suspend fun send(
            memberID: String,
            content: String,
            hostingDetails: HostingDetails?,
            hostingDescriptionAcknowledged: Boolean,
        ): Result<DirectMessage> {
            sentHostingDetails = hostingDetails
            sentHostingDescriptionAcknowledged = hostingDescriptionAcknowledged
            sentContent = content
            sendCalls++
            return if (hostingDetails == null) sendHandler(memberID, content)
            else hostingSendHandler(memberID, content)
        }

        override fun loadDraft(selfUsername: String, otherKey: String): String {
            loadedDraftKey = otherKey
            return savedDraft
        }

        override fun saveDraft(selfUsername: String, otherKey: String, value: String) {
            savedDraftKey = otherKey
            savedDraftValue = value
        }

        override fun clearDraft(selfUsername: String, otherKey: String) {
            clearedDraftKey = selfUsername to otherKey
            savedDraftValue = ""
        }
    }

    private class StoreOwner(override val viewModelStore: ViewModelStore) : ViewModelStoreOwner
    private class OtherViewModel : androidx.lifecycle.ViewModel()

    private class MessageConversationViewModelFactoryForTest(
        private val memberID: String,
        private val repository: MessageConversationRepository,
        private val session: MemberSession,
        private val scope: CoroutineScope,
    ) : androidx.lifecycle.ViewModelProvider.Factory {
        override fun <T : androidx.lifecycle.ViewModel> create(modelClass: Class<T>): T {
            require(modelClass.isAssignableFrom(MessageConversationViewModel::class.java))
            @Suppress("UNCHECKED_CAST")
            return MessageConversationViewModel(memberID, repository, session, scope) as T
        }
    }

    private fun withScope(block: (CoroutineScope) -> Unit) {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        try { block(scope) } finally { scope.cancel() }
    }

    private fun session(cookie: String = "connect.sid=fictional-session") =
        MemberSession(cookie, MobileMember("steady-heron", "Steady Heron"))

    private companion object {
        val member = ConversationRecipient("member-owl", "steady-owl", "Steady Owl")
        val incomingSender = MessageMember(member.id, member.username, member.displayName)
        val incoming = DirectMessage(
            "incoming-message",
            "A fictional incoming note",
            incomingSender,
            hostingDetails = HostingDetails(1),
        )
        val sent = DirectMessage("sent-message", "A fictional sent note", MessageMember("self", "steady-heron", "Steady Heron"))
    }
}
