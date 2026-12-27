import { Remote } from './services/remote';

type Session = { sessionId: string; bluetooth: boolean };
type Edit = 'ENTER' | 'BACKSPACE';
const wifiKeys = /^[a-z0-9 .,\/=@+;'#*-]*$/;
const pause = (tv: Session) => new Promise(resolve => setTimeout(resolve, tv.bluetooth ? 35 : 25));

export function setupKeyboard(current: () => Session | undefined, prepare: () => void,
  feedback: () => void, toggleNumbers: () => void) {
  const panel = document.querySelector<HTMLDialogElement>('#phone-keyboard')!;
  const field = panel.querySelector<HTMLInputElement>('#keyboard-text')!;
  const status = panel.querySelector<HTMLElement>('#keyboard-status')!;
  const keys = panel.querySelector<HTMLInputElement>('#keyboard-keys')!;
  const button = (id: string) => panel.querySelector<HTMLButtonElement>('#keyboard-' + id)!;
  const shortcut = document.querySelector<HTMLButtonElement>('#keypad-toggle')!;
  const edits = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-edit]'));
  let target: Session | undefined;
  let instant = false;
  let busy = false;
  let composing = false;
  let mirrored = '';
  let timer = 0;
  let pressedAt: number | undefined;

  function active(tv: Session) {
    return tv === target && tv.sessionId === current()?.sessionId && panel.open;
  }
  function hint() {
    status.textContent = instant ? 'Focus the TV field. Edits go straight to the TV.' :
      'Select a text field on the TV, then type and send.';
  }
  function update() {
    const waiting = busy || !!timer || composing;
    field.readOnly = busy && !instant;
    button('send').hidden = instant;
    button('send').disabled = waiting || !field.value;
    button('paste').disabled = waiting;
    button('close').textContent = busy ? 'Stop' : 'Done';
    button('compose').setAttribute('aria-pressed', String(!instant));
    button('live').setAttribute('aria-pressed', String(instant));
    button('live').disabled = !instant && (!!field.value || waiting);
    button('compose').disabled = instant && waiting;
    for (const edit of edits) edit.disabled = waiting;
    keys.disabled = waiting;
    panel.querySelector<HTMLElement>('#keyboard-option')!.hidden = !!target?.bluetooth || instant;
  }
  function close() {
    pressedAt = undefined;
    target = undefined;
    clearTimeout(timer);
    timer = 0;
    busy = composing = false;
    field.value = mirrored = '';
    status.textContent = '';
    if (panel.open) panel.close();
  }
  function open() {
    const tv = current();
    if (!tv || panel.open) return;
    prepare();
    target = tv;
    instant = localStorage.getItem('typing-mode') === 'instant';
    keys.checked = false;
    panel.querySelector('#keyboard-link')!.textContent = tv.bluetooth ? 'Bluetooth' : 'Wi-Fi';
    hint();
    update();
    panel.showModal();
    panel.scrollTop = 0;
    field.focus();
    feedback();
  }
  function setMode(live: boolean) {
    if (live === instant || busy || composing || timer) return;
    instant = live;
    field.value = mirrored = '';
    localStorage.setItem('typing-mode', live ? 'instant' : 'compose');
    hint();
    update();
    field.focus();
    feedback();
  }
  button('compose').onclick = () => setMode(false);
  button('live').onclick = () => setMode(true);

  function supported(text: string, tv: Session, individual: boolean) {
    if (/[\x00-\x1f\x7f-\x9f]/.test(text) || text.length > 512) {
      status.textContent = 'Use one line of up to 512 characters.';
    } else if (tv.bluetooth && /[^\x20-\x7e]/.test(text)) {
      status.textContent = 'Bluetooth supports English letters, digits and US keyboard symbols.';
    } else if (!tv.bluetooth && individual && !wifiKeys.test(text)) {
      status.textContent = 'Use lowercase English, numbers and basic punctuation, or try Compose over Wi-Fi.';
    } else return true;
    return false;
  }

  // Track only what this sheet sent. Never read or clear pre-existing TV text.
  async function sync(tv: Session) {
    if (!active(tv) || busy || composing || !instant || mirrored === field.value) return;
    busy = true;
    update();
    try {
      while (active(tv) && !composing && mirrored !== field.value) {
        const wanted = field.value;
        if (!supported(wanted,tv,true)) return;
        const deleting = !wanted.startsWith(mirrored);
        const key = deleting ? 'BACKSPACE' : wanted[mirrored.length];
        await Remote.keyboardKey({ sessionId:tv.sessionId, key });
        if (!active(tv)) return;
        mirrored = deleting ? mirrored.slice(0,-1) : mirrored + key;
        if (mirrored !== field.value) await pause(tv);
      }
      if (active(tv)) hint();
    } catch {
      if (active(tv)) {
        field.value = mirrored = '';
        status.textContent = 'Typing stopped. Check the TV before continuing.';
      }
    } finally {
      if (active(tv)) { busy = false; update(); }
    }
  }
  function changed() {
    clearTimeout(timer);
    timer = 0;
    const tv = target;
    if (!tv) return;
    if (instant && !composing) {
      timer = window.setTimeout(() => {
        timer = 0;
        update();
        void sync(tv);
      }, 60);
    } else if (!instant) hint();
    update();
  }

  async function transmit(edit?: Edit) {
    const tv = target;
    if (!tv || !active(tv) || busy || timer || composing) return;
    const {sessionId, bluetooth} = tv;
    const text = field.value;
    if (!edit && (instant || !text || !supported(text,tv,keys.checked))) return;
    if (instant && text !== mirrored) {
      status.textContent = 'Correct unsupported characters or switch to Compose first.';
      return;
    }
    busy = true;
    update();
    status.textContent = 'Sending…';
    try {
      if (edit) {
        await Remote.keyboardKey({sessionId, key:edit});
        if (!active(tv)) return;
        if (instant) field.value = mirrored = edit === 'ENTER' ? '' : mirrored.slice(0,-1);
      } else {
        if (!bluetooth && !keys.checked) {
          try {
            await Remote.insertText({sessionId,text});
          } catch (error) {
            if (!active(tv)) return;
            if ((error as {code?:string}).code !== 'NO_IME') throw error;
            keys.checked = true;
          }
        }
        if (bluetooth || keys.checked) {
          if (!supported(text,tv,true)) return;
          for (let i = 0; i < text.length; i++) {
            if (!active(tv)) return;
            await Remote.keyboardKey({sessionId,key:text[i]});
            if (!active(tv)) return;
            field.value = text.slice(i + 1);
            if (i + 1 < text.length) await pause(tv);
          }
        }
        if (!active(tv)) return;
        field.value = '';
      }
      status.textContent = edit ? 'Key sent.' : 'Text sent. Tap Enter to submit on TV.';
      feedback();
    } catch {
      if (active(tv)) status.textContent = 'Sending stopped. Check the TV before retrying.';
    } finally {
      if (active(tv)) { busy = false; update(); }
    }
  }

  button('paste').onclick = async () => {
    const tv = target;
    if (!tv || busy) return;
    try {
      const {text} = await Remote.pasteText({sessionId: tv.sessionId});
      if (!active(tv) || busy) return;
      const result = field.value.slice(0,field.selectionStart ?? field.value.length) + text +
        field.value.slice(field.selectionEnd ?? field.value.length);
      if (!text) { status.textContent = 'Copy some text first.'; return; }
      if (!supported(result,tv,instant || keys.checked)) return;
      field.setRangeText(text,field.selectionStart ?? 0,field.selectionEnd ?? 0,'end');
      field.focus();
      changed();
    } catch {
      if (active(tv)) status.textContent = 'Paste unavailable. Hold the text field to paste.';
    }
  };
  panel.querySelector('form')!.onsubmit = event => {
    event.preventDefault();
    void transmit(instant ? 'ENTER' : undefined);
  };
  field.oninput = changed;
  field.addEventListener('compositionstart', () => { composing = true; update(); });
  field.addEventListener('compositionend', () => { composing = false; changed(); });
  for (const edit of edits) edit.onclick = () => void transmit(edit.dataset.edit as Edit);
  button('close').onclick = close;
  panel.oncancel = close;
  panel.onclick = event => {
    if (event.target !== panel) return;
    const rect = panel.getBoundingClientRect();
    if (event.clientY < rect.top || event.clientX < rect.left || event.clientX > rect.right) close();
  };
  const grip = panel.querySelector<HTMLElement>('#keyboard-handle')!;
  let start: number | undefined;
  grip.onpointerdown = event => {
    if ((event.target as Element).closest('button')) return;
    start = event.clientY;
    grip.setPointerCapture(event.pointerId);
  };
  grip.onpointerup = event => {
    if (start !== undefined && event.clientY - start > 45) close();
    start = undefined;
  };
  grip.onpointercancel = () => { start = undefined; };

  shortcut.oncontextmenu = event => event.preventDefault();
  shortcut.onpointerdown = event => {
    if (event.isPrimary && event.button === 0) pressedAt = performance.now();
  };
  shortcut.onpointercancel = () => { pressedAt = undefined; };
  shortcut.onclick = event => {
    const held = event.shiftKey || (event.detail !== 0 && pressedAt !== undefined && performance.now() - pressedAt >= 500);
    pressedAt = undefined;
    if (!current()) return;
    const numeric = shortcut.getAttribute('aria-pressed') === 'true' || shortcut.dataset.primary === 'Numbers';
    if (held === numeric) open();
    else toggleNumbers();
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); });
  return close;
}
