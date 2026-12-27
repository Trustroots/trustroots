package org.trustroots.android.ui.hostmap

import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.ViewModelProvider
import java.io.IOException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.withContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.trustroots.android.api.CommunityNote
import org.trustroots.android.api.MapOffer
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MobileMember
import org.trustroots.android.api.TrustrootsCircle
import org.trustroots.android.api.MobileApiException
import org.trustroots.android.ui.common.UiFailureFallback

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class HostMapViewModelTest {
    @Test
    fun factoryRejectsAnUnrelatedViewModelType() {
        val factory = HostMapViewModel.Factory(
            FakeHostMapRepository(),
            { _, _ -> error("The factory must reject the requested type before opening notes") },
        )
        val failure = runCatching { factory.create(OtherViewModel::class.java) }.exceptionOrNull()

        assertTrue(failure is IllegalArgumentException)
    }

    @Test
    fun defaultFactoryCreatesFreshEntryStateAndRepositoryDefaultSessionUpdateIsUnchanged() {
        val repository = FakeHostMapRepository()
        val factoryRepository = object : HostMapRepository by FakeHostMapRepository() {
            override fun updateSession(session: MemberSession): Boolean =
                super<HostMapRepository>.updateSession(session)
        }
        val owner = object : ViewModelStoreOwner { override val viewModelStore = ViewModelStore() }
        try {
            val model = ViewModelProvider(
                owner,
                HostMapViewModel.Factory(repository, { onNote, onError ->
                    createNostrootsNotesConnection(onNote, onError)
                }),
            )
                .get(HostMapViewModel::class.java)

            assertEquals(HostMapUiState(), model.state.value)
            assertEquals(0, repository.searchCalls)
            assertFalse(factoryRepository.updateSession(session("fictional-cookie")))
        } finally {
            owner.viewModelStore.clear()
        }
    }

    @Test
    fun directConstructionUsesTheDefaultNotesFactoryWithoutOpeningAConnection() {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        try {
            val viewModel = HostMapViewModel(
                repository = FakeHostMapRepository(),
                scope = scope,
            )

            assertEquals(HostMapUiState(), viewModel.state.value)
        } finally {
            scope.cancel()
        }
    }

    @Test
    fun invalidationAcknowledgementWithoutPendingInvalidationDoesNotChangeMapState() = withViewModel { viewModel, _, _ ->
        val before = viewModel.state.value

        viewModel.onEvent(HostMapEvent.SessionInvalidationDelivered(1L))

        assertEquals(before, viewModel.state.value)
    }

    @Test
    fun aFreshSnapshotHydratesANewSearchVisitWithoutRepeatingItsSearch() {
        val now = 10_000L
        val resultsCache = HostMapResultsCache()
        withViewModel(nowMillis = { now }, resultsCache = resultsCache) { viewModel, repository, notes ->
            val viewport = MapViewport(40.0, -4.0, 8.0)
            val expectedBounds = bounds(39.5)
            val expectedFilters = HostMapFilters(includeMeet = true, languages = setOf("eng"))
            val result = MapOffer("cached-result", 39.8, -4.2)
            repository.searchHandler = { _, _, _ -> Result.success(listOf(result)) }
            viewModel.onEvent(HostMapEvent.ViewportChanged(viewport, expectedBounds))
            viewModel.onEvent(HostMapEvent.FiltersChanged(expectedFilters))
            viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))

            assertEquals(1, repository.searchCalls)
            viewModel.onEvent(HostMapEvent.MapVisibilityChanged(false))
            val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
            val newVisit = HostMapViewModel(
                repository,
                { onNote, onError -> notes.open(onNote, onError) },
                scope,
                wait = {},
                now = { now },
                resultsCache = resultsCache,
            )
            try {
                assertEquals(listOf(result), newVisit.state.value.offers)
                assertEquals(viewport, newVisit.state.value.viewport)
                assertEquals(expectedBounds, newVisit.state.value.measuredBounds)
                assertEquals(expectedFilters, newVisit.state.value.filters)
                newVisit.onEvent(HostMapEvent.MapVisibilityChanged(true))

                assertEquals(1, repository.searchCalls)
            } finally {
                scope.cancel()
            }
        }
    }

    @Test
    fun snapshotWithoutSearchTimestampIsRefreshedEvenWhenItsFingerprintMatches() {
        val resultsCache = HostMapResultsCache()
        withViewModel(nowMillis = { 10_000L }, resultsCache = resultsCache) { viewModel, repository, notes ->
            val viewport = MapViewport(40.0, -4.0, 8.0)
            val searchBounds = bounds(39.5)
            viewModel.onEvent(HostMapEvent.ViewportChanged(viewport, searchBounds))
            viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
            assertEquals(1, repository.searchCalls)
            viewModel.onEvent(HostMapEvent.MapVisibilityChanged(false))

            val cached = requireNotNull(resultsCache.snapshot)
            resultsCache.save(cached.copy(searchSucceededAt = null))
            val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
            val newVisit = HostMapViewModel(
                repository,
                { onNote, onError -> notes.open(onNote, onError) },
                scope,
                wait = {},
                now = { 10_000L },
                resultsCache = resultsCache,
            )
            try {
                assertEquals(cached.searchFingerprint, resultsCache.snapshot?.searchFingerprint)
                newVisit.onEvent(HostMapEvent.MapVisibilityChanged(true))

                assertEquals(2, repository.searchCalls)
                assertFalse(newVisit.state.value.isLoading)
                assertEquals(viewport, newVisit.state.value.viewport)
            } finally {
                scope.cancel()
            }
        }
    }

    @Test
    fun aStoppedSearchVisitCannotOverwriteTheLatestSharedSnapshot() {
        val resultsCache = HostMapResultsCache()
        withViewModel(resultsCache = resultsCache) { viewModel, repository, _ ->
            val originalViewport = MapViewport(40.0, -4.0, 8.0)
            val originalBounds = bounds(39.5)
            repository.searchHandler = { _, _, _ -> Result.success(listOf(MapOffer("latest-result", 39.8, -4.2))) }
            viewModel.onEvent(HostMapEvent.ViewportChanged(originalViewport, originalBounds))
            viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
            viewModel.onEvent(HostMapEvent.MapVisibilityChanged(false))
            viewModel.onEvent(HostMapEvent.OwnerLifecycleChanged(false))

            viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(10.0, 10.0, 3.0), bounds(9.5)))

            assertEquals(originalViewport, resultsCache.snapshot?.viewport)
            assertEquals(originalBounds, resultsCache.snapshot?.measuredBounds)
            assertEquals(listOf(MapOffer("latest-result", 39.8, -4.2)), resultsCache.snapshot?.offers)
        }
    }

    @Test
    fun anExpiredSnapshotStaysVisibleWhileANewVisitRefreshesIt() {
        var now = 20_000L
        val resultsCache = HostMapResultsCache()
        withViewModel(nowMillis = { now }, resultsCache = resultsCache) { viewModel, repository, notes ->
            val firstResult = MapOffer("cached-result", 39.8, -4.2)
            val refreshedResult = MapOffer("refreshed-result", 39.9, -4.1)
            repository.searchHandler = { _, _, _ -> Result.success(listOf(firstResult)) }
            viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(), bounds()))
            viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
            viewModel.onEvent(HostMapEvent.MapVisibilityChanged(false))
            now += 2 * 60 * 1_000L

            val pendingRefresh = CompletableDeferred<Result<List<MapOffer>>>()
            repository.searchHandler = { _, _, _ -> pendingRefresh.await() }
            val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
            val newVisit = HostMapViewModel(
                repository,
                { onNote, onError -> notes.open(onNote, onError) },
                scope,
                wait = {},
                now = { now },
                resultsCache = resultsCache,
            )
            try {
                assertEquals(listOf(firstResult), newVisit.state.value.offers)
                newVisit.onEvent(HostMapEvent.MapVisibilityChanged(true))
                assertTrue(newVisit.state.value.isLoading)
                assertEquals(listOf(firstResult), newVisit.state.value.offers)
                pendingRefresh.complete(Result.success(listOf(refreshedResult)))

                assertEquals(listOf(refreshedResult), newVisit.state.value.offers)
                assertEquals(2, repository.searchCalls)
            } finally {
                scope.cancel()
            }
        }
    }

    @Test
    fun mapSnapshotsBelongToOneBackendAndMemberSession() {
        val store = HostMapResultsCacheStore()
        val firstSession = session("cookie-one")
        val firstCache = store.forSession("https://api.example.test", firstSession)
        firstCache.save(
            HostMapSnapshot(MapViewport(), bounds(), HostMapFilters(), listOf(MapOffer("cached-result", 1.0, 2.0)), "query", 50L),
        )

        assertSame(firstCache, store.forSession("https://api.example.test", firstSession))
        assertNotSame(firstCache, store.forSession("https://other.example.test", firstSession))
        assertNull(store.forSession("https://other.example.test", firstSession).snapshot)
        assertNotSame(
            firstCache,
            store.forSession("https://other.example.test", session("cookie-two")),
        )
        assertNotSame(
            firstCache,
            store.forSession("https://other.example.test", MemberSession("cookie-two", MobileMember("second-member", "Second Member"))),
        )
    }

    @Test
    fun filtersViewportAndLastSuccessfulSearchSurviveMapDisposalAndReentry() = withViewModel { viewModel, repository, _ ->
        val bounds = bounds()
        val viewport = MapViewport(38.5, -9.5, 8.0)
        val result = MapOffer("search-result", 38.4, -9.4)
        repository.searchHandler = { _, _, _ -> Result.success(listOf(result)) }
        viewModel.onEvent(HostMapEvent.ViewportChanged(viewport, bounds))
        viewModel.onEvent(HostMapEvent.FiltersChanged(HostMapFilters(includeMeet = true, languages = setOf("eng"))))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))

        assertEquals(1, repository.searchCalls)
        assertEquals(listOf(result), viewModel.state.value.offers)
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(false))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))

        assertEquals(1, repository.searchCalls)
        assertEquals(viewport, viewModel.state.value.viewport)
        assertEquals(bounds, viewModel.state.value.measuredBounds)
        assertEquals(setOf("eng"), viewModel.state.value.filters.languages)
        assertTrue(viewModel.state.value.filters.includeMeet)
    }

    @Test
    fun disablingEveryOfferTypeClearsResultsAndReenablingRunsTheSearchAgain() = withViewModel { viewModel, repository, _ ->
        val first = MapOffer("first-result", 38.4, -9.4)
        repository.searchHandler = { _, _, _ -> Result.success(listOf(first)) }
        viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(), bounds()))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))

        assertEquals(1, repository.searchCalls)
        assertEquals(listOf(first), viewModel.state.value.offers)

        viewModel.onEvent(HostMapEvent.FiltersChanged(HostMapFilters(includeHosts = false, includeMeet = false)))
        assertEquals(1, repository.searchCalls)
        assertTrue(viewModel.state.value.offers.isEmpty())

        viewModel.onEvent(HostMapEvent.FiltersChanged(HostMapFilters()))
        assertEquals("re-enabling the previous filter must re-fetch after its results were cleared", 2, repository.searchCalls)
        assertEquals(listOf(first), viewModel.state.value.offers)
    }

    @Test
    fun retrySearchRetriesTheSameBoundsAndFiltersAfterATransientFailure() = withViewModel { viewModel, repository, _ ->
        val expectedBounds = bounds()
        val expectedFilters = HostMapFilters(includeMeet = true, languages = setOf("eng"))
        val result = MapOffer("retry-result", 38.4, -9.4)
        repository.searchHandler = { call, _, _ ->
            if (call == 1) Result.failure(IOException("Temporary map search failure"))
            else Result.success(listOf(result))
        }
        viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(), expectedBounds))
        viewModel.onEvent(HostMapEvent.FiltersChanged(expectedFilters))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))

        assertEquals(UiFailureFallback.HOST_SEARCH, viewModel.state.value.failure?.fallback)
        assertTrue(viewModel.state.value.offers.isEmpty())
        viewModel.onEvent(HostMapEvent.RetrySearch)

        assertEquals(2, repository.searchCalls)
        assertEquals(listOf(result), viewModel.state.value.offers)
        assertEquals(expectedBounds, repository.searchedBounds.last())
        assertEquals(expectedFilters, repository.searchedFilters.last())
        assertNull(viewModel.state.value.failure)
    }

    @Test
    fun replacingAnInFlightSearchClearsLoadingDuringTheNextDebounce() {
        var waitCount = 0
        val firstDebounce = CompletableDeferred<Unit>()
        val firstDebounceStarted = CompletableDeferred<Unit>()
        val replacementDebounce = CompletableDeferred<Unit>()
        val replacementDebounceStarted = CompletableDeferred<Unit>()
        withViewModel(
            wait = {
                when (waitCount++) {
                    0 -> {
                        firstDebounceStarted.complete(Unit)
                        firstDebounce.await()
                    }
                    1 -> {
                        replacementDebounceStarted.complete(Unit)
                        replacementDebounce.await()
                    }
                    else -> error("Unexpected extra search debounce")
                }
            },
        ) { viewModel, repository, _ ->
            val oldSearchResult = CompletableDeferred<Result<List<MapOffer>>>()
            val oldSearchStarted = CompletableDeferred<Unit>()
            val replacementOffer = MapOffer("replacement-result", 40.5, -9.5)
            val replacementBounds = bounds(40.0)
            repository.searchHandler = { call, _, _ ->
                if (call == 1) {
                    oldSearchStarted.complete(Unit)
                    withContext(NonCancellable) { oldSearchResult.await() }
                } else {
                    Result.success(listOf(replacementOffer))
                }
            }

            viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(38.5, -9.5, 7.0), bounds(38.0)))
            viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
            assertTrue(firstDebounceStarted.isCompleted)
            firstDebounce.complete(Unit)
            assertTrue(oldSearchStarted.isCompleted)
            assertTrue(viewModel.state.value.isLoading)

            viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(40.5, -9.5, 8.0), replacementBounds))

            assertTrue(replacementDebounceStarted.isCompleted)
            assertEquals(listOf(bounds(38.0)), repository.searchedBounds)
            assertFalse("The replaced query must stop reporting loading during its debounce", viewModel.state.value.isLoading)

            replacementDebounce.complete(Unit)

            assertEquals(listOf(bounds(38.0), replacementBounds), repository.searchedBounds)
            assertEquals(listOf(replacementOffer), viewModel.state.value.offers)
            assertFalse(viewModel.state.value.isLoading)

            oldSearchResult.complete(Result.success(listOf(MapOffer("stale-result", 38.5, -9.5))))
            assertEquals(listOf(replacementOffer), viewModel.state.value.offers)
        }
    }

    @Test
    fun expiredSearchSessionStopsRequestsUntilAChangedSessionIsInstalled() = withViewModel { viewModel, repository, _ ->
        val expectedBounds = bounds()
        repository.searchHandler = { call, _, _ ->
            if (call == 1) Result.failure(MobileApiException(401, "Expired"))
            else Result.success(listOf(MapOffer("renewed-result", 38.4, -9.4)))
        }
        viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(), expectedBounds))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
        val invalidation = requireNotNull(viewModel.state.value.pendingSessionInvalidation)
        viewModel.onEvent(HostMapEvent.RetrySearch)
        viewModel.onEvent(HostMapEvent.SessionInvalidationDelivered(invalidation.id))
        viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(39.0, -8.0), bounds(39.0)))
        viewModel.onEvent(HostMapEvent.LocationQueryChanged("A fictional place"))
        viewModel.onEvent(HostMapEvent.SubmitPlace)
        viewModel.onEvent(HostMapEvent.CirclesRequested)
        assertEquals(1, repository.searchCalls)
        assertTrue(repository.placeQueries.isEmpty())
        assertEquals(0, repository.circleCalls)

        viewModel.updateSession(session("cookie-renewed"))
        viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(39.0, -8.0), bounds(39.0)))

        assertEquals(2, repository.searchCalls)
        assertNull(viewModel.state.value.pendingSessionInvalidation)
        assertEquals(listOf(MapOffer("renewed-result", 38.4, -9.4)), viewModel.state.value.offers)
        assertEquals(bounds(39.0), repository.searchedBounds.last())
    }

    @Test
    fun stoppedOwnerDefersMapSearchUntilTheOwnerResumes() = withViewModel { viewModel, repository, _ ->
        viewModel.onEvent(HostMapEvent.OwnerLifecycleChanged(false))
        viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(), bounds()))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))

        assertEquals(0, repository.searchCalls)
        assertFalse(viewModel.state.value.isLoading)

        viewModel.onEvent(HostMapEvent.OwnerLifecycleChanged(true))

        assertEquals(1, repository.searchCalls)
        assertEquals(bounds(), repository.searchedBounds.single())
    }

    @Test
    fun placeSuggestionAuthenticationFailureInvalidatesSessionAndBlocksMoreGeocoding() = withViewModel { viewModel, repository, _ ->
        repository.placeHandler = { _, _ -> Result.failure(MobileApiException(401, "Expired")) }
        viewModel.onEvent(HostMapEvent.LocationQueryChanged("Known fictional place"))

        val invalidation = requireNotNull(viewModel.state.value.pendingSessionInvalidation)
        viewModel.onEvent(HostMapEvent.LocationQueryChanged("Another fictional place"))
        viewModel.onEvent(HostMapEvent.SubmitPlace)
        viewModel.onEvent(HostMapEvent.DeviceLocationFound(12.0, 34.0))

        assertEquals(1, repository.placeQueries.size)
        assertEquals(invalidation, viewModel.state.value.pendingSessionInvalidation)
        assertTrue(viewModel.state.value.suggestions.isEmpty())
        assertNull(viewModel.state.value.placeFailure)
        assertNull(viewModel.state.value.viewportCommand)
    }

    @Test
    fun deviceLocationRefreshesEvenWhenTheMeasuredBoundsAreStillFresh() = withViewModel { viewModel, repository, _ ->
        val viewport = MapViewport(12.0, 34.0, 9.0)
        val measuredViewport = HostMapEvent.ViewportChanged(viewport, bounds())
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
        viewModel.onEvent(measuredViewport)
        assertEquals(1, repository.searchCalls)

        viewModel.onEvent(HostMapEvent.DeviceLocationFound(viewport.latitude, viewport.longitude))
        assertEquals(viewport, viewModel.state.value.viewportCommand?.viewport)
        viewModel.onEvent(measuredViewport)

        assertEquals(2, repository.searchCalls)
    }

    @Test
    fun placeSubmissionReportsNoMatchThenAppliesTheFirstSuccessfulSuggestion() = withViewModel { viewModel, repository, _ ->
        repository.placeHandler = { query, maxResults ->
            assertTrue(maxResults in 1..3)
            if (query == "Unmapped place") Result.success(emptyList())
            else Result.success(listOf(PlaceSuggestion("Mapped place", 12.0, 34.0)))
        }
        viewModel.onEvent(HostMapEvent.LocationQueryChanged("Unmapped place"))
        viewModel.onEvent(HostMapEvent.SubmitPlace)
        assertEquals(UiFailureFallback.PLACE_SEARCH, viewModel.state.value.placeFailure?.fallback)

        viewModel.onEvent(HostMapEvent.LocationQueryChanged("Mapped query"))
        viewModel.onEvent(HostMapEvent.SubmitPlace)

        assertEquals("Mapped place", viewModel.state.value.locationQuery)
        assertEquals(MapViewport(12.0, 34.0, 9.0), viewModel.state.value.viewport)
        assertNull(viewModel.state.value.placeFailure)
        assertTrue(viewModel.state.value.suggestions.isEmpty())
    }

    @Test
    fun shortQueriesClearSuggestionsAndBlankSubmissionSkipsGeocoding() = withViewModel { viewModel, repository, _ ->
        repository.placeHandler = { query, _ ->
            Result.success(listOf(PlaceSuggestion(query, 12.0, 34.0)))
        }
        viewModel.onEvent(HostMapEvent.LocationQueryChanged("Long enough place"))
        assertEquals(listOf(PlaceSuggestion("Long enough place", 12.0, 34.0)), viewModel.state.value.suggestions)
        assertEquals(listOf("Long enough place" to 3), repository.placeQueries)

        viewModel.onEvent(HostMapEvent.LocationQueryChanged("  ab "))
        assertTrue(viewModel.state.value.suggestions.isEmpty())
        assertEquals("A query shorter than three characters should not reach the geocoder", listOf("Long enough place" to 3), repository.placeQueries)
        viewModel.onEvent(HostMapEvent.LocationQueryChanged(""))
        viewModel.onEvent(HostMapEvent.SubmitPlace)

        assertTrue(viewModel.state.value.suggestions.isEmpty())
        assertEquals(listOf("Long enough place" to 3), repository.placeQueries)
    }

    @Test
    fun circleRequestsAreDeduplicatedWhilePendingAndAfterAResultIsCached() = withViewModel { viewModel, repository, _ ->
        val pending = CompletableDeferred<Result<List<TrustrootsCircle>>>()
        repository.circleHandler = { withContext(NonCancellable) { pending.await() } }

        viewModel.onEvent(HostMapEvent.CirclesRequested)
        viewModel.onEvent(HostMapEvent.CirclesRequested)
        assertEquals(1, repository.circleCalls)

        pending.complete(Result.success(listOf(circle("circle-cached"))))
        assertEquals(listOf(circle("circle-cached")), viewModel.state.value.circles)
        viewModel.onEvent(HostMapEvent.CirclesRequested)

        assertEquals("A successfully loaded non-empty circle list is reused", 1, repository.circleCalls)
    }

    @Test
    fun failedCircleLoadCanBeRetriedAndSuccessfulResultIsThenCached() = withViewModel { viewModel, repository, _ ->
        repository.circleHandler = {
            if (repository.circleCalls == 1) Result.failure(IllegalStateException("Temporary circle failure"))
            else Result.success(listOf(circle("retry-circle")))
        }

        viewModel.onEvent(HostMapEvent.CirclesRequested)
        assertEquals(UiFailureFallback.CIRCLES_LOAD, viewModel.state.value.failure?.fallback)

        viewModel.onEvent(HostMapEvent.CirclesRequested)
        viewModel.onEvent(HostMapEvent.CirclesRequested)

        assertEquals(2, repository.circleCalls)
        assertEquals(listOf("retry-circle"), viewModel.state.value.circles.map { it.id })
        assertNull(viewModel.state.value.failure)
    }

    @Test
    fun genericForbiddenSearchExplainsConfirmationAndCanBeRetried() = withViewModel { viewModel, repository, _ ->
        repository.searchHandler = { _, _, _ -> Result.failure(MobileApiException(403, "Forbidden.")) }
        viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(), bounds()))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
        assertEquals(UiFailureFallback.HOST_SEARCH_FORBIDDEN, viewModel.state.value.failure?.fallback)
        assertNull(viewModel.state.value.failure?.serverMessage)
        assertNull(viewModel.state.value.pendingSessionInvalidation)

        repository.searchHandler = { _, _, _ -> Result.failure(MobileApiException(403)) }
        viewModel.onEvent(HostMapEvent.RetrySearch)
        assertEquals(UiFailureFallback.HOST_SEARCH_FORBIDDEN, viewModel.state.value.failure?.fallback)

        repository.searchHandler = { _, _, _ -> Result.failure(MobileApiException(403, "Restricted search")) }
        viewModel.onEvent(HostMapEvent.RetrySearch)
        assertEquals("Restricted search", viewModel.state.value.failure?.serverMessage)

        repository.searchHandler = { _, _, _ -> Result.success(emptyList()) }
        viewModel.onEvent(HostMapEvent.RetrySearch)
        assertNull(viewModel.state.value.failure)
    }

    @Test
    fun successfulCircleLoadDoesNotClearAConcurrentHostSearchFailure() = withViewModel { viewModel, repository, _ ->
        val pendingCircles = CompletableDeferred<Result<List<TrustrootsCircle>>>()
        repository.circleHandler = { withContext(NonCancellable) { pendingCircles.await() } }
        repository.searchHandler = { _, _, _ -> Result.failure(IOException("Temporary host search failure")) }

        viewModel.onEvent(HostMapEvent.CirclesRequested)
        viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(), bounds()))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
        assertEquals(UiFailureFallback.HOST_SEARCH, viewModel.state.value.failure?.fallback)

        pendingCircles.complete(Result.success(listOf(circle("retrieved-circle"))))

        assertEquals(listOf(circle("retrieved-circle")), viewModel.state.value.circles)
        assertEquals(UiFailureFallback.HOST_SEARCH, viewModel.state.value.failure?.fallback)
    }

    @Test
    fun placeSubmissionConvertsThrownGeocoderErrorsIntoThePlaceFallback() = withViewModel { viewModel, repository, _ ->
        repository.placeHandler = { _, _ -> throw IOException("Fictional geocoder failure.") }
        viewModel.onEvent(HostMapEvent.LocationQueryChanged("Known fictional place"))

        viewModel.onEvent(HostMapEvent.SubmitPlace)

        assertEquals(UiFailureFallback.PLACE_SEARCH, viewModel.state.value.placeFailure?.fallback)
        assertNull(viewModel.state.value.failure)
        assertEquals(listOf("Known fictional place" to 3, "Known fictional place" to 1), repository.placeQueries)
    }

    @Test
    fun notesVisibilityAuthenticationFailureInvalidatesSessionAndClosesSource() = withViewModel { viewModel, repository, notesConnections ->
        repository.visibleAuthorsHandler = {
            Result.failure(MobileApiException(401, "Fictional session expired."))
        }
        viewModel.onEvent(HostMapEvent.FiltersChanged(HostMapFilters(includeMeet = true)))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
        val connection = notesConnections.connections.single()

        connection.emit(note("private-note", "private-author"))

        assertTrue(viewModel.state.value.pendingSessionInvalidation != null)
        assertEquals(1, connection.closeCalls)
        assertTrue(viewModel.state.value.communityNotes.isEmpty())
    }

    @Test
    fun concurrentNotesAndCircleAuthFailuresKeepOneInvalidationAndBlockFurtherReads() = withViewModel { viewModel, repository, notesConnections ->
        val pendingCircles = CompletableDeferred<Result<List<TrustrootsCircle>>>()
        repository.circleHandler = { withContext(NonCancellable) { pendingCircles.await() } }
        repository.visibleAuthorsHandler = {
            Result.failure(MobileApiException(401, "Fictional session expired."))
        }
        viewModel.onEvent(HostMapEvent.FiltersChanged(HostMapFilters(includeMeet = true)))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
        viewModel.onEvent(HostMapEvent.CirclesRequested)
        assertEquals(1, repository.circleCalls)

        val connection = notesConnections.connections.single()
        connection.emit(note("expired-note", "fictional-author"))
        val invalidation = requireNotNull(viewModel.state.value.pendingSessionInvalidation)
        assertEquals(1, connection.closeCalls)

        viewModel.onEvent(HostMapEvent.SessionInvalidationDelivered(invalidation.id + 1))
        assertEquals(invalidation, viewModel.state.value.pendingSessionInvalidation)
        assertEquals(1, repository.circleCalls)

        pendingCircles.complete(Result.failure(MobileApiException(401, "Fictional session expired.")))

        assertEquals("A concurrent auth failure must not create another callback", invalidation, viewModel.state.value.pendingSessionInvalidation)
        assertEquals(1, repository.circleCalls)
        viewModel.onEvent(HostMapEvent.SessionInvalidationDelivered(invalidation.id))
        viewModel.onEvent(HostMapEvent.SessionInvalidationDelivered(invalidation.id))
        viewModel.onEvent(HostMapEvent.CirclesRequested)

        assertNull(viewModel.state.value.pendingSessionInvalidation)
        assertEquals("Acknowledgement must not repeat reads before a changed session", 1, repository.circleCalls)
        assertEquals(1, connection.closeCalls)
    }

    @Test
    fun communityNotesOnlyExposeVisibleAuthorsAndPruneSelectionsWhenVisibilityChanges() = withViewModel { viewModel, repository, notesConnections ->
        repository.visibleAuthors = setOf("visible-author")
        viewModel.onEvent(HostMapEvent.FiltersChanged(HostMapFilters(includeMeet = true)))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
        val connection = notesConnections.connections.single()
        connection.emit(note("hidden-note", "hidden-author"))
        connection.emit(note("visible-note", "visible-author"))

        assertEquals(listOf("visible-note"), viewModel.state.value.communityNotes.map { it.id })
        viewModel.onEvent(HostMapEvent.NotesSelected(viewModel.state.value.communityNotes))
        repository.visibleAuthors = emptySet()
        connection.emit(note("refresh-note", "refresh-author"))

        assertTrue(viewModel.state.value.communityNotes.isEmpty())
        assertTrue(viewModel.state.value.selectedNotes.isEmpty())
    }

    @Test
    fun lateSearchResultAfterHideDoesNotReplaceNewVisibleAreaResults() = withViewModel { viewModel, repository, _ ->
        val first = CompletableDeferred<Result<List<MapOffer>>>()
        val current = MapOffer("current-result", 38.3, -9.3)
        repository.searchHandler = { call, _, _ ->
            if (call == 1) withContext(NonCancellable) { first.await() }
            else Result.success(listOf(current))
        }
        viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(), bounds()))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
        assertEquals(1, repository.searchCalls)
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(false))
        first.complete(Result.success(listOf(MapOffer("late-result", 38.0, -9.0))))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))

        assertEquals(2, repository.searchCalls)
        assertEquals(listOf(current), viewModel.state.value.offers)
    }

    @Test
    fun resetCancelsLateCircleAndPlaceCompletions() = withViewModel { viewModel, repository, _ ->
        val oldCircles = CompletableDeferred<Result<List<TrustrootsCircle>>>()
        val oldPlaces = CompletableDeferred<Result<List<PlaceSuggestion>>>()
        repository.circleHandler = { withContext(NonCancellable) { oldCircles.await() } }
        repository.placeHandler = { _, _ -> withContext(NonCancellable) { oldPlaces.await() } }

        viewModel.onEvent(HostMapEvent.CirclesRequested)
        viewModel.onEvent(HostMapEvent.LocationQueryChanged("Old place"))
        viewModel.onEvent(HostMapEvent.SubmitPlace)
        viewModel.onEvent(HostMapEvent.Reset(1))

        oldCircles.complete(Result.success(listOf(circle("late-circle"))))
        oldPlaces.complete(Result.success(listOf(PlaceSuggestion("Late place", 1.0, 2.0))))

        val state = viewModel.state.value
        assertTrue(state.offers.isEmpty())
        assertTrue(state.circles.isEmpty())
        assertTrue(state.suggestions.isEmpty())
        assertEquals("", state.locationQuery)
        assertEquals(MapViewport(), state.viewport)
    }

    @Test
    fun staleCircleResponseCannotOverwriteReset() = withViewModel { viewModel, repository, _ ->
        val circleRequest = CompletableDeferred<Result<List<TrustrootsCircle>>>()
        repository.circleHandler = { withContext(NonCancellable) { circleRequest.await() } }
        viewModel.onEvent(HostMapEvent.CirclesRequested)
        viewModel.onEvent(HostMapEvent.Reset(2))
        circleRequest.complete(Result.success(listOf(circle("stale-circle"))))
        assertTrue(viewModel.state.value.circles.isEmpty())
    }

    @Test
    fun latestPlaceQueryWinsWhenAnOlderGeocoderRequestFinishesLate() = withViewModel { viewModel, repository, _ ->
        val oldPlace = CompletableDeferred<Result<List<PlaceSuggestion>>>()
        repository.placeHandler = { query, _ ->
            if (query.equals("Old place", ignoreCase = true)) withContext(NonCancellable) { oldPlace.await() }
            else Result.success(listOf(PlaceSuggestion("Current place", 12.0, 34.0)))
        }
        viewModel.onEvent(HostMapEvent.LocationQueryChanged("Old place"))
        viewModel.onEvent(HostMapEvent.LocationQueryChanged("Current query"))
        oldPlace.complete(Result.success(listOf(PlaceSuggestion("Obsolete place", 1.0, 2.0))))

        assertEquals(listOf(PlaceSuggestion("Current place", 12.0, 34.0)), viewModel.state.value.suggestions)
    }

    @Test
    fun resetPreservesCameraAndIgnoresDuplicateGeneration() = withViewModel { viewModel, _, _ ->
        viewModel.onEvent(HostMapEvent.ViewportChanged(MapViewport(38.5, -9.5, 8.0), bounds()))
        viewModel.onEvent(HostMapEvent.FiltersChanged(HostMapFilters(includeMeet = true, languages = setOf("eng"))))
        viewModel.onEvent(HostMapEvent.PlaceSelected(PlaceSuggestion("Fictional place", 12.0, 34.0)))
        viewModel.onEvent(HostMapEvent.Reset(7))
        val reset = viewModel.state.value

        assertEquals(HostMapFilters(), reset.filters)
        assertEquals(bounds(), reset.measuredBounds)
        assertEquals(MapViewport(12.0, 34.0, 9.0), reset.viewport)
        assertNull(reset.viewportCommand)
        viewModel.onEvent(HostMapEvent.Reset(7))
        assertEquals(reset, viewModel.state.value)
    }

    @Test
    fun mapCameraIsCachedWithBothOfferTypesDisabled() {
        val cache = HostMapResultsCache()
        withViewModel(resultsCache = cache) { viewModel, repository, _ ->
            val filters = HostMapFilters(includeHosts = false, includeMeet = false)
            val viewport = MapViewport(40.0, -4.0, 8.0)
            viewModel.onEvent(HostMapEvent.FiltersChanged(filters))
            viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
            viewModel.onEvent(HostMapEvent.ViewportChanged(viewport, bounds(39.5)))

            assertEquals(viewport, cache.snapshot?.viewport)
            assertEquals(filters, cache.snapshot?.filters)
            assertEquals(0, repository.searchCalls)
        }
    }

    @Test
    fun appliedPlaceCommandDoesNotReplaceTheLaterCamera() = withViewModel { viewModel, _, _ ->
        viewModel.onEvent(HostMapEvent.PlaceSelected(PlaceSuggestion("Fictional place", 12.0, 34.0)))
        val command = requireNotNull(viewModel.state.value.viewportCommand)
        viewModel.onEvent(HostMapEvent.ViewportCommandApplied(command.id - 1))
        assertEquals(command, viewModel.state.value.viewportCommand)

        viewModel.onEvent(HostMapEvent.ViewportCommandApplied(command.id))
        val pannedViewport = MapViewport(13.0, 35.0, 8.0)
        viewModel.onEvent(HostMapEvent.ViewportChanged(pannedViewport, bounds(12.5)))
        viewModel.onEvent(HostMapEvent.ViewportCommandApplied(command.id))
        assertEquals(pannedViewport, viewModel.state.value.viewport)
        assertNull(viewModel.state.value.viewportCommand)
    }

    @Test
    fun connectionsOnlySuspendsCommunityNotesUntilDisabled() = withViewModel { viewModel, _, notesConnections ->
        val meetOffers = HostMapFilters(includeMeet = true)
        viewModel.onEvent(HostMapEvent.FiltersChanged(meetOffers))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
        val connection = notesConnections.connections.single()
        connection.emit(note("fictional-note"))
        assertEquals(listOf("fictional-note"), viewModel.state.value.communityNotes.map { it.id })

        viewModel.onEvent(HostMapEvent.FiltersChanged(meetOffers.copy(connectionsOnly = true)))

        assertEquals(1, connection.closeCalls)
        assertTrue(viewModel.state.value.communityNotes.isEmpty())

        viewModel.onEvent(HostMapEvent.FiltersChanged(meetOffers))
        assertEquals(2, notesConnections.opened)
    }

    @Test
    fun notesConnectionClosesReopensAndIgnoresCallbacksFromStoppedConnection() = withViewModel { viewModel, _, notesConnections ->
        viewModel.onEvent(HostMapEvent.FiltersChanged(HostMapFilters(includeMeet = true)))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
        val first = notesConnections.connections.single()
        assertEquals(1, notesConnections.opened)
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
        viewModel.onEvent(HostMapEvent.FiltersChanged(HostMapFilters(includeMeet = true)))
        assertEquals("Repeated enabled-state events keep one live connection", 1, notesConnections.opened)

        viewModel.onEvent(HostMapEvent.OwnerLifecycleChanged(false))
        assertEquals(1, first.closeCalls)
        first.emit(note("stale-note"))
        first.fail()
        assertTrue(viewModel.state.value.communityNotes.isEmpty())
        assertFalse(viewModel.state.value.noteError)

        viewModel.onEvent(HostMapEvent.OwnerLifecycleChanged(true))
        val second = notesConnections.connections.last()
        assertEquals(2, notesConnections.opened)
        second.emit(note("current-note"))
        second.fail()
        assertEquals(listOf("current-note"), viewModel.state.value.communityNotes.map { it.id })
        assertTrue(viewModel.state.value.noteError)
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(false))
        assertEquals(1, second.closeCalls)
    }

    @Test
    fun entryClearClosesNotesSourceAndCancelsOwnedRequests() {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        val repository = FakeHostMapRepository()
        val connections = FakeNotesConnections()
        val pendingCircles = CompletableDeferred<Result<List<TrustrootsCircle>>>()
        val pendingPlace = CompletableDeferred<Result<List<PlaceSuggestion>>>()
        repository.circleHandler = { withContext(NonCancellable) { pendingCircles.await() } }
        repository.placeHandler = { _, _ -> withContext(NonCancellable) { pendingPlace.await() } }
        val owner = TestStoreOwner()
        val viewModel = androidx.lifecycle.ViewModelProvider(
            owner,
            HostMapViewModel.Factory(repository, { onNote, onError -> connections.open(onNote, onError) }, scope),
        ).get(HostMapViewModel::class.java)
        viewModel.onEvent(HostMapEvent.FiltersChanged(HostMapFilters(includeMeet = true)))
        viewModel.onEvent(HostMapEvent.MapVisibilityChanged(true))
        viewModel.onEvent(HostMapEvent.CirclesRequested)
        viewModel.onEvent(HostMapEvent.LocationQueryChanged("Entry owned place"))
        viewModel.onEvent(HostMapEvent.SubmitPlace)
        assertEquals(1, connections.opened)

        owner.viewModelStore.clear()
        pendingCircles.complete(Result.success(listOf(circle("late-entry-circle"))))
        pendingPlace.complete(Result.success(listOf(PlaceSuggestion("Late entry place", 1.0, 2.0))))
        connections.connections.single().emit(note("after-clear"))

        assertEquals(1, connections.connections.single().closeCalls)
        assertEquals(HostMapUiState(ownerStarted = false), viewModel.state.value)
        assertTrue(viewModel.state.value.circles.isEmpty())
        scope.cancel()
    }

    @Test
    fun sessionChangeCancelsPendingHostCircleAndPlaceResults() = withViewModel { viewModel, repository, _ ->
        val pendingCircles = CompletableDeferred<Result<List<TrustrootsCircle>>>()
        val pendingPlace = CompletableDeferred<Result<List<PlaceSuggestion>>>()
        repository.circleHandler = { withContext(NonCancellable) { pendingCircles.await() } }
        repository.placeHandler = { _, _ -> withContext(NonCancellable) { pendingPlace.await() } }
        viewModel.onEvent(HostMapEvent.CirclesRequested)
        viewModel.onEvent(HostMapEvent.LocationQueryChanged("Old session place"))
        viewModel.onEvent(HostMapEvent.SubmitPlace)

        viewModel.updateSession(session("cookie-replacement"))
        pendingCircles.complete(Result.success(listOf(circle("obsolete-circle"))))
        pendingPlace.complete(Result.success(listOf(PlaceSuggestion("Obsolete place", 1.0, 2.0))))

        assertEquals(HostMapUiState(), viewModel.state.value)
    }

    private fun withViewModel(
        nowMillis: () -> Long = android.os.SystemClock::elapsedRealtime,
        resultsCache: HostMapResultsCache = HostMapResultsCache(),
        wait: suspend (Long) -> Unit = {},
        test: (HostMapViewModel, FakeHostMapRepository, FakeNotesConnections) -> Unit,
    ) {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        val repository = FakeHostMapRepository()
        val notes = FakeNotesConnections()
        try {
            val viewModel = HostMapViewModel(
                repository,
                { onNote, onError -> notes.open(onNote, onError) },
                scope,
                wait = wait,
                now = nowMillis,
                resultsCache = resultsCache,
            )
            test(viewModel, repository, notes)
        } finally {
            scope.cancel()
        }
    }

    private class FakeHostMapRepository : HostMapRepository {
        var sessionCookie = "cookie-initial"
        var searchCalls = 0
        var circleCalls = 0
        val searchedBounds = mutableListOf<MapBounds>()
        val searchedFilters = mutableListOf<HostMapFilters>()
        var visibleAuthors: Set<String>? = null
        var visibleAuthorsHandler: ((Set<String>) -> Result<Set<String>>)? = null
        val placeQueries = mutableListOf<Pair<String, Int>>()
        var searchHandler: suspend (Int, MapBounds, HostMapFilters) -> Result<List<MapOffer>> = { _, _, _ -> Result.success(emptyList()) }
        var circleHandler: suspend () -> Result<List<TrustrootsCircle>> = { Result.success(listOf(circle("circle-safe-id"))) }
        var placeHandler: suspend (String, Int) -> Result<List<PlaceSuggestion>> = { _, _ -> Result.success(emptyList()) }

        override fun updateSession(session: MemberSession): Boolean {
            val changed = sessionCookie != session.cookieHeader
            sessionCookie = session.cookieHeader
            return changed
        }

        override suspend fun searchOffers(bounds: MapBounds, filters: HostMapFilters): Result<List<MapOffer>> {
            searchCalls++
            searchedBounds += bounds
            searchedFilters += filters
            return searchHandler(searchCalls, bounds, filters)
        }
        override suspend fun circles(): Result<List<TrustrootsCircle>> {
            circleCalls++
            return circleHandler()
        }
        override suspend fun visibleNostrAuthors(authors: Set<String>) =
            visibleAuthorsHandler?.invoke(authors) ?: Result.success(visibleAuthors?.let(authors::intersect) ?: authors)
        override suspend fun places(query: String, maxResults: Int): Result<List<PlaceSuggestion>> {
            placeQueries.add(query to maxResults)
            return placeHandler(query, maxResults)
        }
    }

    private class FakeNotesConnections {
        var opened = 0
        val connections = mutableListOf<FakeNotesConnection>()

        fun open(onNote: (CommunityNote) -> Unit, onError: () -> Unit): HostMapNotesConnection {
            opened++
            return FakeNotesConnection(onNote, onError).also(connections::add)
        }
    }

    private class FakeNotesConnection(
        private val onNote: (CommunityNote) -> Unit,
        private val onError: () -> Unit,
    ) : HostMapNotesConnection {
        var closeCalls = 0
        override fun close() {
            closeCalls++
        }
        fun emit(note: CommunityNote) = onNote(note)
        fun fail() = onError()
    }

    private class TestStoreOwner : ViewModelStoreOwner {
        override val viewModelStore = ViewModelStore()
    }

    private class OtherViewModel : androidx.lifecycle.ViewModel()

    private companion object {
        fun bounds(south: Double = 38.0) = MapBounds(south, -10.0, south + 1.0, -9.0)
        fun circle(id: String) = TrustrootsCircle(id, "circle", "Circle", null, 1, false, null)
        fun note(id: String, author: String = "anonymous-author") = CommunityNote(id, "Anonymous note", 1L, 38.0, -9.0, author)
        fun session(cookie: String) = MemberSession(cookie, MobileMember("anonymous-member", "Anonymous Member"))
    }
}
