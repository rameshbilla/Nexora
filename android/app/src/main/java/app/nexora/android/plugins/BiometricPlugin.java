package app.nexora.android.plugins;

import android.app.KeyguardManager;
import android.content.Context;
import android.os.Build;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import static androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_STRONG;
import static androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK;
import static androidx.biometric.BiometricManager.Authenticators.DEVICE_CREDENTIAL;

/** App lock and vault verification with androidx.biometric BiometricPrompt. */
@CapacitorPlugin(name = "NexoraBiometric")
public class BiometricPlugin extends Plugin {

    @PluginMethod
    public void isAvailable(PluginCall call) {
        BiometricManager bm = BiometricManager.from(getContext());
        JSObject ret = new JSObject();
        int strong = bm.canAuthenticate(BIOMETRIC_STRONG);
        if (strong == BiometricManager.BIOMETRIC_SUCCESS) {
            ret.put("available", true);
            ret.put("level", "strong");
        } else if (deviceSecure()) {
            ret.put("available", true);
            ret.put("level", "device_credential");
        } else {
            ret.put("available", false);
            ret.put("level", "none");
            ret.put("reason", strong == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED
                ? "No fingerprint or face is enrolled, and no screen lock is set."
                : "This phone has no screen lock or supported biometrics.");
        }
        call.resolve(ret);
    }

    private boolean deviceSecure() {
        KeyguardManager km = (KeyguardManager) getContext().getSystemService(Context.KEYGUARD_SERVICE);
        return km != null && km.isDeviceSecure();
    }

    @PluginMethod
    public void authenticate(PluginCall call) {
        String title = call.getString("title", "Unlock Nexora");
        String subtitle = call.getString("subtitle");
        boolean allowCredential = Boolean.TRUE.equals(call.getBoolean("allowDeviceCredential", true));

        getActivity().runOnUiThread(() -> {
            FragmentActivity activity = (FragmentActivity) getActivity();
            BiometricPrompt.PromptInfo.Builder info = new BiometricPrompt.PromptInfo.Builder().setTitle(title);
            if (subtitle != null) info.setSubtitle(subtitle);

            BiometricManager bm = BiometricManager.from(getContext());
            boolean hasStrong = bm.canAuthenticate(BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
            if (allowCredential && deviceSecure()) {
                // STRONG|DEVICE_CREDENTIAL is not supported on Android 9–10; WEAK|DEVICE_CREDENTIAL is.
                int auth = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R ? (BIOMETRIC_STRONG | DEVICE_CREDENTIAL) : (BIOMETRIC_WEAK | DEVICE_CREDENTIAL);
                info.setAllowedAuthenticators(auth);
            } else if (hasStrong) {
                info.setAllowedAuthenticators(BIOMETRIC_STRONG).setNegativeButtonText("Cancel");
            } else {
                JSObject ret = new JSObject();
                ret.put("success", false);
                ret.put("error", "No fingerprint, face or screen lock is set up on this phone.");
                call.resolve(ret);
                return;
            }

            BiometricPrompt prompt = new BiometricPrompt(activity, ContextCompat.getMainExecutor(getContext()), new BiometricPrompt.AuthenticationCallback() {
                @Override
                public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                    JSObject ret = new JSObject();
                    ret.put("success", true);
                    call.resolve(ret);
                }

                @Override
                public void onAuthenticationError(int code, @NonNull CharSequence msg) {
                    JSObject ret = new JSObject();
                    ret.put("success", false);
                    ret.put("error", msg.toString());
                    call.resolve(ret);
                }
            });
            try {
                prompt.authenticate(info.build());
            } catch (Exception e) {
                JSObject ret = new JSObject();
                ret.put("success", false);
                ret.put("error", e.getMessage());
                call.resolve(ret);
            }
        });
    }
}
