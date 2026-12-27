import { ImpactStyle } from '@capacitor/haptics';
import { remoteIcon } from './remote-icons';

const modes = ['Dark', 'Light', 'System'];
const colors = ['Ember', 'Mint', 'Ocean', 'Iris', 'Rose'];
const feedback = ['Off', 'Light', 'Auto', 'Strong'];
const sections = ['Shortcuts', 'Direction pad', 'Navigation', 'Volume', 'Playback'];
const storage = 'remote-look-v1';
const defaults = { shortcut: 'Keyboard', mode: 'Dark', accent: 'Ember', force: 'Auto', rows: sections };
type Preferences = typeof defaults;

function read(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(storage) || '{}');
    return {
      shortcut: value.shortcut === 'Numbers' ? 'Numbers' : 'Keyboard',
      mode: modes.includes(value.mode) ? value.mode : defaults.mode,
      accent: colors.includes(value.accent) ? value.accent : defaults.accent,
      force: feedback.includes(value.force) ? value.force : defaults.force,
      rows: Array.isArray(value.rows) && value.rows.length === sections.length &&
        sections.every(label => value.rows.includes(label)) ? value.rows : sections,
    };
  } catch { return defaults; }
}

function choices(key: string, title: string, options: string[]) {
  return `<fieldset><legend>${title}</legend><div class="look-options">
    ${options.map(label => `<button type="button" data-option="${key}" value="${label}" aria-label="${label}">
      ${key === 'accent' ? `<span data-accent="${label}">${remoteIcon('check')}</span>` : label}
    </button>`).join('')}
  </div></fieldset>`;
}

export const lookPanel = `
  <dialog id="look" aria-labelledby="look-title">
    <header><h2 id="look-title">Personalization</h2><button id="look-close" type="button">Done</button></header>
    <div class="look-preview" aria-hidden="true">${remoteIcon('left')}<b>OK</b>${remoteIcon('right')}</div>
    ${choices('mode','Appearance',modes)}
    ${choices('accent','Accent color',colors)}
    ${choices('force','Haptic feedback',feedback)}
    <p id="look-hint"></p>
    ${choices('shortcut','Third shortcut',['Keyboard','Numbers'])}
    <p>Hold the shortcut to open the other option.</p>
    <details><summary>Button layout</summary><div id="look-order"></div></details>
    <button type="button" id="look-reset">Restore defaults</button>
    <p id="look-error" role="status" hidden>Changes apply until you close the app. Storage is unavailable.</p>
  </dialog>`;

export function setupPersonalization(controls: HTMLElement, pulse: () => void) {
  const panel = document.querySelector<HTMLDialogElement>('#look')!;
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: light)');
  const prefs = { ...read() };
  const options = Array.from(panel.querySelectorAll<HTMLButtonElement>('button[data-option]'));
  const order = panel.querySelector<HTMLElement>('#look-order')!;
  const rows = new Map(Array.from(controls.children, (node, i) => [sections[i], node] as const));
  const buttons = new Map<string, HTMLElement>();

  const shortcut = document.getElementById('keypad-toggle')!;
  function updateShortcut() {
    const pad = shortcut.getAttribute('aria-pressed') === 'true';
    const numbers = prefs.shortcut === 'Numbers';
    shortcut.dataset.primary = prefs.shortcut;
    shortcut.setAttribute('aria-label', pad ? 'Return to remote' : numbers ? 'Numeric keypad' : 'TV keyboard');
    shortcut.title = pad || numbers ? 'Hold for TV keyboard' : 'Hold for numeric keypad';
  }
  shortcut.addEventListener('padchange',updateShortcut);

  function appearance() {
    root.dataset.theme = prefs.mode === 'System' ? (system.matches ? 'Light' : 'Dark') : prefs.mode;
    root.dataset.accent = prefs.accent;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content',
      root.dataset.theme === 'Light' ? '#f2f4f8' : '#101114');
  }
  function apply(save = true) {
    appearance();
    updateShortcut();
    for (const button of options) {
      const key = button.dataset.option as 'mode' | 'accent' | 'force' | 'shortcut';
      button.setAttribute('aria-pressed', String(prefs[key] === button.value));
    }
    panel.querySelector('#look-hint')!.textContent = prefs.force === 'Auto'
      ? 'Auto varies feedback by action. Your phone’s vibration settings still apply.'
      : prefs.force === 'Off' ? 'Remote vibration is off.' : 'Your phone’s vibration settings still apply.';
    prefs.rows.forEach((label, i) => {
      const item = buttons.get(label)!;
      if (order.children[i] !== item) order.insertBefore(item, order.children[i] ?? null);
      const node = rows.get(label)!;
      if (controls.children[i] !== node) controls.insertBefore(node, controls.children[i] ?? null);
      const [up, down] = Array.from(item.querySelectorAll('button'));
      up.disabled = i === 0;
      down.disabled = i === sections.length - 1;
    });
    if (!save) return;
    const error = panel.querySelector<HTMLElement>('#look-error')!;
    try { localStorage.setItem(storage, JSON.stringify(prefs)); error.hidden = true; }
    catch { error.hidden = false; }
    pulse();
  }

  for (const label of sections) {
    const item = document.createElement('div');
    item.textContent = label;
    buttons.set(label, item);
    for (const offset of [-1, 1]) {
      const direction = offset < 0 ? 'up' : 'down';
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('aria-label', 'Move ' + label + ' ' + direction);
      button.innerHTML = remoteIcon(direction);
      button.onclick = () => {
        const i = prefs.rows.indexOf(label);
        const j = i + offset;
        if (!prefs.rows[j]) return;
        const next = [...prefs.rows];
        [next[i], next[j]] = [next[j], next[i]];
        prefs.rows = next;
        apply();
        (button.disabled ? item.querySelector<HTMLButtonElement>('button:enabled')! : button).focus({preventScroll:true});
      };
      item.append(button);
    }
  }
  for (const button of options) button.onclick = () => {
    prefs[button.dataset.option as 'mode' | 'accent' | 'force' | 'shortcut'] = button.value;
    apply();
  };
  document.getElementById('personalize')!.onclick = () => {
    panel.showModal();
    panel.scrollTop = 0;
  };
  document.getElementById('look-close')!.onclick = () => panel.close();
  document.getElementById('look-reset')!.onclick = () => { Object.assign(prefs, defaults); apply(); };
  system.addEventListener('change', appearance);
  apply(false);
  return {
    close: () => panel.close(),
    impact: (style: ImpactStyle) => prefs.force === 'Off' ? undefined : prefs.force === 'Strong'
      ? ImpactStyle.Heavy : prefs.force === 'Light' ? ImpactStyle.Light : style,
  };
}
