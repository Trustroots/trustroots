package org.trustroots.shared.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.Composable
import androidx.compose.runtime.MutableState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsPropertyKey
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PlatformImeOptions
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.UIKitInteropProperties
import androidx.compose.ui.viewinterop.UIKitView
import androidx.compose.ui.viewinterop.UIKitViewController
import androidx.compose.ui.window.ComposeUIViewController
import kotlinx.cinterop.ExperimentalForeignApi
import platform.UIKit.UITextContentTypePassword
import platform.UIKit.UITextContentTypeUsername
import platform.UIKit.UIView
import platform.UIKit.UIViewController

fun OfferSearchFiltersViewController(
    state: OfferSearchFiltersState,
    onToggle: (OfferSearchToggle) -> Unit,
    onActivity: (OfferSearchActivity) -> Unit,
    onLanguages: () -> Unit,
    onCircle: (String) -> Unit,
) = ComposeUIViewController {
    OfferSearchFilters(state, onToggle, onActivity, onLanguages, onCircle)
}

@OptIn(ExperimentalComposeUiApi::class, ExperimentalForeignApi::class)
fun NearbyOfferResultsViewController(
    state: NearbyOfferResultsState,
    retry: () -> Unit,
    loadOffer: (String) -> Unit,
    openOffer: (String) -> Unit,
    createAvatar: (PilotNearbyOfferRow) -> UIViewController,
) = ComposeUIViewController {
    NearbyOfferResults(state, retry, loadOffer, openOffer) { row ->
        HostedMemberAvatar(size = 44.dp) { createAvatar(row) }
    }
}

fun MemberProfileTextViewController(
    title: String?,
    text: String,
    accessibilityTag: String,
    onHeight: (Double) -> Unit,
) = MeasuredProfileSection(accessibilityTag, onHeight) { modifier ->
    MemberProfileText(title, text, modifier)
}

fun MemberProfileDetailsViewController(
    lastLogin: String,
    replyRate: String,
    replyTime: String?,
    living: String?,
    origin: String?,
    onLocation: (String) -> Unit,
    onHeight: (Double) -> Unit,
) = MeasuredProfileSection("profile-activity-and-locations", onHeight) { modifier ->
    MemberProfileDetails(lastLogin, replyRate, replyTime, living, origin, onLocation, modifier)
}

@OptIn(ExperimentalComposeUiApi::class, ExperimentalForeignApi::class)
fun MemberProfileContactsViewController(
    contacts: List<MemberContact>,
    expanded: Boolean,
    onOpen: (String) -> Unit,
    onToggle: () -> Unit,
    onHeight: (Double) -> Unit,
    createAvatar: (MemberContact) -> UIViewController,
) = MeasuredProfileSection("profile-contacts", onHeight) { modifier ->
    MemberProfileContacts(contacts, expanded, onOpen, onToggle, modifier) { contact ->
        HostedMemberAvatar { createAvatar(contact) }
    }
}

@OptIn(ExperimentalComposeUiApi::class, ExperimentalForeignApi::class)
fun MemberProfileExperiencesViewController(
    experiences: List<MemberProfileExperience>,
    expanded: Boolean,
    onOpen: (String) -> Unit,
    onToggle: () -> Unit,
    onHeight: (Double) -> Unit,
    createAvatar: (MemberProfileExperiencePerson) -> UIViewController,
) = MeasuredProfileSection("profile-experiences", onHeight) { modifier ->
    MemberProfileExperiences(experiences, expanded, onOpen, onToggle, modifier) { person ->
        HostedMemberAvatar { createAvatar(person) }
    }
}

fun MemberProfileActionsViewController(
    canEdit: Boolean,
    messageLabel: String?,
    onEdit: () -> Unit,
    onHosting: () -> Unit,
    onMessage: () -> Unit,
    onHeight: (Double) -> Unit,
) = MeasuredProfileSection("profile-actions", onHeight) { modifier ->
    MemberProfileActions(canEdit, messageLabel, onEdit, onHosting, onMessage, modifier)
}

fun MemberProfileSafetyViewController(
    blockedMessage: String?,
    isUpdating: Boolean,
    error: String?,
    onReport: () -> Unit,
    onToggleBlock: () -> Unit,
    onHeight: (Double) -> Unit,
) = MeasuredProfileSection("profile-safety", onHeight) { modifier ->
    MemberProfileSafety(blockedMessage, isUpdating, error, onReport, onToggleBlock, modifier)
}

fun MemberReportTargetViewController(
    member: String,
    onHeight: (Double) -> Unit,
) = MeasuredProfileSection("report-member-target", onHeight, opaque = false) { modifier ->
    MemberProfileText("Reported member", member, modifier)
}

fun MemberReportActionsViewController(
    canSubmit: Boolean,
    isSending: Boolean,
    error: String?,
    onSend: () -> Unit,
    onHeight: (Double) -> Unit,
) = MeasuredProfileSection("report-member-actions", onHeight, opaque = false) { modifier ->
    MemberReportActions(canSubmit, isSending, error, onSend, modifier)
}

