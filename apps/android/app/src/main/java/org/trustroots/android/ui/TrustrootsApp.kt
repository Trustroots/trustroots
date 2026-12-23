@file:OptIn(androidx.compose.material3.ExperimentalMaterial3Api::class)

package org.trustroots.android.ui

import org.trustroots.android.ui.common.requireActivity

import android.content.Context
import androidx.activity.ComponentActivity
import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.lifecycle.viewmodel.navigation3.rememberViewModelStoreNavEntryDecorator
import androidx.navigation3.runtime.NavEntryDecorator
import androidx.navigation3.runtime.NavKey
import androidx.navigation3.runtime.entryProvider
import androidx.navigation3.runtime.rememberNavBackStack
import androidx.navigation3.runtime.rememberSaveableStateHolderNavEntryDecorator
import androidx.navigation3.ui.NavDisplay
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlinx.serialization.Serializable
import org.trustroots.android.BuildConfig
import org.trustroots.android.R
import org.trustroots.android.analytics.AndroidUsageAnalytics
import org.trustroots.android.analytics.UsageAnalytics
import org.trustroots.android.analytics.UsageScreen
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.MobileMember
import org.trustroots.android.api.SecureMobileSessionStore
import org.trustroots.android.api.SecureResponseCache
import org.trustroots.android.browser.BrowserRoute
import org.trustroots.android.browser.DefaultBrowserContent
import org.trustroots.android.browser.BrowserNostrSession
import org.trustroots.android.browser.LocalBrowserNostrSession
import org.trustroots.android.nostr.AndroidNostrKeys
import org.trustroots.android.nostr.nostrAccountScope
import org.trustroots.android.api.secureApiBaseURL
import org.trustroots.android.notifications.MessageAlerts
import org.trustroots.android.notifications.NostranslationAlerts
import org.trustroots.android.ui.account.NostranslationDialog
import org.trustroots.android.ui.circles.CirclesNavigationDisplay
import org.trustroots.android.ui.common.LeaveGuard
import org.trustroots.android.ui.common.LocalArtworkBearerToken
import org.trustroots.android.api.renewedAccessTokenFor
import org.trustroots.android.ui.common.LocalLeaveGuard
import org.trustroots.android.ui.common.MemberNavigationBar
import org.trustroots.android.ui.session.AndroidAppSessionOperations
import org.trustroots.android.ui.session.AppSessionEvent
import org.trustroots.android.ui.session.AppSessionSource
import org.trustroots.android.ui.session.AppSessionViewModel
import org.trustroots.android.ui.common.rememberEntryViewModel
import org.trustroots.android.ui.common.UsageScreenTracking
import org.trustroots.android.ui.inbox.MessageInboxScreen
import org.trustroots.android.ui.hostmap.HostMapResultsCacheStore
import org.trustroots.android.ui.menu.MenuNavigationDisplay
import org.trustroots.android.ui.search.SearchHubScreen
import org.trustroots.android.ui.signin.SignInDestinationStoreHolder
import org.trustroots.android.ui.signin.BrowserSignInLinks
import org.trustroots.android.ui.signin.SignInNavigation
import org.trustroots.android.ui.signin.SignUpOnboarding
import org.trustroots.android.ui.signin.openBrowserSignIn
import org.trustroots.android.ui.startup.StartupTransition

internal const val SHARED_HOME_EXTRA = "org.trustroots.android.debug.SHARED_HOME"

