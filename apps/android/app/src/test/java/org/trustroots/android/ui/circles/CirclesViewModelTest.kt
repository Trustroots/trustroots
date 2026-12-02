package org.trustroots.android.ui.circles

import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.withContext
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.trustroots.android.api.CircleMemberGroups
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.MobileApiException
import org.trustroots.android.api.MobileMember
import org.trustroots.android.api.TrustrootsCircle

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35], manifest = Config.NONE)
class CirclesViewModelTest {
    @Test
    fun factoryRejectsAnUnrelatedViewModelType() {
        val failure = runCatching {
            CirclesViewModel.Factory(FakeCircleRepository()).create(OtherViewModel::class.java)
        }.exceptionOrNull()

        assertTrue(failure is IllegalArgumentException)
    }

    @Test
    fun repositoryDefaultsTreatApiAndSessionAsUnchanged() {
        val repository = object : CircleRepository by FakeCircleRepository() {
            override fun updateApi(api: MobileApiClient): Boolean =
                super<CircleRepository>.updateApi(api)

            override fun updateSession(session: MemberSession): Boolean =
                super<CircleRepository>.updateSession(session)
        }

        assertFalse(repository.updateApi(MobileApiClient("https://api.example.test")))
        assertFalse(repository.updateSession(MemberSession("fictional-cookie", MobileMember("quiet-fox", "Quiet Fox"))))
    }

    @Test
    fun acknowledgementWithoutPendingInvalidationLeavesCircleCatalogueUnchanged() = withScope { scope ->
        val repository = FakeCircleRepository()
        val viewModel = CirclesViewModel(repository, scope = scope)
        val before = viewModel.state.value

        viewModel.onEvent(CirclesEvent.SessionInvalidationDelivered(1L))

        assertEquals(before, viewModel.state.value)
        assertEquals(1, repository.circleReads)
        assertEquals(1, repository.membershipReads)
    }

    @Test
    fun loadsCatalogueAndMembershipsAndDerivesSortedDescriptionFilter() = withScope { scope ->
        val repository = FakeCircleRepository(
            circles = listOf(
                circle("circle-z", "Quiet Coast", 4, "<p>Long sea routes</p>"),
                circle("circle-a", "Quiet Coast", 4, null),
                circle("circle-c", "Alpine", 4, null),
                circle("circle-b", "Mountain", 8, null),
            ),
            memberships = setOf("circle-z"),
        )
        val viewModel = CirclesViewModel(repository, scope = scope)

        assertEquals(1, repository.circleReads)
        assertEquals(1, repository.membershipReads)
        assertFalse(viewModel.state.value.isLoading)
        assertEquals(
            listOf("circle-b", "circle-c", "circle-z", "circle-a"),
            viewModel.state.value.visibleCircles.map { it.id },
        )
        assertEquals(setOf("circle-z"), viewModel.state.value.memberships)

        viewModel.onEvent(CirclesEvent.FilterChanged("  SEA "))

        assertEquals(listOf("circle-z"), viewModel.state.value.visibleCircles.map { it.id })
    }

    @Test
    fun joinsLeavesAndKeepsMembershipOnMutationFailure() = withScope { scope ->
        val repository = FakeCircleRepository()
        val circle = circle("circle-one", "Harbour", 3)
        val viewModel = CirclesViewModel(repository, scope = scope)

        viewModel.onEvent(CirclesEvent.ToggleMembership(circle))
        assertEquals(setOf("circle-one"), viewModel.state.value.memberships)
        assertEquals(listOf("circle-one" to false), repository.membershipChanges)

        repository.updateResult = Result.failure(IOException("The circle could not be left."))
        viewModel.onEvent(CirclesEvent.ToggleMembership(circle))
        assertEquals(setOf("circle-one"), viewModel.state.value.memberships)
        assertNull(viewModel.state.value.failure?.serverMessage)
        assertEquals(CirclesFailureKind.MEMBERSHIP_UPDATE, viewModel.state.value.failure?.kind)
        assertNull(viewModel.state.value.updatingCircleID)

        repository.updateResult = Result.success(Unit)
        viewModel.onEvent(CirclesEvent.ToggleMembership(circle))
        assertTrue(viewModel.state.value.memberships.isEmpty())
        assertEquals(listOf(false, true, true), repository.membershipChanges.map { it.second })
    }

