import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { appMarkup } from './screens';
import { startSplash } from './startup';
import './styles/main.css';
import {
  Remote, newerConnectionState, type ConnectionState, type DiscoveredDevice, type DiscoverySnapshot, type RemoteKey,
} from './services/remote';

type Screen = 'remote' | 'disconnected' | 'discovery' | 'manual' | 'connecting' | 'pairing' | 'success' | 'failure' | 'settings';
type Device = { host: string; name?: string };
type Scan = { id: string; revision: number; running: boolean; devices: DiscoveredDevice[]; selecting: boolean };

const appRoot = document.querySelector<HTMLDivElement>('#app');
if (!appRoot) throw new Error('Application root not found');
const app = appRoot;
app.innerHTML = appMarkup;

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const screens = app.querySelectorAll<HTMLElement>('[data-screen]');
const controls = element('remote-controls');
const keys = controls.querySelectorAll<HTMLButtonElement>('[data-key]');
const settingsToggle = element<HTMLButtonElement>('settings-toggle');
const keypadToggle = element<HTMLButtonElement>('keypad-toggle');
const directionPad = element('direction-pad');
const keypad = element('keypad');
const host = element<HTMLInputElement>('host');
const code = element<HTMLInputElement>('code');
const discoveryResults = element<HTMLUListElement>('discovery-results');
const requestPrefix = Date.now().toString(36);
const stateLabels = {
  connected: 'Connected', disconnected: 'Disconnected', connecting: 'Connecting', reconnecting: 'Reconnecting',
};
const pairingRequiredCodes = new Set(['PAIRING_REQUIRED', 'TV_IDENTITY_CHANGED', 'PAIRING_REJECTED']);

let screen: Screen = 'disconnected';
let optionsBack: 'home' | 'settings' | 'failure' = 'home';
let connection: ConnectionState = { state: 'disconnected', revision: -1 };
let lastDevice: Device | undefined = readLastDevice();
let currentDevice: Device | undefined;
let target: Device | undefined;
let failureDevice: Device | undefined;
let failureAction: 'connect' | 'pair' = 'connect';
let pairAttempt: { id: string; ready: boolean; submitting: boolean } | undefined;
let scan: Scan | undefined;
let requestId = 0;
let pressId = 0;
let busy = false;
let disconnecting = false;
let connectionRequest = 0;
let statePoll: ReturnType<typeof setInterval> | undefined;
let successTimer: ReturnType<typeof setTimeout> | undefined;
const discoveryRows = new Map<number, HTMLLIElement>();

function readLastDevice(): Device | undefined {
  const savedHost = localStorage.getItem('tv-host')?.trim();
  return savedHost ? { host: savedHost, name: localStorage.getItem('tv-device-name') ?? undefined } : undefined;
}

function remember(device: Device) {
  lastDevice = device;
  localStorage.setItem('tv-host', device.host);
  if (device.name) localStorage.setItem('tv-device-name', device.name);
  else localStorage.removeItem('tv-device-name');
}

function deviceName(device?: Device) {
  return device?.name || 'Android TV';
}

function setText(id: string, value = '') {
  const node = element(id);
  if (node.textContent !== value) node.textContent = value;
}

function safeError(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

function errorCode(error: unknown): string | undefined {
  return (error as { code?: string } | null | undefined)?.code;
}

function tapFeedback(style = ImpactStyle.Light) {
  if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('Haptics')) return;
  void Haptics.impact({ style }).catch(() => {});
}

