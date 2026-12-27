import { setupDiagnostics } from './diagnostics';
import { setupKeyboard } from './phone-keyboard';
import { currentTv, preferred, saveTvs, selectTv, setupTvs, title, type Tv } from './tvs';
import { setupSleepTimer } from './sleep-timer';
import { setupPersonalization } from './personalization';
import { setupLauncher } from './launcher';
import { setupTouchpad } from './touchpad';
import { setupVoice } from './voice-panel';
import { Capacitor } from '@capacitor/core';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { appMarkup } from './screens';
import { SPLASH_MS, startSplash } from './startup';
import './styles/main.css';
import {
  Remote, newerConnectionState, type ConnectionState, type DiscoveredDevice, type DiscoverySnapshot, type RemoteKey,
} from './services/remote';

type Screen = 'remote' | 'disconnected' | 'discovery' | 'manual' | 'connecting' | 'pairing' | 'result' | 'failure' | 'settings';
type Device = { host: string; name?: string };
type Scan = { id: string; revision: number; running: boolean; devices: DiscoveredDevice[]; selecting: boolean };

const appRoot = document.querySelector<HTMLDivElement>('#app');
if (!appRoot) throw new Error('Application root not found');
const app = appRoot;
app.innerHTML = appMarkup;

const element = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const screens = app.querySelectorAll<HTMLElement>('[data-screen]');
const notice = element<HTMLDialogElement>('remote-notice');
let dismissTimer = 0;

function closeNotice() {
  clearTimeout(dismissTimer);
  notice.close();
  notice.classList.remove('dismissing');
}

function dismissNotice() {
  if (!notice.open || notice.classList.contains('dismissing')) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return closeNotice();
  notice.classList.add('dismissing');
  dismissTimer = window.setTimeout(closeNotice, 180);
}

notice.addEventListener('click', dismissNotice);
notice.addEventListener('cancel', event => {
  event.preventDefault();
  dismissNotice();
});

function remoteError(message: string, title = 'Command failed') {
  if (screen !== 'remote' || connection.state !== 'connected') return;
  finishHold();
  clearTimeout(dismissTimer);
  notice.classList.remove('dismissing');
  setText('notice-title', title);
  setText('notice-message', message);
  if (!notice.open) notice.showModal();
}

const controls = element('remote-controls');
const diagnostics = setupDiagnostics(() => connection, connectedName);
const look = setupPersonalization(controls, () => tapFeedback());
const sleepSession = setupSleepTimer(() => tapFeedback());
const keys = controls.querySelectorAll<HTMLButtonElement>('[data-key]');
const closeKeyboard = setupKeyboard(
  () => connection.state === 'connected' && screen === 'remote'
    ? { sessionId: connection.sessionId, bluetooth: !!connection.bluetoothName } : undefined,
  () => { finishHold(); cancelTouch(); }, () => tapFeedback(), () => cancelTouch.toggleNumbers(),
);
const closeVoice = setupVoice(command => {
  if (connection.state !== 'connected' || screen !== 'remote') return;
  if (command === 'YOUTUBE') element('youtube').click();
  else launcher.open();
}, name => launcher.favorite(name), () => ++pressId, () => connection.state === 'connected' && screen === 'remote'
  ? { sessionId: connection.sessionId, bluetooth: !!connection.bluetoothName } : undefined,
  () => tapFeedback());
const settingsToggle = element<HTMLButtonElement>('settings-toggle');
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
// A Bluetooth restore may hand off to saved Wi-Fi. Consume it once,
// since the native reply and connectionChanged can both report the same failure.
let startupWifi: Device | undefined;
let statePoll: ReturnType<typeof setInterval> | undefined;
let resultTimer: number | undefined;
let afterResult: Screen = 'remote';
let settingsMode: 'wifi' | 'bluetooth' = 'wifi';
const resultPanel = element('connection-result');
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
  const intensity = look.impact(style);
  if (intensity) void Haptics.impact({ style: intensity }).catch(() => {});
}