    @Test
    fun repeatedMembershipTapIsIgnoredUntilTheFirstUpdateCompletes() = withScope { scope ->
        val pendingUpdate = CompletableDeferred<Result<Unit>>()
        val repository = FakeCircleRepository().apply {
            updateHandler = { pendingUpdate.await() }
        }
        val circle = circle("circle-one", "Harbour", 3)
        val viewModel = CirclesViewModel(repository, scope = scope)

        viewModel.onEvent(CirclesEvent.ToggleMembership(circle))
        viewModel.onEvent(CirclesEvent.ToggleMembership(circle))

        assertEquals(listOf("circle-one" to false), repository.membershipChanges)
        assertEquals("circle-one", viewModel.state.value.updatingCircleID)
        pendingUpdate.complete(Result.success(Unit))
        assertEquals(setOf("circle-one"), viewModel.state.value.memberships)
        assertNull(viewModel.state.value.updatingCircleID)

        // Once the acknowledged update settles, the member can immediately leave again.
        viewModel.onEvent(CirclesEvent.ToggleMembership(circle))

        assertEquals(listOf("circle-one" to false, "circle-one" to true), repository.membershipChanges)
        assertTrue(viewModel.state.value.memberships.isEmpty())
    }

    @Test
    fun firstLoadWaitsForMembershipBeforeDisplayingRowsOrAcceptingToggles() = withScope { scope ->
        val harbour = circle("circle-one", "Harbour", 3)
        val pendingMemberships = CompletableDeferred<Result<Set<String>>>()
        val repository = FakeCircleRepository(circles = listOf(harbour)).apply {
            membershipsHandler = { pendingMemberships.await() }
        }
        val viewModel = CirclesViewModel(repository, scope = scope)

        assertTrue(viewModel.state.value.isLoading)
        assertTrue(viewModel.state.value.circles.isEmpty())
        assertFalse(viewModel.state.value.membershipsLoaded)
        viewModel.onEvent(CirclesEvent.ToggleMembership(harbour))
        assertTrue(repository.membershipChanges.isEmpty())

        pendingMemberships.complete(Result.success(setOf(harbour.id)))

        assertEquals(listOf(harbour), viewModel.state.value.circles)
        assertTrue(viewModel.state.value.membershipsLoaded)
        assertEquals(setOf(harbour.id), viewModel.state.value.memberships)
        assertFalse(viewModel.state.value.isLoading)
    }

    @Test
    fun warmVisitKeepsCachedRowsAndMembershipWhileRefreshing() = withScope { scope ->
        val harbour = circle("circle-one", "Harbour", 3)
        val refreshedHarbour = harbour.copy(count = 4)
        val cache = CirclesCache()
        val firstVisit = CirclesViewModel(FakeCircleRepository(circles = listOf(harbour)), scope, cache)
        firstVisit.onEvent(CirclesEvent.MembershipChanged(harbour.id, isMember = true))
        firstVisit.onEvent(CirclesEvent.FilterChanged("sea"))

        val pendingMemberships = CompletableDeferred<Result<Set<String>>>()
        val repository = FakeCircleRepository(circles = listOf(refreshedHarbour)).apply {
            membershipsHandler = { pendingMemberships.await() }
        }
        val viewModel = CirclesViewModel(repository, scope, cache)

        assertTrue(viewModel.state.value.isLoading)
        assertTrue(viewModel.state.value.hasLoadedCatalogue)
        assertTrue(viewModel.state.value.membershipsLoaded)
        assertEquals(listOf(harbour), viewModel.state.value.visibleCircles)
        assertEquals(setOf(harbour.id), viewModel.state.value.memberships)

        pendingMemberships.complete(Result.success(setOf(harbour.id)))

        assertEquals(listOf(refreshedHarbour), viewModel.state.value.visibleCircles)
        assertFalse(viewModel.state.value.isLoading)
    }