fun MemberReportConfirmationViewController(
    onHeight: (Double) -> Unit,
) = MeasuredProfileSection("report-member-confirmation", onHeight, opaque = false) { modifier ->
    MemberReportConfirmation(modifier)
}

fun MemberProfileCirclesViewController(
    circles: List<MemberProfileCircle>,
    onOpen: (String) -> Unit,
    onHeight: (Double) -> Unit,
) = MeasuredProfileSection("profile-circles", onHeight) { modifier ->
    MemberProfileCircles(circles, onOpen, modifier)
}

fun MemberProfileHostingViewController(
    status: String?,
    meeting: String?,
    description: String?,
    volunteering: Boolean,
    capacity: String?,
    onHeight: (Double) -> Unit,
) = MeasuredProfileSection("profile-hosting-summary", onHeight) { modifier ->
    MemberProfileHosting(status, meeting, description, volunteering, capacity, modifier)
}

@OptIn(ExperimentalComposeUiApi::class, ExperimentalForeignApi::class)
fun MemberProfileHeaderViewController(
    name: String,
    handle: String?,
    tagline: String?,
    onHeight: (Double) -> Unit,
    createAvatar: () -> UIViewController,
) = MeasuredProfileSection("profile-header-content", onHeight, opaque = false) { modifier ->
    MemberProfileHeader(name, handle, tagline, modifier) {
        HostedMemberAvatar(size = 84.dp, createView = createAvatar)
    }
}

private val ProfileSectionOrigin = SemanticsPropertyKey<Offset>("ProfileSectionOrigin")

class ProfileSectionHost internal constructor(
    val viewController: UIViewController,
    private val origin: MutableState<Offset>,
) {
    fun updateOrigin(x: Double, y: Double) {
        origin.value = Offset(x.toFloat(), y.toFloat())
    }
}

@OptIn(ExperimentalComposeUiApi::class)
private fun MeasuredProfileSection(
    accessibilityTag: String,
    onHeight: (Double) -> Unit,
    opaque: Boolean = true,
    content: @Composable (Modifier) -> Unit,
): ProfileSectionHost {
    val origin = mutableStateOf(Offset.Zero)
    val controller = ComposeUIViewController(configure = { this.opaque = opaque }) {
        val currentOrigin = origin.value
        val density = LocalDensity.current
        // The enclosing SwiftUI scroll view needs each section's natural height at its current width.
        Box(Modifier.fillMaxWidth().wrapContentHeight(align = Alignment.Top, unbounded = true)) {
            content(
                Modifier.fillMaxWidth()
                    .testTag(accessibilityTag)
                    // SwiftUI scrolling can move the host without changing Compose's own layout.
                    // Synchronize the window-relative accessibility frames on that movement.
                    .semantics { this[ProfileSectionOrigin] = currentOrigin }
                    .onSizeChanged { onHeight(with(density) { it.height.toDp().value.toDouble() }) },
            )
        }
    }
    return ProfileSectionHost(controller, origin)
}

fun MemberMenuViewController(
    buildInfo: String,
    onSelect: (MemberMenuAction) -> Unit,
) = ComposeUIViewController {
    Box(
        Modifier.fillMaxSize()
            .background(pilotPalette.background)
            .padding(horizontal = 16.dp, vertical = 8.dp),
    ) {
        MemberMenu(buildInfo, onSelect)
    }
}

@OptIn(ExperimentalComposeUiApi::class, ExperimentalForeignApi::class)
fun MemberSignInViewController(
    gateway: PilotGateway,
    initialError: String?,
    onJoin: () -> Unit,
) = ComposeUIViewController {
    var busy by remember { mutableStateOf(false) }
    Box(Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        MemberSignIn(
            gateway = gateway,
            initialError = initialError,
            busy = busy,
            beginAction = {
                val available = !busy
                if (available) busy = true
                available
            },
            endAction = { busy = false },
            usernameKeyboard = KeyboardOptions(
                keyboardType = KeyboardType.Email,
                autoCorrectEnabled = false,
                platformImeOptions = PlatformImeOptions {
                    usingNativeTextInput(true)
                    textContentType(UITextContentTypeUsername)
                },
            ),
            passwordKeyboard = KeyboardOptions(
                keyboardType = KeyboardType.Password,
                platformImeOptions = PlatformImeOptions {
                    usingNativeTextInput(true)
                    textContentType(UITextContentTypePassword)
                    isSecureTextEntry(true)
                },
            ),
            onJoin = onJoin,
        )
    }
}

@OptIn(ExperimentalComposeUiApi::class, ExperimentalForeignApi::class)
fun MemberContactsViewController(
    state: MemberContactsState,
    onOpen: (String) -> Unit,
    onRetry: () -> Unit,
    createAvatar: (MemberContact) -> UIViewController,
) = ComposeUIViewController {
    MemberContacts(state, onOpen, onRetry) { contact ->
        key(contact.memberId, contact.name) {
            HostedMemberAvatar { createAvatar(contact) }
        }
    }
}

