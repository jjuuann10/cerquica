package com.cerquica.guard.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import com.cerquica.guard.MainActivity
import com.cerquica.guard.R
import com.cerquica.guard.config.GuardPreferences
import com.cerquica.guard.config.GuardSettings
import com.cerquica.guard.logic.BatteryPolicy
import com.cerquica.guard.logic.BatterySnapshot
import com.cerquica.guard.logic.PlugAction
import com.cerquica.guard.tapo.TapoKlapClient
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

class BatteryGuardService : Service() {

    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val evaluationMutex = Mutex()

    private lateinit var prefs: GuardPreferences
    private var tapoClient: TapoKlapClient? = null
    private var tapoClientKey: String? = null

    private var tickerJob: Job? = null
    private var verifyJob: Job? = null
    private var retryJob: Job? = null

    @Volatile
    private var lastCommandTimeMs: Long? = null
    @Volatile
    private var consecutiveFailures: Int = 0
    @Volatile
    private var latestSnapshot: BatterySnapshot? = null

    private val batteryReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action != Intent.ACTION_BATTERY_CHANGED) return
            val snapshot = GuardRuntimeState.parseBatteryIntent(intent) ?: return
            latestSnapshot = snapshot
            GuardRuntimeState.updateBattery(snapshot)
            updateNotification()
            serviceScope.launch {
                evaluateBattery(snapshot, trigger = "evento")
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        prefs = GuardPreferences(applicationContext)
        GuardRuntimeState.hydrateFromPrefs(prefs, applicationContext)
        createNotificationChannel()

        isRunning = true
        GuardRuntimeState.setServiceRunning(true)

        val initialNotification = buildNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                initialNotification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            )
        } else {
            startForeground(NOTIFICATION_ID, initialNotification)
        }

        val sticky = registerReceiver(batteryReceiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        GuardRuntimeState.parseBatteryIntent(sticky)?.let { snap ->
            latestSnapshot = snap
            GuardRuntimeState.updateBattery(snap)
            updateNotification()
        }

        startPeriodicTicker()
        GuardWatchdogWorker.schedule(applicationContext)
        GuardRuntimeState.appendLogOnly(
            prefs = prefs,
            action = "Servicio",
            result = "Protección iniciada",
            batteryPercent = latestSnapshot?.levelPercent
        )
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                stopSelf()
                return START_NOT_STICKY
            }
            ACTION_RELOAD_CONFIG -> {
                tapoClient = null
                tapoClientKey = null
                consecutiveFailures = 0
                retryJob?.cancel()
                updateNotification()
            }
        }

        if (!prefs.isEnabled()) {
            stopSelf()
            return START_NOT_STICKY
        }

        serviceScope.launch {
            val snap = latestSnapshot ?: GuardRuntimeState.readStickyBattery(applicationContext)
            if (snap != null) {
                latestSnapshot = snap
                GuardRuntimeState.updateBattery(snap)
                evaluateBattery(snap, trigger = "inicio")
            }
        }

        return START_STICKY
    }

    override fun onDestroy() {
        isRunning = false
        GuardRuntimeState.setServiceRunning(false)
        try {
            unregisterReceiver(batteryReceiver)
        } catch (_: IllegalArgumentException) {
            // Receiver already unregistered
        }
        tickerJob?.cancel()
        verifyJob?.cancel()
        retryJob?.cancel()
        serviceScope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startPeriodicTicker() {
        tickerJob?.cancel()
        tickerJob = serviceScope.launch {
            while (isActive) {
                delay(PERIODIC_CHECK_INTERVAL_MS)
                val snap = GuardRuntimeState.readStickyBattery(applicationContext) ?: latestSnapshot
                if (snap != null) {
                    latestSnapshot = snap
                    GuardRuntimeState.updateBattery(snap)
                    updateNotification()
                    evaluateBattery(snap, trigger = "periódico")
                }
            }
        }
    }

    private suspend fun evaluateBattery(snapshot: BatterySnapshot, trigger: String) {
        evaluationMutex.withLock {
            val settings = prefs.loadSettings()
            if (!settings.enabled) {
                stopSelf()
                return
            }

            if (!settings.hasCredentials()) {
                return
            }

            val batteryConfig = settings.toBatteryConfig()
            if (!batteryConfig.isValid) {
                return
            }

            val policy = BatteryPolicy(batteryConfig)
            val nowMs = System.currentTimeMillis()
            val decision = policy.evaluate(
                snapshot = snapshot,
                lastCommandTimeMs = lastCommandTimeMs,
                nowMs = nowMs
            )

            if (!decision.isConditionActive) {
                // Condition resolved (e.g., charging started/stopped or back in hysteresis zone)
                if (consecutiveFailures > 0) {
                    consecutiveFailures = 0
                    retryJob?.cancel()
                }
                return
            }

            if (decision.action == PlugAction.NOOP) {
                return
            }

            val targetOn = decision.action == PlugAction.TURN_ON
            val actionLabel = if (targetOn) "ON" else "OFF"
            val client = getOrCreateClient(settings)

            val success = executeTapoWithWakeLock(
                client = client,
                targetOn = targetOn,
                actionLabel = actionLabel,
                batteryPercent = snapshot.levelPercent,
                trigger = trigger
            )

            if (success) {
                lastCommandTimeMs = System.currentTimeMillis()
                consecutiveFailures = 0
                retryJob?.cancel()
                schedulePhysicalChargeVerification(expectedPlugged = targetOn)
            } else {
                consecutiveFailures += 1
                scheduleBackoffRetry()
            }
            updateNotification()
        }
    }

    private suspend fun executeTapoWithWakeLock(
        client: TapoKlapClient,
        targetOn: Boolean,
        actionLabel: String,
        batteryPercent: Int,
        trigger: String
    ): Boolean {
        val powerManager = getSystemService(Context.POWER_SERVICE) as PowerManager
        val wakeLock = powerManager.newWakeLock(
            PowerManager.PARTIAL_WAKE_LOCK,
            "CerquicaGuard::TapoCommandWakeLock"
        )
        wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS)
        return try {
            client.setDeviceOn(targetOn)
            GuardRuntimeState.recordCommand(
                prefs = prefs,
                action = actionLabel,
                result = "OK ($trigger)",
                isError = false,
                batteryPercent = batteryPercent
            )
            true
        } catch (e: Exception) {
            val detail = e.message?.take(120) ?: e.javaClass.simpleName
            GuardRuntimeState.recordCommand(
                prefs = prefs,
                action = actionLabel,
                result = "Error: $detail",
                isError = true,
                batteryPercent = batteryPercent
            )
            false
        } finally {
            if (wakeLock.isHeld) {
                try {
                    wakeLock.release()
                } catch (_: RuntimeException) {
                    // Already released by timeout
                }
            }
        }
    }

    /**
     * Verifies actual hardware charging state (EXTRA_PLUGGED) 20 seconds after sending ON/OFF.
     * Never trusts in-memory assumptions alone.
     */
    private fun schedulePhysicalChargeVerification(expectedPlugged: Boolean) {
        verifyJob?.cancel()
        verifyJob = serviceScope.launch {
            delay(CHARGE_VERIFY_DELAY_MS)
            val fresh = GuardRuntimeState.readStickyBattery(applicationContext) ?: return@launch
            latestSnapshot = fresh
            GuardRuntimeState.updateBattery(fresh)

            if (fresh.isPlugged != expectedPlugged) {
                val expectedText = if (expectedPlugged) "cargando" else "descargando"
                GuardRuntimeState.appendLogOnly(
                    prefs = prefs,
                    action = "Aviso",
                    result = "Tras 20s no está $expectedText; reintentando",
                    isError = true,
                    batteryPercent = fresh.levelPercent
                )
                // Allow retry bypassing normal cooldown since hardware state did not change
                lastCommandTimeMs = null
                consecutiveFailures += 1
                scheduleBackoffRetry()
                updateNotification()
            }
        }
    }

    private fun scheduleBackoffRetry() {
        retryJob?.cancel()
        val delayMs = BatteryPolicy.backoffDelayMs(consecutiveFailures)
        retryJob = serviceScope.launch {
            delay(delayMs)
            val snap = GuardRuntimeState.readStickyBattery(applicationContext) ?: latestSnapshot
            if (snap != null) {
                latestSnapshot = snap
                GuardRuntimeState.updateBattery(snap)
                evaluateBattery(snap, trigger = "reintento #${consecutiveFailures}")
            }
        }
    }

    private fun getOrCreateClient(settings: GuardSettings): TapoKlapClient {
        val key = "${settings.plugIp.trim()}|${settings.tapoEmail.trim()}|${settings.tapoPassword}"
        val existing = tapoClient
        if (existing != null && tapoClientKey == key) {
            return existing
        }
        return TapoKlapClient(
            host = settings.plugIp.trim(),
            email = settings.tapoEmail.trim(),
            password = settings.tapoPassword
        ).also {
            tapoClient = it
            tapoClientKey = key
        }
    }

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Protección de batería Cerquica",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Mantiene la batería de la tablet entre los límites configurados usando el enchufe Tapo."
            setShowBadge(false)
        }
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        val settings = prefs.loadSettings()
        val snap = latestSnapshot
        val last = prefs.loadLastCommand()

        val title = if (snap != null) {
            "Batería ${snap.levelPercent}% · ${snap.pluggedSourceLabel}"
        } else {
            "Cerquica Guard activo"
        }

        val lastSummary = if (last.timestampMs > 0L) {
            val time = SimpleDateFormat("HH:mm", Locale.getDefault()).format(Date(last.timestampMs))
            "Último: ${last.action} ($time) · ${last.result}"
        } else {
            "Rango objetivo: ${settings.minPercent}%–${settings.maxPercent}%"
        }

        val openAppIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_guard_notification)
            .setContentTitle(title)
            .setContentText(lastSummary)
            .setStyle(NotificationCompat.BigTextStyle().bigText("$lastSummary\nObjetivo: ${settings.minPercent}%–${settings.maxPercent}%"))
            .setOngoing(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(pendingIntent)
            .build()
    }

    private fun updateNotification() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        nm.notify(NOTIFICATION_ID, buildNotification())
    }

    companion object {
        private const val CHANNEL_ID = "cerquica_guard_channel"
        private const val NOTIFICATION_ID = 1001
        private const val PERIODIC_CHECK_INTERVAL_MS = 3L * 60L * 1000L
        private const val CHARGE_VERIFY_DELAY_MS = 20L * 1000L
        private const val WAKE_LOCK_TIMEOUT_MS = 15L * 1000L

        const val ACTION_START = "com.cerquica.guard.action.START"
        const val ACTION_STOP = "com.cerquica.guard.action.STOP"
        const val ACTION_RELOAD_CONFIG = "com.cerquica.guard.action.RELOAD_CONFIG"

        @Volatile
        var isRunning: Boolean = false
            private set

        fun start(context: Context, reloadConfig: Boolean = false) {
            val intent = Intent(context.applicationContext, BatteryGuardService::class.java).apply {
                action = if (reloadConfig) ACTION_RELOAD_CONFIG else ACTION_START
            }
            ContextCompat.startForegroundService(context.applicationContext, intent)
        }

        fun stop(context: Context) {
            val app = context.applicationContext
            GuardWatchdogWorker.cancel(app)
            app.stopService(Intent(app, BatteryGuardService::class.java))
        }
    }
}