    @Test
    fun slowerVisitCannotReplaceTheSnapshotFromANewerVisit() = withScope { scope ->
        val earlier = circle("circle-one", "Harbour", 3)
        val current = earlier.copy(count = 4)
        val cache = CirclesCache()
        val earlierMemberships = CompletableDeferred<Result<Set<String>>>()
        val earlierRepository = FakeCircleRepository(circles = listOf(earlier)).apply {
            membershipsHandler = { earlierMemberships.await() }
        }
        val earlierVisit = CirclesViewModel(earlierRepository, scope, cache)
        assertTrue(earlierVisit.state.value.isLoading)

        CirclesViewModel(FakeCircleRepository(listOf(current), setOf(current.id)), scope, cache)
        earlierMemberships.complete(Result.success(emptySet()))

        assertFalse(earlierVisit.state.value.isLoading)
        assertEquals(listOf(current), cache.circles)
        assertEquals(setOf(current.id), cache.memberships)
    }

    @Test
    fun membershipToggleWinsOverAnOlderMembershipSnapshotStillLoading() = withScope { scope ->
        val circle = circle("circle-one", "Harbour", 3)
        val pendingMemberships = CompletableDeferred<Result<Set<String>>>()
        val repository = FakeCircleRepository(circles = listOf(circle)).apply {
            membershipsHandler = { pendingMemberships.await() }
        }
        val cache = CirclesCache().apply {
            circles = listOf(circle)
            memberships = emptySet()
        }
        val viewModel = CirclesViewModel(repository, scope = scope, cache = cache)

        assertTrue(viewModel.state.value.isLoading)
        assertEquals(listOf("circle-one"), viewModel.state.value.circles.map { it.id })
        viewModel.onEvent(CirclesEvent.ToggleMembership(circle))

        assertEquals(setOf("circle-one"), viewModel.state.value.memberships)
        pendingMemberships.complete(Result.success(emptySet()))

        assertEquals(setOf("circle-one"), viewModel.state.value.memberships)
        assertFalse(viewModel.state.value.isLoading)
    }

    @Test
    fun externalMembershipChangesSurviveAnOlderSnapshot() = withScope { scope ->
        val pendingMemberships = CompletableDeferred<Result<Set<String>>>()
        val repository = FakeCircleRepository().apply {
            membershipsHandler = { pendingMemberships.await() }
        }
        val viewModel = CirclesViewModel(repository, scope = scope)

        viewModel.onEvent(CirclesEvent.MembershipChanged("circle-one", true))
        viewModel.onEvent(CirclesEvent.MembershipChanged("circle-two", true))
        viewModel.onEvent(CirclesEvent.MembershipChanged("circle-one", false))
        pendingMemberships.complete(Result.success(setOf("circle-one")))

        assertEquals(setOf("circle-two"), viewModel.state.value.memberships)
        assertFalse(viewModel.state.value.isLoading)
        assertTrue(repository.membershipChanges.isEmpty())
    }

    @Test
    fun loadFailureOffersRetryAndRetryReplacesTheFailureWithLoadedData() = withScope { scope ->
        val repository = FakeCircleRepository()
        repository.circlesHandler = { call ->
            if (call == 1) Result.failure(IOException("The circle catalogue is unavailable."))
            else Result.success(listOf(circle("circle-one", "Harbour", 3)))
        }
        val viewModel = CirclesViewModel(repository, scope = scope)

        assertNull(viewModel.state.value.failure?.serverMessage)
        assertEquals(CirclesFailureKind.CIRCLES_LOAD, viewModel.state.value.failure?.kind)
        assertTrue(viewModel.state.value.canRetryLoad)
        assertFalse(viewModel.state.value.isLoading)

        viewModel.onEvent(CirclesEvent.RetryLoad)

        assertEquals(2, repository.circleReads)
        assertEquals(listOf("circle-one"), viewModel.state.value.circles.map { it.id })
        assertNull(viewModel.state.value.failure)
        assertFalse(viewModel.state.value.canRetryLoad)
    }

