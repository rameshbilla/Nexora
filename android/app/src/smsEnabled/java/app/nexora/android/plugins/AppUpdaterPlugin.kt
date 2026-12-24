package app.nexora.android.plugins

import android.app.PendingIntent
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * In-app updates for the sideloaded build (`smsEnabled` flavour; the Play build updates through Play).
 * Downloads the new APK inside the app (progress events), checks it is Nexora and newer than this
 * version, then hands it to Android's PackageInstaller. Android still checks the APK is signed with
 * the same key as the installed app, so a tampered file cannot replace it.
 *
 * Android asks once for "Install unknown apps" for Nexora. On Android 12+, once Nexora has installed
 * an update itself, later updates can install without a confirmation tap; otherwise Android shows
 * its own "Update" dialog.
 */
@CapacitorPlugin(name = "NexoraAppUpdater")
class AppUpdaterPlugin : Plugin() {

    companion object {
        const val ACTION_STATUS = "app.nexora.android.UPDATE_STATUS"
        @Volatile var instance: AppUpdaterPlugin? = null
    }

    @Volatile private var pending: PluginCall? = null
    @Volatile private var busy = false

    override fun load() {
        instance = this
    }

    private fun allowed(): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O || context.packageManager.canRequestPackageInstalls()

    @PluginMethod
    fun canInstall(call: PluginCall) {
        call.resolve(JSObject().put("allowed", allowed()))
    }

    /** Opens Android's "Install unknown apps" switch for Nexora; resolves when the user comes back. */
    @PluginMethod
    fun openInstallSettings(call: PluginCall) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            call.resolve(JSObject().put("allowed", true))
            return
        }
        val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.packageName))
        startActivityForResult(call, intent, "settingsResult")
    }

    @ActivityCallback
    private fun settingsResult(call: PluginCall?, @Suppress("UNUSED_PARAMETER") result: ActivityResult) {
        call?.resolve(JSObject().put("allowed", allowed()))
    }

    /**
     * Downloads and installs. Emits "progress" { stage: download|verify|install|confirm, percent }.
     * Resolves { status: "installed" } (usually the app is closed by Android first) or rejects.
     */
    @PluginMethod
    fun install(call: PluginCall) {
        val url = call.getString("url")
        if (url == null || !trustedUrl(url)) {
            call.reject("This update link is not from Nexora.", "bad_url")
            return
        }
        if (!allowed()) {
            call.reject("Allow Nexora to install updates first.", "permission")
            return
        }
        if (busy) {
            call.reject("An update is already in progress.", "busy")
            return
        }
        busy = true
        Thread {
            try {
                val dir = File(context.cacheDir, "updates").apply { mkdirs() }
                dir.listFiles()?.forEach { it.delete() }
                val apk = File(dir, "nexora-update.apk")
                download(url, apk)
                progress("verify", 100)
                verify(apk)
                progress("install", 100)
                commit(apk, call)
            } catch (e: Exception) {
                busy = false
                call.reject(e.message ?: "The update could not be installed.", "failed")
            }
        }.start()
    }

    /** Only the app's own release storage (Supabase bucket `app-releases`) over HTTPS. */
    private fun trustedUrl(url: String): Boolean {
        val u = Uri.parse(url)
        val host = u.host ?: return false
        val path = u.path ?: return false
        return u.scheme == "https" && host.endsWith(".supabase.co") && path.contains("/app-releases/") && path.endsWith(".apk")
    }

    private fun progress(stage: String, percent: Int) {
        notifyListeners("progress", JSObject().put("stage", stage).put("percent", percent))
    }

    private fun download(url: String, to: File) {
        val conn = (URL(url).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 30_000
            instanceFollowRedirects = true
        }
        try {
            if (conn.responseCode != HttpURLConnection.HTTP_OK) throw Exception("Download failed (${conn.responseCode}). Check your internet and try again.")
            val total = conn.contentLengthLong
            var read = 0L
            var last = -1
            conn.inputStream.use { input ->
                to.outputStream().use { out ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        out.write(buf, 0, n)
                        read += n
                        if (total > 0) {
                            val p = ((read * 100) / total).toInt()
                            if (p != last) { last = p; progress("download", p) }
                        }
                    }
                }
            }
            if (total > 0 && read != total) throw Exception("The download was interrupted. Try again.")
        } finally {
            conn.disconnect()
        }
    }

    @Suppress("DEPRECATION")
    private fun versionCode(info: PackageInfo): Long =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode.toLong()

    private fun verify(apk: File) {
        val pm = context.packageManager
        val file = pm.getPackageArchiveInfo(apk.path, 0) ?: throw Exception("The downloaded file is not a valid app.")
        if (file.packageName != context.packageName) throw Exception("The downloaded file is not Nexora.")
        val current = pm.getPackageInfo(context.packageName, 0)
        if (versionCode(file) <= versionCode(current)) throw Exception("You already have this version.")
    }

    private fun commit(apk: File, call: PluginCall) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
            setAppPackageName(context.packageName)
            setSize(apk.length())
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED)
        }
        val id = installer.createSession(params)
        installer.openSession(id).use { session ->
            apk.inputStream().use { input ->
                session.openWrite("base.apk", 0, apk.length()).use { out ->
                    input.copyTo(out)
                    session.fsync(out)
                }
            }
            val intent = Intent(context, UpdateStatusReceiver::class.java).setAction(ACTION_STATUS)
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) PendingIntent.FLAG_MUTABLE else 0)
            pending = call
            session.commit(PendingIntent.getBroadcast(context, id, intent, flags).intentSender)
        }
    }

    /** From UpdateStatusReceiver: Android's answer for the install session. */
    fun onStatus(status: Int, message: String?, confirm: Intent?) {
        when (status) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                progress("confirm", 100)
                if (confirm != null) {
                    confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    (activity ?: context).startActivity(confirm)
                }
            }
            PackageInstaller.STATUS_SUCCESS -> {
                busy = false
                pending?.resolve(JSObject().put("status", "installed"))
                pending = null
            }
            else -> {
                busy = false
                val text = if (status == PackageInstaller.STATUS_FAILURE_ABORTED) "Update cancelled." else (message ?: "The update could not be installed.")
                pending?.reject(text, if (status == PackageInstaller.STATUS_FAILURE_ABORTED) "cancelled" else "failed")
                pending = null
            }
        }
    }
}
