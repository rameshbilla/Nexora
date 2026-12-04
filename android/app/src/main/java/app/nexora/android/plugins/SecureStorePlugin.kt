package app.nexora.android.plugins

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/**
 * Key/value storage encrypted with AES-256-GCM. The key is generated inside the Android
 * Keystore and never leaves it; only ciphertext (IV + data, Base64) is written to private
 * SharedPreferences. Holds the Supabase session and the SQLCipher passphrase.
 */
@CapacitorPlugin(name = "NexoraSecureStore")
class SecureStorePlugin : Plugin() {

    private val alias = "nexora_secure_store_v1"
    private val prefsName = "nexora_secure_store"
    private val gcmTagBits = 128
    private val ivBytes = 12

    private fun prefs() = context.getSharedPreferences(prefsName, Context.MODE_PRIVATE)

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getEntry(alias, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .setRandomizedEncryptionRequired(true)
                .build()
        )
        return gen.generateKey()
    }

    private fun encrypt(plain: String): String {
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val out = cipher.iv + cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(out, Base64.NO_WRAP)
    }

    private fun decrypt(encoded: String): String {
        val all = Base64.decode(encoded, Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(gcmTagBits, all, 0, ivBytes))
        return String(cipher.doFinal(all, ivBytes, all.size - ivBytes), Charsets.UTF_8)
    }

    @PluginMethod
    fun get(call: PluginCall) {
        val k = call.getString("key") ?: return call.reject("key is required")
        val stored = prefs().getString(k, null)
        val result = JSObject()
        try {
            result.put("value", stored?.let { decrypt(it) })
        } catch (e: Exception) {
            // Key invalidated (e.g. device lock removed) or data corrupted: drop the value.
            prefs().edit().remove(k).apply()
            result.put("value", null)
        }
        call.resolve(result)
    }

    @PluginMethod
    fun set(call: PluginCall) {
        val k = call.getString("key") ?: return call.reject("key is required")
        val v = call.getString("value") ?: return call.reject("value is required")
        try {
            prefs().edit().putString(k, encrypt(v)).apply()
            call.resolve()
        } catch (e: Exception) {
            call.reject("Could not store value securely", e)
        }
    }

    @PluginMethod
    fun remove(call: PluginCall) {
        val k = call.getString("key") ?: return call.reject("key is required")
        prefs().edit().remove(k).apply()
        call.resolve()
    }

    @PluginMethod
    fun clear(call: PluginCall) {
        prefs().edit().clear().apply()
        call.resolve()
    }
}
