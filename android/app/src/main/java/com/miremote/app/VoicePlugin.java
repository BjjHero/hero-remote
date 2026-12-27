package com.miremote.app;

import android.Manifest;
import android.app.Activity;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.annotation.ActivityCallback;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name = "Voice", permissions = {
    @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
})
public class VoicePlugin extends Plugin {
    private final Handler main = new Handler(Looper.getMainLooper());
    private Utterance current;
    private boolean paused;

    @PluginMethod
    public void prepare(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) ready(call);
        else requestPermissionForAlias("microphone", call, "ready");
    }

    @PermissionCallback
    private void ready(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            call.reject("Microphone access required", "PERMISSION");
            return;
        }
        JSObject result = new JSObject();
        result.put("offline", Build.VERSION.SDK_INT >= 31 &&
            SpeechRecognizer.isOnDeviceRecognitionAvailable(getContext()));
        result.put("system", SpeechRecognizer.isRecognitionAvailable(getContext()));
        result.put("dialog", speechIntent(true).resolveActivity(getContext().getPackageManager()) != null);
        call.resolve(result);
    }

    private Intent speechIntent(boolean system) {
        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, false)
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);
        if (!system) {
            intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, true)
                .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-US");
        }
        // Use the provider's default language for both Android speech paths.
        return intent;
    }

    @PluginMethod
    public void openSpeechDialog(PluginCall call) {
        main.post(() -> {
            if (paused || current != null || !call.getBoolean("system", false)) {
                call.reject("Speech dialog unavailable", "BUSY");
                return;
            }
            try {
                startActivityForResult(call, speechIntent(true), "speechResult");
            } catch (RuntimeException e) {
                call.reject("Speech dialog unavailable", "DIALOG");
            }
        });
    }

    @ActivityCallback
    private void speechResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            call.reject("Speech dialog closed", "CANCELLED");
            return;
        }
        java.util.List<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
        if (matches == null || matches.isEmpty() || matches.get(0) == null) {
            call.reject("No speech recognized", "NO_MATCH");
            return;
        }
        JSObject response = new JSObject();
        response.put("text", matches.get(0));
        call.resolve(response);
    }

    @PluginMethod
    public void listen(PluginCall call) {
        main.post(() -> {
            if (paused || current != null) {
                call.reject("Speech service busy", "BUSY");
                return;
            }
            if (getPermissionState("microphone") != PermissionState.GRANTED) {
                call.reject("Microphone unavailable", "PERMISSION");
                return;
            }
            Utterance attempt = new Utterance(call);
            current = attempt;
            try {
                boolean system = call.getBoolean("system", false);
                if (system) {
                    attempt.engine = SpeechRecognizer.createSpeechRecognizer(getContext());
                } else if (Build.VERSION.SDK_INT >= 31) {
                    attempt.engine = SpeechRecognizer.createOnDeviceSpeechRecognizer(getContext());
                } else {
                    attempt.finish(null, "UNAVAILABLE");
                    return;
                }
                attempt.engine.setRecognitionListener(attempt);
                main.postDelayed(attempt.timeout, 12000);
                attempt.engine.startListening(speechIntent(system));
            } catch (SecurityException e) {
                attempt.finish(null, "PERMISSION");
            } catch (RuntimeException e) {
                attempt.finish(null, "UNAVAILABLE");
            }
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        main.post(() -> {
            Utterance attempt = current;
            if (attempt != null && !attempt.ended) {
                try {
                    attempt.engine.stopListening();
                } catch (RuntimeException e) {
                    attempt.finish(null, "STOP");
                }
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        main.post(() -> {
            abort();
            call.resolve();
        });
    }

    private void abort() {
        if (current != null) current.finish(null, "CANCELLED");
    }

    @Override protected void handleOnResume() { paused = false; }
    @Override protected void handleOnPause() { paused = true; abort(); }
    @Override protected void handleOnDestroy() { paused = true; abort(); }

    private final class Utterance implements RecognitionListener {
        final PluginCall call;
        final Runnable timeout = () -> finish(null, "TIMEOUT");
        SpeechRecognizer engine;
        boolean ended;

        Utterance(PluginCall call) { this.call = call; }

        void finish(String text, String code) {
            if (current != this) return;
            current = null;
            main.removeCallbacks(timeout);
            if (engine != null) {
                try { if (text == null) engine.cancel(); }
                catch (RuntimeException ignored) {}
                try { engine.destroy(); }
                catch (RuntimeException ignored) {}
            }
            if (text == null) call.reject("Voice command unavailable", code);
            else {
                JSObject result = new JSObject();
                result.put("text", text);
                call.resolve(result);
            }
        }

        @Override public void onResults(Bundle results) {
            java.util.List<String> matches = results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
            finish(matches == null || matches.isEmpty() ? null : matches.get(0), "NO_MATCH");
        }
        @Override public void onError(int error) {
            finish(null, "ANDROID_" + error);
        }
        @Override public void onEndOfSpeech() { ended = true; }
        @Override public void onReadyForSpeech(Bundle params) {}
        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float rms) {}
        @Override public void onBufferReceived(byte[] buffer) {}
        @Override public void onPartialResults(Bundle results) {}
        @Override public void onEvent(int event, Bundle params) {}
    }
}
