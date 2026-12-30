package com.derap.navigation

import android.Manifest
import android.app.Activity
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.view.WindowManager
import android.webkit.JavascriptInterface
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat

/**
 * Jambatan JavascriptInterface `window.AndroidNotifier` untuk Derap Navigasi.
 *
 * Contoh panggilan dari aplikasi web:
 *   if (window.AndroidNotifier) {
 *     window.AndroidNotifier.showNotification("Tajuk Notifikasi", "Mesej notifikasi anda di sini");
 *   }
 */
class AndroidNotifier(private val context: Context) {

    companion object {
        const val ALERT_CHANNEL_ID = "derap_navigation_alerts"
        const val ALERT_CHANNEL_NAME = "Makluman Derap Navigasi"
        const val ALERT_CHANNEL_DESC = "Notifikasi selekoh, amaran cuaca, laluan pantas & ketibaan destinasi Derap"

        const val LIVE_CHANNEL_ID = "derap_live_navigation"
        const val LIVE_CHANNEL_NAME = "Navigasi Langsung Derap"
        const val LIVE_CHANNEL_DESC = "Status arah laluan dan ETA semasa memandu di notification shade"

        private const val LIVE_NOTIFICATION_ID = 4096
        private var alertNotificationIdSeed = 5000
    }

    init {
        ensureNotificationChannels()
    }

    private fun ensureNotificationChannels() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as? NotificationManager
                ?: return

            val alertChannel = NotificationChannel(
                ALERT_CHANNEL_ID,
                ALERT_CHANNEL_NAME,
                NotificationManager.IMPORTANCE_HIGH
            ).apply {
                description = ALERT_CHANNEL_DESC
                enableVibration(true)
                enableLights(true)
                setShowBadge(true)
                lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
            }
            manager.createNotificationChannel(alertChannel)

            val liveChannel = NotificationChannel(
                LIVE_CHANNEL_ID,
                LIVE_CHANNEL_NAME,
                NotificationManager.IMPORTANCE_LOW
            ).apply {
                description = LIVE_CHANNEL_DESC
                enableVibration(false)
                setSound(null, null)
                setShowBadge(false)
                lockscreenVisibility = NotificationCompat.VISIBILITY_PUBLIC
            }
            manager.createNotificationChannel(liveChannel)
        }
    }

    private fun hasPostNotificationPermission(): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        }
        return true
    }

    private fun createLaunchPendingIntent(): PendingIntent? {
        val launchIntent = context.packageManager.getLaunchIntentForPackage(context.packageName)
            ?: Intent(context, MainActivity::class.java)
        launchIntent.flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        val flags = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        } else {
            PendingIntent.FLAG_UPDATE_CURRENT
        }
        return PendingIntent.getActivity(context, 0, launchIntent, flags)
    }

    /**
     * Memaparkan notifikasi pop-up (heads-up seperti WhatsApp) di ruangan notification shade Android.
     */
    @JavascriptInterface
    fun showNotification(title: String?, message: String?) {
        ensureNotificationChannels()
        if (!hasPostNotificationPermission()) return

        val safeTitle = title?.trim().takeUnless { it.isNullOrEmpty() } ?: "Derap Navigasi"
        val safeMessage = message?.trim().takeUnless { it.isNullOrEmpty() }
            ?: "Kemas kini perjalanan Derap tersedia."

        val iconRes = context.applicationInfo.icon.takeIf { it != 0 }
            ?: android.R.drawable.ic_dialog_map

        val builder = NotificationCompat.Builder(context, ALERT_CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle(safeTitle)
            .setContentText(safeMessage)
            .setStyle(NotificationCompat.BigTextStyle().bigText(safeMessage))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)

        createLaunchPendingIntent()?.let { builder.setContentIntent(it) }

        val notifId = synchronized(AndroidNotifier::class.java) {
            alertNotificationIdSeed = if (alertNotificationIdSeed >= 5999) 5000 else alertNotificationIdSeed + 1
            alertNotificationIdSeed
        }

        try {
            NotificationManagerCompat.from(context).notify(notifId, builder.build())
        } catch (_: SecurityException) {
            // Diabaikan jika pengguna menolak kebenaran POST_NOTIFICATIONS
        }
    }

    /**
     * Mengemas kini notifikasi navigasi langsung (pinned/ongoing tanpa bunyi berulang) di notification shade.
     */
    @JavascriptInterface
    fun updateNavigationNotification(title: String?, message: String?) {
        ensureNotificationChannels()
        if (!hasPostNotificationPermission()) return

        val safeTitle = title?.trim().takeUnless { it.isNullOrEmpty() } ?: "Derap • Navigasi Aktif"
        val safeMessage = message?.trim().takeUnless { it.isNullOrEmpty() }
            ?: "Mengikuti laluan destinasi semasa"

        val iconRes = context.applicationInfo.icon.takeIf { it != 0 }
            ?: android.R.drawable.ic_dialog_map

        val builder = NotificationCompat.Builder(context, LIVE_CHANNEL_ID)
            .setSmallIcon(iconRes)
            .setContentTitle(safeTitle)
            .setContentText(safeMessage)
            .setStyle(NotificationCompat.BigTextStyle().bigText(safeMessage))
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setCategory(NotificationCompat.CATEGORY_NAVIGATION)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)

        createLaunchPendingIntent()?.let { builder.setContentIntent(it) }

        try {
            NotificationManagerCompat.from(context).notify(LIVE_NOTIFICATION_ID, builder.build())
        } catch (_: SecurityException) {
            // Diabaikan jika pengguna menolak kebenaran POST_NOTIFICATIONS
        }
    }

    /**
     * Memadamkan notifikasi navigasi langsung apabila pengguna menamatkan navigasi.
     */
    @JavascriptInterface
    fun clearNavigationNotification() {
        try {
            NotificationManagerCompat.from(context).cancel(LIVE_NOTIFICATION_ID)
        } catch (_: Exception) {
            // Abaikan
        }
    }

    @JavascriptInterface
    fun isNotificationSupported(): Boolean {
        return hasPostNotificationPermission() &&
            NotificationManagerCompat.from(context).areNotificationsEnabled()
    }

    /**
     * Tetapkan mod Always-On Display (skrin sentiasa hidup) pada tetingkap Android.
     */
    @JavascriptInterface
    fun setKeepScreenOn(enabled: Boolean) {
        val activity = context as? Activity ?: return
        activity.runOnUiThread {
            if (enabled) {
                activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            } else {
                activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            }
        }
    }
}
