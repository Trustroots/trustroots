package org.trustroots.android.notifications

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import androidx.annotation.StringRes
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import org.trustroots.android.ServerUrls
import org.trustroots.android.MainActivity
import org.trustroots.android.R
import org.trustroots.android.api.MemberSession
import org.trustroots.android.api.MobileApiClient
import org.trustroots.android.api.SecureMobileSessionStore
import org.unifiedpush.android.connector.PushService
import org.unifiedpush.android.connector.UnifiedPush
import org.unifiedpush.android.connector.FailedReason
import org.unifiedpush.android.connector.data.PushEndpoint
import org.unifiedpush.android.connector.data.PushMessage

data class MessageDestination(val account: String, val senderId: String)

/** Resource identity and safe formatting values for Account UI status copy. */
data class MessageAlertStatusMetadata(val resourceId: Int, val formatArgs: List<String> = emptyList())

internal suspend fun handleMessageEndpointRegistration(
    account: String,
    endpointUrl: String,
    publicKey: String,
    authKey: String,
    loadSession: suspend () -> MemberSession?,
    registerEndpoint: suspend (MemberSession, String, String, String) -> Boolean,
    saveEndpoint: (String) -> String?,
    unregisterEndpoint: suspend (MemberSession, String) -> Unit,
    setStatus: (String) -> Unit,
    registrationFailedMessage: String,
    registrationSucceededMessage: String,
    setStatusMetadata: (MessageAlertStatusMetadata) -> Unit = {},
    registrationFailedMetadata: MessageAlertStatusMetadata? = null,
    registrationSucceededMetadata: MessageAlertStatusMetadata? = null,
    isCurrent: () -> Boolean = { true },
) {
    val session = loadSession() ?: return
    if (session.member.username != account) return
    val registered = registerEndpoint(session, endpointUrl, publicKey, authKey)
    // An opt-out can happen while the server is registering the endpoint.
    if (!isCurrent()) {
        if (registered) unregisterEndpoint(session, endpointUrl)
        return
    }
    if (!registered) {
        setStatus(registrationFailedMessage)
        registrationFailedMetadata?.let(setStatusMetadata)
        return
    }
    val oldEndpoint = saveEndpoint(endpointUrl)
    setStatus(registrationSucceededMessage)
    registrationSucceededMetadata?.let(setStatusMetadata)
    if (oldEndpoint != null && oldEndpoint != endpointUrl) {
        unregisterEndpoint(session, oldEndpoint)
    }
}

object MessageAlerts {
    const val ACCOUNT_EXTRA = "org.trustroots.android.message.account"
    const val SENDER_EXTRA = "org.trustroots.android.message.sender"
    val destination = MutableStateFlow<MessageDestination?>(null)
    val status = MutableStateFlow<String?>(null)
    val statusMetadata = MutableStateFlow<MessageAlertStatusMetadata?>(null)
    private const val CHANNEL = "messages"
    private const val PREFS = "message-alerts"
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    private fun preferences(context: Context) = context.getSharedPreferences(ServerUrls.load(context).preferenceName(PREFS), Context.MODE_PRIVATE)

    fun isEnabled(context: Context, account: String): Boolean =
        preferences(context).getString("account", null) == account &&
            preferences(context).getBoolean("enabled", false)

    fun endpoint(context: Context): String? = preferences(context).getString("endpoint", null)

    // The local opt-in lets UnifiedPush deliver its callback. Only a successful
    // POST means that this member can actually receive alerts.
    internal fun isRegistered(context: Context, account: String): Boolean =
        isEnabled(context, account) && endpoint(context) != null

    internal suspend fun awaitRegistration(timeoutMillis: Long = 30_000L): MessageAlertStatusMetadata =
        withTimeoutOrNull(timeoutMillis) {
            statusMetadata.filterNotNull().first()
        } ?: MessageAlertStatusMetadata(R.string.message_alerts_timeout)

