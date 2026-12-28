package com.cerquica.guard.config

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.cerquica.guard.logic.BatteryConfig
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

data class GuardSettings(
    val enabled: Boolean = false,
    val plugIp: String = "",
    val tapoEmail: String = "",
    val tapoPassword: String = "",
    val minPercent: Int = BatteryConfig.DEFAULT_MIN_PERCENT,
    val maxPercent: Int = BatteryConfig.DEFAULT_MAX_PERCENT,
    val cooldownSeconds: Long = BatteryConfig.DEFAULT_COOLDOWN_SECONDS
) {
    fun hasCredentials(): Boolean =
        plugIp.isNotBlank() && tapoEmail.isNotBlank() && tapoPassword.isNotEmpty()

    fun toBatteryConfig(): BatteryConfig = BatteryConfig(
        minPercent = minPercent,
        maxPercent = maxPercent,
        cooldownSeconds = cooldownSeconds
    )
}

data class GuardLastCommand(
    val action: String = "Ninguno",
    val timestampMs: Long = 0L,
    val result: String = "Sin comandos todavía",
    val isError: Boolean = false
)

data class GuardLogEntry(
    val timestampMs: Long,
    val batteryPercent: Int?,
    val action: String,
    val result: String,
    val isError: Boolean = false
) {
    fun formatLine(): String {
        val time = SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date(timestampMs))
        val bat = batteryPercent?.let { "Bat $it%" } ?: "Bat --%"
        return "$time · $bat · $action · $result"
    }
}

class GuardPreferences(context: Context) {
    private val appContext = context.applicationContext
    private val plainPrefs: SharedPreferences =
        appContext.getSharedPreferences(PLAIN_PREFS_NAME, Context.MODE_PRIVATE)
    private val securePrefs: SharedPreferences = createSecurePrefs(appContext)
    private val logFile = File(appContext.filesDir, LOG_FILE_NAME)

    fun loadSettings(): GuardSettings = GuardSettings(
        enabled = plainPrefs.getBoolean(KEY_ENABLED, false),
        plugIp = plainPrefs.getString(KEY_PLUG_IP, "") ?: "",
        tapoEmail = plainPrefs.getString(KEY_TAPO_EMAIL, "") ?: "",
        tapoPassword = securePrefs.getString(KEY_TAPO_PASSWORD, "") ?: "",
        minPercent = plainPrefs.getInt(KEY_MIN_PERCENT, BatteryConfig.DEFAULT_MIN_PERCENT),
        maxPercent = plainPrefs.getInt(KEY_MAX_PERCENT, BatteryConfig.DEFAULT_MAX_PERCENT),
        cooldownSeconds = plainPrefs.getLong(KEY_COOLDOWN_SECONDS, BatteryConfig.DEFAULT_COOLDOWN_SECONDS)
    )

    fun saveSettings(settings: GuardSettings) {
        plainPrefs.edit()
            .putBoolean(KEY_ENABLED, settings.enabled)
            .putString(KEY_PLUG_IP, settings.plugIp.trim())
            .putString(KEY_TAPO_EMAIL, settings.tapoEmail.trim())
            .putInt(KEY_MIN_PERCENT, settings.minPercent)
            .putInt(KEY_MAX_PERCENT, settings.maxPercent)
            .putLong(KEY_COOLDOWN_SECONDS, settings.cooldownSeconds)
            .apply()

        securePrefs.edit()
            .putString(KEY_TAPO_PASSWORD, settings.tapoPassword)
            .apply()
    }

    fun isEnabled(): Boolean = plainPrefs.getBoolean(KEY_ENABLED, false)

    fun setEnabled(enabled: Boolean) {
        plainPrefs.edit().putBoolean(KEY_ENABLED, enabled).apply()
    }