    @Test
    fun thrownCatalogueAndMembershipFailuresCanBothBeRetried() = withScope { scope ->
        val repository = FakeCircleRepository()
        repository.circlesHandler = { attempt ->
            if (attempt == 1) throw IOException("Temporary catalogue failure")
            Result.success(listOf(circle("circle-recovered", "Recovered", 4)))
        }
        repository.membershipsHandler = { attempt ->
            if (attempt == 1) throw IOException("Temporary membership lookup failure")
            Result.success(setOf("circle-recovered"))
        }
        val viewModel = CirclesViewModel(repository, scope = scope)

        assertEquals(CirclesFailureKind.MEMBERSHIPS_LOAD, viewModel.state.value.failure?.kind)
        assertNull(viewModel.state.value.failure?.serverMessage)
        assertTrue(viewModel.state.value.canRetryLoad)
        assertFalse(viewModel.state.value.isLoading)

        viewModel.onEvent(CirclesEvent.RetryLoad)

        assertEquals(listOf("circle-recovered"), viewModel.state.value.circles.map { it.id })
        assertEquals(setOf("circle-recovered"), viewModel.state.value.memberships)
        assertNull(viewModel.state.value.failure)
        assertFalse(viewModel.state.value.canRetryLoad)
    }

    @Test
    fun repositoryCancellationDoesNotBecomeAUserFailureAndLaterRetryCanLoad() = withScope { scope ->
        val repository = FakeCircleRepository()
        repository.circlesHandler = { attempt ->
            if (attempt == 1) throw CancellationException("Request superseded")
            Result.success(listOf(circle("circle-recovered", "Recovered", 4)))
        }
        val viewModel = CirclesViewModel(repository, scope = scope)

        assertNull(viewModel.state.value.failure)
        assertTrue(viewModel.state.value.isLoading)
        assertEquals(0, repository.membershipReads)

        viewModel.onEvent(CirclesEvent.RetryLoad)

        assertNull(viewModel.state.value.failure)
        assertFalse(viewModel.state.value.isLoading)
        assertEquals(listOf("circle-recovered"), viewModel.state.value.circles.map { it.id })
        assertEquals(1, repository.membershipReads)
    }

    @Test
    fun apiFailureRetainsOnlyNonblankServerTextAndContextFreeKind() = withScope { scope ->
        val repository = FakeCircleRepository().apply {
            circlesHandler = {
                Result.failure(
                    MobileApiException(
                        statusCode = 503,
                        serverMessage = "  ",
                        failureKind = org.trustroots.android.api.ApiFailureKind.REQUEST_REJECTED,
                    ),
                )
            }
        }
        val viewModel = CirclesViewModel(repository, scope = scope)

        assertNull(viewModel.state.value.failure?.serverMessage)
        assertEquals(
            org.trustroots.android.api.ApiFailureKind.REQUEST_REJECTED,
            viewModel.state.value.failure?.apiFailureKind,
        )
        assertEquals(CirclesFailureKind.CIRCLES_LOAD, viewModel.state.value.failure?.kind)
    }

