package com.cerquica.guard

import android.Manifest
import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.BatteryChargingFull
import androidx.compose.material.icons.filled.BatteryStd
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.DeleteOutline
import androidx.compose.material.icons.filled.NotificationsActive
import androidx.compose.material.icons.filled.Power
import androidx.compose.material.icons.filled.PowerOff
import androidx.compose.material.icons.filled.Save
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material.icons.filled.WifiFind
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import com.cerquica.guard.config.GuardLogEntry
import com.cerquica.guard.config.GuardPreferences
import com.cerquica.guard.config.GuardSettings
import com.cerquica.guard.logic.BatteryConfig
import com.cerquica.guard.service.BatteryGuardService
import com.cerquica.guard.service.GuardLiveState
import com.cerquica.guard.service.GuardRuntimeState
import com.cerquica.guard.tapo.TapoKlapClient
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.roundToInt

private val BgDark = Color(0xFF161211)
private val CardDark = Color(0xFF221C1A)
private val SurfaceElevated = Color(0xFF2D2421)
private val TextCream = Color(0xFFFBF6EE)
private val TextMuted = Color(0xFFB9ACA2)
private val AccentRose = Color(0xFFC8636B)
private val StatusGreen = Color(0xFF6FAF7B)
private val StatusAmber = Color(0xFFE0A458)
private val StatusRed = Color(0xFFE06C75)
private val BorderSubtle = Color(0xFF3A2F2B)

private val CerquicaColorScheme = darkColorScheme(
    primary = AccentRose,
    onPrimary = TextCream,
    background = BgDark,
    onBackground = TextCream,
    surface = CardDark,
    onSurface = TextCream,
    surfaceVariant = SurfaceElevated,
    onSurfaceVariant = TextMuted,
    outline = BorderSubtle,
    error = StatusRed,
    onError = TextCream
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val prefs = GuardPreferences(applicationContext)
        GuardRuntimeState.hydrateFromPrefs(prefs, applicationContext)

        if (prefs.isEnabled() && !BatteryGuardService.isRunning) {
            try {
                BatteryGuardService.start(applicationContext)
            } catch (_: Exception) {
                // User can start from UI after granting permissions if needed
            }
        }

        setContent {
            MaterialTheme(colorScheme = CerquicaColorScheme) {
                CerquicaGuardScreen(prefs = prefs)
            }
        }
    }
}

