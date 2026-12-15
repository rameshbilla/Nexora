package app.nexora.android.plugins

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.mlkit.common.model.DownloadConditions
import com.google.mlkit.common.model.RemoteModelManager
import com.google.mlkit.nl.languageid.LanguageIdentification
import com.google.mlkit.nl.translate.TranslateLanguage
import com.google.mlkit.nl.translate.TranslateRemoteModel
import com.google.mlkit.nl.translate.Translation
import com.google.mlkit.nl.translate.TranslatorOptions

/**
 * Translates message text ON THE DEVICE with ML Kit: the text never leaves the phone. The first
 * translation into a language downloads that language's model (about 30 MB) once; after that it
 * works offline. The source language is detected unless the app passes one.
 */
@CapacitorPlugin(name = "NexoraTranslate")
class TranslatePlugin : Plugin() {

    @PluginMethod
    fun translate(call: PluginCall) {
        val text = call.getString("text")?.take(5000)
        val target = call.getString("target")?.let { TranslateLanguage.fromLanguageTag(it) }
        if (text.isNullOrBlank()) {
            call.reject("Nothing to translate", "empty")
            return
        }
        if (target == null) {
            call.reject("This language is not supported", "unsupported")
            return
        }
        val given = call.getString("source")?.let { TranslateLanguage.fromLanguageTag(it) }
        if (given != null) {
            run(call, text, given, target)
            return
        }
        LanguageIdentification.getClient()
            .identifyLanguage(text)
            .addOnSuccessListener { tag ->
                // "und" = could not tell; bank alerts are almost always English.
                val source = if (tag == "und") TranslateLanguage.ENGLISH else TranslateLanguage.fromLanguageTag(tag) ?: TranslateLanguage.ENGLISH
                run(call, text, source, target)
            }
            .addOnFailureListener { run(call, text, TranslateLanguage.ENGLISH, target) }
    }

    /** Whether the model for a language is already on the phone (no download needed). */
    @PluginMethod
    fun isDownloaded(call: PluginCall) {
        val lang = call.getString("language")?.let { TranslateLanguage.fromLanguageTag(it) }
        if (lang == null) {
            call.resolve(JSObject().put("downloaded", false))
            return
        }
        RemoteModelManager.getInstance()
            .isModelDownloaded(TranslateRemoteModel.Builder(lang).build())
            .addOnSuccessListener { call.resolve(JSObject().put("downloaded", it)) }
            .addOnFailureListener { call.resolve(JSObject().put("downloaded", false)) }
    }

    private fun run(call: PluginCall, text: String, source: String, target: String) {
        if (source == target) {
            call.resolve(JSObject().put("text", text).put("source", source).put("same", true))
            return
        }
        val translator = Translation.getClient(
            TranslatorOptions.Builder().setSourceLanguage(source).setTargetLanguage(target).build()
        )
        translator.downloadModelIfNeeded(DownloadConditions.Builder().build())
            .onSuccessTask { translator.translate(text) }
            .addOnSuccessListener { out ->
                translator.close()
                call.resolve(JSObject().put("text", out).put("source", source).put("same", false))
            }
            .addOnFailureListener { e ->
                translator.close()
                call.reject(e.message ?: "Translation failed", "failed")
            }
    }
}
