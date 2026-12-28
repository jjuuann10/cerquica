package com.cerquica.guard.service

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import com.cerquica.guard.config.GuardLastCommand
import com.cerquica.guard.config.GuardLogEntry
import com.cerquica.guard.config.GuardPreferences
import com.cerquica.guard.logic.BatterySnapshot
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update

data class GuardLiveState(
    val serviceRunning: Boolean = false,
    val battery: BatterySnapshot? = null,
    val lastCommand: GuardLastCommand = GuardLastCommand(),
    val logs: List<GuardLogEntry> = emptyList()
)

object GuardRuntimeState {
    private val _state = MutableStateFlow(GuardLiveState())
    val state: StateFlow<GuardLiveState> = _state.asStateFlow()

    fun hydrateFromPrefs(prefs: GuardPreferences, context: Context) {
        val currentBattery = readStickyBattery(context)
        _state.update {
            it.copy(
                battery = currentBattery ?: it.battery,
                lastCommand = prefs.loadLastCommand(),
                logs = prefs.loadLogs()
            )
        }
    }

    fun setServiceRunning(running: Boolean) {
        _state.update { it.copy(serviceRunning = running) }
    }

    fun updateBattery(snapshot: BatterySnapshot) {
        _state.update { it.copy(battery = snapshot) }
    }

    fun recordCommand(
        prefs: GuardPreferences,
        action: String,
        result: String,
        isError: Boolean,
        batteryPercent: Int? = _state.value.battery?.levelPercent
    ) {
        val now = System.currentTimeMillis()
        val last = GuardLastCommand(
            action = action,
            timestampMs = now,
            result = result,
            isError = isError
        )
        prefs.saveLastCommand(last)
        val entry = GuardLogEntry(
            timestampMs = now,
            batteryPercent = batteryPercent,
            action = action,
            result = result,
            isError = isError
        )
        val updatedLogs = prefs.appendLog(entry)
        _state.update {
            it.copy(
                lastCommand = last,
                logs = updatedLogs
            )
        }
    }

    fun appendLogOnly(
        prefs: GuardPreferences,
        action: String,
        result: String,
        isError: Boolean = false,
        batteryPercent: Int? = _state.value.battery?.levelPercent
    ) {
        val entry = GuardLogEntry(
            timestampMs = System.currentTimeMillis(),
            batteryPercent = batteryPercent,
            action = action,
            result = result,
            isError = isError
        )
        val updatedLogs = prefs.appendLog(entry)
        _state.update { it.copy(logs = updatedLogs) }
    }

    fun clearLogs(prefs: GuardPreferences) {
        val empty = prefs.clearLogs()
        _state.update { it.copy(logs = empty) }
    }

    fun parseBatteryIntent(intent: Intent?): BatterySnapshot? {
        if (intent == null) return null
        val level = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
        val scale = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100)
        if (level < 0 || scale <= 0) return null

        val percent = ((level * 100f) / scale).toInt().coerceIn(0, 100)
        val plugged = intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0)
        val status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, BatteryManager.BATTERY_STATUS_UNKNOWN)
        val tempTenths = intent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0)

        val isPlugged = plugged != 0
        val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
            status == BatteryManager.BATTERY_STATUS_FULL ||
            isPlugged

        val sourceLabel = when (plugged) {
            BatteryManager.BATTERY_PLUGGED_AC -> "Cargando por AC"
            BatteryManager.BATTERY_PLUGGED_USB -> "Cargando por USB"
            BatteryManager.BATTERY_PLUGGED_WIRELESS -> "Cargando inalámbrico"
            else -> if (status == BatteryManager.BATTERY_STATUS_CHARGING) "Cargando" else "Descargando"
        }

        return BatterySnapshot(
            levelPercent = percent,
            isPlugged = isPlugged,
            isCharging = isCharging,
            pluggedSourceLabel = sourceLabel,
            temperatureC = tempTenths / 10f,
            timestampMs = System.currentTimeMillis()
        )
    }

    fun readStickyBattery(context: Context): BatterySnapshot? {
        val sticky = context.applicationContext.registerReceiver(
            null,
            IntentFilter(Intent.ACTION_BATTERY_CHANGED)
        )
        return parseBatteryIntent(sticky)
    }
}