@Composable
private fun CerquicaGuardScreen(prefs: GuardPreferences) {
    val context = LocalContext.current
    val lifecycleOwner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }

    val liveState by GuardRuntimeState.state.collectAsState()

    val initialSettings = remember { prefs.loadSettings() }
    var protectionEnabled by remember { mutableStateOf(initialSettings.enabled) }
    var plugIp by remember { mutableStateOf(initialSettings.plugIp) }
    var tapoEmail by remember { mutableStateOf(initialSettings.tapoEmail) }
    var tapoPassword by remember { mutableStateOf(initialSettings.tapoPassword) }
    var showPassword by remember { mutableStateOf(false) }
    var minPercent by remember { mutableIntStateOf(initialSettings.minPercent) }
    var maxPercent by remember { mutableIntStateOf(initialSettings.maxPercent) }

    var busyAction by remember { mutableStateOf<String?>(null) }
    var diagnosticMessage by remember { mutableStateOf<String?>(null) }
    var diagnosticIsError by remember { mutableStateOf(false) }

    var isIgnoringBatteryOpt by remember { mutableStateOf(checkIgnoringBatteryOptimizations(context)) }
    var hasNotificationPermission by remember { mutableStateOf(checkNotificationPermission(context)) }

    val notifPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        hasNotificationPermission = granted || checkNotificationPermission(context)
        scope.launch {
            snackbarHostState.showSnackbar(
                if (hasNotificationPermission) "Permiso de notificaciones concedido"
                else "Permiso de notificaciones denegado"
            )
        }
    }

    // Keep live battery & permission badges refreshed while the activity is visible
    DisposableEffect(context, lifecycleOwner) {
        val batteryReceiver = object : BroadcastReceiver() {
            override fun onReceive(ctx: Context?, intent: Intent?) {
                GuardRuntimeState.parseBatteryIntent(intent)?.let {
                    GuardRuntimeState.updateBattery(it)
                }
            }
        }
        val sticky = context.registerReceiver(batteryReceiver, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
        GuardRuntimeState.parseBatteryIntent(sticky)?.let { GuardRuntimeState.updateBattery(it) }

        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) {
                isIgnoringBatteryOpt = checkIgnoringBatteryOptimizations(context)
                hasNotificationPermission = checkNotificationPermission(context)
                GuardRuntimeState.hydrateFromPrefs(prefs, context)
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)

        onDispose {
            lifecycleOwner.lifecycle.removeObserver(observer)
            try {
                context.unregisterReceiver(batteryReceiver)
            } catch (_: IllegalArgumentException) {
            }
        }
    }

    fun currentDraftSettings(enabledOverride: Boolean = protectionEnabled): GuardSettings =
        GuardSettings(
            enabled = enabledOverride,
            plugIp = plugIp.trim(),
            tapoEmail = tapoEmail.trim(),
            tapoPassword = tapoPassword,
            minPercent = minPercent,
            maxPercent = maxPercent,
            cooldownSeconds = BatteryConfig.DEFAULT_COOLDOWN_SECONDS
        )

    fun saveAndApply(enabledOverride: Boolean = protectionEnabled, showToast: Boolean = true): Boolean {
        val settings = currentDraftSettings(enabledOverride)
        val validationError = settings.toBatteryConfig().validate()
        if (validationError != null) {
            scope.launch { snackbarHostState.showSnackbar(validationError) }
            return false
        }
        prefs.saveSettings(settings)
        if (settings.enabled) {
            BatteryGuardService.start(context, reloadConfig = true)
        }
        if (showToast) {
            scope.launch { snackbarHostState.showSnackbar("Configuración guardada") }
        }
        return true
    }

    fun runTapoAction(label: String, block: suspend (TapoKlapClient) -> String) {
        val settings = currentDraftSettings()
        if (!settings.hasCredentials()) {
            diagnosticIsError = true
            diagnosticMessage = "Rellena primero la IP del enchufe, el email y la contraseña de Tapo."
            return
        }
        if (busyAction != null) return
        busyAction = label
        diagnosticMessage = null
        scope.launch {
            try {
                val client = TapoKlapClient(
                    host = settings.plugIp,
                    email = settings.tapoEmail,
                    password = settings.tapoPassword
                )
                val message = block(client)
                diagnosticIsError = false
                diagnosticMessage = message
            } catch (e: Exception) {
                val errMsg = e.message ?: e.javaClass.simpleName
                diagnosticIsError = true
                diagnosticMessage = errMsg
                GuardRuntimeState.recordCommand(
                    prefs = prefs,
                    action = label,
                    result = "Error: ${errMsg.take(100)}",
                    isError = true
                )
            } finally {
                busyAction = null
            }
        }
    }

    Scaffold(
        containerColor = BgDark,
        snackbarHost = { SnackbarHost(snackbarHostState) }
    ) { innerPadding ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .padding(horizontal = 16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            item {
                Spacer(modifier = Modifier.height(6.dp))
                HeaderTitle()
            }

            // 1. Live Status Card
            item {
                LiveStatusCard(
                    liveState = liveState,
                    protectionEnabled = protectionEnabled,
                    minPercent = minPercent,
                    maxPercent = maxPercent,
                    onToggleProtection = { wantEnabled ->
                        if (wantEnabled) {
                            val draft = currentDraftSettings(enabledOverride = true)
                            if (!draft.hasCredentials()) {
                                scope.launch {
                                    snackbarHostState.showSnackbar(
                                        "Configura IP, email y contraseña de Tapo antes de activar."
                                    )
                                }
                                return@LiveStatusCard
                            }
                            if (saveAndApply(enabledOverride = true, showToast = false)) {
                                protectionEnabled = true
                                scope.launch {
                                    snackbarHostState.showSnackbar("Protección de batería activada")
                                }
                            }
                        } else {
                            protectionEnabled = false
                            prefs.setEnabled(false)
                            BatteryGuardService.stop(context)
                            GuardRuntimeState.appendLogOnly(
                                prefs = prefs,
                                action = "Servicio",
                                result = "Protección pausada"
                            )
                            scope.launch {
                                snackbarHostState.showSnackbar("Protección de batería pausada")
                            }
                        }
                    }
                )
            }

            // 2. Tapo P100 Config Card
            item {
                TapoConfigCard(
                    plugIp = plugIp,
                    onPlugIpChange = { plugIp = it },
                    tapoEmail = tapoEmail,
                    onTapoEmailChange = { tapoEmail = it },
                    tapoPassword = tapoPassword,
                    onTapoPasswordChange = { tapoPassword = it },
                    showPassword = showPassword,
                    onTogglePasswordVisibility = { showPassword = !showPassword },
                    minPercent = minPercent,
                    onMinChange = { newMin ->
                        val clampedMin = newMin.coerceIn(
                            BatteryConfig.MIN_ALLOWED_LOWER,
                            BatteryConfig.MAX_ALLOWED_LOWER
                        )
                        minPercent = clampedMin
                        if (maxPercent < clampedMin + BatteryConfig.MIN_HYSTERESIS_GAP) {
                            maxPercent = (clampedMin + BatteryConfig.MIN_HYSTERESIS_GAP)
                                .coerceAtMost(BatteryConfig.MAX_ALLOWED_UPPER)
                        }
                    },
                    maxPercent = maxPercent,
                    onMaxChange = { newMax ->
                        val clampedMax = newMax.coerceIn(
                            BatteryConfig.MIN_ALLOWED_UPPER,
                            BatteryConfig.MAX_ALLOWED_UPPER
                        )
                        maxPercent = clampedMax
                        if (minPercent > clampedMax - BatteryConfig.MIN_HYSTERESIS_GAP) {
                            minPercent = (clampedMax - BatteryConfig.MIN_HYSTERESIS_GAP)
                                .coerceAtLeast(BatteryConfig.MIN_ALLOWED_LOWER)
                        }
                    },
                    onSave = { saveAndApply(showToast = true) }
                )
            }

            // 3. Diagnostics & Manual Tests Card
            item {
                DiagnosticsCard(
                    busyAction = busyAction,
                    diagnosticMessage = diagnosticMessage,
                    diagnosticIsError = diagnosticIsError,
                    isIgnoringBatteryOpt = isIgnoringBatteryOpt,
                    showNotificationPermissionButton = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && !hasNotificationPermission,
                    onTestConnection = {
                        runTapoAction("Test") { client ->
                            val info = client.getDeviceInfo()
                            val stateText = if (info.deviceOn) "ENCENDIDO (ON)" else "APAGADO (OFF)"
                            val rssiText = info.rssi?.let { " · Wi-Fi ${it} dBm" } ?: ""
                            val proto = if (info.protocolVersion.name == "V2") "KLAP v2" else "KLAP v1"
                            val nick = info.nickname?.let { " ($it)" } ?: ""
                            val summary = "${info.model}$nick · $stateText · FW ${info.firmwareVersion}$rssiText · $proto"
                            GuardRuntimeState.appendLogOnly(
                                prefs = prefs,
                                action = "Test",
                                result = "OK ($stateText, $proto)"
                            )
                            summary
                        }
                    },
                    onTurnOn = {
                        runTapoAction("ON manual") { client ->
                            client.setDeviceOn(true)
                            GuardRuntimeState.recordCommand(
                                prefs = prefs,
                                action = "ON",
                                result = "OK (manual)",
                                isError = false
                            )
                            "Enchufe encendido correctamente (device_on = true)."
                        }
                    },
                    onTurnOff = {
                        runTapoAction("OFF manual") { client ->
                            client.setDeviceOn(false)
                            GuardRuntimeState.recordCommand(
                                prefs = prefs,
                                action = "OFF",
                                result = "OK (manual)",
                                isError = false
                            )
                            "Enchufe apagado correctamente (device_on = false)."
                        }
                    },
                    onRequestBatteryOptimization = {
                        requestIgnoreBatteryOptimizations(context)
                    },
                    onRequestNotifications = {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                            notifPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                        }
                    }
                )
            }

            // 4. Recent Events Log Card (last 50)
            item {
                RecentLogsCard(
                    logs = liveState.logs,
                    onClear = {
                        GuardRuntimeState.clearLogs(prefs)
                        scope.launch { snackbarHostState.showSnackbar("Registro limpiado") }
                    }
                )
            }

            item { Spacer(modifier = Modifier.height(20.dp)) }
        }
    }
}

