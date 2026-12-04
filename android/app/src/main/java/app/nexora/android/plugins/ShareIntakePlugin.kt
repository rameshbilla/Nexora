package app.nexora.android.plugins

import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.File
import java.util.UUID

/**
 * Receives "Share to Nexora" (ACTION_SEND) from any app. Text (e.g. a bank SMS the user
 * chose to share) is passed to the web layer for on-device parsing. Files are copied into
 * the app's private cache, size-limited, and passed as a path. No SMS permission is used.
 */
@CapacitorPlugin(name = "NexoraShareIntake")
class ShareIntakePlugin : Plugin() {

    private var pending: JSObject? = null
    private val maxBytes = 20L * 1024 * 1024
    private val allowedTypes = setOf("application/pdf", "image/jpeg", "image/png", "text/csv")

    override fun load() {
        activity.intent?.let { pending = toPayload(it) }
    }

    override fun handleOnNewIntent(intent: Intent) {
        super.handleOnNewIntent(intent)
        toPayload(intent)?.let { notifyListeners("shared", it, true) }
    }

    @PluginMethod
    fun consume(call: PluginCall) {
        val result = JSObject()
        result.put("payload", pending)
        pending = null
        activity.intent?.action = null // do not re-deliver on configuration change
        call.resolve(result)
    }

    private fun toPayload(intent: Intent): JSObject? {
        if (intent.action != Intent.ACTION_SEND) return null
        val type = intent.type ?: return null
        if (type == "text/plain") {
            val text = intent.getStringExtra(Intent.EXTRA_TEXT)?.take(4000) ?: return null
            return JSObject().put("kind", "text").put("text", text)
        }
        if (type !in allowedTypes && !type.startsWith("image/")) return null
        @Suppress("DEPRECATION")
        val uri = intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM) ?: return null
        val copied = copyToCache(uri) ?: return null
        return JSObject()
            .put("kind", "file")
            .put("fileUri", copied.first)
            .put("fileName", copied.second)
            .put("mimeType", type)
    }

    private fun copyToCache(uri: Uri): Pair<String, String>? {
        val resolver = context.contentResolver
        var name = "shared-file"
        var size = -1L
        resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
            if (c.moveToFirst()) {
                name = c.getString(0) ?: name
                size = if (c.isNull(1)) -1 else c.getLong(1)
            }
        }
        if (size > maxBytes) return null
        val dir = File(context.cacheDir, "shared").apply { mkdirs() }
        val out = File(dir, UUID.randomUUID().toString())
        var written = 0L
        resolver.openInputStream(uri)?.use { input ->
            out.outputStream().use { output ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    written += n
                    if (written > maxBytes) {
                        out.delete(); return null
                    }
                    output.write(buf, 0, n)
                }
            }
        } ?: return null
        return Pair(out.absolutePath, name.replace(Regex("[^\\w. -]"), "_").take(120))
    }
}
