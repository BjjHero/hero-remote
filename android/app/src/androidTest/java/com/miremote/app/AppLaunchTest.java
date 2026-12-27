package com.miremote.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.fail;

import android.os.SystemClock;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

@RunWith(AndroidJUnit4.class)
public class AppLaunchTest {
    @Test
    public void usesExpectedApplicationId() {
        assertEquals(BuildConfig.DEBUG ? "com.miremote.app.bluetoothpreview" : "com.miremote.app",
            InstrumentationRegistry.getInstrumentation().getTargetContext().getPackageName());
    }

    @Test
    public void launchReachesInteractiveApp() throws Exception {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            long deadline = SystemClock.elapsedRealtime() + 15_000;
            while (SystemClock.elapsedRealtime() < deadline) {
                CompletableFuture<String> ready = new CompletableFuture<>();
                scenario.onActivity(activity -> activity.getBridge().getWebView().evaluateJavascript(
                    "Boolean(document.querySelector('#app:not([inert]) .remote h1')" +
                        " && !document.getElementById('startup')" +
                        " && document.querySelector('[data-screen]:not([hidden])'))",
                    ready::complete
                ));
                if ("true".equals(ready.get(2, TimeUnit.SECONDS))) return;
                SystemClock.sleep(100);
            }
            fail("Hero Remote did not reach an interactive screen after launch");
        }
    }
}