    internal fun registrationFailed(context: Context, @StringRes reason: Int) {
        // Keep a previously working endpoint when a background refresh fails.
        if (endpoint(context) == null) preferences(context).edit().clear().apply()
        status.value = context.getString(reason)
        statusMetadata.value = MessageAlertStatusMetadata(reason)
    }

    fun captureIntent(intent: Intent?) {
        val account = intent?.getStringExtra(ACCOUNT_EXTRA) ?: return
        val sender = intent.getStringExtra(SENDER_EXTRA) ?: return
        destination.value = MessageDestination(account, sender)
    }

    fun clearDestination() { destination.value = null }

    fun enable(activity: Activity, session: MemberSession, onResult: (String) -> Unit) {
        enableWithStatus(
            activity = activity,
            session = session,
            onResult = { result -> onResult(activity.getString(result.resourceId, *result.formatArgs.toTypedArray())) },
            apiBaseUrl = ServerUrls.load(activity).apiOrigin(),
            hasDistributors = { UnifiedPush.getDistributors(activity).isNotEmpty() },
            chooseDistributor = { onSelected -> UnifiedPush.tryUseCurrentOrDefaultDistributor(activity, onSelected) },
            registerDistributor = { key ->
                UnifiedPush.register(
                    activity,
                    messageForDistributor = activity.getString(R.string.message_alerts_push_name),
                    vapid = key,
                )
            },
        )
    }

    fun enableWithStatus(activity: Activity, session: MemberSession, onResult: (MessageAlertStatusMetadata) -> Unit) {
        enableWithStatus(
            activity = activity,
            session = session,
            onResult = onResult,
            apiBaseUrl = ServerUrls.load(activity).apiOrigin(),
            hasDistributors = { UnifiedPush.getDistributors(activity).isNotEmpty() },
            chooseDistributor = { onSelected -> UnifiedPush.tryUseCurrentOrDefaultDistributor(activity, onSelected) },
            registerDistributor = { key ->
                UnifiedPush.register(
                    activity,
                    messageForDistributor = activity.getString(R.string.message_alerts_push_name),
                    vapid = key,
                )
            },
        )
    }

    internal fun enable(
        activity: Activity,
        session: MemberSession,
        onResult: (String) -> Unit,
        apiBaseUrl: String,
        hasDistributors: () -> Boolean,
        chooseDistributor: ((Boolean) -> Unit) -> Unit,
        registerDistributor: (String) -> Unit,
    ) = enableWithStatus(
        activity = activity,
        session = session,
        onResult = { result -> onResult(activity.getString(result.resourceId, *result.formatArgs.toTypedArray())) },
        apiBaseUrl = apiBaseUrl,
        hasDistributors = hasDistributors,
        chooseDistributor = chooseDistributor,
        registerDistributor = registerDistributor,
    )

    internal fun enableWithStatus(
        activity: Activity,
        session: MemberSession,
        onResult: (MessageAlertStatusMetadata) -> Unit,
        apiBaseUrl: String,
        hasDistributors: () -> Boolean,
        chooseDistributor: ((Boolean) -> Unit) -> Unit,
        registerDistributor: (String) -> Unit,
    ) {
        scope.launch {
            val api = MobileApiClient(apiBaseUrl, sessionStore = SecureMobileSessionStore(activity))
            val key = api.messagePushConfiguration(session).getOrNull()
            activity.runOnUiThread {
                if (key.isNullOrBlank()) {
                    onResult(MessageAlertStatusMetadata(R.string.message_alerts_not_configured))
                    return@runOnUiThread
                }
                if (!hasDistributors()) {
                    onResult(MessageAlertStatusMetadata(R.string.message_alerts_install_distributor))
                    return@runOnUiThread
                }
                chooseDistributor { selected ->
                    if (!selected) {
                        onResult(MessageAlertStatusMetadata(R.string.message_alerts_choose_distributor))
                    } else {
                        val account = session.member.username
                        preferences(activity).edit().apply {
                            if (!isEnabled(activity, account)) clear()
                            putString("account", account)
                            putBoolean("enabled", true)
                        }.apply()
                        // A distributor can fail synchronously. Clear the previous
                        // result before calling it so we never erase a new response.
                        status.value = null
                        statusMetadata.value = null
                        try {
                            registerDistributor(key)
                        } catch (_: IllegalStateException) {
                            registrationFailed(activity, R.string.message_alerts_registration_error)
                        }
                        onResult(
                            statusMetadata.value ?: MessageAlertStatusMetadata(R.string.message_alerts_waiting_registration),
                        )
                    }
                }
            }
        }
    }