@OptIn(ExperimentalComposeUiApi::class, ExperimentalForeignApi::class)
fun MemberCirclesViewController(
    state: MemberCirclesState,
    onOpen: (String) -> Unit,
    onMembership: (String) -> Unit,
    onRetry: () -> Unit,
    onWiki: () -> Unit,
    createArtwork: (String) -> UIViewController,
) = ComposeUIViewController {
    MemberCircles(state, onOpen, onMembership, onRetry, onWiki) { circle ->
        UIKitViewController(
            factory = { createArtwork(circle.id) },
            modifier = Modifier.size(54.dp),
            properties = UIKitInteropProperties(interactionMode = null),
        )
    }
}

@OptIn(ExperimentalComposeUiApi::class, ExperimentalForeignApi::class)
fun MemberCircleDetailViewController(
    state: MemberCircleDetailState,
    onBack: () -> Unit,
    onProfile: (String) -> Unit,
    onRetry: () -> Unit,
    onWiki: () -> Unit,
    createArtwork: () -> UIViewController,
    createAvatar: (CircleDetailMember) -> UIViewController,
) = ComposeUIViewController {
    MemberCircleDetail(
        state, onBack, onProfile, onRetry, onWiki,
        artwork = { modifier ->
            UIKitViewController(
                factory = createArtwork,
                modifier = modifier,
                properties = UIKitInteropProperties(interactionMode = null),
            )
        },
        avatar = { member ->
            key(member.memberId, member.name) {
                HostedMemberAvatar { createAvatar(member) }
            }
        },
    )
}

@OptIn(ExperimentalComposeUiApi::class, ExperimentalForeignApi::class)
fun MemberInboxViewController(
    state: MemberInboxState,
    onFilter: (String) -> Unit,
    onOpen: (String) -> Unit,
    onRetry: () -> Unit,
    onSearch: () -> Unit,
    createAvatar: (MemberInboxThread) -> UIViewController,
) = ComposeUIViewController {
    MemberInbox(state, onFilter, onOpen, onRetry, onSearch) { thread ->
        key(thread.memberId, thread.name) {
            HostedMemberAvatar(size = 40.dp) { createAvatar(thread) }
        }
    }
}

@OptIn(ExperimentalForeignApi::class)
fun MemberConversationViewController(
    state: MemberConversationState,
    onDraft: (String) -> Unit,
    onSend: () -> Unit,
    onRetry: () -> Unit,
    onShareExperience: () -> Unit,
    onEditHosting: () -> Unit,
    onAcceptHosting: () -> Unit,
    onDeclineHosting: () -> Unit,
    onReport: () -> Unit,
    onLoadEarlier: () -> Unit,
) = ComposeUIViewController {
    MemberConversation(
        state, onDraft, onSend, onRetry, onShareExperience, onEditHosting,
        onAcceptHosting, onDeclineHosting, onReport, onLoadEarlier,
    )
}

@OptIn(ExperimentalForeignApi::class)
fun MainViewController(
    gateway: PilotGateway,
    username: String?,
    initialError: String?,
    createConnectionsMap: (List<PilotMapPin>) -> UIView,
) = ComposeUIViewController {
    SharedComposeRoot(
        gateway,
        username,
        initialError,
        renderConnectionsMap = { ConnectionsMap(it, createConnectionsMap) },
    )
}

@OptIn(ExperimentalForeignApi::class)
fun SharedHomeViewController(
    gateway: PilotGateway,
    createConnectionsMap: (List<PilotMapPin>) -> UIView,
    openProfile: (String) -> Unit,
) = ComposeUIViewController {
    Box(Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 8.dp)) {
        MemberDashboard(
            accountKey = gateway,
            loadNotes = { awaitData(gateway::featuredNotes) },
            loadConnections = { awaitData(gateway::connections) },
            renderConnectionsMap = { ConnectionsMap(it, createConnectionsMap) },
            onConnection = openProfile,
            showTitle = false,
        )
    }
}

@OptIn(ExperimentalComposeUiApi::class, ExperimentalForeignApi::class)
@Composable
private fun HostedMemberAvatar(size: Dp = 46.dp, createView: () -> UIViewController) {
    // Keep UIKit avatar touches inside the Compose row's tap target.
    UIKitViewController(
        factory = createView,
        modifier = Modifier.size(size),
        properties = UIKitInteropProperties(interactionMode = null),
    )
}

@OptIn(ExperimentalForeignApi::class)
@Composable
private fun ConnectionsMap(pins: List<PilotMapPin>, createView: (List<PilotMapPin>) -> UIView) {
    key(pins) {
        UIKitView(
            factory = { createView(pins) },
            modifier = Modifier.fillMaxWidth().height(280.dp),
            // MapKit can finish accessibility updates after its Compose wrapper detaches.
            onRelease = { map -> map.removeFromSuperview() },
        )
    }
}
