package com.cerquica.guard.logic

enum class PlugAction {
    TURN_ON,
    TURN_OFF,
    NOOP
}

data class BatteryConfig(
    val minPercent: Int = DEFAULT_MIN_PERCENT,
    val maxPercent: Int = DEFAULT_MAX_PERCENT,
    val cooldownSeconds: Long = DEFAULT_COOLDOWN_SECONDS
) {
    fun validate(): String? {
        if (minPercent !in MIN_ALLOWED_LOWER..MAX_ALLOWED_LOWER) {
            return "El mínimo debe estar entre $MIN_ALLOWED_LOWER % y $MAX_ALLOWED_LOWER %."
        }
        if (maxPercent !in MIN_ALLOWED_UPPER..MAX_ALLOWED_UPPER) {
            return "El máximo debe estar entre $MIN_ALLOWED_UPPER % y $MAX_ALLOWED_UPPER %."
        }
        if (minPercent > maxPercent - MIN_HYSTERESIS_GAP) {
            return "Debe haber al menos $MIN_HYSTERESIS_GAP % de diferencia entre mínimo y máximo."
        }
        if (cooldownSeconds < 0L) {
            return "El cooldown no puede ser negativo."
        }
        return null
    }

    val isValid: Boolean
        get() = validate() == null

    companion object {
        const val DEFAULT_MIN_PERCENT = 30
        const val DEFAULT_MAX_PERCENT = 60
        const val DEFAULT_COOLDOWN_SECONDS = 60L

        const val MIN_ALLOWED_LOWER = 15
        const val MAX_ALLOWED_LOWER = 75
        const val MIN_ALLOWED_UPPER = 30
        const val MAX_ALLOWED_UPPER = 90
        const val MIN_HYSTERESIS_GAP = 15
    }
}

data class BatterySnapshot(
    val levelPercent: Int,
    val isPlugged: Boolean,
    val isCharging: Boolean = isPlugged,
    val pluggedSourceLabel: String = if (isPlugged) "Cargando" else "Descargando",
    val temperatureC: Float = 0f,
    val timestampMs: Long = 0L
)

data class PolicyDecision(
    val action: PlugAction,
    val reason: String,
    val isConditionActive: Boolean
)

/**
 * Pure JVM hysteresis controller for 24/7 tablet battery protection.
 */
class BatteryPolicy(
    val config: BatteryConfig = BatteryConfig()
) {
    init {
        val error = config.validate()
        require(error == null) { error ?: "Configuración de batería inválida" }
    }

    fun evaluate(
        snapshot: BatterySnapshot,
        lastCommandTimeMs: Long?,
        nowMs: Long = snapshot.timestampMs
    ): PolicyDecision {
        val level = snapshot.levelPercent
        if (level !in 0..100) {
            return PolicyDecision(
                action = PlugAction.NOOP,
                reason = "Porcentaje de batería inválido ($level %)",
                isConditionActive = false
            )
        }

        val desiredAction = when {
            level <= config.minPercent && !snapshot.isPlugged -> PlugAction.TURN_ON
            level >= config.maxPercent && snapshot.isPlugged -> PlugAction.TURN_OFF
            else -> PlugAction.NOOP
        }

        if (desiredAction == PlugAction.NOOP) {
            val reason = when {
                level <= config.minPercent && snapshot.isPlugged ->
                    "Batería en $level % pero ya está cargando"
                level >= config.maxPercent && !snapshot.isPlugged ->
                    "Batería en $level % y ya está descargando"
                else ->
                    "Dentro de la zona de histéresis (${config.minPercent}%–${config.maxPercent}%)"
            }
            return PolicyDecision(
                action = PlugAction.NOOP,
                reason = reason,
                isConditionActive = false
            )
        }

        if (lastCommandTimeMs != null) {
            val elapsedMs = nowMs - lastCommandTimeMs
            val cooldownMs = config.cooldownSeconds * 1000L
            if (elapsedMs in 0 until cooldownMs) {
                val remainingSec = ((cooldownMs - elapsedMs) + 999L) / 1000L
                return PolicyDecision(
                    action = PlugAction.NOOP,
                    reason = "Cooldown activo (${remainingSec}s restantes)",
                    isConditionActive = true
                )
            }
        }

        val reason = when (desiredAction) {
            PlugAction.TURN_ON -> "Batería en $level % (≤ ${config.minPercent} %) sin carga → encender"
            PlugAction.TURN_OFF -> "Batería en $level % (≥ ${config.maxPercent} %) cargando → apagar"
            PlugAction.NOOP -> ""
        }
        return PolicyDecision(
            action = desiredAction,
            reason = reason,
            isConditionActive = true
        )
    }

    companion object {
        val BACKOFF_SECONDS = longArrayOf(30L, 60L, 120L, 180L)

        fun backoffDelayMs(consecutiveFailures: Int): Long {
            if (consecutiveFailures <= 0) return 0L
            val index = (consecutiveFailures - 1).coerceIn(0, BACKOFF_SECONDS.lastIndex)
            return BACKOFF_SECONDS[index] * 1000L
        }
    }
}
