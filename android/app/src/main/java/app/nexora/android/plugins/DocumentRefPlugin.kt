package app.nexora.android.plugins

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.DocumentsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin

/**
 * Personal Vault: keeps REFERENCES to the user's own files, never copies.
 *
 * - pick: Android's document picker (Storage Access Framework) or the photo picker. The user
 *   chooses existing files in Files, Downloads, Google Drive, OneDrive, Gallery... We take a
 *   persistable READ permission when the provider allows it and return the content URI plus
 *   the metadata the provider exposes. Nothing is read, copied, renamed, moved or changed.
 * - capture: the camera app saves a new photo into the user's own Pictures/Nexora folder
 *   (Android 10+); we keep a reference to it, like any other picked file.
 * - open: hands the URI to whatever viewer the user has (ACTION_VIEW, read-only grant).
 * - check: is the reference still usable? (permission held, file still listed by its provider).
 *   Uses a metadata query only, so cloud files are never downloaded to check them.
 * - release: gives back the persisted permission when the user removes a reference.
 *   The original file is never deleted.
 */
@CapacitorPlugin(name = "NexoraDocRef")
class DocumentRefPlugin : Plugin() {

    @PluginMethod
    fun pick(call: PluginCall) {
        val source = call.getString("source") ?: "files"
        val multiple = call.getBoolean("multiple", false) ?: false
        val intent = if (source == "gallery" && Build.VERSION.SDK_INT >= 33) {
            Intent(MediaStore.ACTION_PICK_IMAGES).apply {
                if (multiple) putExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, 10)
            }
        } else {
            Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                if (source == "gallery") {
                    type = "image/*"
                } else {
                    type = "*/*"
                    putExtra(Intent.EXTRA_MIME_TYPES, arrayOf("application/pdf", "image/*", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "text/plain"))
                }
                putExtra(Intent.EXTRA_ALLOW_MULTIPLE, multiple)
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
            }
        }
        try {
            startActivityForResult(call, intent, "onPicked")
        } catch (e: ActivityNotFoundException) {
            call.reject("No file picker is available on this phone.", "no_picker")
        }
    }

    @ActivityCallback
    private fun onPicked(call: PluginCall, result: ActivityResult) {
        val data = result.data
        if (result.resultCode != Activity.RESULT_OK || data == null) {
            call.resolve(JSObject().put("items", JSArray()))
            return
        }
        val uris = ArrayList<Uri>()
        val clip = data.clipData
        if (clip != null) for (i in 0 until clip.itemCount) clip.getItemAt(i).uri?.let { uris.add(it) }
        else data.data?.let { uris.add(it) }
        val items = JSArray()
        for (uri in uris.distinct()) {
            val persisted = try {
                context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
                true
            } catch (e: SecurityException) {
                false // provider does not offer lasting access: usable until the app restarts
            }
            items.put(describe(uri, persisted, false))
        }
        call.resolve(JSObject().put("items", items))
    }

    private var pendingCapture: Uri? = null

    @PluginMethod
    fun capture(call: PluginCall) {
        if (Build.VERSION.SDK_INT < 29) {
            call.reject("Taking a photo here needs Android 10 or newer. Take it with the camera app, then choose it from the gallery.", "unsupported")
            return
        }
        val values = ContentValues().apply {
            put(MediaStore.Images.Media.DISPLAY_NAME, "Nexora_${System.currentTimeMillis()}.jpg")
            put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg")
            put(MediaStore.Images.Media.RELATIVE_PATH, "${Environment.DIRECTORY_PICTURES}/Nexora")
        }
        val uri = try {
            context.contentResolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
        } catch (e: Exception) {
            null
        }
        if (uri == null) {
            call.reject("Could not prepare the photo.", "capture_failed")
            return
        }
        pendingCapture = uri
        val intent = Intent(MediaStore.ACTION_IMAGE_CAPTURE).apply {
            putExtra(MediaStore.EXTRA_OUTPUT, uri)
            addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        try {
            startActivityForResult(call, intent, "onCaptured")
        } catch (e: ActivityNotFoundException) {
            context.contentResolver.delete(uri, null, null)
            pendingCapture = null
            call.reject("No camera app is available.", "no_camera")
        }
    }

    @ActivityCallback
    private fun onCaptured(call: PluginCall, result: ActivityResult) {
        val uri = pendingCapture
        pendingCapture = null
        if (uri == null) {
            call.resolve(JSObject().put("items", JSArray()))
            return
        }
        if (result.resultCode != Activity.RESULT_OK) {
            // Cancelled: remove the empty placeholder we created (never a user's existing file).
            try { context.contentResolver.delete(uri, null, null) } catch (_: Exception) {}
            call.resolve(JSObject().put("items", JSArray()))
            return
        }
        call.resolve(JSObject().put("items", JSArray().put(describe(uri, true, true))))
    }

    /**
     * Shares the user's own files (and optional link text) through Android's share sheet.
     * The receiving app gets a temporary read grant to the original file; nothing is copied.
     * Files that can no longer be read are skipped and counted.
     */
    @PluginMethod
    fun share(call: PluginCall) {
        val arr = call.getArray("uris") ?: JSArray()
        val uris = ArrayList<Uri>()
        val types = HashSet<String>()
        var skipped = 0
        for (i in 0 until arr.length()) {
            val uri = try { Uri.parse(arr.getString(i)) } catch (e: Exception) { null }
            if (uri == null || uri.scheme != "content" || statusOf(uri) != "available") { skipped++; continue }
            uris.add(uri)
            types.add(safeType(uri) ?: "*/*")
        }
        val text = call.getString("text")?.takeIf { it.isNotBlank() }
        if (uris.isEmpty() && text == null) {
            call.resolve(JSObject().put("shared", 0).put("skipped", skipped))
            return
        }
        val type = when {
            uris.isEmpty() -> "text/plain"
            types.size == 1 -> types.first()
            types.all { it.startsWith("image/") } -> "image/*"
            else -> "*/*"
        }
        val intent = Intent(if (uris.size > 1) Intent.ACTION_SEND_MULTIPLE else Intent.ACTION_SEND).apply {
            this.type = type
            if (uris.size > 1) putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris)
            else if (uris.size == 1) putExtra(Intent.EXTRA_STREAM, uris[0])
            if (uris.isNotEmpty()) {
                clipData = android.content.ClipData.newRawUri("", uris[0]).also { c -> uris.drop(1).forEach { c.addItem(android.content.ClipData.Item(it)) } }
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            text?.let { putExtra(Intent.EXTRA_TEXT, it) }
            call.getString("title")?.let { putExtra(Intent.EXTRA_SUBJECT, it) }
        }
        try {
            activity.startActivity(Intent.createChooser(intent, "Share").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            call.resolve(JSObject().put("shared", uris.size).put("skipped", skipped))
        } catch (e: Exception) {
            call.reject("Could not open the share sheet.")
        }
    }

    @PluginMethod
    fun open(call: PluginCall) {
        val uri = parse(call) ?: return
        val status = statusOf(uri)
        if (status != "available") {
            call.resolve(JSObject().put("status", status))
            return
        }
        val mime = call.getString("mimeType") ?: safeType(uri) ?: "*/*"
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, mime)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        try {
            activity.startActivity(Intent.createChooser(intent, "Open with").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            call.resolve(JSObject().put("status", "available"))
        } catch (e: ActivityNotFoundException) {
            call.resolve(JSObject().put("status", "no_viewer"))
        } catch (e: SecurityException) {
            call.resolve(JSObject().put("status", "permission_required"))
        }
    }

    @PluginMethod
    fun check(call: PluginCall) {
        val uri = parse(call) ?: return
        call.resolve(JSObject().put("status", statusOf(uri)))
    }

    /**
     * locate: a readable place for the file ("Internal storage/DCIM/Camera/IMG_1.jpg"), worked out
     * on the phone from the reference and the provider's metadata. Shown to the user only; it is
     * never stored or sent anywhere. null when the provider does not reveal a folder.
     */
    @PluginMethod
    fun locate(call: PluginCall) {
        val uri = parse(call) ?: return
        call.resolve(JSObject().put("path", pathOf(uri)))
    }

    @PluginMethod
    fun release(call: PluginCall) {
        val uri = parse(call) ?: return
        try {
            context.contentResolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
        } catch (_: Exception) {
            // Nothing held (or already gone): fine.
        }
        call.resolve()
    }

    @PluginMethod
    fun device(call: PluginCall) {
        call.resolve(JSObject().put("label", "${Build.MANUFACTURER} ${Build.MODEL}".trim().take(60)).put("sdk", Build.VERSION.SDK_INT))
    }

    // ------------------------------------------------------------------ helpers

    private fun parse(call: PluginCall): Uri? {
        val raw = call.getString("uri")
        if (raw.isNullOrBlank() || !raw.startsWith("content://")) {
            call.reject("Not a phone document reference.", "invalid_reference")
            return null
        }
        return Uri.parse(raw)
    }

    /**
     * available: permission held and the provider still lists the file.
     * permission_required: the provider refuses us (permission revoked or never persisted).
     * unavailable: the file was deleted / moved, or its provider (e.g. a cloud app) is gone.
     */
    private fun statusOf(uri: Uri): String {
        return try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
                if (c.moveToFirst()) "available" else "unavailable"
            } ?: "unavailable"
        } catch (e: SecurityException) {
            "permission_required"
        } catch (e: IllegalArgumentException) {
            "unavailable"
        } catch (e: Exception) {
            "unavailable"
        }
    }

    private fun pathOf(uri: Uri): String? {
        val authority = uri.authority ?: ""
        val docId = try { if (DocumentsContract.isDocumentUri(context, uri)) DocumentsContract.getDocumentId(uri) else null } catch (_: Exception) { null }
        // Files app / SD card: the document id is "<volume>:<path>".
        if (authority == "com.android.externalstorage.documents" && docId != null) {
            val volume = docId.substringBefore(':')
            val rel = docId.substringAfter(':', "")
            return (if (volume.equals("primary", true)) "Internal storage" else "SD card") + if (rel.isNotEmpty()) "/$rel" else ""
        }
        if (authority == "com.android.providers.downloads.documents" && docId != null && docId.startsWith("raw:")) {
            return readable(docId.removePrefix("raw:"))
        }
        var name: String? = null
        var folder: String? = null
        var data: String? = null
        try {
            val cols = mutableListOf(OpenableColumns.DISPLAY_NAME)
            context.contentResolver.query(uri, null, null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    fun col(n: String): String? { val i = c.getColumnIndex(n); return if (i >= 0 && !c.isNull(i)) c.getString(i) else null }
                    name = col(cols[0])
                    if (Build.VERSION.SDK_INT >= 29) folder = col(MediaStore.MediaColumns.RELATIVE_PATH)
                    @Suppress("DEPRECATION")
                    data = col(MediaStore.MediaColumns.DATA)
                }
            }
        } catch (_: Exception) {
            // The provider refused a full query; fall back to what the reference says.
        }
        data?.let { if (it.startsWith("/")) return readable(it) }
        if (folder != null) return "Internal storage/" + folder!!.trimEnd('/') + (name?.let { "/$it" } ?: "")
        val place = when (providerOf(authority)) {
            "downloads" -> "Downloads"
            "google_drive" -> "Google Drive"
            "onedrive" -> "OneDrive"
            "dropbox" -> "Dropbox"
            "gallery" -> "Gallery"
            else -> null
        } ?: return null
        return place + (name?.let { " · $it" } ?: "")
    }

    private fun readable(abs: String): String {
        val root = try { Environment.getExternalStorageDirectory().absolutePath } catch (_: Exception) { "/storage/emulated/0" }
        return when {
            abs.startsWith(root) -> "Internal storage" + abs.removePrefix(root)
            abs.startsWith("/storage/") -> "SD card/" + abs.removePrefix("/storage/").substringAfter('/')
            else -> abs
        }
    }

    private fun safeType(uri: Uri): String? = try { context.contentResolver.getType(uri) } catch (_: Exception) { null }

    private fun describe(uri: Uri, persisted: Boolean, captured: Boolean): JSObject {
        var name: String? = null
        var size: Long? = null
        try {
            context.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    val ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                    val si = c.getColumnIndex(OpenableColumns.SIZE)
                    if (ni >= 0 && !c.isNull(ni)) name = c.getString(ni)
                    if (si >= 0 && !c.isNull(si)) size = c.getLong(si)
                }
            }
        } catch (_: Exception) {
            // Some providers expose no metadata; the reference still works.
        }
        val authority = uri.authority ?: ""
        return JSObject()
            .put("uri", uri.toString())
            .put("authority", authority)
            .put("provider", if (captured) "camera" else providerOf(authority))
            .put("name", name)
            .put("size", size)
            .put("mimeType", safeType(uri))
            .put("persisted", persisted)
    }

    private fun providerOf(authority: String): String = when {
        authority.startsWith("com.google.android.apps.docs") -> "google_drive"
        authority == "com.android.providers.media.documents" || authority == "media" || authority.contains("photopicker") || authority.startsWith("com.google.android.apps.photos") -> "gallery"
        authority == "com.android.externalstorage.documents" -> "files"
        authority == "com.android.providers.downloads.documents" -> "downloads"
        authority.startsWith("com.microsoft.skydrive") -> "onedrive"
        authority.startsWith("com.dropbox") -> "dropbox"
        else -> "other_provider"
    }
}
