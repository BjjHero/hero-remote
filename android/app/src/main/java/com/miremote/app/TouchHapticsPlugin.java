package com.miremote.app;

import android.os.Build;
import android.os.VibrationAttributes;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.Settings;
import com.capacitorjs.plugins.haptics.HapticsPlugin;
import com.capacitorjs.plugins.haptics.arguments.HapticsImpactType;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "Haptics")
public class TouchHapticsPlugin extends HapticsPlugin {

    @Override
    @PluginMethod
    public void impact(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            if (legacyTouchFeedbackEnabled()) {
                super.impact(call);
            } else {
                call.resolve();
            }
            return;
        }

        VibratorManager manager = getContext().getSystemService(VibratorManager.class);
        Vibrator vibrator = manager == null ? null : manager.getDefaultVibrator();
        if (vibrator != null && vibrator.hasVibrator()) {
            // Capacitor's impact patterns are raw vibrations. Tag them as touch feedback
            // so Android applies the user's touch feedback and intensity settings.
            HapticsImpactType style = HapticsImpactType.fromString(call.getString("style"));
            VibrationEffect effect = VibrationEffect.createWaveform(style.getTimings(), style.getAmplitudes(), -1);
            vibrator.vibrate(effect, VibrationAttributes.createForUsage(VibrationAttributes.USAGE_TOUCH));
        }
        call.resolve();
    }

    @SuppressWarnings("deprecation")
    private boolean legacyTouchFeedbackEnabled() {
        return Settings.System.getInt(getContext().getContentResolver(), Settings.System.HAPTIC_FEEDBACK_ENABLED, 1) != 0;
    }
}