@Composable
private fun HeaderTitle() {
    Row(
        verticalAlignment = Alignment.CenterVertically,
        modifier = Modifier.fillMaxWidth()
    ) {
        Box(
            modifier = Modifier
                .size(40.dp)
                .clip(RoundedCornerShape(12.dp))
                .background(AccentRose.copy(alpha = 0.18f)),
            contentAlignment = Alignment.Center
        ) {
            Icon(
                imageVector = Icons.Default.Shield,
                contentDescription = null,
                tint = AccentRose,
                modifier = Modifier.size(22.dp)
            )
        }
        Spacer(modifier = Modifier.width(12.dp))
        Column {
            Text(
                text = "Cerquica Guard",
                style = MaterialTheme.typography.titleLarge,
                fontWeight = FontWeight.SemiBold,
                color = TextCream
            )
            Text(
                text = "Protección de batería 24/7 · Tapo P100 local",
                style = MaterialTheme.typography.bodySmall,
                color = TextMuted
            )
        }
    }
}

@Composable
private fun LiveStatusCard(
    liveState: GuardLiveState,
    protectionEnabled: Boolean,
    minPercent: Int,
    maxPercent: Int,
    onToggleProtection: (Boolean) -> Unit
) {
    val battery = liveState.battery
    val levelText = battery?.let { "${it.levelPercent}%" } ?: "--%"
    val chargeText = battery?.pluggedSourceLabel ?: "Leyendo batería..."
    val tempText = battery?.let { String.format(Locale.getDefault(), "%.1f °C", it.temperatureC) } ?: "-- °C"
    val isActive = liveState.serviceRunning && protectionEnabled

    Card(
        colors = CardDefaults.cardColors(containerColor = CardDark),
        border = BorderStroke(1.dp, BorderSubtle),
        shape = RoundedCornerShape(18.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(18.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        imageVector = if (battery?.isPlugged == true) {
                            Icons.Default.BatteryChargingFull
                        } else {
                            Icons.Default.BatteryStd
                        },
                        contentDescription = null,
                        tint = if (battery?.isPlugged == true) StatusGreen else AccentRose,
                        modifier = Modifier.size(42.dp)
                    )
                    Spacer(modifier = Modifier.width(10.dp))
                    Column {
                        Text(
                            text = levelText,
                            fontSize = 36.sp,
                            fontWeight = FontWeight.Bold,
                            color = TextCream,
                            lineHeight = 38.sp
                        )
                        Text(
                            text = "$chargeText · $tempText",
                            style = MaterialTheme.typography.bodyMedium,
                            color = TextMuted
                        )
                    }
                }

                StatusPill(
                    text = if (isActive) "Activo" else "Pausado",
                    color = if (isActive) StatusGreen else StatusAmber
                )
            }

            Spacer(modifier = Modifier.height(14.dp))
            HorizontalDivider(color = BorderSubtle)
            Spacer(modifier = Modifier.height(12.dp))

            val last = liveState.lastCommand
            val timeStr = if (last.timestampMs > 0L) {
                SimpleDateFormat("HH:mm:ss", Locale.getDefault()).format(Date(last.timestampMs))
            } else {
                "--:--"
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Último comando: ${last.action} ($timeStr)",
                    style = MaterialTheme.typography.bodySmall,
                    color = TextMuted
                )
                Text(
                    text = "Objetivo: $minPercent% – $maxPercent%",
                    style = MaterialTheme.typography.bodySmall,
                    color = AccentRose,
                    fontWeight = FontWeight.Medium
                )
            }
            Spacer(modifier = Modifier.height(4.dp))
            Text(
                text = last.result,
                style = MaterialTheme.typography.bodySmall,
                color = if (last.isError) StatusRed else TextCream
            )

            Spacer(modifier = Modifier.height(14.dp))
            Surface(
                color = SurfaceElevated,
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = "Activar protección de batería",
                            style = MaterialTheme.typography.titleSmall,
                            fontWeight = FontWeight.SemiBold,
                            color = TextCream
                        )
                        Text(
                            text = "Mantiene la carga entre $minPercent% y $maxPercent% en 2º plano",
                            style = MaterialTheme.typography.bodySmall,
                            color = TextMuted
                        )
                    }
                    Spacer(modifier = Modifier.width(12.dp))
                    Switch(
                        checked = protectionEnabled,
                        onCheckedChange = onToggleProtection,
                        colors = SwitchDefaults.colors(
                            checkedThumbColor = TextCream,
                            checkedTrackColor = AccentRose,
                            uncheckedThumbColor = TextMuted,
                            uncheckedTrackColor = BgDark
                        )
                    )
                }
            }
        }
    }
}

