package com.cerquica.guard.service

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import com.cerquica.guard.config.GuardPreferences
import java.util.concurrent.TimeUnit

class GuardWatchdogWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val prefs = GuardPreferences(applicationContext)
        if (!prefs.isEnabled()) {
            cancel(applicationContext)
            return Result.success()
        }

        if (!BatteryGuardService.isRunning) {
            try {
                GuardRuntimeState.appendLogOnly(
                    prefs = prefs,
                    action = "Watchdog",
                    result = "Servicio caído; relanzando"
                )
                BatteryGuardService.start(applicationContext)
            } catch (e: Exception) {
                GuardRuntimeState.appendLogOnly(
                    prefs = prefs,
                    action = "Watchdog",
                    result = "Error relanzando: ${e.message}",
                    isError = true
                )
                return Result.retry()
            }
        }

        return Result.success()
    }

    companion object {
        private const val UNIQUE_WORK_NAME = "cerquica_guard_watchdog"

        fun schedule(context: Context) {
            val request = PeriodicWorkRequestBuilder<GuardWatchdogWorker>(
                15L,
                TimeUnit.MINUTES
            ).build()

            WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
                UNIQUE_WORK_NAME,
                ExistingPeriodicWorkPolicy.UPDATE,
                request
            )
        }

        fun cancel(context: Context) {
            WorkManager.getInstance(context.applicationContext).cancelUniqueWork(UNIQUE_WORK_NAME)
        }
    }
}