function render() {
  const blocked = busy || disconnecting;
  const authenticated = connection.state === 'connected';
  const remoteVisible = authenticated && screen === 'remote';
  for (const view of screens) {
    view.hidden = view.dataset.screen !== screen || (view === controls && !authenticated);
  }
  for (const key of keys) key.disabled = !remoteVisible;
  settingsToggle.hidden = screen !== 'remote' && screen !== 'disconnected';
  settingsToggle.disabled = blocked;
  element('remote-status').hidden = !remoteVisible;
  element('connection-note').hidden = !remoteVisible || !element('connection-note').textContent;
  setText('remote-device', deviceName(currentDevice));

  const settingsDevice = currentDevice ?? target ?? lastDevice;
  setText('settings-device', settingsDevice ? deviceName(settingsDevice) : 'None');
  setText('settings-address', connection.host ?? settingsDevice?.host ?? '—');
  setText('settings-connection', stateLabels[connection.state]);
  element('disconnect').hidden = connection.state === 'disconnected';
  element<HTMLButtonElement>('retry-last').disabled = blocked || !lastDevice;
  element<HTMLButtonElement>('retry-attempt').disabled = blocked || !failureDevice;
  setText('retry-attempt', failureAction === 'pair' ? 'Pair TV' : 'Try again');
  element('pair-attempt').hidden = !failureDevice || failureAction === 'pair';
  element('retry-status').hidden = connection.state !== 'reconnecting';
  element('pairing-form').hidden = !pairAttempt?.ready;
  element('scan-spinner').hidden = !scan?.running;
  element('scan-cancel').hidden = !scan?.running;
  element('scan-retry').hidden = Boolean(scan?.running);
  for (const section of ['disconnected', 'manual', 'pairing', 'connecting', 'settings', 'failure']) {
    app.querySelectorAll<HTMLButtonElement | HTMLInputElement>(`[data-screen="${section}"] button, [data-screen="${section}"] input`)
      .forEach(control => {
        if (control.id === 'retry-attempt' || control.id === 'retry-last') return;
        if (control.dataset.action === 'cancel-connection') {
          control.disabled = disconnecting;
        } else {
          control.disabled = blocked || (section === 'pairing' && !!pairAttempt?.submitting);
        }
      });
  }
  discoveryRows.forEach(row => {
    row.querySelector('button')!.disabled = Boolean(scan?.selecting);
  });
}

function show(next: Screen, focus = true) {
  if (screen === next) {
    render();
    return;
  }
  if (screen === 'discovery') stopScan();
  if (screen === 'success') clearTimeout(successTimer);
  screen = next;
  render();
  window.scrollTo(0, 0);
  if (!focus || app.hasAttribute('inert')) return;
  if (next === 'manual') host.focus({ preventScroll: true });
  else if (next === 'remote') settingsToggle.focus({ preventScroll: true });
  else app.querySelector<HTMLElement>(`[data-screen="${next}"] h2`)?.focus({ preventScroll: true });
}

function home() {
  if (connection.state === 'connected') show('remote');
  else if (connection.state === 'connecting') show('connecting');
  else if (connection.state === 'reconnecting') show('failure');
  else show('disconnected');
}

async function perform(action: () => Promise<void>) {
  if (busy || disconnecting) return;
  busy = true;
  render();
  try {
    await action();
  } finally {
    busy = false;
    render();
  }
}

function showFailure(message: string, device = target, action: 'connect' | 'pair' = 'connect') {
  failureDevice = device;
  failureAction = action;
  setText('failure-status', message);
  show('failure');
}

function showSuccess(sessionId: string) {
  setText('success-device', deviceName(currentDevice));
  show('success');
  clearTimeout(successTimer);
  successTimer = setTimeout(() => {
    if (screen === 'success' && connection.state === 'connected' && connection.sessionId === sessionId) show('remote');
  }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 300 : 650);
}

function connectionChanged(next: ConnectionState) {
  if (disconnecting || newerConnectionState(connection, next) === connection) return;
  const previous = connection;
  connection = next;
  if (next.state === 'connecting' || next.state === 'reconnecting') {
    statePoll ??= setInterval(refreshConnection, 2_500);
  } else {
    clearInterval(statePoll);
    statePoll = undefined;
  }

  const foregroundFlow = screen !== 'settings' && screen !== 'discovery' && screen !== 'manual';
  if (next.state === 'connected') {
    const newSession = previous.state !== 'connected' || previous.sessionId !== next.sessionId;
    if (newSession) {
      pressId = 0;
      const matched = target && (!next.host || target.host === next.host) ? target : undefined;
      const saved = lastDevice && (!next.host || lastDevice.host === next.host) ? lastDevice : undefined;
      currentDevice = matched ?? saved ?? (next.host ? { host: next.host } : undefined);
      if (currentDevice) remember(currentDevice);
      localStorage.removeItem('tv-auto-connect-off');
      setText('connection-note');
      if (foregroundFlow) showSuccess(next.sessionId);
    }
  } else if (next.state === 'connecting') {
    setText('connecting-status', next.message || `Connecting to ${deviceName(target ?? currentDevice)}…`);
    if (foregroundFlow) show('connecting');
  } else if (next.state === 'reconnecting' || next.message) {
    const device = target ?? currentDevice ?? lastDevice;
    failureDevice = device;
    failureAction = next.code && pairingRequiredCodes.has(next.code) ? 'pair' : 'connect';
    setText('failure-status', next.message || 'The connection was interrupted.');
    if (screen === 'settings') setText('settings-status', next.message);
    if (foregroundFlow) show('failure');
  } else if (screen === 'remote' || screen === 'success') {
    show('disconnected');
  }
  render();
}

