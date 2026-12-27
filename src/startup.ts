export const SPLASH_MS = 1_500;
const FADE_MS = 200;
const NATIVE_HANDOFF_TIMEOUT_MS = 6_000;
const FADE_TIMEOUT_MS = 300;
const STARTUP_VISIBLE = 'mi-remote-startup-visible';

export function startSplash(app: HTMLElement, isNative: boolean) {
  const splash = document.getElementById('startup');
  if (!splash) {
    app.removeAttribute('inert');
    return;
  }
  const overlay = splash;
  const supportsInert = 'inert' in HTMLElement.prototype;
  let presented = false;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let remaining = SPLASH_MS - (reduced ? 0 : FADE_MS);
  let visibleSince: number | undefined;
  let frame = 0;
  let timer = 0;
  let handoffTimer = 0;
  let fadeTimer = 0;

  function keepFocusOnSplash(event: KeyboardEvent) {
    if (event.key === 'Tab') event.preventDefault();
  }

  if (!supportsInert) {
    app.setAttribute('aria-hidden', 'true');
    document.addEventListener('keydown', keepFocusOnSplash);
  }

  function remove() {
    clearTimeout(fadeTimer);
    overlay.remove();
    window.dispatchEvent(new Event("hero-splash-ended"));
    app.removeAttribute('inert');
    if (!supportsInert) {
      app.removeAttribute('aria-hidden');
      document.removeEventListener('keydown', keepFocusOnSplash);
    }
  }

  function dismiss() {
    document.removeEventListener('visibilitychange', visibilityChanged);
    window.removeEventListener(STARTUP_VISIBLE, presentedOnScreen);
    if (reduced) {
      remove();
      return;
    }
    overlay.setAttribute('aria-hidden', 'true');
    overlay.addEventListener('animationend', remove, { once: true });
    overlay.addEventListener('animationcancel', remove, { once: true });
    overlay.classList.add('startup-exit');
    fadeTimer = window.setTimeout(remove, FADE_TIMEOUT_MS);
  }

  function pause() {
    cancelAnimationFrame(frame);
    frame = 0;
    clearTimeout(timer);
    if (visibleSince === undefined) return;
    remaining = Math.max(0, remaining - (performance.now() - visibleSince));
    visibleSince = undefined;
  }

  function visibilityChanged() {
    if (document.hidden) {
      pause();
    } else if (presented && visibleSince === undefined && !frame) {
      // Count from a foreground paint after the native overlay has been removed.
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (document.hidden) return;
          visibleSince = performance.now();
          timer = window.setTimeout(dismiss, Math.ceil(remaining));
        });
      });
    }
  }

  function presentedOnScreen() {
    if (presented) return;
    clearTimeout(handoffTimer);
    presented = true;
    visibilityChanged();
  }

  document.addEventListener('visibilitychange', visibilityChanged);
  window.addEventListener(STARTUP_VISIBLE, presentedOnScreen);
  if (!isNative || document.documentElement.dataset.startupVisible === 'true') presentedOnScreen();
  else handoffTimer = window.setTimeout(presentedOnScreen, NATIVE_HANDOFF_TIMEOUT_MS);
}
