package com.miremote.app;

import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.KeyEvent;
import com.getcapacitor.PluginHandle;
import android.webkit.WebView;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.splashscreen.SplashScreenViewProvider;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import com.miremote.app.remote.RemotePlugin;

public class MainActivity extends BridgeActivity {
    private static final long STARTUP_HANDOFF_TIMEOUT_MS = 5_000;
    private final Handler startupHandler = new Handler(Looper.getMainLooper());
    private final Runnable startupTimeout = () -> releaseStartupSplash(
        getBridge() == null ? null : getBridge().getWebView()
    );
    private SplashScreenViewProvider startupSplash;
    private boolean pageCommitted;
    private boolean handoffPending;
    private boolean startupReleased;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        bridgeBuilder.addWebViewListener(new WebViewListener() {
            @Override
            public void onPageStarted(WebView webView) {
                if (startupReleased) pageCommitted = false;
            }

            @Override
            public void onPageCommitVisible(WebView webView, String url) {
                prepareStartupHandoff(webView);
            }

            @Override
            public void onPageLoaded(WebView webView) {
                prepareStartupHandoff(webView);
            }

            @Override
            public void onReceivedError(WebView webView) {
                releaseStartupSplash(webView);
            }
        });
        registerPlugin(RemotePlugin.class);
        registerPlugin(VoicePlugin.class);
        // Register after auto-discovered plugins to supply the Android Haptics override.
        initialPlugins.add(TouchHapticsPlugin.class);
        super.onCreate(savedInstanceState);
        splash.setOnExitAnimationListener(provider -> {
            if (getBridge() == null || isDestroyed()) {
                provider.remove();
                return;
            }
            WebView webView = getBridge().getWebView();
            if (startupReleased) {
                provider.remove();
                notifyStartupVisible(webView);
                return;
            }
            startupSplash = provider;
            if (pageCommitted) beginStartupHandoff(webView);
        });
        if (!startupReleased) startupHandler.postDelayed(startupTimeout, STARTUP_HANDOFF_TIMEOUT_MS);
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        int code = event.getKeyCode();
        if ((code == KeyEvent.KEYCODE_VOLUME_UP || code == KeyEvent.KEYCODE_VOLUME_DOWN)
                && hasWindowFocus() && getBridge() != null) {
            PluginHandle handle = getBridge().getPlugin("Remote");
            if (handle != null && handle.getInstance() instanceof RemotePlugin
                    && ((RemotePlugin) handle.getInstance()).dispatchVolumeKey(event)) return true;
        }
        return super.dispatchKeyEvent(event);
    }

    private void prepareStartupHandoff(WebView webView) {
        if (pageCommitted || isDestroyed()) return;
        pageCommitted = true;
        if (startupReleased) {
            notifyStartupVisible(webView);
        } else if (startupSplash != null) {
            beginStartupHandoff(webView);
        } else {
            // Allow the system exit callback to supply the measured icon if it arrives this frame.
            webView.postOnAnimation(() -> beginStartupHandoff(webView));
        }
    }

    private void beginStartupHandoff(WebView webView) {
        if (handoffPending || startupReleased || isDestroyed()) return;
        handoffPending = true;
        SplashScreenViewProvider provider = startupSplash;
        View icon = provider == null ? null : provider.getIconView();
        if (icon == null || icon.getWidth() == 0 || icon.getHeight() == 0) {
            releaseOnWebFrame(webView, provider);
            return;
        }

        int[] iconLocation = new int[2];
        int[] webLocation = new int[2];
        icon.getLocationOnScreen(iconLocation);
        webView.getLocationOnScreen(webLocation);
        float x = iconLocation[0] - webLocation[0] + icon.getWidth() / 2f;
        float y = iconLocation[1] - webLocation[1] + icon.getHeight() / 2f;
        float inset = getResources().getFraction(R.fraction.startup_icon_inset, 1, 1);
        // The launcher vector places the 24-unit SVG in a centered 69.6-unit area of its 108-unit canvas.
        float size = Math.min(icon.getWidth(), icon.getHeight()) * (1f - 2f * inset) * (69.6f / 108f);
        String script = "(() => {" +
            "const ratio = window.devicePixelRatio || 1;" +
            "const overlay = document.getElementById('startup');" +
            "if (!overlay) return;" +
            "const style = overlay.style;" +
            "style.setProperty('--startup-logo-x', " + x + " / ratio + 'px');" +
            "style.setProperty('--startup-logo-y', " + y + " / ratio + 'px');" +
            "style.setProperty('--startup-logo-size', " + size + " / ratio + 'px');" +
            "})()";
        webView.evaluateJavascript(script, result -> releaseOnWebFrame(webView, provider));
    }

    private void releaseOnWebFrame(WebView webView, SplashScreenViewProvider alignedProvider) {
        if (startupReleased || isDestroyed()) return;
        webView.postVisualStateCallback(0, new WebView.VisualStateCallback() {
            @Override
            public void onComplete(long requestId) {
                if (startupReleased || isDestroyed()) return;
                if (alignedProvider == null && startupSplash != null) {
                    handoffPending = false;
                    beginStartupHandoff(webView);
                } else {
                    releaseStartupSplash(webView);
                }
            }
        });
    }

    private void releaseStartupSplash(WebView webView) {
        if (startupReleased) return;
        startupReleased = true;
        startupHandler.removeCallbacks(startupTimeout);
        if (startupSplash != null) {
            startupSplash.remove();
            startupSplash = null;
        }
        if (webView != null) notifyStartupVisible(webView);
    }

    private void notifyStartupVisible(WebView webView) {
        webView.evaluateJavascript(
            "document.documentElement.dataset.startupVisible = 'true';" +
            "window.dispatchEvent(new Event('mi-remote-startup-visible'));",
            null
        );
    }

    @Override
    public void onDestroy() {
        releaseStartupSplash(null);
        super.onDestroy();
    }
}