    fun loadLastCommand(): GuardLastCommand = GuardLastCommand(
        action = plainPrefs.getString(KEY_LAST_ACTION, "Ninguno") ?: "Ninguno",
        timestampMs = plainPrefs.getLong(KEY_LAST_TIME_MS, 0L),
        result = plainPrefs.getString(KEY_LAST_RESULT, "Sin comandos todavía") ?: "Sin comandos todavía",
        isError = plainPrefs.getBoolean(KEY_LAST_IS_ERROR, false)
    )

    fun saveLastCommand(command: GuardLastCommand) {
        plainPrefs.edit()
            .putString(KEY_LAST_ACTION, command.action)
            .putLong(KEY_LAST_TIME_MS, command.timestampMs)
            .putString(KEY_LAST_RESULT, command.result)
            .putBoolean(KEY_LAST_IS_ERROR, command.isError)
            .apply()
    }

    fun loadLogs(): List<GuardLogEntry> = synchronized(logLock) {
        if (!logFile.exists()) return emptyList()
        return try {
            val array = JSONArray(logFile.readText(Charsets.UTF_8))
            buildList(array.length()) {
                for (i in 0 until array.length()) {
                    val obj = array.optJSONObject(i) ?: continue
                    add(
                        GuardLogEntry(
                            timestampMs = obj.optLong("ts", 0L),
                            batteryPercent = if (obj.isNull("bat")) null else obj.optInt("bat"),
                            action = obj.optString("action", ""),
                            result = obj.optString("result", ""),
                            isError = obj.optBoolean("err", false)
                        )
                    )
                }
            }
        } catch (_: Exception) {
            emptyList()
        }
    }

    fun appendLog(entry: GuardLogEntry): List<GuardLogEntry> = synchronized(logLock) {
        val updated = (listOf(entry) + loadLogs()).take(MAX_LOG_ENTRIES)
        persistLogsLocked(updated)
        updated
    }

    fun clearLogs(): List<GuardLogEntry> = synchronized(logLock) {
        if (logFile.exists()) {
            logFile.delete()
        }
        emptyList()
    }

    private fun persistLogsLocked(entries: List<GuardLogEntry>) {
        val array = JSONArray()
        for (entry in entries) {
            val obj = JSONObject()
                .put("ts", entry.timestampMs)
                .put("bat", entry.batteryPercent ?: JSONObject.NULL)
                .put("action", entry.action)
                .put("result", entry.result)
                .put("err", entry.isError)
            array.put(obj)
        }
        logFile.writeText(array.toString(), Charsets.UTF_8)
    }

    companion object {
        private const val PLAIN_PREFS_NAME = "cerquica_guard_prefs"
        private const val SECURE_PREFS_NAME = "cerquica_guard_secure_prefs"
        private const val LOG_FILE_NAME = "guard_events.json"
        private const val MAX_LOG_ENTRIES = 50

        private const val KEY_ENABLED = "enabled"
        private const val KEY_PLUG_IP = "plug_ip"
        private const val KEY_TAPO_EMAIL = "tapo_email"
        private const val KEY_TAPO_PASSWORD = "tapo_password"
        private const val KEY_MIN_PERCENT = "min_percent"
        private const val KEY_MAX_PERCENT = "max_percent"
        private const val KEY_COOLDOWN_SECONDS = "cooldown_seconds"

        private const val KEY_LAST_ACTION = "last_action"
        private const val KEY_LAST_TIME_MS = "last_time_ms"
        private const val KEY_LAST_RESULT = "last_result"
        private const val KEY_LAST_IS_ERROR = "last_is_error"

        private val logLock = Any()

        private fun createSecurePrefs(context: Context): SharedPreferences {
            return try {
                val masterKey = MasterKey.Builder(context)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                    .build()
                EncryptedSharedPreferences.create(
                    context,
                    SECURE_PREFS_NAME,
                    masterKey,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
                )
            } catch (_: Exception) {
                // Fallback if Android Keystore is unavailable on a broken vendor ROM
                context.getSharedPreferences(SECURE_PREFS_NAME + "_fallback", Context.MODE_PRIVATE)
            }
        }
    }
}
