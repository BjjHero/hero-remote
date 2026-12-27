import { remoteIcon } from './remote-icons';
import { Remote, type RemoteKey } from './services/remote';

const storeKey = 'tv-favorites-v1';
const moves = ['UP', 'LEFT', 'OK', 'RIGHT', 'DOWN'] as const;
type Move = typeof moves[number];
type Favorite = { name: string; path: Move[]; slow: boolean };
const symbols = { UP: '↑', LEFT: '←', OK: 'OK', RIGHT: '→', DOWN: '↓' };

function loadFavorites(): Favorite[] {
  try {
    const entries = JSON.parse(localStorage.getItem(storeKey) || '[]');
    return entries.filter((item: Favorite) => typeof item?.name === 'string' && item.name.trim() &&
      Array.isArray(item.path) && item.path.length <= 100 && item.path[item.path.length - 1] === 'OK' &&
      item.path.every(step => moves.includes(step)));
  } catch { return []; }
}

export function setupLauncher(session: () => string | undefined, press: () => number, feedback: () => void) {
  const panel = document.getElementById('launcher') as HTMLDialogElement;
  const favorites = loadFavorites();
  let generation = 0;
  let hold = 0;

  function close() {
    generation++;
    clearTimeout(hold);
    panel.close();
  }
  panel.oncancel = close;
  document.addEventListener('visibilitychange', () => { if (document.hidden) close(); });
  function open() {
    if (!session()) return;
    feedback();
    library();
    panel.showModal();
  };

  function favorite(name: string) {
    const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim();
    const matches = favorites.filter(app => normalize(app.name) === normalize(name));
    if (matches.length !== 1) return;
    return () => {
      if (!session() || panel.open) return;
      panel.showModal();
      void launch(matches[0]);
    };
  }
  function reload() { favorites.splice(0, favorites.length, ...loadFavorites()); }
  return { close, favorite, open, reload };

  function add<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', parent: HTMLElement = panel) {
    const node = document.createElement(tag);
    node.textContent = text;
    parent.append(node);
    return node;
  }
  function button(label: string, action: () => void, parent: HTMLElement = panel) {
    const node = add('button', label, parent);
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  function view(title: string) {
    generation++;
    clearTimeout(hold);
    panel.replaceChildren();
    const header = add('header');
    add('h2', title, header).id = 'launcher-title';
    button('Done', close, header);
    panel.scrollTop = 0;
  }
  function persist(next: Favorite[]) {
    try { localStorage.setItem(storeKey, JSON.stringify(next)); }
    catch { add('p', 'Could not save on this phone. Check available storage.'); return; }
    favorites.splice(0, favorites.length, ...next);
    feedback();
    library();
  }
  function library(managing = false) {
    view('TV apps');
    if (favorites.length) {
      add('p', managing ? 'Choose an app to edit or move.' : 'Tap to open. Hold to edit or rearrange.');
    } else {
      add('p', 'Save any app you can open from TV Home. Teach the route once and use it over Wi-Fi or Bluetooth.');
    }
    const grid = add('div');
    grid.className = 'app-grid';
    favorites.forEach((app, index) => {
      const tile = button('', () => managing ? edit(index) : launch(app), grid);
      tile.setAttribute('aria-label', app.name);
      const badge = add('b', Array.from(app.name)[0].toUpperCase(), tile);
      badge.setAttribute('aria-hidden','true');
      add('span', app.name, tile);
      tile.oncontextmenu = event => event.preventDefault();
      tile.onpointerdown = event => {
        if (!event.isPrimary || event.button !== 0) return;
        hold = window.setTimeout(() => { feedback(); edit(index); }, 520);
      };
      tile.onpointerup = tile.onpointercancel = tile.onpointerleave = () => clearTimeout(hold);
    });
    button('+ Add app', () => teach()).className = 'launch-primary';
    if (favorites.length) button(managing ? 'Finish editing' : 'Manage apps', () => library(!managing));
  }
  function edit(index: number) {
    const item = favorites[index];
    view(item.name);
    const name = add('input');
    name.setAttribute('aria-label', 'App name');
    name.value = item.name;
    name.maxLength = 48;
    const slow = speed(item.slow);
    const next = favorites.slice();
    const save = () => {
      next[index] = { ...item, name: name.value.trim() || item.name, slow: slow.checked };
    };
    button('Save changes', () => { save(); persist(next); }).className = 'launch-primary';
    button('Teach again', () => { save(); teach(index, next[index]); });
    const row = add('div');
    row.className = 'app-row';
    for (const offset of [-1, 1]) {
      const dest = index + offset;
      button(offset < 0 ? 'Move earlier' : 'Move later', () => {
        save();
        [next[dest], next[index]] = [next[index], next[dest]];
        persist(next);
      }, row).disabled = !next[dest];
    }
    const remove = button('Remove shortcut', () => {
      remove.textContent = 'Confirm removal';
      remove.onclick = () => persist(favorites.filter(entry => entry !== item));
    });
    remove.className = 'app-remove';
    button('Back to apps', () => library());
  }
  function speed(checked: boolean) {
    const label = add('label');
    const input = add('input', '', label);
    input.type = 'checkbox';
    input.checked = checked;
    label.append('Extra time for slow TVs');
    return input;
  }
  function teach(index = favorites.length, previous?: Favorite) {
    view('Add app');
    add('p', 'Enter its name, then follow the TV screen. Start sends Home to your TV.');
    const name = add('input');
    name.placeholder = 'App name';
    name.setAttribute('aria-label', 'App name');
    name.maxLength = 48;
    name.value = previous?.name ?? '';
    const slow = speed(previous?.slow ?? false);
    const start = button('Start from Home', () => record(index, name.value.trim(), slow.checked));
    start.className = 'launch-primary';
    name.oninput = () => { start.disabled = !name.value.trim(); };
    start.disabled = !name.value.trim();
    button('Back to apps', () => library());
  }

  // Bind every step to the original connection and view, including after awaits.
  function sender() {
    const sessionId = session();
    const token = generation;
    const active = () => token === generation && panel.open && !!sessionId &&
      sessionId === session() && !document.hidden;
    return async (key: RemoteKey, delay = 0) => {
      if (!active() || !sessionId) return false;
      try {
        await Remote.sendKey({ sessionId, key, pressId: press() });
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        return active();
      } catch {
        if (active()) {
          view('Shortcut stopped');
          add('p', 'Could not send a key. Check your TV connection and try again.');
          button('Back to apps', () => library());
        }
        return false;
      }
    };
  }
  async function record(index: number, name: string, slow: boolean) {
    view(name);
    const send = sender();
    const path: Move[] = [];
    const help = add('p', 'Returning to TV Home…');
    if (!await send('HOME', slow ? 2100 : 1200)) return;
    help.textContent = 'Use these arrows on the TV. Press OK to enter folders or open the app. Save after it opens.';
    const trail = add('output', 'Home');
    const pad = add('div');
    pad.className = 'app-pad';
    const save = button('Save shortcut', () => {
      const next = favorites.slice();
      next[index] = { name, path, slow };
      persist(next);
    });
    save.disabled = true;
    save.className = 'launch-primary';
    let pending = false;
    for (const key of moves) {
      const arrow = button('', async () => {
        if (pending || path.length >= 100) return;
        pending = true;
        save.disabled = true;
        feedback();
        if (!await send(key)) return;
        pending = false;
        path.push(key);
        trail.textContent = 'Home  ' + path.map(step => symbols[step]).join('  ');
        trail.scrollLeft = trail.scrollWidth;
        save.disabled = key !== 'OK';
        if (path.length === 100) help.textContent = 'Step limit reached. Save or start again.';
      }, pad);
      arrow.setAttribute('aria-label', key);
      if (key === 'OK') arrow.textContent = key;
      else arrow.innerHTML = remoteIcon(key.toLowerCase() as 'up'|'left'|'right'|'down');
    }
    button('Start again', () => record(index, name, slow));
    button('Back to apps', () => library());
  }
  async function launch(app: Favorite) {
    view(app.name);
    const send = sender();
    const status = add('p', 'Returning to TV Home…');
    status.setAttribute('role', 'status');
    const progress = add('progress');
    progress.max = app.path.length + 1;
    progress.value = 0;
    button('Stop', () => library());
    feedback();
    if (!await send('HOME', app.slow ? 2100 : 1200)) return;
    progress.value++;
    for (const [i, key] of app.path.entries()) {
      status.textContent = 'Opening app · ' + (i + 1) + ' of ' + app.path.length;
      const pause = key === 'OK' ? 1100 : 240;
      if (!await send(key, i === app.path.length - 1 ? 0 : pause * (app.slow ? 2 : 1))) return;
      progress.value++;
    }
    close();
  }
}
