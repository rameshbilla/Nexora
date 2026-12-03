package app.nexora.android.plugins

import androidx.biometric.BiometricManager
import androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG
import androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

/** App lock using androidx.biometric BiometricPrompt (fingerprint/face, with screen-lock fallback). */
@CapacitorPlugin(name = "NexoraBiometric")
class BiometricPlugin : Plugin() {

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        val mgr = BiometricManager.from(context)
        val strong = mgr.canAuthenticate(BIOMETRIC_STRONG)
        val any = mgr.canAuthenticate(BIOMETRIC_STRONG or DEVICE_CREDENTIAL)
        val result = JSObject()
        when {
            strong == BiometricManager.BIOMETRIC_SUCCESS -> {
                result.put("available", true); result.put("level", "strong")
            }
            any == BiometricManager.BIOMETRIC_SUCCESS -> {
                result.put("available", true); result.put("level", "device_credential")
            }
            else -> {
                result.put("available", false); result.put("level", "none")
                result.put(
                    "reason",
                    when (any) {
                        BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "Set up a fingerprint, face unlock or screen lock in Android Settings first."
                        BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE -> "This phone has no biometric hardware."
                        else -> "App lock is not available on this phone right now."
                    }
                )
            }
        }
        call.resolve(result)
    }

    @PluginMethod
    fun authenticate(call: PluginCall) {
        val activity = activity as? FragmentActivity ?: return call.reject("No activity")
        val allowCredential = call.getBoolean("allowDeviceCredential", true) ?: true
        val builder = BiometricPrompt.PromptInfo.Builder()
            .setTitle(call.getString("title") ?: "Unlock Nexora")
            .setSubtitle(call.getString("subtitle") ?: "")
        if (allowCredential) {
            builder.setAllowedAuthenticators(BIOMETRIC_STRONG or DEVICE_CREDENTIAL)
        } else {
            builder.setAllowedAuthenticators(BIOMETRIC_STRONG).setNegativeButtonText("Cancel")
        }

        activity.runOnUiThread {
            val prompt = BiometricPrompt(activity, ContextCompat.getMainExecutor(context), object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                    call.resolve(JSObject().put("success", true))
                }

                override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                    call.resolve(JSObject().put("success", false).put("error", errString.toString()))
                }
                // onAuthenticationFailed = one bad attempt; the prompt stays open, so no resolve here.
            })
            prompt.authenticate(builder.build())
        }
    }
}
