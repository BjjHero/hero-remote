import { Remote, type ConnectionState } from './services/remote';
import { remoteIcon } from './remote-icons';

export type Tv = {
  id: string; host?: string; bluetooth?: string; name?: string; alias?: string;
  last: 'wifi' | 'bluetooth'; prefer?: 'wifi' | 'bluetooth';
  automatic: boolean;
};
const catalog = 'saved-tvs-v1';
const selected = 'selected-tv';
const localKeys = ['tv-favorites-v1','touch-sensitivity'];
const get = (key: string) => localStorage.getItem(key) || undefined;
const put = (key: string, value?: string) => value ? localStorage.setItem(key,value) : localStorage.removeItem(key);
const tvKey = (id: string, key: string) => 'profile:' + id + ':' + key;
export const title = (tv: Tv) => tv.alias || tv.name || tv.bluetooth || tv.host || 'Android TV';

function readList(): Tv[] {
  if (get(catalog)) {
    try {
      const list = JSON.parse(get(catalog)!);
      if (Array.isArray(list)) return list.filter(tv => typeof tv?.id === 'string' && (tv.host || tv.bluetooth));
    } catch { /* Recover from the previous single-TV preferences. */ }
  }
  const host = get('tv-host');
  const bluetooth = get('bluetooth-name');
  if (!host && !bluetooth) return [];
  const id = host ? 'wifi:' + host : 'bt:legacy';
  put(selected,id);
  return [{id, host, bluetooth, name: get('tv-device-name'),
    last: get('last-transport') === 'bluetooth' ? 'bluetooth' : 'wifi', automatic: !get('fallback-off')}];
}

export const tvs = readList();
export const currentTv = () => tvs.find(tv => tv.id === get(selected));
export const saveTvs = () => put(catalog, JSON.stringify(tvs));
export const preferred = (tv: Tv) => tv.prefer || tv.last;
if (tvs.length) saveTvs();

export function selectTv(state: Extract<ConnectionState, {state:'connected'}>, name?: string) {
  const old = currentTv();
  const host = state.bluetoothName ? undefined : state.host;
  const id = state.profileId || (host ? 'wifi:' + host : old?.id || 'bt:legacy');
  let tv = tvs.find(item => item.id === id);
  if (!tv) {
    tv = {id, last: 'wifi', automatic: true};
    tvs.push(tv);
  }
  if (old && old.id !== id) {
    for (const key of localKeys) {
      put(tvKey(old.id,key), get(key));
      put(key,get(tvKey(id,key)));
    }
  }
  if (host) tv.host = host;
  if (name) tv.name = name;
  if (state.bluetoothName) tv.bluetooth = state.bluetoothName;
  tv.last = state.bluetoothName ? 'bluetooth' : 'wifi';
  tv.automatic = state.automatic ?? tv.automatic ?? true;
  put(selected,id);
  put('tv-host',tv.host);
  put('tv-device-name',tv.name);
  put('bluetooth-name',tv.bluetooth);
  put('bluetooth-saved',tv.bluetooth ? '1' : undefined);
  put('fallback-off',tv.automatic ? undefined : '1');
  put('last-transport',tv.last);
  saveTvs();
  return tv;
}