@Composable
private fun StatusPill(text: String, color: Color) {
    Surface(
        color = color.copy(alpha = 0.16f),
        border = BorderStroke(1.dp, color.copy(alpha = 0.5f)),
        shape = RoundedCornerShape(999.dp)
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(8.dp)
                    .clip(CircleShape)
                    .background(color)
            )
            Spacer(modifier = Modifier.width(6.dp))
            Text(
                text = text,
                style = MaterialTheme.typography.labelMedium,
                color = color,
                fontWeight = FontWeight.SemiBold
            )
        }
    }
}

@Composable
private fun TapoConfigCard(
    plugIp: String,
    onPlugIpChange: (String) -> Unit,
    tapoEmail: String,
    onTapoEmailChange: (String) -> Unit,
    tapoPassword: String,
    onTapoPasswordChange: (String) -> Unit,
    showPassword: Boolean,
    onTogglePasswordVisibility: () -> Unit,
    minPercent: Int,
    onMinChange: (Int) -> Unit,
    maxPercent: Int,
    onMaxChange: (Int) -> Unit,
    onSave: () -> Unit
) {
    val textFieldColors = OutlinedTextFieldDefaults.colors(
        focusedBorderColor = AccentRose,
        unfocusedBorderColor = BorderSubtle,
        focusedLabelColor = AccentRose,
        unfocusedLabelColor = TextMuted,
        focusedTextColor = TextCream,
        unfocusedTextColor = TextCream,
        cursorColor = AccentRose
    )

    Card(
        colors = CardDefaults.cardColors(containerColor = CardDark),
        border = BorderStroke(1.dp, BorderSubtle),
        shape = RoundedCornerShape(18.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Text(
                text = "Configuración del enchufe Tapo P100",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                color = TextCream
            )

            OutlinedTextField(
                value = plugIp,
                onValueChange = onPlugIpChange,
                label = { Text("IP local del enchufe") },
                placeholder = { Text("192.168.1.50", color = TextMuted.copy(alpha = 0.6f)) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                colors = textFieldColors,
                modifier = Modifier.fillMaxWidth()
            )

            OutlinedTextField(
                value = tapoEmail,
                onValueChange = onTapoEmailChange,
                label = { Text("Email de la cuenta Tapo") },
                placeholder = { Text("tu-correo@ejemplo.com", color = TextMuted.copy(alpha = 0.6f)) },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                colors = textFieldColors,
                modifier = Modifier.fillMaxWidth()
            )

            OutlinedTextField(
                value = tapoPassword,
                onValueChange = onTapoPasswordChange,
                label = { Text("Contraseña de la cuenta Tapo") },
                singleLine = true,
                visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                trailingIcon = {
                    IconButton(onClick = onTogglePasswordVisibility) {
                        Icon(
                            imageVector = if (showPassword) Icons.Default.VisibilityOff else Icons.Default.Visibility,
                            contentDescription = if (showPassword) "Ocultar contraseña" else "Mostrar contraseña",
                            tint = TextMuted
                        )
                    }
                },
                colors = textFieldColors,
                modifier = Modifier.fillMaxWidth()
            )

            Spacer(modifier = Modifier.height(2.dp))

            Column {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "Mínimo (encender enchufe)",
                        style = MaterialTheme.typography.bodyMedium,
                        color = TextCream
                    )
                    Text(
                        text = "$minPercent%",
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.Bold,
                        color = AccentRose
                    )
                }
                Slider(
                    value = minPercent.toFloat(),
                    onValueChange = { onMinChange(it.roundToInt()) },
                    valueRange = BatteryConfig.MIN_ALLOWED_LOWER.toFloat()..BatteryConfig.MAX_ALLOWED_LOWER.toFloat(),
                    colors = SliderDefaults.colors(
                        thumbColor = AccentRose,
                        activeTrackColor = AccentRose,
                        inactiveTrackColor = BorderSubtle
                    )
                )
            }

            Column {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(
                        text = "Máximo (apagar enchufe)",
                        style = MaterialTheme.typography.bodyMedium,
                        color = TextCream
                    )
                    Text(
                        text = "$maxPercent%",
                        style = MaterialTheme.typography.bodyMedium,
                        fontWeight = FontWeight.Bold,
                        color = AccentRose
                    )
                }
                Slider(
                    value = maxPercent.toFloat(),
                    onValueChange = { onMaxChange(it.roundToInt()) },
                    valueRange = BatteryConfig.MIN_ALLOWED_UPPER.toFloat()..BatteryConfig.MAX_ALLOWED_UPPER.toFloat(),
                    colors = SliderDefaults.colors(
                        thumbColor = AccentRose,
                        activeTrackColor = AccentRose,
                        inactiveTrackColor = BorderSubtle
                    )
                )
            }

            Button(
                onClick = onSave,
                colors = ButtonDefaults.buttonColors(
                    containerColor = AccentRose,
                    contentColor = TextCream
                ),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(Icons.Default.Save, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(modifier = Modifier.width(8.dp))
                Text("Guardar configuración", fontWeight = FontWeight.SemiBold)
            }
        }
    }
}