    fun reconcile(context: Context, session: MemberSession) {
        reconcile(
            context = context,
            session = session,
            apiBaseUrl = ServerUrls.load(context).apiOrigin(),
            hasSavedDistributor = { UnifiedPush.getSavedDistributor(context) != null },
            registerDistributor = { key ->
                UnifiedPush.register(
                    context,
                    messageForDistributor = context.getString(R.string.message_alerts_push_name),
                    vapid = key,
                )
            },
        )
    }

    internal fun reconcile(
        context: Context,
        session: MemberSession,
        apiBaseUrl: String,
        hasSavedDistributor: () -> Boolean,
        registerDistributor: (String) -> Unit,
    ): Job? {
        if (!isEnabled(context, session.member.username)) {
            status.value = null
            statusMetadata.value = null
            return null
        }
        return scope.launch {
            val api = MobileApiClient(apiBaseUrl, sessionStore = SecureMobileSessionStore(context))
            val key = api.messagePushConfiguration(session).getOrNull() ?: return@launch
            if (hasSavedDistributor()) {
                registerDistributor(key)
            }
        }
    }

    suspend fun disable(context: Context, session: MemberSession) {
        disable(context, session, ServerUrls.load(context).apiOrigin()) { UnifiedPush.unregister(context) }
    }

    internal suspend fun disable(
        context: Context,
        session: MemberSession,
        apiBaseUrl: String,
        unregisterDistributor: () -> Unit,
    ) {
        val oldEndpoint = endpoint(context)
        preferences(context).edit().clear().apply()
        status.value = null
        statusMetadata.value = null
        unregisterDistributor()
        if (oldEndpoint != null) {
            val api = MobileApiClient(apiBaseUrl, sessionStore = SecureMobileSessionStore(context))
            api.unregisterMessagePush(session, oldEndpoint)
        }
    }

    fun onEndpoint(context: Context, newEndpoint: PushEndpoint) {
        val store = SecureMobileSessionStore(context)
        onEndpoint(context, newEndpoint, ServerUrls.load(context).apiOrigin()) { store.load() }
    }

    internal fun onEndpoint(
        context: Context,
        newEndpoint: PushEndpoint,
        apiBaseUrl: String,
        loadSession: suspend () -> MemberSession?,
    ) {
        val account = preferences(context).getString("account", null) ?: return
        if (!isEnabled(context, account)) return
        val keys = newEndpoint.pubKeySet ?: run {
            registrationFailed(context, R.string.message_alerts_missing_encryption_keys)
            return
        }
        scope.launch {
            val api = MobileApiClient(apiBaseUrl, sessionStore = SecureMobileSessionStore(context))
            handleMessageEndpointRegistration(
                account = account,
                endpointUrl = newEndpoint.url,
                publicKey = keys.pubKey,
                authKey = keys.auth,
                loadSession = loadSession,
                registerEndpoint = { session, url, publicKey, authKey ->
                    api.registerMessagePush(session, url, publicKey, authKey).isSuccess
                },
                saveEndpoint = { url ->
                    val oldEndpoint = endpoint(context)
                    preferences(context).edit().putString("endpoint", url).apply()
                    oldEndpoint
                },
                unregisterEndpoint = { session, oldUrl -> api.unregisterMessagePush(session, oldUrl) },
                setStatus = { status.value = it },
                registrationFailedMessage = context.getString(R.string.message_alerts_registration_failed),
                registrationSucceededMessage = context.getString(R.string.message_alerts_ready),
                isCurrent = { isEnabled(context, account) },
                setStatusMetadata = {
                    if (it.resourceId == R.string.message_alerts_registration_failed) {
                        registrationFailed(context, R.string.message_alerts_registration_failed)
                    } else statusMetadata.value = it
                },
                registrationFailedMetadata = MessageAlertStatusMetadata(R.string.message_alerts_registration_failed),
                registrationSucceededMetadata = MessageAlertStatusMetadata(R.string.message_alerts_ready),
            )
        }
    }