function refreshConnection() {
  void Remote.getConnectionState().then(connectionChanged).catch(() => {});
}

async function startConnection(device: Device, retry = false) {
  await perform(async () => {
    const request = ++connectionRequest;
    target = device;
    setText('connecting-status', `Connecting to ${deviceName(device)}…`);
    show('connecting');
    try {
      const next = await Remote.connectRemote({ host: device.host, retry });
      if (request !== connectionRequest) return;
      connectionChanged(next);
      if (screen === 'connecting' && connection.state === 'connected') show('remote');
    } catch (error) {
      if (request === connectionRequest) showFailure(safeError(error, 'Could not connect to the TV.'), device);
    }
  });
}

async function startPairing(device: Device) {
  if (busy || disconnecting || pairAttempt) return;
  target = device;
  const attempt = { id: `${requestPrefix}-${++requestId}`, ready: false, submitting: false };
  pairAttempt = attempt;
  code.value = '';
  setText('pairing-status', `Requesting a code from ${deviceName(device)}…`);
  show('pairing');
  try {
    await Remote.beginPairing({ host: device.host, pairingId: attempt.id });
    if (pairAttempt !== attempt) return;
    attempt.ready = true;
    setText('pairing-status', 'Enter the code displayed on your TV. It expires after 90 seconds.');
    render();
    code.focus();
  } catch (error) {
    if (pairAttempt !== attempt) return;
    pairingFailed(error, device, 'Could not request a pairing code.');
  }
}

function pairingFailed(error: unknown, device: Device, fallback: string) {
  pairAttempt = undefined;
  code.value = '';
  if (errorCode(error) === 'PAIRING_CANCELLED') show('disconnected');
  else showFailure(safeError(error, fallback), device, 'pair');
}

element('pairing-form').addEventListener('submit', async event => {
  event.preventDefault();
  const attempt = pairAttempt;
  if (busy || disconnecting || !attempt?.ready || attempt.submitting || !target) return;
  tapFeedback();
  const pin = code.value.trim();
  if (!/^[0-9a-f]{6}$/i.test(pin)) {
    setText('pairing-status', 'Enter six characters using 0–9 or A–F.');
    code.focus();
    return;
  }
  const device = target;
  attempt.submitting = true;
  setText('pairing-status', 'Verifying the code…');
  render();
  try {
    const next = await Remote.finishPairing({ pairingId: attempt.id, code: pin });
    if (pairAttempt !== attempt) return;
    pairAttempt = undefined;
    code.value = '';
    remember(device);
    localStorage.removeItem('tv-auto-connect-off');
    connectionChanged(next);
  } catch (error) {
    if (pairAttempt !== attempt) return;
    const fallback = 'Pairing failed. Request a new code.';
    if (errorCode(error) !== 'INVALID_CODE') {
      pairingFailed(error, device, fallback);
      return;
    }
    attempt.submitting = false;
    setText('pairing-status', safeError(error, fallback));
    render();
    code.focus();
    code.select();
  }
});

async function disconnect(userRequested: boolean) {
  if (disconnecting) return;
  disconnecting = true;
  connectionRequest++;
  pairAttempt = undefined;
  code.value = '';
  if (screen === 'pairing') setText('pairing-status', 'Cancelling pairing…');
  render();
  try {
    const next = await Remote.disconnect();
    disconnecting = false;
    connectionChanged(next);
    if (userRequested) localStorage.setItem('tv-auto-connect-off', '1');
    currentDevice = undefined;
    target = undefined;
    show('disconnected');
  } catch (error) {
    disconnecting = false;
    const message = safeError(error, 'Could not close the TV connection.');
    if (screen === 'settings') setText('settings-status', message);
    else showFailure(message);
    refreshConnection();
  } finally {
    render();
  }
}

function openOption(next: 'discovery' | 'manual') {
  if (screen === 'settings' || screen === 'failure') optionsBack = screen;
  else if (screen !== 'discovery' && screen !== 'manual') optionsBack = 'home';
  if (next === 'manual') {
    host.value = (optionsBack === 'failure' ? failureDevice : currentDevice ?? lastDevice)?.host ?? '';
    setText('manual-status');
  }
  show(next);
  if (next === 'discovery') void startScan();
}