function render() {
  const blocked = busy || disconnecting;
  const authenticated = connection.state === 'connected';
  const remoteVisible = authenticated && screen === 'remote';
  for (const view of screens) {
    view.hidden = view.dataset.screen !== screen || (view === controls && !authenticated);
  }
  for (const key of keys) key.disabled = !remoteVisible;
  element('voice-toggle').hidden = !remoteVisible || blocked;
  settingsToggle.hidden = screen !== 'remote' && screen !== 'disconnected';
  settingsToggle.disabled = blocked;
  element('remote-status').hidden = !remoteVisible;
  if (!remoteVisible && notice.open) closeNotice();
  setText('remote-device', connectedName());
  app.querySelectorAll<HTMLButtonElement>('[data-action="reconnect-bluetooth"]').forEach(button => {
    button.hidden = Capacitor.getPlatform() !== 'android' || !!connection.bluetoothName ||
      !localStorage.getItem('bluetooth-saved');
    button.disabled = blocked;
  });
  app.querySelectorAll<HTMLButtonElement>('[data-action="bluetooth"]').forEach(button => {
    button.hidden = Capacitor.getPlatform() !== 'android' || !!connection.bluetoothName;
  });

  if (connection.code === 'BT_RESTORE' && connection.state === 'connecting') {
    app.querySelectorAll<HTMLButtonElement>('[data-screen="connecting"] [data-action$="bluetooth"]').forEach(button => {
      button.hidden = true;
    });
  }
  setText('transport', connection.bluetoothName ? 'Bluetooth' : 'Wi-Fi');
  const fallback = element<HTMLButtonElement>('fallback');
  fallback.hidden = !localStorage.getItem('bluetooth-saved') || Capacitor.getPlatform() !== 'android';
  const enabled = !localStorage.getItem('fallback-off');
  fallback.setAttribute('aria-pressed', String(enabled));
  setText('fallback', 'Automatic fallback · ' + (enabled ? 'On' : 'Off'));

  const viaBluetooth = !!connection.bluetoothName;
  element('connection-choice').hidden = Capacitor.getPlatform() !== 'android';
  const bluetoothTab = settingsMode === 'bluetooth';
  const tabConnected = authenticated && viaBluetooth === bluetoothTab;
  element('use-wifi').setAttribute('aria-pressed', String(!bluetoothTab));
  element('use-bluetooth').setAttribute('aria-pressed', String(bluetoothTab));
  element('wifi-actions').hidden = bluetoothTab;
  element('bt-actions').hidden = !bluetoothTab || viaBluetooth;
  element('settings-address').parentElement?.setAttribute('aria-label', bluetoothTab ? 'Bluetooth details' : 'Wi-Fi details');
  element('switch-wifi').hidden = !lastDevice || tabConnected;
  setText('connection-help', authenticated && !tabConnected
    ? viaBluetooth ? 'Bluetooth stays active until Wi-Fi connects.' : 'Wi-Fi stays active until Bluetooth connects.'
    : tabConnected ? 'Connected via ' + (viaBluetooth ? 'Bluetooth' : 'Wi-Fi')
    : 'Choose a TV to connect.');

  const settingsDevice = currentDevice ?? target ?? lastDevice;
  const savedBluetooth = localStorage.getItem('bluetooth-name');
  setText('settings-device', currentTv()?.alias || (bluetoothTab ? connection.bluetoothName || savedBluetooth || 'None'
    : settingsDevice ? deviceName(settingsDevice) : 'None'));
  setText('address-label', bluetoothTab ? 'Pairing' : 'IP address');
  setText('settings-address', bluetoothTab ? (localStorage.getItem('bluetooth-saved') ? 'Saved' : 'Not paired')
    : connection.host ?? settingsDevice?.host ?? '—');
  setText('settings-connection', tabConnected ? 'Connected' :
    !bluetoothTab && !viaBluetooth ? stateLabels[connection.state] : 'Disconnected');
  element('disconnect').hidden = connection.state === 'disconnected' || (authenticated && !tabConnected);
  element<HTMLButtonElement>('retry-last').disabled = blocked || !lastDevice;
  element<HTMLButtonElement>('retry-attempt').disabled = blocked || !failureDevice;
  setText('retry-attempt', failureAction === 'pair' ? 'Pair TV' : connection.code === 'BT_RESTORE' ? 'Try Wi-Fi' : 'Try again');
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
  if (screen === 'remote') { closeKeyboard(); launcher.close(); cancelTouch(); closeVoice(); finishHold(); }
  if (screen === 'settings') { look.close(); diagnostics.close(); }
  if (screen === 'discovery') stopScan();
  if (screen === 'result') {
    window.clearTimeout(resultTimer);
    resultPanel.classList.remove('running');
    setText('result-title');
    setText('result-detail');
  }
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
  showResult('error', message, 'failure');
}

