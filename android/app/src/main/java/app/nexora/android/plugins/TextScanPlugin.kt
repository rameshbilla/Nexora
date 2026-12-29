package app.nexora.android.plugins

import android.graphics.BitmapFactory
import android.util.Base64
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions

/**
 * Reads printed text (a medicine label) from a photo ON THE DEVICE with ML Kit: the photo never
 * leaves the phone. The recogniser comes from Google Play services, which downloads its model once.
 */
@CapacitorPlugin(name = "NexoraTextScan")
class TextScanPlugin : Plugin() {

    @PluginMethod
    fun recognize(call: PluginCall) {
        val data = call.getString("base64")
        if (data.isNullOrBlank()) {
            call.reject("No photo", "empty")
            return
        }
        val bitmap = try {
            val bytes = Base64.decode(data, Base64.DEFAULT)
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
        } catch (e: IllegalArgumentException) {
            null
        }
        if (bitmap == null) {
            call.reject("This photo could not be read", "unreadable")
            return
        }
        val recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        recognizer.process(InputImage.fromBitmap(bitmap, 0))
            .addOnSuccessListener { result ->
                // One printed line per line, in reading order inside each block.
                val text = result.textBlocks.flatMap { it.lines }.joinToString("\n") { it.text }
                call.resolve(JSObject().put("text", text))
            }
            .addOnFailureListener { e -> call.reject(e.message ?: "Reading the photo failed", "failed") }
            .addOnCompleteListener { recognizer.close() }
    }
}