    fun onDistributorUnregistered(context: Context) {
        val store = SecureMobileSessionStore(context)
        onDistributorUnregistered(
            context = context,
            apiBaseUrl = ServerUrls.load(context).apiOrigin(),
            loadSession = { store.load() },
        )
    }

    internal fun onDistributorUnregistered(
        context: Context,
        apiBaseUrl: String,
        loadSession: suspend () -> MemberSession?,
    ): Job? {
        val account = preferences(context).getString("account", null) ?: return null
        if (!isEnabled(context, account)) return null
        val oldEndpoint = endpoint(context)
        preferences(context).edit().clear().apply()
        status.value = context.getString(R.string.message_alerts_distributor_stopped)
        statusMetadata.value = MessageAlertStatusMetadata(R.string.message_alerts_distributor_stopped)
        return oldEndpoint?.let {
            scope.launch {
                val session = loadSession() ?: return@launch
                if (session.member.username == account) {
                    val api = MobileApiClient(apiBaseUrl, sessionStore = SecureMobileSessionStore(context))
                    api.unregisterMessagePush(session, it)
                }
            }
        }
    }

    fun show(context: Context, message: PushMessage) {
        if (!message.decrypted) return
        val payload = message.content.toString(Charsets.UTF_8)
        val isTest = isTestPushPayload(payload)
        val senderId = if (isTest) null else senderIdFromPushPayload(payload) ?: return
        val session = SecureMobileSessionStore(context).load() ?: return
        if (!isEnabled(context, session.member.username)) return
        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return
        val notifications = context.getSystemService(NotificationManager::class.java)
        notifications.createNotificationChannel(NotificationChannel(
            CHANNEL, context.getString(R.string.message_alerts_channel), NotificationManager.IMPORTANCE_DEFAULT,
        ))
        val builder = Notification.Builder(context, CHANNEL)
            .setSmallIcon(R.drawable.ic_notification)
            .setAutoCancel(true)
        if (senderId == null) {
            notifications.notify("message-alert-test", 0, builder
                .setContentTitle(context.getString(R.string.message_alerts_test_title))
                .setContentText(context.getString(R.string.message_alerts_test_text))
                .build())
            return
        }

        val intent = Intent(context, MainActivity::class.java)
            .putExtra(ACCOUNT_EXTRA, session.member.username)
            .putExtra(SENDER_EXTRA, senderId)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        val pending = PendingIntent.getActivity(
            context, senderId.hashCode(), intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        notifications.notify(senderId.hashCode(), builder
            .setContentTitle(context.getString(R.string.message_alerts_notification_title))
            .setContentText(context.getString(R.string.message_alerts_notification_text))
            .setContentIntent(pending)
            .build())
    }
}

class MessagePushService : PushService() {
    // A distributor may still deliver callbacks for the retired second subscription after an upgrade.
    private val retiredInstance = "nostranslation"

    override fun onNewEndpoint(endpoint: PushEndpoint, instance: String) {
        if (instance != retiredInstance) MessageAlerts.onEndpoint(this, endpoint)
    }
    override fun onMessage(message: PushMessage, instance: String) {
        if (instance != retiredInstance) MessageAlerts.show(this, message)
    }
    override fun onRegistrationFailed(reason: FailedReason, instance: String) {
        if (instance == retiredInstance) return
        MessageAlerts.registrationFailed(this, R.string.message_alerts_registration_error)
    }
    override fun onUnregistered(instance: String) {
        if (instance != retiredInstance) MessageAlerts.onDistributorUnregistered(this)
    }
}
