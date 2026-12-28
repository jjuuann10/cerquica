package com.cerquica.guard.logic

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class BatteryPolicyTest {

    private val policy = BatteryPolicy(
        BatteryConfig(minPercent = 30, maxPercent = 60, cooldownSeconds = 60L)
    )

    @Test
    fun `hysteresis turns ON at or below min when discharging and OFF at or above max when charging`() {
        val now = 1_000_000L

        // 30% discharging -> TURN_ON
        val d1 = policy.evaluate(BatterySnapshot(levelPercent = 30, isPlugged = false, timestampMs = now), null, now)
        assertEquals(PlugAction.TURN_ON, d1.action)
        assertTrue(d1.isConditionActive)

        // 25% discharging -> TURN_ON
        val d2 = policy.evaluate(BatterySnapshot(levelPercent = 25, isPlugged = false, timestampMs = now), null, now)
        assertEquals(PlugAction.TURN_ON, d2.action)

        // 30% already charging -> NOOP
        val d3 = policy.evaluate(BatterySnapshot(levelPercent = 30, isPlugged = true, timestampMs = now), null, now)
        assertEquals(PlugAction.NOOP, d3.action)
        assertFalse(d3.isConditionActive)

        // 45% charging (inside hysteresis band) -> NOOP
        val d4 = policy.evaluate(BatterySnapshot(levelPercent = 45, isPlugged = true, timestampMs = now), null, now)
        assertEquals(PlugAction.NOOP, d4.action)
        assertFalse(d4.isConditionActive)

        // 45% discharging (inside hysteresis band) -> NOOP
        val d5 = policy.evaluate(BatterySnapshot(levelPercent = 45, isPlugged = false, timestampMs = now), null, now)
        assertEquals(PlugAction.NOOP, d5.action)
        assertFalse(d5.isConditionActive)

        // 60% charging -> TURN_OFF
        val d6 = policy.evaluate(BatterySnapshot(levelPercent = 60, isPlugged = true, timestampMs = now), null, now)
        assertEquals(PlugAction.TURN_OFF, d6.action)
        assertTrue(d6.isConditionActive)

        // 60% already discharging -> NOOP
        val d7 = policy.evaluate(BatterySnapshot(levelPercent = 60, isPlugged = false, timestampMs = now), null, now)
        assertEquals(PlugAction.NOOP, d7.action)
        assertFalse(d7.isConditionActive)
    }

    @Test
    fun `cooldown suppresses rapid consecutive relay commands until elapsed`() {
        val lastCmdMs = 100_000L

        // 30 seconds later -> still in cooldown (60s)
        val blocked = policy.evaluate(
            snapshot = BatterySnapshot(levelPercent = 28, isPlugged = false, timestampMs = lastCmdMs + 30_000L),
            lastCommandTimeMs = lastCmdMs,
            nowMs = lastCmdMs + 30_000L
        )
        assertEquals(PlugAction.NOOP, blocked.action)
        assertTrue(blocked.isConditionActive)
        assertTrue(blocked.reason.contains("Cooldown"))

        // 60 seconds later -> allowed again
        val allowed = policy.evaluate(
            snapshot = BatterySnapshot(levelPercent = 28, isPlugged = false, timestampMs = lastCmdMs + 60_000L),
            lastCommandTimeMs = lastCmdMs,
            nowMs = lastCmdMs + 60_000L
        )
        assertEquals(PlugAction.TURN_ON, allowed.action)
    }

    @Test
    fun `config validation rejects invalid ranges and narrow hysteresis gaps`() {
        assertNull(BatteryConfig(minPercent = 30, maxPercent = 60).validate())
        assertNull(BatteryConfig(minPercent = 15, maxPercent = 30).validate())
        assertNull(BatteryConfig(minPercent = 75, maxPercent = 90).validate())

        assertNotNull(BatteryConfig(minPercent = 10, maxPercent = 60).validate())
        assertNotNull(BatteryConfig(minPercent = 80, maxPercent = 90).validate())
        assertNotNull(BatteryConfig(minPercent = 30, maxPercent = 95).validate())
        assertNotNull(BatteryConfig(minPercent = 50, maxPercent = 60).validate()) // gap < 15
        assertNotNull(BatteryConfig(minPercent = 30, maxPercent = 60, cooldownSeconds = -1L).validate())

        try {
            BatteryPolicy(BatteryConfig(minPercent = 50, maxPercent = 60))
            fail("Expected IllegalArgumentException for invalid config")
        } catch (_: IllegalArgumentException) {
            // Expected
        }
    }

    @Test
    fun `backoff schedule grows 30s 60s 120s 180s and caps at 180s`() {
        assertEquals(0L, BatteryPolicy.backoffDelayMs(0))
        assertEquals(30_000L, BatteryPolicy.backoffDelayMs(1))
        assertEquals(60_000L, BatteryPolicy.backoffDelayMs(2))
        assertEquals(120_000L, BatteryPolicy.backoffDelayMs(3))
        assertEquals(180_000L, BatteryPolicy.backoffDelayMs(4))
        assertEquals(180_000L, BatteryPolicy.backoffDelayMs(10))
    }
}
