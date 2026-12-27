import { Remote, type RemoteKey } from './services/remote';

type Direction = 'UP' | 'DOWN' | 'LEFT' | 'RIGHT';
type Point = { x: number; y: number };

export function setupTouchpad(
  session: () => string | undefined,
  press: () => number,
  request: () => number,
  feedback: () => void,
  finishArrow: () => void,
  remoteError: (message: string) => void,
) {
  const get = (id: string) => document.getElementById(id)!;
  const arrows = get('direction-pad');
  const ok = arrows.querySelector<HTMLButtonElement>('.ok')!;
  const surface = get('touchpad');
  const digits = get('keypad');
  const numeric = get('keypad-toggle');
  const hint = get('touch-hint');
  const sensitivity = get('touch-sensitivity') as HTMLSelectElement;
  const levels = new Map([['low', 38], ['normal', 24], ['high', 14]]);
  function reload() {
    const saved = localStorage.getItem('touch-sensitivity') ?? '';
    sensitivity.value = levels.has(saved) ? saved : 'normal';
  }
  reload();
  sensitivity.onchange = () => localStorage.setItem('touch-sensitivity', sensitivity.value);
  let touch = localStorage.getItem('navigation-mode') === 'touchpad';

  const fingers = new Map<number, Point>();
  let gestureSession: string | undefined;
  let started = 0;
  let moved = false;
  let pair = false;
  let ready = false;
  let direction: Direction | undefined;
  let seek: { sessionId: string; id: number; forward: boolean } | undefined;
  let arm = 0, repeat = 0, deadline = 0, pendingTap = 0, restore = 0;
  let okTimer = 0;
  let okPointer: number | undefined;
  let blockClick = false;
  let sending = false;

  const guide = get('gesture-guide') as HTMLDialogElement;
  const trail = get('trail');
  const primary = get('contact');
  const secondary = get('second-contact');
  let originX: number, originY: number;
  let firstPointer: number;
  const points: string[] = [];

  function trace(event: PointerEvent) {
    const first = event.pointerId === firstPointer;
    const x = Math.round(event.clientX - originX);
    const y = Math.round(event.clientY - originY);
    (first ? primary : secondary).setAttribute('transform', `translate(${x} ${y})`);
    if (first && !pair) {
      // Bound drawing work even during a long seek.
      const point = `${x},${y}`;
      if (points[points.length - 1] === point) return;
      points.push(point);
      if (points.length > 100) points.shift();
      trail.setAttribute('points', points.join(' '));
    }
  }

  get('gesture-help').addEventListener('click', () => {
    cancel();
    guide.showModal();
  });

  function label(text = 'Swipe to navigate · Tap to select') {
    window.clearTimeout(restore);
    hint.textContent = text;
  }
  function resetLabel() {
    restore = window.setTimeout(() => label(), 700);
  }
  function send(key: RemoteKey, id: string, repeating = false) {
    if (session() !== id || surface.hidden || (repeating && sending)) return;
    sending = true;
    if (!direction) {
      feedback();
      label(key === "BACK" ? "Back" : key === "PLAY_PAUSE" ? "Play / Pause" : "Select");
      resetLabel();
    }
    void Remote.sendKey({ key, sessionId: id, pressId: press() }).catch(() => {
      if (session() === id) {
        cancel();
        remoteError('Could not send key. Check the TV.');
      }
    }).finally(() => { sending = false; });
  }
  function endGesture() {
    clearTimeout(arm);
    clearTimeout(deadline);
    clearInterval(repeat);
    repeat = 0;
    fingers.clear();
    gestureSession = undefined;
    direction = undefined;
    surface.removeAttribute('data-direction');
    surface.classList.remove('touching', 'armed');
    if (seek) {
      void Remote.seek({ ...seek, pressed: false }).catch(() => {});
      seek = undefined;
    }
    resetLabel();
  }
  function cancel() {
    if (guide.open) guide.close();
    surface.classList.remove("finished");
    clearTimeout(okTimer);
    if (okPointer !== undefined) blockClick = true;
    okPointer = undefined;
    clearTimeout(pendingTap);
    pendingTap = 0;
    endGesture();
  }
  function display() {
    arrows.hidden = !digits.hidden || touch;
    surface.hidden = !digits.hidden || !touch;
    numeric.setAttribute('aria-pressed', String(!digits.hidden));
    numeric.dispatchEvent(new Event('padchange'));
    label();
  }
  function changeMode(enabled: boolean) {
    cancel();
    finishArrow();
    touch = enabled;
    localStorage.setItem('navigation-mode', enabled ? 'touchpad' : 'arrows');
    display();
    feedback();
  }
  function toggleNumbers() {
    cancel();
    finishArrow();
    digits.hidden = !digits.hidden;
    display();
    feedback();
  }
  get('exit-touchpad').addEventListener('click', () => changeMode(false));
  ok.addEventListener('contextmenu', event => event.preventDefault());
  ok.addEventListener('pointerdown', event => {
    const id = session();
    if (!id || !event.isPrimary || event.button !== 0) return;
    blockClick = false;
    okPointer = event.pointerId;
    ok.setPointerCapture(event.pointerId);
    okTimer = window.setTimeout(() => {
      if (okPointer === event.pointerId && session() === id && !arrows.hidden) changeMode(true);
    }, 500);
  });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
    ok.addEventListener(name, event => {
      if (event.pointerId !== okPointer) return;
      clearTimeout(okTimer);
      okPointer = undefined;
      blockClick = name !== 'pointerup';
    });
  }
  ok.addEventListener('click', event => {
    if (blockClick && event.detail !== 0) event.stopPropagation();
  });

  surface.addEventListener('contextmenu', event => event.preventDefault());
  surface.addEventListener('pointerdown', event => {
    const id = session();
    if (!id || event.button !== 0 || (event.target as Element).closest('button')) return;
    if (fingers.size >= 2 || direction || seek || (pair && fingers.size)) {
      cancel();
      return;
    }
    if (!fingers.size && !event.isPrimary) return;
    if (pendingTap) clearTimeout(pendingTap);
    surface.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.size === 2) {
      surface.classList.add('paired');
      label('Two fingers · Back');
      trace(event);
      clearTimeout(arm);
      clearTimeout(pendingTap);
      pendingTap = 0;
      pair = true;
      return;
    }
    gestureSession = id;
    started = performance.now();
    moved = pair = ready = false;
    const bounds = surface.getBoundingClientRect();
    originX = bounds.left + surface.clientLeft;
    originY = bounds.top + surface.clientTop;
    firstPointer = event.pointerId;
    points.length = 0;
    trace(event);
    label('Lift to select');
    surface.classList.remove('paired', 'finished');
    surface.classList.add('touching');
    arm = window.setTimeout(() => {
      if (moved || pair || direction) return;
      clearTimeout(pendingTap);
      pendingTap = 0;
      ready = true;
      surface.classList.add('armed');
      label('Slide left or right to seek');
    }, 400);
    deadline = window.setTimeout(cancel, 30000);
  });

  function move(event: PointerEvent) {
    const start = fingers.get(event.pointerId);
    const id = gestureSession;
    if (!start || !id) return;
    trace(event);
    if (seek) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    const distance = Math.max(Math.abs(dx), Math.abs(dy));
    if (distance > 10 && !moved) {
      moved = true;
      if (!ready) label(pair ? 'Lift to reset' : 'Keep sliding');
    }
    const threshold = levels.get(sensitivity.value) ?? 24;
    if (pair || distance < threshold) {
      if (repeat) { clearInterval(repeat); repeat = 0; }
      return;
    }
    const key: Direction = horizontal ? (dx > 0 ? 'RIGHT' : 'LEFT') : (dy > 0 ? 'DOWN' : 'UP');
    if (!direction) {
      clearTimeout(pendingTap);
      pendingTap = 0;
      direction = key;
      clearTimeout(arm);
      surface.dataset.direction = key;
      if (ready && horizontal) {
        const action = seek = { id: request(), sessionId: id, forward: dx > 0 };
        label(action.forward ? 'Fast-forward' : 'Rewind');
        void Remote.seek({ ...action, pressed: true }).catch(() => {
          if (seek === action) {
            cancel();
            remoteError('Could not seek. Check playback.');
          }
        });
        return;
      }
      label(key[0] + key.slice(1).toLowerCase());
      send(key, id);
    }
    if (!repeat && key === direction && distance >= threshold * 2.5) {
      repeat = window.setTimeout(() => {
        send(key, id, true);
        repeat = window.setInterval(() => send(key, id, true), 150);
      }, 320);
    } else if (repeat && (key !== direction || distance < threshold * 2)) {
      clearInterval(repeat);
      repeat = 0;
    }
  }
  surface.addEventListener('pointermove', move);
  surface.addEventListener('pointerup', event => {
    const id = gestureSession;
    if (!id || !fingers.has(event.pointerId)) return;
    move(event);
    fingers.delete(event.pointerId);
    if (fingers.size) return;
    const tap = !moved && !direction && !ready && performance.now() - started < 400;
    if (direction && session() === id) feedback();
    if (direction || tap) surface.classList.add('finished');
    else label();
    endGesture();
    if (!tap) { clearTimeout(pendingTap); pendingTap = 0; return; }
    if (pair) {
      send('BACK', id);
    } else if (pendingTap) {
      clearTimeout(pendingTap);
      pendingTap = 0;
      send('PLAY_PAUSE', id);
    } else {
      pendingTap = window.setTimeout(() => {
        pendingTap = 0;
        send('OK', id);
      }, 270);
    }
  });
  for (const name of ['pointercancel', 'lostpointercapture'] as const) {
    surface.addEventListener(name, event => {
      if (fingers.has(event.pointerId)) cancel();
    });
  }
  // A new control must not inherit a pending tap or an active seek.
  document.addEventListener('pointerdown', event => {
    if ((pendingTap || fingers.size) && !surface.contains(event.target as Node)) cancel();
  }, true);
  window.addEventListener('blur', cancel);
  document.addEventListener('visibilitychange', () => { if (document.hidden) cancel(); });
  display();
  return Object.assign(cancel, { reload, toggleNumbers });
}