@Composable
internal fun TrustrootsApp(
    apiBaseUrl: String = BuildConfig.API_BASE_URL,
    reconcileAlerts: (Context, MemberSession) -> Unit = MessageAlerts::reconcile,
    browserContent: @Composable (BrowserRoute, () -> Unit, PaddingValues) -> Unit = DefaultBrowserContent,
) {
    val context = LocalContext.current
    val analytics = remember { AndroidUsageAnalytics.get(context) }
    val activity = remember(context) {
        context.requireActivity(ComponentActivity::class.java, "TrustrootsApp must run in a ComponentActivity.")
    }
    val signInLinks = remember(activity) {
        ViewModelProvider(activity).get(BrowserSignInLinks::class.java)
    }
    val signInStoreHolder = remember(activity) {
        ViewModelProvider(activity).get(SignInDestinationStoreHolder::class.java)
    }
    val signInGraphGeneration by signInStoreHolder.graphGeneration.collectAsState()
    DisposableEffect(signInStoreHolder, apiBaseUrl) {
        signInStoreHolder.activateBackend(apiBaseUrl)
        onDispose { }
    }
    val shellGraphStore = remember(activity) {
        ViewModelProvider(activity).get(MemberShellViewModelStoreOwner::class.java)
    }
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, analytics) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_START) analytics.appOpened()
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }
    val sessionStore = remember { SecureMobileSessionStore(context.applicationContext) }
    val responseCache = remember { SecureResponseCache(context.applicationContext) }
    val sessionViewModel = rememberEntryViewModel(
        activity,
        AppSessionViewModel::class.java,
        AppSessionViewModel.Factory(
            AndroidAppSessionOperations(sessionStore, responseCache, signInStoreHolder, shellGraphStore, apiBaseUrl),
            initialBackendURL = apiBaseUrl,
        ),
    )
    DisposableEffect(sessionViewModel, apiBaseUrl) {
        sessionViewModel.onEvent(AppSessionEvent.BackendChanged(apiBaseUrl))
        onDispose { }
    }
    val sessionState by sessionViewModel.state.collectAsState()
    var onboardingUsername by rememberSaveable(apiBaseUrl) { mutableStateOf<String?>(null) }
    val sharedHome = isSharedHomeRequested(activity)
    val defaultDestination = if (sharedHome) Destination.Home else Destination.Circles
    var initialMemberDestination by rememberSaveable(apiBaseUrl, sharedHome) { mutableStateOf(defaultDestination) }
    val session = sessionState.session
    val starting = sessionState.isStarting
    val shellGraphOwner = remember(shellGraphStore, starting, session?.let { it.member.username }) {
        if (!starting) {
            if (session == null) {
                shellGraphStore.clearAccount()
            } else {
                shellGraphStore.activateAccount(session.member.username)
            }
        }
        shellGraphStore
    }
    StartupTransition(starting) {
        if (showSharedMemberPilot(activity, apiBaseUrl, sessionStore, responseCache, sessionViewModel, sessionState)) {
            return@StartupTransition
        }
        if (session == null) {
            key(signInGraphGeneration, apiBaseUrl.trim().trimEnd('/')) {
                SignInNavigation(
                    analytics = analytics,
                    storeHolder = signInStoreHolder,
                    apiBaseUrl = apiBaseUrl,
                    initialMessage = sessionState.signedOutMessage,
                    sessionStore = sessionStore,
                    browserSignInLinks = signInLinks,
                    onOpenBrowserSignIn = { openBrowserSignIn(activity, it) },
                    browserContent = browserContent,
                    onSignedUp = {
                        initialMemberDestination = defaultDestination
                        onboardingUsername = it.member.username
                        sessionViewModel.onEvent(AppSessionEvent.SignedIn(it, apiBaseUrl))
                    },
                    onSignedIn = {
                        initialMemberDestination = if (sharedHome) Destination.Home else Destination.Messages
                        onboardingUsername = null
                        sessionViewModel.onEvent(AppSessionEvent.SignedIn(it, apiBaseUrl))
                    },
                )
            }
        } else {
            val translationAPI = remember(apiBaseUrl, sessionStore) { MobileApiClient(apiBaseUrl, sessionStore = sessionStore) }
            val translationAccount = nostrAccountScope(translationAPI.backendURL, session.member.username).storageAccount
            val translationAlert by NostranslationAlerts.openRequested.collectAsState()
            LaunchedEffect(translationAccount, session.sessionId) {
                NostranslationAlerts.reconcile(context, translationAPI, session)
            }
            val nostrSession = remember(session.member.username, session.sessionId, apiBaseUrl, sessionViewModel) {
                val scope = nostrAccountScope(secureApiBaseURL(apiBaseUrl), session.member.username)
                BrowserNostrSession(AndroidNostrKeys(context.applicationContext, scope)) {
                    sessionViewModel.canSignFor(session, apiBaseUrl)
                }
            }
            CompositionLocalProvider(
                LocalViewModelStoreOwner provides shellGraphOwner,
                LocalBrowserNostrSession provides nostrSession,
            ) {
              key(session.member.username) {
                if (translationAlert == translationAccount) {
                    NostranslationDialog(translationAPI, session, nostrSession, openedFromAlert = true) {
                        NostranslationAlerts.openRequested.value = null
                    }
                }
                val activeSession = session
                val activeSessionSource = AppSessionSource.from(activeSession, apiBaseUrl)
                val rootBackStack = rememberNavBackStack(MemberShellVisit(activeSession.member.username))
                val rootDecorators: List<NavEntryDecorator<NavKey>> = listOf(
                    rememberSaveableStateHolderNavEntryDecorator(),
                    rememberViewModelStoreNavEntryDecorator(),
                )
                NavDisplay(
                    backStack = rootBackStack,
                    entryDecorators = rootDecorators,
                    entryProvider = entryProvider {
                        entry<MemberShellVisit> {
                            if (onboardingUsername == activeSession.member.username) {
                                val api = remember(apiBaseUrl, activeSession.member.username) {
                                    MobileApiClient(apiBaseUrl, responseCache, activeSession.member.username, sessionStore)
                                }
                                SignUpOnboarding(
                                    api = api,
                                    session = activeSession,
                                    onComplete = { profile ->
                                        if (profile != null) {
                                            val member = MobileMember(profile.username, profile.displayName)
                                            sessionViewModel.onEvent(AppSessionEvent.MemberUpdated(activeSessionSource, member))
                                        }
                                        onboardingUsername = null
                                    },
                                    onSessionInvalidated = {
                                        onboardingUsername = null
                                        sessionViewModel.onEvent(AppSessionEvent.SessionInvalidated(activeSessionSource))
                                    },
                                )
                            } else {
                                MemberShell(
                                    initialDestination = initialMemberDestination,
                                    sharedHome = sharedHome,
                                    analytics = analytics,
                                    session = activeSession,
                                    sessionStore = sessionStore,
                                    responseCache = responseCache,
                                    apiBaseUrl = apiBaseUrl,
                                    reconcileAlerts = reconcileAlerts,
                                    browserContent = browserContent,
                                    onMemberUpdated = { member ->
                                        sessionViewModel.onEvent(AppSessionEvent.MemberUpdated(activeSessionSource, member))
                                    },
                                    onSignedOut = {
                                        sessionViewModel.onEvent(AppSessionEvent.SignedOut(activeSessionSource))
                                    },
                                    onSessionInvalidated = {
                                        sessionViewModel.onEvent(AppSessionEvent.SessionInvalidated(activeSessionSource))
                                    },
                                )
                            }
                        }
                    },
                )
              }
            }
        }
    }
}