    @Test
    fun retryCancelsAnOldLoadAndItsLateResultCannotReplaceFreshData() = withScope { scope ->
        val oldResponse = CompletableDeferred<Result<List<TrustrootsCircle>>>()
        val repository = FakeCircleRepository()
        repository.circlesHandler = { call ->
            if (call == 1) withContext(NonCancellable) { oldResponse.await() }
            else Result.success(listOf(circle("circle-current", "Current", 9)))
        }
        val viewModel = CirclesViewModel(repository, scope = scope)
        assertTrue(viewModel.state.value.isLoading)

        viewModel.onEvent(CirclesEvent.RetryLoad)
        assertEquals(listOf("circle-current"), viewModel.state.value.circles.map { it.id })

        oldResponse.complete(Result.success(listOf(circle("circle-obsolete", "Obsolete", 1))))

        assertEquals(listOf("circle-current"), viewModel.state.value.circles.map { it.id })
        assertFalse(viewModel.state.value.isLoading)
    }

    @Test
    fun detailMembershipEventUpdatesOverviewWithoutReplacingCatalogueOrFilter() = withScope { scope ->
        val repository = FakeCircleRepository(circles = listOf(circle("circle-one", "Harbour", 3)))
        val viewModel = CirclesViewModel(repository, scope = scope)
        viewModel.onEvent(CirclesEvent.FilterChanged("harbour"))
        val catalogue = viewModel.state.value.circles
        viewModel.onEvent(CirclesEvent.MembershipChanged("circle-one", true))

        assertEquals("harbour", viewModel.state.value.filter)
        assertEquals(catalogue, viewModel.state.value.circles)
        assertEquals(setOf("circle-one"), viewModel.state.value.memberships)
        assertEquals(3, viewModel.state.value.circles.single().count)

        val freshRepository = FakeCircleRepository(circles = listOf(circle("circle-two", "Mountain", 5)))
        val freshViewModel = CirclesViewModel(freshRepository, scope = scope)

        assertEquals(1, freshRepository.circleReads)
        assertEquals(1, freshRepository.membershipReads)
        assertEquals("", freshViewModel.state.value.filter)
        assertEquals(listOf("circle-two"), freshViewModel.state.value.circles.map { it.id })
    }

    @Test
    fun authenticationInvalidationIsIdentifiedDeduplicatedAndAcknowledged() = withScope { scope ->
        val repository = FakeCircleRepository()
        val membershipResponse = CompletableDeferred<Result<Set<String>>>()
        repository.circlesHandler = { Result.failure(MobileApiException(401, "Expired")) }
        repository.membershipsHandler = { membershipResponse.await() }
        val viewModel = CirclesViewModel(repository, scope = scope)
        val first = requireNotNull(viewModel.state.value.pendingSessionInvalidation)

        assertEquals(1, repository.circleReads)
        assertEquals(1, repository.membershipReads)
        assertNull(viewModel.state.value.failure)
        viewModel.onEvent(CirclesEvent.SessionInvalidationDelivered(first.id + 1))
        assertEquals(first, viewModel.state.value.pendingSessionInvalidation)
        viewModel.onEvent(CirclesEvent.SessionInvalidationDelivered(first.id))
        assertNull(viewModel.state.value.pendingSessionInvalidation)

        membershipResponse.complete(Result.failure(MobileApiException(401, "Expired")))
        assertNull(viewModel.state.value.pendingSessionInvalidation)
        assertFalse(viewModel.state.value.isLoading)

        viewModel.onEvent(CirclesEvent.RetryLoad)

        assertNull(viewModel.state.value.pendingSessionInvalidation)
        assertEquals(1, repository.membershipReads)
    }

    @Test
    fun overviewMembershipChangesAreIgnoredAfterInvalidationEvenWhenAcknowledged() = withScope { scope ->
        val repository = FakeCircleRepository().apply {
            circlesHandler = { Result.failure(MobileApiException(401, "Fictional expired session.")) }
        }
        val viewModel = CirclesViewModel(repository, scope = scope)
        val invalidation = requireNotNull(viewModel.state.value.pendingSessionInvalidation)

        viewModel.onEvent(CirclesEvent.SessionInvalidationDelivered(invalidation.id))
        viewModel.onEvent(CirclesEvent.MembershipChanged("circle-from-overview", isMember = true))

        assertNull(viewModel.state.value.pendingSessionInvalidation)
        assertTrue(viewModel.state.value.memberships.isEmpty())
    }