@Composable
private fun DiagnosticsCard(
    busyAction: String?,
    diagnosticMessage: String?,
    diagnosticIsError: Boolean,
    isIgnoringBatteryOpt: Boolean,
    showNotificationPermissionButton: Boolean,
    onTestConnection: () -> Unit,
    onTurnOn: () -> Unit,
    onTurnOff: () -> Unit,
    onRequestBatteryOptimization: () -> Unit,
    onRequestNotifications: () -> Unit
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = CardDark),
        border = BorderStroke(1.dp, BorderSubtle),
        shape = RoundedCornerShape(18.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(18.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text(
                text = "Diagnóstico y pruebas manuales",
                style = MaterialTheme.typography.titleMedium,
                fontWeight = FontWeight.SemiBold,
                color = TextCream
            )

            OutlinedButton(
                onClick = onTestConnection,
                enabled = busyAction == null,
                border = BorderStroke(1.dp, AccentRose),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = TextCream),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                if (busyAction == "Test") {
                    CircularProgressIndicator(
                        strokeWidth = 2.dp,
                        color = AccentRose,
                        modifier = Modifier.size(16.dp)
                    )
                } else {
                    Icon(Icons.Default.WifiFind, contentDescription = null, tint = AccentRose, modifier = Modifier.size(18.dp))
                }
                Spacer(modifier = Modifier.width(8.dp))
                Text("Probar conexión Tapo")
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Button(
                    onClick = onTurnOn,
                    enabled = busyAction == null,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = StatusGreen.copy(alpha = 0.22f),
                        contentColor = StatusGreen
                    ),
                    border = BorderStroke(1.dp, StatusGreen.copy(alpha = 0.5f)),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Default.Power, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Encender")
                }

                Button(
                    onClick = onTurnOff,
                    enabled = busyAction == null,
                    colors = ButtonDefaults.buttonColors(
                        containerColor = StatusRed.copy(alpha = 0.18f),
                        contentColor = StatusRed
                    ),
                    border = BorderStroke(1.dp, StatusRed.copy(alpha = 0.5f)),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.weight(1f)
                ) {
                    Icon(Icons.Default.PowerOff, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(6.dp))
                    Text("Apagar")
                }
            }

            if (diagnosticMessage != null) {
                Surface(
                    color = if (diagnosticIsError) StatusRed.copy(alpha = 0.14f) else StatusGreen.copy(alpha = 0.14f),
                    border = BorderStroke(
                        1.dp,
                        if (diagnosticIsError) StatusRed.copy(alpha = 0.45f) else StatusGreen.copy(alpha = 0.45f)
                    ),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text(
                        text = diagnosticMessage,
                        style = MaterialTheme.typography.bodySmall,
                        color = if (diagnosticIsError) StatusRed else TextCream,
                        modifier = Modifier.padding(12.dp)
                    )
                }
            }

            HorizontalDivider(color = BorderSubtle, modifier = Modifier.padding(vertical = 2.dp))

            OutlinedButton(
                onClick = onRequestBatteryOptimization,
                border = BorderStroke(1.dp, if (isIgnoringBatteryOpt) StatusGreen.copy(alpha = 0.5f) else BorderSubtle),
                colors = ButtonDefaults.outlinedButtonColors(
                    contentColor = if (isIgnoringBatteryOpt) StatusGreen else TextCream
                ),
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth()
            ) {
                Icon(
                    imageVector = Icons.Default.CheckCircle,
                    contentDescription = null,
                    tint = if (isIgnoringBatteryOpt) StatusGreen else StatusAmber,
                    modifier = Modifier.size(18.dp)
                )
                Spacer(modifier = Modifier.width(8.dp))
                Text(
                    if (isIgnoringBatteryOpt) {
                        "Optimización de batería desactivada ✓"
                    } else {
                        "Desactivar optimización de batería"
                    }
                )
            }

            if (showNotificationPermissionButton) {
                OutlinedButton(
                    onClick = onRequestNotifications,
                    border = BorderStroke(1.dp, StatusAmber.copy(alpha = 0.6f)),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = StatusAmber),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Icon(Icons.Default.NotificationsActive, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(modifier = Modifier.width(8.dp))
                    Text("Solicitar permiso de notificaciones")
                }
            }
        }
    }
}