@Serializable
internal enum class Destination(@StringRes val label: Int) {
    Home(R.string.screen_destination_home),
    Circles(R.string.screen_destination_circles),
    Search(R.string.screen_destination_search),
    Messages(R.string.screen_destination_messages),
    Menu(R.string.screen_destination_profile),
}

/** A unique safe visit to a top-level destination; credentials stay in TrustrootsApp. */
@Serializable
internal data class MemberTabVisit(
    val destination: Destination,
    val visitID: Long,
    val requestedMessageMemberID: String? = null,
) : NavKey

/** Actual decorated owner for authenticated shell state; the username is a safe resource key. */
@Serializable
internal data class MemberShellVisit(val username: String) : NavKey

internal fun currentMemberTab(backStack: List<NavKey>): MemberTabVisit =
    backStack.lastOrNull() as? MemberTabVisit ?: MemberTabVisit(Destination.Circles, 0L)

@Composable
private fun MemberShell(
    initialDestination: Destination,
    sharedHome: Boolean,
    analytics: UsageAnalytics,
    session: MemberSession,
    sessionStore: SecureMobileSessionStore,
    responseCache: SecureResponseCache,
    apiBaseUrl: String,
    reconcileAlerts: (Context, MemberSession) -> Unit,
    onMemberUpdated: (MobileMember) -> Unit,
    onSignedOut: () -> Unit,
    onSessionInvalidated: () -> Unit,
    browserContent: @Composable (BrowserRoute, () -> Unit, PaddingValues) -> Unit,
) {
    val context = LocalContext.current
    val resetPasswordTitle = stringResource(R.string.screen_reset_password)
    // Seed only a new shell; saved visits and explicit alert destinations keep precedence.
    val tabBackStack = rememberNavBackStack(MemberTabVisit(initialDestination, 0))
    val activeTab = currentMemberTab(tabBackStack)
    val destination = activeTab.destination
    var nextVisitID by rememberSaveable { mutableLongStateOf(1L) }
    var menuUsageByVisit by remember { mutableStateOf<Map<Long, UsageScreen?>>(emptyMap()) }
    var searchUsageByVisit by remember { mutableStateOf<Map<Long, UsageScreen?>>(emptyMap()) }
    // A Menu visit has no nested route to reset before it is composed.
    var resetActiveMenuVisit by remember { mutableStateOf<() -> Unit>({}) }
    val leaveGuard = remember { mutableStateOf<LeaveGuard?>(null) }
    val activeVisitID = activeTab.visitID
    val activeMenuScreen = if (menuUsageByVisit.containsKey(activeVisitID)) {
        menuUsageByVisit[activeVisitID]
    } else {
        UsageScreen.Menu
    }
    val analyticsScreen = when {
        destination == Destination.Menu -> activeMenuScreen
        destination == Destination.Home -> UsageScreen.Home
        destination == Destination.Circles -> UsageScreen.Circles
        destination == Destination.Search -> searchUsageByVisit[activeVisitID] ?: UsageScreen.Search
        else -> UsageScreen.Messages
    }
    UsageScreenTracking(analytics, analyticsScreen)
    var searchInitialTab by rememberSaveable { androidx.compose.runtime.mutableIntStateOf(0) }
    var searchResetGeneration by rememberSaveable { androidx.compose.runtime.mutableIntStateOf(0) }
    var searchResetVisitID by rememberSaveable { androidx.compose.runtime.mutableLongStateOf(-1L) }
    val api = remember(session.member.username, apiBaseUrl.trim().trimEnd('/')) {
        MobileApiClient(apiBaseUrl, responseCache, session.member.username, sessionStore)
    }
    val offlineSavedAt by api.offlineSavedAt.collectAsState()
    val alertDestination by MessageAlerts.destination.collectAsState()
    val blockRevision by api.blockRevision.collectAsState()
    val inboxCache = remember(api.backendURL, session.member.username, session.cookieHeader, blockRevision) {
        org.trustroots.android.ui.inbox.InboxCache()
    }
    val hostMapResultsCacheStore = remember { HostMapResultsCacheStore() }
    val hostMapResultsCache = hostMapResultsCacheStore.forSession(api.backendURL, session)
    val shellViewModel = rememberMemberShellViewModel(api, session)
    val circlesCache = remember(shellViewModel, api.backendURL, session.member.username, session.credentialKey) {
        shellViewModel.circlesCacheFor(api, session)
    }
    val shellState by shellViewModel.state.collectAsState()
    LaunchedEffect(activeVisitID) {
        shellViewModel.onEvent(MemberShellEvent.ActiveVisitChanged(activeVisitID))
    }
    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner, shellViewModel) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_START -> shellViewModel.onEvent(MemberShellEvent.LifecycleChanged(true))
                Lifecycle.Event.ON_STOP -> shellViewModel.onEvent(MemberShellEvent.LifecycleChanged(false))
                else -> Unit
            }
        }
        shellViewModel.onEvent(
            MemberShellEvent.LifecycleChanged(
                lifecycleOwner.lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED),
            ),
        )
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            shellViewModel.onEvent(MemberShellEvent.LifecycleChanged(false))
        }
    }
    LaunchedEffect(shellState.pendingSessionInvalidation?.id) {
        val pending = shellState.pendingSessionInvalidation ?: return@LaunchedEffect
        onSessionInvalidated()
        shellViewModel.onEvent(MemberShellEvent.InvalidationDelivered(pending.id))
    }
    // Visits are appended or replaced with increasing IDs, and Back retains the root.
    fun firstAvailableVisitID(): Long =
        (tabBackStack.last() as MemberTabVisit).visitID + 1L

    fun navigateTo(next: Destination, resetMenuBeforeLeaving: Boolean = false) {
        val current = tabBackStack.last() as MemberTabVisit
        if (next != current.destination) {
            if (resetMenuBeforeLeaving) {
                resetActiveMenuVisit()
            }
            nextVisitID = maxOf(nextVisitID, firstAvailableVisitID())
            tabBackStack.add(MemberTabVisit(next, nextVisitID))
            nextVisitID++
        }
    }
    fun reselect(destination: Destination) {
        val current = tabBackStack.last() as MemberTabVisit
        if (current.destination == destination) {
            val replacementID = maxOf(nextVisitID, firstAvailableVisitID())
            tabBackStack[tabBackStack.lastIndex] = MemberTabVisit(destination, replacementID)
            nextVisitID = replacementID + 1
        }
    }
    LaunchedEffect(session.member.username, alertDestination) {
        val requested = alertDestination ?: return@LaunchedEffect
        if (requested.account != session.member.username) {
            MessageAlerts.clearDestination()
            return@LaunchedEffect
        }
        val guardedMenuDeparture = destination == Destination.Menu && leaveGuard.value != null
        val openConversation = {
            if (guardedMenuDeparture) {
                resetActiveMenuVisit()
            }
            nextVisitID = maxOf(nextVisitID, firstAvailableVisitID())
            tabBackStack.add(MemberTabVisit(Destination.Messages, nextVisitID, requested.senderId))
            nextVisitID++
            Unit
        }
        leaveGuard.value?.invoke(openConversation) ?: openConversation()
        MessageAlerts.clearDestination()
    }
    LaunchedEffect(session.member.username) {
        reconcileAlerts(context, session)
    }
    val handleNavigationBack: () -> Unit = {
        // Form routes own their Back guard; the shell only owns tab history.
        if (tabBackStack.size > 1) tabBackStack.removeLastOrNull()
    }
    val renewedSession by sessionStore.renewedSession.collectAsState()
    CompositionLocalProvider(
        LocalLeaveGuard provides leaveGuard,
        LocalArtworkBearerToken provides renewedSession.renewedAccessTokenFor(session),
    ) {
        Scaffold(
            contentWindowInsets = WindowInsets.safeDrawing,
            bottomBar = {
                MemberNavigationBar(
                    destination = destination,
                    unreadMessageCount = shellState.unreadMessageCount,
                    avatarURL = shellState.avatarID?.let { api.avatarURL(it, 64, session) },
                    sessionCookie = session.cookieHeader,
                    accessToken = session.accessToken,
                    memberLabel = session.member.displayName,
                    sharedHome = sharedHome,
                    onNavigate = { item ->
                        val guardedMenuDeparture = destination == Destination.Menu && leaveGuard.value != null
                        val action: () -> Unit = {
                            if ((item == Destination.Circles || item == Destination.Home) && item == destination) {
                                reselect(item)
                            } else if (item == Destination.Messages && item == destination) {
                                reselect(Destination.Messages)
                            } else if (item == Destination.Search && item == destination) {
                                searchInitialTab = 0
                                searchResetVisitID = activeVisitID
                                searchResetGeneration++
                            } else if (item == Destination.Menu && item == destination) {
                                resetActiveMenuVisit()
                            } else if (item == Destination.Search) {
                                searchInitialTab = 0
                                navigateTo(item, resetMenuBeforeLeaving = guardedMenuDeparture)
                            } else {
                                navigateTo(item, resetMenuBeforeLeaving = guardedMenuDeparture)
                            }
                        }
                        leaveGuard.value?.invoke(action) ?: action()
                    },
                )
            },
        ) { contentPadding ->
            Column(Modifier.fillMaxSize()) {
                offlineSavedAt?.let { savedAt ->
                    Text(
                        stringResource(
                            R.string.screen_offline_saved_data,
                            SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.ROOT).format(Date(savedAt)),
                        ),
                        color = MaterialTheme.colorScheme.onPrimary,
                        modifier = Modifier
                            .fillMaxWidth()
                            .background(MaterialTheme.colorScheme.primary)
                            .padding(top = contentPadding.calculateTopPadding())
                            .padding(8.dp),
                    )
                }
                Box(Modifier.fillMaxWidth().weight(1f)) {
                    val entryDecorators: List<NavEntryDecorator<NavKey>> = listOf(
                        rememberSaveableStateHolderNavEntryDecorator(),
                        rememberViewModelStoreNavEntryDecorator(),
                    )
                    NavDisplay(
                        backStack = tabBackStack,
                        onBack = handleNavigationBack,
                        entryDecorators = entryDecorators,
                        entryProvider = entryProvider {
                            entry<MemberTabVisit> { visit ->
                                when (visit.destination) {
                                    Destination.Menu -> MenuNavigationDisplay(
                                        initialVisitID = visit.visitID,
                                        session = session,
                                        api = api,
                                        onSessionInvalidated = onSessionInvalidated,
                                        onMemberUpdated = onMemberUpdated,
                                        onSignedOut = onSignedOut,
                                        onCurrentUsageScreen = { visitID, screen ->
                                            menuUsageByVisit = menuUsageByVisit + (visitID to screen)
                                        },
                                        isActiveTabVisit = visit.visitID == activeVisitID,
                                        onResetAvailable = { reset -> resetActiveMenuVisit = reset },
                                        browserContent = browserContent,
                                        contentPadding = contentPadding,
                                        openFindPeople = {
                                            searchInitialTab = 1
                                            navigateTo(Destination.Search)
                                        },
                                        openCircles = {
                                            navigateTo(Destination.Circles)
                                        },
                                    )
                                    Destination.Home -> NativeSharedHome(
                                        api = api,
                                        session = session,
                                        contentPadding = contentPadding,
                                        onSessionInvalidated = onSessionInvalidated,
                                        browserContent = browserContent,
                                    )
                                    Destination.Circles -> {
                                        CirclesNavigationDisplay(
                                            initialVisitID = visit.visitID,
                                            api = api,
                                            session = session,
                                            onSessionInvalidated = onSessionInvalidated,
                                            contentPadding = contentPadding,
                                            cache = circlesCache,
                                        )
                                    }
                                    Destination.Search -> {
                                        SearchHubScreen(
                                            api,
                                            session,
                                            onSessionInvalidated,
                                            initialTab = searchInitialTab,
                                            contentPadding = contentPadding,
                                            resetGeneration = searchResetGeneration,
                                            resetVisitID = searchResetVisitID,
                                            ownerVisitID = visit.visitID,
                                            isActiveTabVisit = visit.visitID == activeVisitID,
                                            mapResultsCache = hostMapResultsCache,
                                            onCurrentUsageScreen = { visitID, screen ->
                                                if (searchUsageByVisit[visitID] != screen) {
                                                    searchUsageByVisit = searchUsageByVisit + (visitID to screen)
                                                }
                                            },
                                            onBackAtRoot = handleNavigationBack,
                                            browserContent = browserContent,
                                        )
                                    }
                                    Destination.Messages -> MessageInboxScreen(
                                        api = api,
                                        session = session,
                                        onSessionInvalidated = onSessionInvalidated,
                                        initialMemberID = visit.requestedMessageMemberID,
                                        inboxCache = inboxCache,
                                        initialVisitID = visit.visitID,
                                        contentPadding = contentPadding,
                                    )
                                }
                            }
                        },
                    )
                }
            }
        }
    }
}