function startResultTimer() {
  if (screen !== 'result' || document.hidden || document.getElementById('startup')) return;
  resultPanel.style.setProperty('--result-duration', SPLASH_MS + 'ms');
  resultPanel.classList.add('running');
  resultTimer = window.setTimeout(() => show(afterResult), SPLASH_MS);
}
window.addEventListener('hero-splash-ended', startResultTimer);
document.addEventListener('visibilitychange', () => {
  if (screen !== 'result') return;
  window.clearTimeout(resultTimer);
  resultPanel.classList.remove('running');
  if (!document.hidden) startResultTimer();
});

function showResult(outcome: 'connected' | 'already' | 'error', detail: string, destination: Screen) {
  window.clearTimeout(resultTimer);
  resultPanel.classList.remove('running');
  resultPanel.dataset.outcome = outcome;
  setText('result-title', outcome === 'error' ? 'Could not connect' :
    outcome === 'already' ? 'Already connected' : 'Connected');
  setText('result-detail', detail);
  afterResult = destination;
  show('result');
  // Restart the animation if recovery replaces an error before its timeout.
  void resultPanel.offsetWidth;
  startResultTimer();
}

function showSuccess(already = false, destination: Screen = 'remote') {
  if (already && destination === 'remote' && document.getElementById('startup')) {
    show('remote');
    return;
  }
  const name = connectedName();
  const via = connection.bluetoothName ? 'Bluetooth' : 'Wi-Fi';
  showResult(already ? 'already' : 'connected', name + ' · ' + via, destination);
}

function tryStartupWifi(): boolean {
  const device = startupWifi;
  startupWifi = undefined;
  if (!device || screen !== 'connecting' || disconnecting || busy) return false;
  void startConnection(device);
  return true;
}

function connectionChanged(next: ConnectionState, already = false) {
  if (disconnecting || newerConnectionState(connection, next) === connection) return;
  const previous = connection;
  if (next.state !== 'connected' || previous.state !== 'connected' || previous.sessionId !== next.sessionId) {
    closePicker();
    closeKeyboard();
    launcher.close();
    cancelTouch();
    closeVoice();
  }
  if (held && (next.state !== 'connected' || next.sessionId !== held.sessionId)) finishHold();
  connection = next;
  sleepSession(next.state === "connected" ? next.sessionId : undefined);
  syncStatePoll();

  if (next.state === 'disconnected' && next.code === 'BT_RESTORE' && tryStartupWifi()) return;
  if (next.state !== 'connecting' || next.code !== 'BT_RESTORE') startupWifi = undefined;

  const inSettings = screen === 'settings' || (screen === 'result' && afterResult === 'settings');
  const foregroundFlow = !inSettings && screen !== 'discovery' && screen !== 'manual';
  if (next.state === 'connected') {
    const newSession = previous.state !== 'connected' || previous.sessionId !== next.sessionId;
    if (newSession) {
      pressId = next.lastPress ?? 0;
      const incomingName = !next.bluetoothName && target?.host === next.host ? target?.name : undefined;
      selectTv(next, incomingName);
      launcher.reload();
      cancelTouch.reload();
      lastDevice = readLastDevice();
      if (next.bluetoothName) {
        localStorage.setItem('bluetooth-saved', '1');
        localStorage.setItem('bluetooth-name', next.bluetoothName);
        target = undefined;
        currentDevice = undefined;
        if (inSettings) settingsMode = 'bluetooth';
        showSuccess(already, inSettings ? 'settings' : 'remote');
        return;
      }
      const matched = target && (!next.host || target.host === next.host) ? target : undefined;
      const saved = lastDevice && (!next.host || lastDevice.host === next.host) ? lastDevice : undefined;
      currentDevice = matched ?? saved ?? (next.host ? { host: next.host } : undefined);
      if (currentDevice) remember(currentDevice);
      localStorage.removeItem('tv-auto-connect-off');
      if (inSettings) settingsMode = 'wifi';
      if (foregroundFlow || inSettings) showSuccess(already, inSettings ? 'settings' : 'remote');
    }
  } else if (next.state === 'connecting') {
    setText('connecting-status', next.message || `Connecting to ${deviceName(target ?? currentDevice)}…`);
    if (foregroundFlow) show('connecting');
  } else if (next.state === 'reconnecting' || next.message) {
    const device = next.code === 'BT_RESTORE' ? target : target ?? currentDevice ?? lastDevice;
    failureDevice = device;
    failureAction = next.code && pairingRequiredCodes.has(next.code) ? 'pair' : 'connect';
    setText('failure-status', next.message || 'The connection was interrupted.');
    const detail = next.message || 'The connection was interrupted.';
    if (inSettings) setText('settings-status', detail);
    if ((foregroundFlow || inSettings) && (previous.state !== 'reconnecting' || next.state !== 'reconnecting')) {
      showResult('error', detail, inSettings ? 'settings' : 'failure');
    }
  } else if (screen === 'remote' || screen === 'result') {
    show('disconnected');
  }
  render();
}