    @Test
    fun renewedSessionCancelsOldAccountStateAndRetriesAfterAuthenticationInvalidation() = withScope { scope ->
        val repository = FakeCircleRepository()
        repository.updateSession(session("connect.sid=old-session"))
        repository.circlesHandler = { call ->
            if (call == 1) Result.failure(MobileApiException(401, "Expired"))
            else Result.success(listOf(circle("circle-renewed", "Renewed", 6)))
        }
        val viewModel = CirclesViewModel(repository, scope = scope)
        val invalidation = requireNotNull(viewModel.state.value.pendingSessionInvalidation)
        viewModel.onEvent(CirclesEvent.SessionInvalidationDelivered(invalidation.id))

        viewModel.updateEnvironment(api(), session("connect.sid=renewed-session"))

        assertEquals(2, repository.circleReads)
        assertEquals(listOf("circle-renewed"), viewModel.state.value.circles.map { it.id })
        assertNull(viewModel.state.value.pendingSessionInvalidation)
        assertNull(viewModel.state.value.failure)
        assertFalse(viewModel.state.value.isLoading)
    }

    @Test
    fun environmentSwitchCancelsPendingMembershipMutationAndLoadsNewAccountState() = withScope { scope ->
        val oldMutation = CompletableDeferred<Result<Unit>>()
        val repository = FakeCircleRepository()
        repository.updateApi(api())
        repository.updateSession(session("connect.sid=old-session"))
        repository.circles = listOf(circle("new-circle", "New account", 2))
        repository.updateHandler = { withContext(NonCancellable) { oldMutation.await() } }
        val viewModel = CirclesViewModel(repository, scope = scope)

        viewModel.onEvent(CirclesEvent.ToggleMembership(circle("old-circle", "Old account", 1)))
        assertEquals("old-circle", viewModel.state.value.updatingCircleID)

        viewModel.updateEnvironment(api("https://other.example.test"), session("connect.sid=new-session"))
        oldMutation.complete(Result.success(Unit))

        assertEquals(listOf("new-circle"), viewModel.state.value.circles.map { it.id })
        assertTrue(viewModel.state.value.memberships.isEmpty())
        assertNull(viewModel.state.value.updatingCircleID)
        assertFalse(viewModel.state.value.isLoading)
        assertEquals(listOf("old-circle" to false), repository.membershipChanges)
    }

    @Test
    fun replacingClientForSameNormalizedBackendKeepsOverviewStateWithoutReloading() = withScope { scope ->
        val firstApi = api("https://api.example.test")
        val repository = FakeCircleRepository(circles = listOf(circle("circle-one", "First", 1)))
        repository.updateApi(firstApi)
        repository.updateSession(session("connect.sid=stable-session"))
        val viewModel = CirclesViewModel(repository, scope = scope)
        viewModel.onEvent(CirclesEvent.FilterChanged("First"))

        viewModel.updateEnvironment(api("https://api.example.test/"), session("connect.sid=stable-session"))

        assertEquals(1, repository.circleReads)
        assertEquals(1, repository.membershipReads)
        assertEquals("First", viewModel.state.value.filter)
        assertEquals(listOf("circle-one"), viewModel.state.value.visibleCircles.map { it.id })
    }

    @Test
    fun mobileRepositoryComparesNormalizedBackendIdentity() {
        val repository = MobileApiCircleRepository(api("https://api.example.test"), session("connect.sid=initial"))

        assertFalse(repository.updateApi(api("https://api.example.test/")))
        assertTrue(repository.updateApi(api("https://other.example.test")))
    }

