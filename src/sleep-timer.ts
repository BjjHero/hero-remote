import { Remote } from './services/remote';

export const timerMarkup = `
  <dialog id="sleep" aria-labelledby="sleep-title">
    <header><h2 id="sleep-title">Sleep timer</h2><button type="button" id="sleep-done">Done</button></header>
    <div class="sleep-face">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
        <path d="M20.7 14.1A9 9 0 0 1 9.9 3.3a9 9 0 1 0 10.8 10.8Z"/>
        <path d="M17 3v6m-3-3h6"/>
      </svg>
      <strong id="sleep-time">Off</strong>
      <span id="sleep-label">Put the TV stick to sleep</span>
    </div>
    <div class="sleep-presets">
      ${[15,30,45,60,90,120].map(m => `<button type="button" value="${m}">${m} min</button>`).join('')}
    </div>
    <form id="sleep-custom">
      <label for="sleep-minutes">Custom minutes</label>
      <input type="number" id="sleep-minutes" inputmode="numeric" min="1" max="720" required step="1" placeholder="1–720">
    </form>
    <p id="sleep-message" role="status"></p>
    <button type="submit" form="sleep-custom" id="sleep-start" class="primary">Start timer</button>
    <button type="button" id="sleep-stop" hidden>Cancel timer</button>
    <p>Keep Hero Remote running and connected. You can lock your phone. Changing connections cancels the timer. Android may delay sleep during battery saving.</p>
  </dialog>`;

function format(seconds: number) {
  const part = (n: number) => String(n).padStart(2,'0');
  return (seconds >= 3600 ? Math.floor(seconds/3600) + ':' : '') +
    part(Math.floor(seconds/60) % 60) + ':' + part(seconds % 60);
}

export function setupSleepTimer(feedback: () => void) {
  const get = (id: string) => document.getElementById(id)!;
  const panel = get('sleep') as HTMLDialogElement;
  const power = document.querySelector<HTMLButtonElement>('[data-key="POWER"]')!;
  const input = get('sleep-minutes') as HTMLInputElement;
  const presets = Array.from(panel.querySelectorAll<HTMLButtonElement>('.sleep-presets button'));
  const chip = get('sleep-chip');
  const settings = get('sleep-settings') as HTMLButtonElement;
  const start = get('sleep-start') as HTMLButtonElement;
  const stop = get('sleep-stop') as HTMLButtonElement;
  const status = get('sleep-message');
  let session: string | undefined;
  let revision = 0;
  let end = 0;
  let ticker = 0;
  let synced = 0;
  let pending = false;
  let held = false;
  let hold = 0;

  function paint() {
    const now = Date.now();
    const seconds = Math.max(0, Math.ceil((end - now) / 1000));
    const value = !end ? 'Off' : seconds ? format(seconds) : 'Sending…';
    get('sleep-time').textContent = value;
    get('sleep-label').textContent = end ? 'Time remaining' : 'Put the TV stick to sleep';
    chip.hidden = !end;
    chip.textContent = '☾ ' + value;
    settings.hidden = !session;
    settings.textContent = end ? 'Sleep timer · ' + value : 'Sleep timer';
    start.textContent = end ? 'Replace timer' : 'Start timer';
    stop.hidden = !end;
    stop.disabled = pending;
    start.disabled = pending || !input.validity.valid;
    for (const preset of presets) preset.setAttribute('aria-pressed', String(input.value === preset.value));
  }
  function tick() {
    if (document.hidden || !end) return;
    paint();
    if (!pending && Date.now() - synced >= (Date.now() >= end ? 1500 : 15000)) void update();
  }
  async function update(minutes?: number) {
    if (!session || (pending && minutes === undefined)) return;
    const id = ++revision;
    if (minutes !== undefined) {
      pending = true;
      status.textContent = '';
      paint();
    }
    try {
      const state = await Remote.sleepTimer({sessionId: session, minutes});
      if (revision !== id || state.sessionId !== session) return;
      synced = Date.now();
      end = state.remaining > 0 ? synced + state.remaining : 0;
      clearInterval(ticker);
      if (end && !document.hidden) ticker = window.setInterval(tick, 1000);
      status.textContent = state.message || '';
      if (minutes !== undefined) {
        feedback();
        panel.close();
      }
    } catch {
      if (revision === id) {
        synced = Date.now();
        status.textContent = 'Cannot check the timer. Verify your TV connection.';
      }
    } finally {
      if (revision === id) { pending = false; paint(); }
    }
  }
  function open() {
    if (!session || panel.open) return;
    input.value = '30';
    paint();
    panel.showModal();
    panel.scrollTop = 0;
    void update();
  }
  settings.onclick = chip.onclick = open;
  get('sleep-done').onclick = () => panel.close();
  for (const preset of presets) preset.onclick = () => { input.value = preset.value; paint(); };
  input.oninput = paint;
  get('sleep-custom').onsubmit = event => {
    event.preventDefault();
    if (!pending && input.validity.valid) void update(input.valueAsNumber);
  };
  stop.onclick = () => void update(0);
  power.oncontextmenu = event => event.preventDefault();
  power.onpointerdown = event => {
    if (!event.isPrimary || event.button !== 0) return;
    held = false;
    clearTimeout(hold);
    hold = window.setTimeout(() => { held = true; feedback(); open(); }, 550);
  };
  for (const event of ['pointerup','pointerleave','pointercancel','lostpointercapture']) {
    power.addEventListener(event, () => clearTimeout(hold));
  }
  power.addEventListener('click', event => {
    if (held && event.detail !== 0) { held = false; event.preventDefault(); event.stopImmediatePropagation(); }
  }, true);
  document.addEventListener('visibilitychange', () => {
    clearTimeout(hold);
    if (document.hidden) clearInterval(ticker);
    else void update();
  });
  return (next?: string) => {
    if (session === next) return;
    session = next;
    revision++;
    pending = false;
    end = 0;
    clearTimeout(hold);
    clearInterval(ticker);
    panel.close();
    status.textContent = '';
    paint();
    if (session) void update();
  };
}
