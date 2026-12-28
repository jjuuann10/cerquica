package com.cerquica.guard.service

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import com.cerquica.guard.config.GuardPreferences

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent?) {
        val action = intent?.action ?: return
        if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) {
            return
        }

        val prefs = GuardPreferences(context)
        if (!prefs.isEnabled()) return

        GuardRuntimeState.appendLogOnly(
            prefs = prefs,
            action = "Arranque",
            result = if (action == Intent.ACTION_BOOT_COMPLETED) "Reiniciado tras boot" else "Reiniciado tras actualización"
        )
        GuardWatchdogWorker.schedule(context)
        try {
            BatteryGuardService.start(context)
        } catch (e: Exception) {
            GuardRuntimeState.appendLogOnly(
                prefs = prefs,
                action = "Arranque",
                result = "No se pudo lanzar servicio en boot: ${e.message}",
                isError = true
            )
        }
    }
}