export function setupTvs(options: {
  active: () => boolean;
  connect: (tv: Tv) => void;
  addWifi: () => void;
  addBluetooth: () => void;
  refresh: () => void;
}) {
  const panel = document.getElementById('tv-picker') as HTMLDialogElement;
  function node<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', parent: HTMLElement = panel) {
    const el = document.createElement(tag);
    el.textContent = text;
    parent.append(el);
    return el;
  }
  function button(text: string, click: () => void, parent: HTMLElement = panel) {
    const el = node('button',text,parent);
    el.type = 'button';
    el.onclick = click;
    return el;
  }
  function header(text: string) {
    panel.replaceChildren();
    const head = node('header');
    node('h2',text,head).id = 'tv-picker-title';
    button('Done',()=>panel.close(),head);
    panel.scrollTop = 0;
  }
  const connected = (tv: Tv) => options.active() && tv === currentTv();
  function list() {
    header('My TVs');
    if (!tvs.length) node('p','Connect a TV to save it here.');
    for (const tv of tvs) {
      const row = node('div');
      row.className = 'tv-row';
      const pick = button('', () => {
        panel.close();
        if (!connected(tv)) options.connect(tv);
      },row);
      const icon = node('span','',pick);
      icon.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="2" y="4" width="20" height="14" rx="3"/><path d="M8 21h8"/></svg>';
      const info = node('span','',pick);
      const sameName = tvs.filter(item => title(item) === title(tv));
      const label = sameName.length > 1 ? title(tv) + ' · ' + (sameName.indexOf(tv) + 1) : title(tv);
      node('strong',label,info);
      const method = (connected(tv) ? tv.last : preferred(tv)) === 'bluetooth' ? 'Bluetooth' : 'Wi-Fi';
      node('small', (connected(tv) ? 'Connected · ' : '') + method, info);
      if (tv.host) node('small',tv.host,info);
      if (connected(tv)) row.classList.add('tv-current');
      const change = button('',()=>edit(tv),row);
      change.innerHTML = remoteIcon('settings');
      change.setAttribute('aria-label','Manage ' + label);
    }
    button('+ Add Wi-Fi TV', () => { panel.close(); options.addWifi(); }).className = 'primary';
    button('+ Add Bluetooth TV', () => { panel.close(); options.addBluetooth(); });
    node('p','Switching TVs ends the current connection and cancels its sleep timer.');
  }
  function edit(tv: Tv) {
    header('Manage TV');
    const label = node('label','TV name');
    const input = node('input','',label);
    input.maxLength = 48;
    input.value = title(tv);
    node('p', [tv.host,tv.bluetooth].filter(Boolean).join(' · '));
    const pref = node('label','Connect first');
    const select = node('select','',pref);
    select.add(new Option('Last used',''));
    if (tv.host) select.add(new Option('Wi-Fi','wifi'));
    if (tv.bluetooth) select.add(new Option('Bluetooth','bluetooth'));
    select.value = tv.prefer || '';
    const save = button('Save changes', () => {
      if (!input.value.trim()) return;
      tv.alias = input.value.trim();
      tv.prefer = (select.value || undefined) as Tv['prefer'];
      saveTvs();
      options.refresh();
      list();
    });
    save.className = 'primary';
    input.oninput = () => { save.disabled = !input.value.trim(); };
    button('Back to TVs',list);
    if (connected(tv)) {
      node('p','Disconnect before removing this TV.');
      return;
    }
    const remove = button('Forget TV', () => {
      const note = node('p','This removes saved shortcuts and Wi-Fi pairing from this phone. Android Bluetooth pairing stays intact.');
      remove.textContent = 'Confirm removal';
      remove.onclick = async () => {
        if (connected(tv)) return list();
        remove.disabled = true;
        try {
          await Remote.forgetTv({profileId:tv.id, savedHost:currentTv()?.host});
          if (tv === currentTv()) {
            for (const key of [selected,'tv-host','tv-device-name','bluetooth-name','bluetooth-saved','fallback-off',...localKeys])
              localStorage.removeItem(key);
            put('last-transport','disconnected');
          }
          for (const key of localKeys) localStorage.removeItem(tvKey(tv.id,key));
          tvs.splice(tvs.indexOf(tv),1);
          saveTvs();
          options.refresh();
          list();
        } catch {
          note.textContent = 'Could not forget this TV. Disconnect and try again.';
          remove.disabled = false;
        }
      };
    });
    remove.className = 'tv-remove';
  }
  for (const trigger of Array.from(document.querySelectorAll<HTMLButtonElement>('[data-tvs]'))) {
    trigger.onclick = () => { list(); panel.showModal(); };
  }
  return () => panel.close();
}