@Composable
private fun RecentLogsCard(
    logs: List<GuardLogEntry>,
    onClear: () -> Unit
) {
    Card(
        colors = CardDefaults.cardColors(containerColor = CardDark),
        border = BorderStroke(1.dp, BorderSubtle),
        shape = RoundedCornerShape(18.dp),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(modifier = Modifier.padding(18.dp)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Registro reciente (${logs.size}/50)",
                    style = MaterialTheme.typography.titleMedium,
                    fontWeight = FontWeight.SemiBold,
                    color = TextCream
                )
                if (logs.isNotEmpty()) {
                    TextButton(onClick = onClear) {
                        Icon(
                            Icons.Default.DeleteOutline,
                            contentDescription = null,
                            tint = TextMuted,
                            modifier = Modifier.size(16.dp)
                        )
                        Spacer(modifier = Modifier.width(4.dp))
                        Text("Limpiar", color = TextMuted)
                    }
                }
            }

            Spacer(modifier = Modifier.height(6.dp))

            if (logs.isEmpty()) {
                Text(
                    text = "Todavía no hay eventos registrados.",
                    style = MaterialTheme.typography.bodySmall,
                    color = TextMuted
                )
            } else {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    logs.forEach { entry ->
                        Text(
                            text = entry.formatLine(),
                            style = MaterialTheme.typography.bodySmall.copy(
                                fontFamily = FontFamily.Monospace,
                                fontSize = 11.5.sp
                            ),
                            color = if (entry.isError) StatusRed else TextCream.copy(alpha = 0.9f)
                        )
                    }
                }
            }
        }
    }
}

private fun checkIgnoringBatteryOptimizations(context: Context): Boolean {
    val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
    return pm.isIgnoringBatteryOptimizations(context.packageName)
}

private fun checkNotificationPermission(context: Context): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) return true
    return ContextCompat.checkSelfPermission(
        context,
        Manifest.permission.POST_NOTIFICATIONS
    ) == PackageManager.PERMISSION_GRANTED
}

@SuppressLint("BatteryLife")
private fun requestIgnoreBatteryOptimizations(context: Context) {
    try {
        val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
            data = Uri.parse("package:${context.packageName}")
        }
        context.startActivity(intent)
    } catch (_: Exception) {
        try {
            context.startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        } catch (_: Exception) {
            context.startActivity(
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                    data = Uri.parse("package:${context.packageName}")
                }
            )
        }
    }
}