function back() {
  if (optionsBack === 'settings' || (optionsBack === 'failure' && connection.state !== 'connected')) show(optionsBack);
  else home();
}

function stopScan() {
  const previous = scan;
  scan = undefined;
  discoveryRows.clear();
  discoveryResults.replaceChildren();
  if (previous) void Remote.cancelDiscovery({ scanId: previous.id }).catch(() => {});
}

function updateDiscovery(snapshot: DiscoverySnapshot) {
  if (!scan || !scan.running || snapshot.scanId !== scan.id || snapshot.revision <= scan.revision) return;
  scan.revision = snapshot.revision;
  scan.devices = snapshot.devices;
  renderDiscovery();
}

function renderDiscovery() {
  const devices = scan?.devices ?? [];
  const ids = new Set(devices.map(device => device.id));
  for (const [id, row] of discoveryRows) {
    if (!ids.has(id)) {
      row.remove();
      discoveryRows.delete(id);
    }
  }
  devices.forEach((device, index) => {
    let row = discoveryRows.get(device.id);
    if (!row) {
      row = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      const name = document.createElement('strong');
      const addresses = document.createElement('span');
      button.append(name, addresses);
      row.append(button);
      discoveryRows.set(device.id, row);
      button.addEventListener('click', () => void selectDevice(device.id));
    }
    row.querySelector('strong')!.textContent = device.name;
    row.querySelector('span')!.textContent = device.addresses.join(', ');
    if (discoveryResults.children[index] !== row) discoveryResults.insertBefore(row, discoveryResults.children[index] ?? null);
  });
  setText('discovery-count', `${devices.length} ${devices.length === 1 ? 'device' : 'devices'} found`);
  render();
}

async function startScan() {
  stopScan();
  const current: Scan = { id: `${requestPrefix}-${++requestId}`, revision: 0, running: true, devices: [], selecting: false };
  scan = current;
  setText('discovery-status', 'Looking for Android TVs on Wi-Fi…');
  renderDiscovery();
  try {
    updateDiscovery(await Remote.discoverDevices({ scanId: current.id }));
    if (scan !== current) return;
    setText('discovery-status', current.devices.length
      ? 'Select a TV to connect.'
      : 'No Android TVs found. Check that your TV is awake and on the same Wi-Fi, or enter its IP address.');
  } catch (error) {
    if (scan !== current) return;
    current.devices = [];
    setText('discovery-status', safeError(error, 'Device discovery failed. Scan again or enter the TV IP address.'));
  } finally {
    if (scan === current) {
      current.running = false;
      renderDiscovery();
    }
  }
}

async function selectDevice(id: number) {
  const current = scan;
  const device = current?.devices.find(result => result.id === id);
  if (!current || !device || current.selecting) return;
  tapFeedback();
  current.selecting = true;
  render();
  try {
    const selected = await Remote.selectDiscoveredDevice({
      scanId: current.id, deviceId: id, lastSavedHost: lastDevice?.host,
    });
    if (scan !== current || screen !== 'discovery') return;
    const next = { host: selected.host, name: device.name };
    if (selected.action === 'current') {
      if (connection.state === 'connected') {
        currentDevice = next;
        target = next;
        remember(next);
      }
      home();
    } else if (selected.action === 'connect') {
      await startConnection(next);
    } else {
      await startPairing(next);
    }
  } catch (error) {
    if (scan === current) setText('discovery-status', safeError(error, 'Could not select this TV. Scan again.'));
  } finally {
    if (scan === current) {
      current.selecting = false;
      render();
    }
  }
}

function manualDevice(useSavedName: boolean): Device | undefined {
  const address = host.value.trim().toLowerCase();
  if (address) return { host: address, name: useSavedName && address === lastDevice?.host ? lastDevice.name : undefined };
  setText('manual-status', 'Enter your TV IP address.');
  host.focus();
}

element('manual-form').addEventListener('submit', event => {
  event.preventDefault();
  if (busy) return;
  tapFeedback();
  const device = manualDevice(true);
  if (device) void startConnection(device);
});

async function probe() {
  const device = manualDevice(true);
  if (!device) return;
  await perform(async () => {
    setText('manual-status', 'Testing connection…');
    try {
      const result = await Remote.probe({ host: device.host });
      setText('manual-status', [
        `Remote: ${result.remoteAvailable ? 'Available' : 'Unavailable'}`,
        `Pairing: ${result.pairingAvailable ? 'Available' : 'Unavailable'}`,
      ].join(' · '));
    } catch (error) {
      setText('manual-status', safeError(error, 'Connection test failed.'));
    }
  });
}

