import { Remote } from './services/remote';
import { registerPlugin } from '@capacitor/core';
import { voicePlan, youtubeQuery } from './services/voice';

const Voice = registerPlugin<{
  prepare(): Promise<{ offline: boolean; system: boolean; dialog: boolean }>;
  openSpeechDialog(options: { system: true }): Promise<{ text: string }>;
  listen(options: { system: boolean }): Promise<{ text: string }>;
  stop(): Promise<void>;
  cancel(): Promise<void>;
}>('Voice');

export function setupVoice(
  run: (command: 'APPS' | 'YOUTUBE') => void,
  favorite: (name: string) => (() => void) | undefined,
  press: () => number,
  current: () => { sessionId: string; bluetooth: boolean } | undefined,
  sent: () => void,
) {
  const dialog = document.querySelector<HTMLDialogElement>('#voice-panel')!;
  const external = dialog.querySelector<HTMLButtonElement>('#voice-dialog')!;
  const preference = 'voice-use-android';
  let hasDialog = false;
  let hasService = false;
  let inDialog = false;
  const talk = dialog.querySelector<HTMLButtonElement>('#voice-talk')!;
  const status = dialog.querySelector<HTMLElement>('#voice-status')!;
  const consent = dialog.querySelector<HTMLInputElement>('#voice-system')!;
  const option = dialog.querySelector<HTMLElement>('#voice-provider')!;
  const remote = dialog.querySelector<HTMLButtonElement>('#voice-remote')!;
  const youtube = dialog.querySelector<HTMLButtonElement>('#voice-youtube')!;
  const field = dialog.querySelector<HTMLElement>('#voice-field')!;
  const type = field.querySelector('input')!;
  const examples = dialog.querySelector<HTMLElement>('.voice-examples')!;
  const hint = dialog.querySelector<HTMLElement>('#voice-hint')!;
  const originalHint = hint.textContent;
  let search = false;

  function mode(isSearch: boolean) {
    search = isSearch;
    const bluetooth = current()?.bluetooth;
    remote.setAttribute('aria-pressed', String(!search));
    youtube.setAttribute('aria-pressed', String(search));
    examples.hidden = search;
    field.hidden = !search || !!bluetooth;
    if (!external.hidden) {
      hint.textContent = !search ? 'Tap the Android speech dialog button and say a command in English.' : type.checked
        ? 'Select the empty YouTube search box on TV. Say a title in the Android dialog, then press OK on your remote.'
        : 'Say a title in the Android dialog to search YouTube on your TV.';
      return;
    }
    hint.textContent = !search ? originalHint : type.checked
      ? 'Select the empty YouTube search box on your TV first. Hold and say a title in English, then press OK on the remote.'
      : 'Hold and say what you want to watch in English. Your TV will receive a YouTube search link.';
  }
  remote.onclick = () => mode(false);
  youtube.onclick = () => mode(true);
  type.onchange = () => mode(true);

  function busy(value: boolean) {
    external.disabled = value;
    active = consent.disabled = remote.disabled = youtube.disabled = type.disabled = value;
  }
  let generation = 0;
  let offline = false;
  let active = false;
  let pointer: number | undefined;

  function close() {
    generation++;
    preparing = false;
    pressedAt = undefined;
    pointer = undefined;
    if (active && !inDialog) void Voice.cancel().catch(() => {});
    inDialog = false;
    busy(false);
    status.textContent = '';
    dialog.close();
  }

  function reset() {
    external.hidden = !hasDialog || !consent.checked;
    talk.hidden = consent.checked && !hasService;
    talk.disabled = talk.hidden || (!offline && !consent.checked);
    talk.textContent = 'Hold to talk';
    consent.disabled = false;
    mode(search);
    status.textContent = !external.hidden ? 'Android speech dialog selected.' : talk.disabled ? 'On-device speech unavailable.' :
      consent.checked ? 'Using Android speech recognition.' : 'Ready for on-device speech.';
  }

  const mic = document.querySelector<HTMLButtonElement>('#voice-toggle')!;
  let pressedAt: number | undefined;
  let preparing = false;
  mic.addEventListener('pointerdown', event => {
    if (event.isPrimary && event.button === 0) pressedAt = performance.now();
  });
  mic.addEventListener('pointercancel', () => { pressedAt = undefined; });
  mic.addEventListener('contextmenu', event => event.preventDefault());
  mic.addEventListener('click', event => {
    const held = event.detail !== 0 && pressedAt !== undefined && performance.now() - pressedAt >= 500;
    pressedAt = undefined;
    void openVoice(!held && !event.shiftKey && localStorage.getItem(preference) === 'yes');
  });

  const shortcut = document.querySelector<HTMLButtonElement>('#youtube')!;
  let holdTimer: number | undefined;
  let suppressShortcut = false;
  function clearHold() {
    window.clearTimeout(holdTimer);
    holdTimer = undefined;
  }
  shortcut.addEventListener('contextmenu', event => event.preventDefault());
  shortcut.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !current()) return;
    clearHold();
    suppressShortcut = false;
    holdTimer = window.setTimeout(() => {
      holdTimer = undefined;
      suppressShortcut = true;
      void openVoice(localStorage.getItem(preference) === 'yes', true);
    }, 500);
  });
  for (const name of ['pointerup', 'pointerleave', 'pointercancel', 'lostpointercapture']) {
    shortcut.addEventListener(name, clearHold);
  }
  window.addEventListener('blur', clearHold);
  shortcut.addEventListener('click', event => {
    if (suppressShortcut && event.detail !== 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);

  async function openVoice(direct: boolean, youtubeSearch = false) {
    if (active || preparing || dialog.open || !current()) return;
    preparing = true;
    const id = ++generation;
    consent.checked = false;
    type.checked = !!current()?.bluetooth;
    talk.hidden = false;
    external.hidden = option.hidden = talk.disabled = true;
    mode(youtubeSearch);
    status.textContent = 'Checking microphone access…';
    if (!direct) dialog.showModal();
    try {
      const available = await Voice.prepare();
      if (generation !== id) return;
      preparing = false;
      offline = available.offline;
      hasDialog = !!available.dialog;
      hasService = available.system;
      option.hidden = !hasService && !hasDialog;
      consent.checked = !option.hidden && localStorage.getItem(preference) === 'yes';
      reset();
      if (direct && !external.hidden) {
        void listen(true, true);
        return;
      }
      if (direct) dialog.showModal();
      if (!offline && option.hidden) status.textContent = 'Install a speech recognition service on your phone.';
    } catch (error) {
      if (generation !== id) return;
      preparing = false;
      if (!dialog.open) dialog.showModal();
      status.textContent = (error as { code?: string }).code === 'PERMISSION'
        ? 'Allow microphone access in your phone’s app settings to use voice commands.'
        : 'Speech recognition is unavailable on this phone.';
    }
  }

  async function listen(useDialog = false, direct = false) {
    if (active || (!direct && !dialog.open) || (useDialog ? external.hidden : talk.disabled)) return;
    inDialog = useDialog;
    const id = ++generation;
    busy(true);
    status.textContent = 'Listening…';
    talk.textContent = pointer === undefined ? 'Speak now' : 'Release to finish';
    try {
      const { text } = useDialog
        ? await Voice.openSpeechDialog({ system: true })
        : await Voice.listen({ system: consent.checked });
      if (generation !== id) return;
      inDialog = false;
      const target = current();
      if (!target) return;
      const spoken = text.trim();
      const prefix = youtubeQuery(spoken);
      if (search || prefix) {
        if (!search && target.bluetooth) {
          status.textContent = 'Open the YouTube search box on TV and choose YouTube search here.';
          return;
        }
        const query = search ? spoken : prefix!;
        if (!query || query.length > 200) {
          status.textContent = 'Say a short video title or topic.';
          return;
        }
        const { sessionId } = target;
        try {
          if (search && type.checked) {
            const keys = query.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
              .replace(/['’]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
            if (!keys || keys.length > 100) {
              status.textContent = 'Use a shorter English title with letters or numbers.';
              return;
            }
            status.textContent = 'Typing into the TV search box…';
            for (const character of keys) {
              if (generation !== id || current()?.sessionId !== sessionId) return;
              await Remote.typeSearchCharacter({ sessionId, character });
              await new Promise(resolve => setTimeout(resolve, 35));
            }
          } else {
            await Remote.launchYouTube({ sessionId, query });
          }
        } catch {
          if (generation === id) status.textContent = 'Could not send the search. Check your connection or try the open search box option.';
          return;
        }
        if (generation === id) {
          busy(false);
          close();
          sent();
        }
        return;
      }
      const plan = voicePlan(text);
      if (!plan) {
        status.textContent = 'Command not recognized. Try one of the examples.';
        return;
      }
      if (typeof plan === 'string' || 'favorite' in plan) {
        const action = typeof plan === 'string' ? () => run(plan) : favorite(plan.favorite);
        if (!action) {
          status.textContent = 'Use the exact name of one saved TV app. Say “open apps” to manage shortcuts.';
          return;
        }
        active = false;
        close();
        action();
        return;
      }
      const { sessionId } = target;
      const valid = () => generation === id && current()?.sessionId === sessionId;
      const steps = plan.keys;
      if (steps.length > 1 && !dialog.open) dialog.showModal();
      try {
        for (const [i, key] of steps.entries()) {
          if (!valid()) return;
          status.textContent = 'Sending ' + (i + 1) + ' of ' + steps.length + ' · ' + key.replace('_', ' ');
          await Remote.sendKey({ key, sessionId, pressId: press() });
          if (i + 1 < steps.length && valid()) {
            const delay = key === 'HOME' ? 1200 : ['OK','MENU','BACK'].includes(key) ? 650 : 210;
            await new Promise(resolve => setTimeout(resolve, delay));
          }
        }
      } catch {
        if (valid()) status.textContent = 'Command stopped. Check the TV connection.';
        return;
      }
      if (valid()) {
        active = false;
        close();
        sent();
      }
    } catch (error) {
      if (generation !== id) return;
      const code = (error as { code?: string }).code;
      if (direct && code === 'CANCELLED') {
        close();
        return;
      }
      const messages: Record<string, string> = {
        ANDROID_1: 'Speech network timed out. Check your phone’s internet connection.',
        ANDROID_2: 'Speech network error. Check your phone’s internet connection.',
        ANDROID_3: 'Microphone error. Close other apps using the mic and check microphone access.',
        ANDROID_4: 'The speech server failed. Try again later.',
        ANDROID_5: 'Android could not start recognition. Hold the button longer and retry.',
        ANDROID_6: 'No speech detected. Hold the button while speaking.',
        ANDROID_7: 'No match. Hold and speak again.',
        ANDROID_8: 'Speech service busy. Wait a moment and retry.',
        ANDROID_9: 'Microphone access denied. Check permissions for Hero Remote and the speech service.',
        ANDROID_10: 'Too many requests. Wait a minute and retry.',
        ANDROID_11: 'The speech service disconnected. Try again.',
        ANDROID_12: 'This speech service does not support the requested English language.',
        ANDROID_13: 'English is unavailable. Check the speech service’s installed languages.',
        NO_MATCH: 'No speech recognized. Please try again.',
        TIMEOUT: 'Speech recognition timed out. Try again.',
        CANCELLED: 'Speech input cancelled.',
        BUSY: 'Speech service busy. Wait a moment and retry.',
        PERMISSION: 'Allow microphone access in your phone’s app settings.',
        STOP: 'Android could not finish recording. Hold the button longer.',
        DIALOG: 'Android could not open the speech dialog.',
      };
      if (consent.checked && (code === 'ANDROID_12' || code === 'ANDROID_13')) {
        messages[code] = 'Android could not use its selected speech language.';
      }
      const reason = messages[code ?? ''] ?? 'Speech service unavailable.';
      const detail = code?.startsWith('ANDROID_') ? ' (Android ' + code.slice(8) + ')' : '';
      const suggestion = useDialog || code === 'CANCELLED' ? '' :
        !consent.checked && !option.hidden ? ' Try Android speech recognition.' :
        !external.hidden ? ' Try the Android speech dialog.' : '';
      status.textContent = reason + detail + suggestion;
    } finally {
      if (generation === id) {
        inDialog = false;
        busy(false);
        talk.textContent = 'Hold to talk';
        if (direct && !dialog.open) dialog.showModal();
      }
    }
  }

  talk.addEventListener('pointerdown', event => {
    if (active || talk.disabled || !event.isPrimary || event.button !== 0) return;
    pointer = event.pointerId;
    talk.setPointerCapture(pointer);
    void listen();
  });
  talk.addEventListener('pointerup', event => {
    if (event.pointerId !== pointer) return;
    pointer = undefined;
    if (active) {
      status.textContent = search ? 'Recognizing search…' : 'Checking command…';
      void Voice.stop().catch(close);
    }
  });
  talk.addEventListener('lostpointercapture', event => {
    if (event.pointerId === pointer) close();
  });
  talk.addEventListener('contextmenu', event => event.preventDefault());
  talk.addEventListener('click', event => {
    if (event.detail === 0 && pointer === undefined) void listen();
  });
  external.addEventListener('click', () => void listen(true));
  consent.addEventListener('change', () => {
    if (consent.checked) localStorage.setItem(preference, 'yes');
    else localStorage.removeItem(preference);
    reset();
  });
  dialog.querySelector('#voice-close')!.addEventListener('click', close);
  dialog.addEventListener('cancel', close);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearHold();
    if (document.hidden && active && !inDialog) close();
  });
  return () => {
    clearHold();
    if (dialog.open || preparing || active) close();
  };
}