    @Test
    fun accountRepositoriesAndNavigationStoresDoNotShareCirclesState() {
        val firstScope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        val secondScope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        val firstStore = ViewModelStore()
        val secondStore = ViewModelStore()
        try {
            val first = ViewModelProvider(
                StoreOwner(firstStore),
                CirclesViewModel.Factory(
                    FakeCircleRepository(circles = listOf(circle("account-one", "First account", 1))),
                    firstScope,
                ),
            )[CirclesViewModel::class.java]
            val second = ViewModelProvider(
                StoreOwner(secondStore),
                CirclesViewModel.Factory(
                    FakeCircleRepository(circles = listOf(circle("account-two", "Second account", 1))),
                    secondScope,
                ),
            )[CirclesViewModel::class.java]

            assertEquals(listOf("account-one"), first.state.value.circles.map { it.id })
            assertEquals(listOf("account-two"), second.state.value.circles.map { it.id })

            firstStore.clear()

            assertEquals(CirclesUiState(isLoading = false), first.state.value)
            assertEquals(listOf("account-two"), second.state.value.circles.map { it.id })
        } finally {
            firstStore.clear()
            secondStore.clear()
            firstScope.cancel()
            secondScope.cancel()
        }
    }

    private fun withScope(test: (CoroutineScope) -> Unit) {
        val scope = CoroutineScope(SupervisorJob() + Dispatchers.Unconfined)
        try {
            test(scope)
        } finally {
            scope.cancel()
        }
    }

    private class StoreOwner(override val viewModelStore: ViewModelStore) : ViewModelStoreOwner
    private class OtherViewModel : androidx.lifecycle.ViewModel()

    private class FakeCircleRepository(
        var circles: List<TrustrootsCircle> = emptyList(),
        private val memberships: Set<String> = emptySet(),
    ) : CircleRepository {
        var circleReads = 0
        var membershipReads = 0
        var updateResult: Result<Unit> = Result.success(Unit)
        var updateHandler: suspend () -> Result<Unit> = { updateResult }
        private var currentSession: MemberSession? = null
        private var currentBackendURL: String? = null
        var circlesHandler: suspend (Int) -> Result<List<TrustrootsCircle>> = { Result.success(circles) }
        var membershipsHandler: suspend (Int) -> Result<Set<String>> = { Result.success(memberships) }
        val catalogue: List<TrustrootsCircle> get() = circles
        val membershipChanges = mutableListOf<Pair<String, Boolean>>()

        override fun updateApi(api: MobileApiClient): Boolean {
            val changed = currentBackendURL?.let { it != api.backendURL } ?: false
            currentBackendURL = api.backendURL
            return changed
        }

        override fun updateSession(session: MemberSession): Boolean {
            val changed = currentSession?.let {
                it.cookieHeader != session.cookieHeader || it.member.username != session.member.username
            } ?: false
            currentSession = session
            return changed
        }

        override suspend fun circles(): Result<List<TrustrootsCircle>> = circlesHandler(++circleReads)

        override suspend fun circleBySlug(slug: String): Result<TrustrootsCircle> =
            Result.success(circles.first { it.slug == slug })

        override suspend fun circleMembers(slug: String): Result<CircleMemberGroups> =
            Result.success(CircleMemberGroups(emptyList(), emptyList(), emptyList()))

        override suspend fun memberships(): Result<Set<String>> = membershipsHandler(++membershipReads)

        override suspend fun setMembership(circleID: String, isMember: Boolean, joinReason: String?): Result<Unit> {
            membershipChanges += circleID to isMember
            return updateHandler()
        }
    }

    private companion object {
        fun api(baseURL: String = "https://api.example.test") = MobileApiClient(baseURL)

        fun session(cookie: String) = MemberSession(cookie, MobileMember("quiet-fox", "Quiet Fox"))

        fun circle(id: String, label: String, count: Int, description: String? = null) = TrustrootsCircle(
            id = id,
            slug = id,
            label = label,
            description = description,
            count = count,
            image = false,
            color = null,
        )
    }
}