const actions: Record<string, () => void> = {
  discover: () => openOption('discovery'),
  manual: () => openOption('manual'),
  back,
  home,
  scan: () => void startScan(),
  'stop-scan': () => {
    stopScan();
    setText('discovery-status', 'Device scan cancelled.');
    renderDiscovery();
    element('scan-retry').focus();
  },
  'retry-last': () => { if (lastDevice) void startConnection(lastDevice); },
  'retry-attempt': () => {
    if (!failureDevice) return;
    if (failureAction === 'pair') void startPairing(failureDevice);
    else void startConnection(failureDevice, true);
  },
  'pair-attempt': () => { if (failureDevice) void startPairing(failureDevice); },
  'pair-manual': () => {
    const device = manualDevice(false);
    if (device) void startPairing(device);
  },
  probe: () => void probe(),
  disconnect: () => void disconnect(true),
  'cancel-connection': () => void disconnect(false),
};

app.addEventListener('click', event => {
  if (!(event.target instanceof Element)) return;
  const button = event.target.closest<HTMLButtonElement>('button[data-action]');
  const action = button?.dataset.action;
  if (!button || !action || button.disabled) return;
  tapFeedback();
  actions[action]?.();
});

settingsToggle.addEventListener('click', () => {
  tapFeedback();
  setText('settings-status');
  show('settings');
});
keypadToggle.addEventListener('click', () => {
  tapFeedback();
  const showingNumbers = keypad.hidden;
  keypad.hidden = !showingNumbers;
  directionPad.hidden = showingNumbers;
  keypadToggle.setAttribute('aria-pressed', String(showingNumbers));
});

controls.addEventListener('keydown', event => {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
});
controls.addEventListener('click', event => {
  if (!(event.target instanceof Element) || screen !== 'remote' || connection.state !== 'connected') return;
  const button = event.target.closest<HTMLButtonElement>('button[data-key]');
  const key = button?.dataset.key as RemoteKey | undefined;
  if (!key || button?.disabled) return;
  const { sessionId } = connection;
  void Remote.sendKey({ key, sessionId, pressId: ++pressId }).catch(error => {
    if (connection.state === 'connected' && connection.sessionId === sessionId) {
      setText('connection-note', safeError(error, 'The key could not be sent.'));
      render();
      refreshConnection();
    }
  });
  tapFeedback(key === 'OK' || key === 'POWER' ? ImpactStyle.Medium : ImpactStyle.Light);
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || disconnecting || app.hasAttribute('inert')) return;
  if (screen === 'pairing' || screen === 'connecting' || screen === 'failure') void disconnect(false);
  else if (busy) return;
  else if (screen === 'manual' || screen === 'discovery') back();
  else if (screen === 'settings') home();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && screen === 'discovery' && scan) {
    stopScan();
    setText('discovery-status', 'Device scan cancelled.');
    renderDiscovery();
  } else if (!document.hidden && Capacitor.isNativePlatform()) refreshConnection();
});

async function initialize() {
  if (!Capacitor.isNativePlatform()) {
    render();
    return;
  }
  const autoDevice = localStorage.getItem('tv-auto-connect-off') ? undefined : lastDevice;
  if (autoDevice) {
    target = autoDevice;
    setText('connecting-status', `Connecting to ${deviceName(autoDevice)}…`);
    show('connecting', false);
  }
  await perform(async () => {
    try {
      await Promise.all([
        Remote.addListener('connectionChanged', connectionChanged),
        Remote.addListener('discoveryChanged', updateDiscovery),
        Remote.addListener('pairingExpired', ({ pairingId }) => {
          if (pairAttempt?.id !== pairingId) return;
          pairAttempt = undefined;
          code.value = '';
          showFailure('Pairing timed out. Request a new code.', target, 'pair');
        }),
      ]);
      const initial = await Remote.getConnectionState();
      connectionChanged(initial);
    } catch (error) {
      showFailure(safeError(error, 'Could not initialize the Android remote.'));
    }
  });
  void Remote.getAppVersion().then(({ version }) => setText('settings-version', version)).catch(() => {});
  if (autoDevice && screen === 'connecting' && connection.state === 'disconnected') void startConnection(autoDevice);
}

startSplash(app, Capacitor.isNativePlatform());
void initialize();