// Native events drive recovery. Check occasionally for a missed event while visible.
function syncStatePoll() {
  if (!document.hidden && (connection.state === 'connecting' || connection.state === 'reconnecting')) {
    statePoll ??= setInterval(refreshConnection, 10_000);
  } else {
    clearInterval(statePoll);
    statePoll = undefined;
  }
}
document.addEventListener('visibilitychange', syncStatePoll);
let refreshing = false;
function refreshConnection() {
  if (refreshing) return;
  refreshing = true;
  void Remote.getConnectionState().then(connectionChanged).catch(() => {}).finally(() => { refreshing = false; });
}

async function startConnection(device: Device, retry = false) {
  await perform(async () => {
    const request = ++connectionRequest;
    target = device;
    setText('connecting-status', `Connecting to ${deviceName(device)}…`);
    show('connecting');
    try {
      const next = await Remote.connectRemote({ host: device.host, retry, savedHost: lastDevice?.host });
      if (request !== connectionRequest) return;
      connectionChanged(next);
      if (screen === 'connecting' && connection.state === 'connected') showSuccess(true);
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
  startupWifi = undefined;
  disconnecting = true;
  connectionRequest++;
  pairAttempt = undefined;
  code.value = '';
  if (screen === 'pairing') setText('pairing-status', 'Cancelling pairing…');
  render();
  try {
    const wasBluetooth = !!connection.bluetoothName;
    const next = await Remote.disconnect();
    disconnecting = false;
    connectionChanged(next);
    if (userRequested) {
      localStorage.setItem('last-transport', 'disconnected');
      if (!wasBluetooth) localStorage.setItem('tv-auto-connect-off', '1');
    }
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
    if (selected.action === 'current' && !connection.bluetoothName) {
      if (connection.state === 'connected') {
        currentDevice = next;
        target = next;
        remember(next);
      }
      if (connection.state === 'connected') showSuccess(true);
      else home();
    } else if (selected.action === 'connect' || selected.action === 'current') {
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

element('fallback').addEventListener('click', () => void perform(async () => {
  const enabled = !!localStorage.getItem('fallback-off');
  try {
    await Remote.setFallback({ enabled });
    const tv = currentTv();
    if (tv) { tv.automatic = enabled; saveTvs(); }
    if (enabled) localStorage.removeItem('fallback-off');
    else localStorage.setItem('fallback-off', '1');
    tapFeedback();
  } catch {
    setText('settings-status', 'Could not change automatic fallback.');
  }
}));

element('youtube').addEventListener('click', async () => {
  if (screen !== 'remote' || connection.state !== 'connected') return;
  tapFeedback();
  const { sessionId, bluetoothName } = connection;
  if (bluetoothName) {
    remoteError('On Bluetooth, press Home and use the arrows to open YouTube on your TV.', 'YouTube shortcut requires Wi-Fi');
    return;
  }
  try {
    await Remote.launchYouTube({ sessionId });
  } catch (error) {
    if (connection.state === 'connected' && sessionId === connection.sessionId) {
      remoteError(safeError(error, 'Could not open YouTube.'));
    }
  }
});

function openBluetooth(reconnect: boolean, separate = false) {
  void perform(async () => {
    try {
      const next = await Remote.openBluetooth({ reconnect, savedHost: lastDevice?.host, ...(separate ? {separate:true} : {}) });
      if (next) connectionChanged(next);
    } catch (error) {
      const message = safeError(error, 'Could not connect via Bluetooth.');
      if (screen === 'settings') showResult('error', message, 'settings');
      else showFailure(message);
    }
  });
}

function useWifi() {
  if (!connection.bluetoothName || connection.state !== 'connected') {
    if (connection.state !== 'connected' && lastDevice) void startConnection(lastDevice);
    return;
  }
  if (!lastDevice) {
    openOption('discovery');
    return;
  }
  const { sessionId } = connection;
  const { host } = lastDevice;
  void perform(async () => {
    setText('settings-status', 'Connecting to Wi-Fi… Bluetooth is still active.');
    try {
      const next = await Remote.switchToWifi({ host, sessionId });
      connectionChanged(next);
      setText('settings-status', 'Wi-Fi connected.');
    } catch (error) {
      const message = safeError(error, 'Could not switch to Wi-Fi.');
      setText('settings-status', message);
      showResult('error', message, 'settings');
    }
  });
}

const actions: Record<string, () => void> = {
  'use-wifi': () => selectSettings('wifi'),
  'use-bluetooth': () => selectSettings('bluetooth'),
  'switch-wifi': useWifi,
  bluetooth: () => openBluetooth(false, screen !== 'settings' && !!currentTv()),
  'reconnect-bluetooth': () => openBluetooth(true),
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

function selectSettings(mode: 'wifi' | 'bluetooth') {
  settingsMode = mode;
  setText('settings-status');
  render();
}

const launcher = setupLauncher(
  () => connection.state === 'connected' && screen === 'remote' ? connection.sessionId : undefined,
  () => ++pressId, () => tapFeedback(),
);

const cancelTouch = setupTouchpad(
  () => connection.state === 'connected' && screen === 'remote' ? connection.sessionId : undefined,
  () => ++pressId, () => ++requestId, () => tapFeedback(), finishHold, remoteError,
);

settingsToggle.addEventListener('click', () => {
  tapFeedback();
  selectSettings(connection.bluetoothName ? 'bluetooth' : 'wifi');
  show('settings');
});

type ArrowHold = {
  button: HTMLButtonElement; pointerId: number; id: number; sessionId: string;
  timer: number; active: boolean; pulse?: number; vertical: boolean;
};
let held: ArrowHold | undefined;
let suppressTap: HTMLButtonElement | undefined;

function sendSeek(gesture: ArrowHold, pressed: boolean) {
  const { button, id, sessionId } = gesture;
  void Remote.seek({ sessionId, id, forward: button.dataset.key === 'RIGHT', pressed }).catch(() => {
    if (connection.state === 'connected' && connection.sessionId === sessionId) {
      if (pressed && held === gesture) finishHold();
      remoteError('Could not seek. Check playback on your TV.');
    }
  });
}

// Keep at most one directional command in flight so a slow network cannot queue a burst.
function repeatArrow(gesture: ArrowHold) {
  let sending = false;
  let pulses = 0;
  const saver = localStorage.getItem('power-mode') === 'Saver';
  const tick = () => {
    if (held !== gesture || sending) return;
    if (!saver || pulses++ % 2 === 0) tapFeedback(ImpactStyle.Light);
    if (!gesture.vertical) return;
    sending = true;
    const key = gesture.button.dataset.key as 'UP' | 'DOWN';
    void Remote.sendKey({ key, sessionId: gesture.sessionId, pressId: ++pressId })
      .catch(() => {
        if (held === gesture) {
          remoteError('Could not send the arrow key. Check your TV connection.');
          refreshConnection();
        }
      }).finally(() => { sending = false; });
  };
  if (gesture.vertical) tick();
  else {
    tapFeedback(ImpactStyle.Medium);
    sendSeek(gesture, true);
  }
  gesture.pulse = window.setInterval(tick, 120);
}

function finishHold(event?: PointerEvent) {
  const gesture = held;
  if (!gesture || (event && event.pointerId !== gesture.pointerId)) return;
  held = undefined;
  window.clearTimeout(gesture.timer);
  if (gesture.active || event?.type !== 'pointerup') suppressTap = gesture.button;
  if (!gesture.active) return;
  window.clearInterval(gesture.pulse);
  gesture.button.classList.remove('holding');
  if (!gesture.vertical) sendSeek(gesture, false);
}

for (const button of keys) {
  if (!button.classList.contains('direction')) continue;
  button.addEventListener('contextmenu', event => event.preventDefault());
  button.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || connection.state !== 'connected' || held) return;
    suppressTap = undefined;
    button.setPointerCapture(event.pointerId);
    const gesture: ArrowHold = {
      vertical: button.dataset.key === 'UP' || button.dataset.key === 'DOWN',
      button, pointerId: event.pointerId, id: ++requestId, sessionId: connection.sessionId, active: false, timer: 0,
    };
    held = gesture;
    gesture.timer = window.setTimeout(() => {
      if (held !== gesture) return;
      gesture.active = true;
      button.classList.add('holding');
      repeatArrow(gesture);
      gesture.timer = window.setTimeout(finishHold, 30000);
    }, 250);
  });
  button.addEventListener('pointerup', finishHold);
  button.addEventListener('pointercancel', finishHold);
  button.addEventListener('lostpointercapture', finishHold);
}
window.addEventListener('blur', () => finishHold());
document.addEventListener('visibilitychange', () => { if (document.hidden) finishHold(); });

controls.addEventListener('keydown', event => {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
});
controls.addEventListener('click', event => {
  if (!(event.target instanceof Element) || screen !== 'remote' || connection.state !== 'connected') return;
  const button = event.target.closest<HTMLButtonElement>('button[data-key]');
  const key = button?.dataset.key as RemoteKey | undefined;
  if (!key || button?.disabled) return;
  if (button === suppressTap && event.detail !== 0) {
    suppressTap = undefined;
    return;
  }
  const { sessionId } = connection;
  void Remote.sendKey({ key, sessionId, pressId: ++pressId }).catch(error => {
    if (connection.state === 'connected' && connection.sessionId === sessionId) {
      remoteError(safeError(error, 'The key could not be sent.'));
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

async function pickTv(tv: Tv) {
  if (busy || disconnecting) return;
  const wifi = tv.host ? {host: tv.host, name: tv.name} : undefined;
  if (preferred(tv) === 'wifi' && wifi) return startConnection(wifi);
  if (connection.state !== 'disconnected') await disconnect(false);
  if (connection.state !== 'disconnected' || disconnecting) return;
  target = wifi;
  startupWifi = tv.automatic === false ? undefined : wifi;
  setText('connecting-status','Connecting to ' + title(tv) + '…');
  show('connecting');
  try {
    connectionChanged(await Remote.restoreBluetooth({profileId:tv.id, savedHost:lastDevice?.host}));
  } catch (error) {
    if (screen === 'connecting' && !tryStartupWifi()) showFailure(safeError(error,'Could not reconnect.'),wifi);
  }
}

const closePicker = setupTvs({
  active: () => connection.state === 'connected',
  connect: tv => void pickTv(tv),
  addWifi: () => openOption('discovery'),
  addBluetooth: async () => {
    if (connection.bluetoothName) {
      await disconnect(false);
      if (connection.state !== 'disconnected') return;
    }
    openBluetooth(false, true);
  },
  refresh: () => {
    lastDevice = readLastDevice();
    if (!currentTv()) {
      failureDevice = undefined;
      currentDevice = undefined;
      target = undefined;
      launcher.reload();
      cancelTouch.reload();
    }
    render();
  },
});

function connectedName() {
  return currentTv()?.alias || connection.bluetoothName || deviceName(currentDevice);
}

async function initialize() {
  if (!Capacitor.isNativePlatform()) {
    render();
    return;
  }
  const previous = localStorage.getItem('last-transport');
  const tv = currentTv();
  const initialMethod = tv?.prefer || previous;
  const restoreBluetooth = previous !== 'disconnected' && initialMethod === 'bluetooth' && Capacitor.getPlatform() === 'android';
  const autoDevice = restoreBluetooth || previous === 'disconnected' || localStorage.getItem('tv-auto-connect-off')
    ? undefined : lastDevice;
  if (restoreBluetooth) {
    setText('connecting-status', 'Reconnecting via Bluetooth…');
    show('connecting', false);
  } else if (autoDevice) {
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
      connectionChanged(initial, initial.state === 'connected');
    } catch (error) {
      showFailure(safeError(error, 'Could not initialize the Android remote.'));
    }
  });
  void Remote.getAppVersion().then(({ version }) => setText('settings-version', version)).catch(() => {});
  if (screen !== 'connecting' || connection.state !== 'disconnected') return;
  if (restoreBluetooth) {
    target = lastDevice;
    startupWifi = tv?.automatic === false ? undefined : lastDevice;
    try {
      connectionChanged(await Remote.restoreBluetooth({profileId: tv?.id, savedHost: lastDevice?.host}));
    } catch (error) {
      if (connection.state === 'disconnected' && screen === 'connecting' && !disconnecting && !tryStartupWifi()) {
        showFailure(safeError(error, 'Could not reconnect via Bluetooth.'), lastDevice);
      }
    }
  } else if (autoDevice) void startConnection(autoDevice);
}

startSplash(app, Capacitor.isNativePlatform());
void initialize();
