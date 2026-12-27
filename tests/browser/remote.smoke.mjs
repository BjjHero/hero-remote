import assert from 'node:assert/strict';
import { test } from '@playwright/test';
import { appUrl, servePackagedWeb } from './packaged-web.mjs';

const tv = { id: 4, name: 'Living room TV', addresses: ['192.0.2.10', '2001:db8::10'], port: 6466, serviceType: '_androidtvremote2._tcp' };
const second = { ...tv, id: 8, name: 'Bedroom TV', addresses: ['192.0.2.20'] };
const suspicious = { ...tv, id: 9, name: '<img src=x onerror=alert(1)>', addresses: ['192.0.2.30'] };
const allKeys = [
  'POWER', 'UP', 'LEFT', 'OK', 'RIGHT', 'DOWN', 'BACK', 'HOME', 'MENU',
  'VOLUME_DOWN', 'VOLUME_UP', 'MUTE', 'PREVIOUS', 'PLAY_PAUSE', 'NEXT',
];

async function openPage(browser, width, height, saved = false) {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(10000);
  await servePackagedWeb(page);
  await page.addInitScript(({ saved }) => {
    const listeners = {};
    let state = { state: 'disconnected', revision: 0 };
    const emitConnection = next => {
      state = { ...next, revision: state.revision + 1 };
      listeners.connectionChanged?.(state);
      return state;
    };
    if (saved && !sessionStorage.getItem('seeded')) {
      localStorage.setItem('tv-host', '192.0.2.10');
      localStorage.setItem('tv-device-name', 'Living room TV');
      sessionStorage.setItem('seeded', '1');
    }
    window.androidBridge = {};
    window.addEventListener('DOMContentLoaded', () => {
      document.documentElement.dataset.startupVisible = 'true';
      window.dispatchEvent(new Event('mi-remote-startup-visible'));
    });
    const mock = window.mock = {
      calls: [], scans: [], pairingCalls: [], emitConnection, pairingId: '', isKnown: saved, canPair: true,
      changeDiscovery(id, revision, devices) { listeners.discoveryChanged({ scanId: id, revision, devices }); },
      expire(id) { listeners.pairingExpired({ pairingId: id }); },
    };
    window.Capacitor = {
      PluginHeaders: [{
        name: 'Remote',
        methods: ['diagnostics','pasteText','forgetTv','sleepTimer','insertText', 'keyboardKey', 'seek', 'restoreBluetooth', 'switchToWifi', 'launchYouTube', 'typeSearchCharacter', 'setFallback', 'openBluetooth', 'addListener', 'getConnectionState', 'getAppVersion', 'sendKey', 'discoverDevices', 'cancelDiscovery',
          'selectDiscoveredDevice', 'connectRemote', 'disconnect', 'probe', 'beginPairing', 'finishPairing'].map(name =>
          ({ name, rtype: name === 'addListener' ? 'callback' : 'promise' })),
      }, { name: 'Voice', methods: ['prepare','listen','stop','cancel','openSpeechDialog'].map(name => ({ name, rtype: 'promise' })) }, { name: 'Haptics', methods: [{ name: 'impact', rtype: 'promise' }] }],
      async nativeCallback(_plugin, _method, { eventName }, callback) {
        listeners[eventName] = callback;
        return eventName;
      },
      async nativePromise(plugin, method, options) {
        mock.calls.push({ plugin, method, options });
        if (method === 'sendKey' && mock.rejectKey) throw new Error('Could not send the key.');
        switch (method) {
          case 'sleepTimer':
            if (options.sessionId !== state.sessionId) throw new Error('Stale timer');
            if (options.minutes !== undefined) mock.timer = {id: state.sessionId, end: Date.now() + options.minutes * 60000};
            return {sessionId: state.sessionId, remaining: mock.timer?.id === state.sessionId ? Math.max(0,mock.timer.end-Date.now()) : 0, message:''};
          case 'diagnostics':
            if (options?.mode) localStorage.setItem('mockMode',options.mode);
            return {mode:localStorage.getItem('mockMode') || 'Balanced', revision:state.revision,
              seconds:134, retries:0, fallback:'Bluetooth paired', sendUs:1200};
          case 'pasteText': return {text:'hello'};
          case 'insertText':
            if (mock.noIme) throw Object.assign(new Error('No IME'), { code: 'NO_IME' });
            return {};
          case 'prepare': return { offline: !mock.systemOnly, system: !mock.dialogOnly, dialog: true };
          case 'openSpeechDialog':
            if (mock.cancelDialog) throw Object.assign(new Error('Cancelled'), { code: 'CANCELLED' });
            if (mock.delay) return new Promise(resolve => { mock.finishVoice = resolve; });
            return { text: mock.phrase };
          case 'listen':
            if (mock.voiceError) throw Object.assign(new Error('Recognition failed'), {code: mock.voiceError});
            return new Promise(resolve => { mock.finishVoice = resolve; });
          case 'cancel': return {};
          case 'stop':
            if (!mock.delay) mock.finishVoice({ text: mock.phrase ?? 'volume up' });
            return {};
          case 'switchToWifi':
            if (mock.failSwitch) throw new Error('Wi-Fi unavailable. Still on Bluetooth.');
            return emitConnection({ state: 'connected', sessionId: 'switched', host: options.host });
          case 'restoreBluetooth':
            if (sessionStorage.getItem('wait-bt')) return emitConnection({ state: 'connecting', code: 'BT_RESTORE' });
            if (sessionStorage.getItem('reject-bt')) throw new Error('Bluetooth unavailable');
            if (sessionStorage.getItem('fail-bt')) return emitConnection({
              state: 'disconnected', code: 'BT_RESTORE', message: 'Bluetooth unavailable.',
            });
            return emitConnection({ state: 'connected', sessionId: 'restored', bluetoothName: 'Mi TV',profileId:options?.profileId });
          case 'openBluetooth': return emitConnection({ state: 'connected', sessionId: 'bt', bluetoothName: 'Mi TV' });
          case 'getConnectionState': return state;
          case 'getAppVersion': return { version: '1.0.0' };
          case 'discoverDevices': return new Promise((resolve, reject) => mock.scans.push({ id: options.scanId, resolve, reject }));
          case 'selectDiscoveredDevice':
            return { host: '192.0.2.10', action: state.state === 'connected' ? 'current' : mock.isKnown ? 'connect' : 'pair' };
          case 'beginPairing':
            mock.pairingId = options.pairingId;
            emitConnection({ state: 'disconnected' });
            if (mock.holdPair === 'begin') {
              return new Promise((resolve, reject) => mock.pairingCalls.push({ resolve, reject }));
            }
            if (!mock.canPair) throw new Error('TV did not respond in time.');
            return;
          case 'finishPairing':
            if (mock.holdPair === 'finish') {
              return new Promise((resolve, reject) => mock.pairingCalls.push({ resolve, reject }));
            }
            if (options.code !== 'ABCDEF') throw Object.assign(new Error('The code did not match.'), { code: 'INVALID_CODE' });
            mock.isKnown = true;
            return emitConnection({ state: 'connecting', host: '192.0.2.10' });
          case 'connectRemote': return emitConnection({ state: 'connecting', host: options.host });
          case 'disconnect': return emitConnection({ state: 'disconnected' });
          case 'probe': return { remoteAvailable: true, pairingAvailable: true };
        }
      },
    };
  }, { saved });
  await page.goto(appUrl);
  return page;
}

const view = (page, name) => page.locator(`[data-screen="${name}"]`);
const button = (page, name) => page.getByRole('button', { name, exact: true });
const calls = (page, method) => page.evaluate(method => window.mock.calls.filter(call => call.method === method).map(call => call.options), method);
const waitView = (page, name) => view(page, name).waitFor();
const click = (page, name) => button(page, name).click();

async function testFlow(browser, width, height) {
  const page = await openPage(browser, width, height);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const remote = view(page, 'remote');
  const scanInfo = page.locator('#discovery-status');
  const code = page.getByLabel('Six-character code shown on the TV');
  let scanCount = 0;

  async function scanBy(name) {
    await click(page, name);
    await waitView(page, 'discovery');
    await page.waitForFunction(count => window.mock.scans.length === count, ++scanCount);
    assert.match(await scanInfo.textContent(), /Looking for/);
    assert.equal(await page.locator('#scan-spinner').isVisible(), true);
    return page.evaluate(() => window.mock.scans.at(-1).id);
  }
  async function live(id, revision, devices) {
    await page.evaluate(({ id, revision, devices }) => window.mock.changeDiscovery(id, revision, devices), { id, revision, devices });
  }

  await waitView(page, 'disconnected');
  await page.locator('#startup').waitFor({ state: 'detached' });
  assert.equal(await remote.isVisible(), false);
  assert.equal(await button(page, 'Retry last device').isDisabled(), true);
  assert.equal(await page.getByText('Your TV. Your control.', { exact: true }).count(), 1);
  assert.equal(await page.getByText('No ads. No accounts. No servers.', { exact: true }).count(), 1);
  const abandoned = await scanBy('Discover devices');
  await live(abandoned, 1, [tv]);
  await page.getByText('1 device found', { exact: true }).waitFor();
  await click(page, 'Cancel scan');
  await page.getByText('Device scan cancelled.', { exact: true }).waitFor();
  assert.deepEqual(await calls(page, 'cancelDiscovery'), [{ scanId: abandoned }]);

  const active = await scanBy('Scan again');
  await live(abandoned, 10, [second]);
  assert.equal(await page.getByText(second.name, { exact: true }).count(), 0);
  await live(active, 1, [tv]);
  await page.getByText('1 device found', { exact: true }).waitFor();
  await live(active, 2, [second, tv, suspicious]);
  await page.getByText('3 devices found', { exact: true }).waitFor();
  await live(active, 1, []);
  assert.equal(await page.getByText('3 devices found', { exact: true }).count(), 1);
  assert.equal(await page.locator('#discovery-results img').count(), 0);
  await page.getByRole('button', { name: /Living room TV.*192\.0\.2\.10/ }).click();
  await waitView(page, 'pairing');
  await code.waitFor();
  assert.equal(await remote.isVisible(), false);
  assert.equal((await calls(page, 'cancelDiscovery')).at(-1).scanId, active);
  await page.evaluate(() => window.mock.expire('stale-pairing-id'));
  assert.equal(await code.isVisible(), true);
  await code.fill('AAAAAA');
  await click(page, 'Submit code');
  await page.getByText('The code did not match.', { exact: true }).waitFor();
  await page.evaluate(() => window.mock.expire(window.mock.pairingId));
  await waitView(page, 'failure');
  await page.getByText('Pairing timed out. Request a new code.', { exact: true }).waitFor();
  await click(page, 'Pair TV');
  await code.waitFor();
  await code.fill('ABCDEF');
  await click(page, 'Submit code');
  await waitView(page, 'connecting');
  assert.equal(await view(page, 'result').isVisible(), false);
  assert.equal(await remote.isVisible(), false);
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'paired-session', host: '192.0.2.10' }));
  await waitView(page, 'result');
  assert.equal(await remote.isVisible(), false);
  const startSplash = Date.now();
  assert.equal(await page.textContent('#result-title'), 'Connected');
  const animation = await page.locator('.success-mark').evaluate(el => getComputedStyle(el).animationName);
  assert.equal(animation, 'confirm');
  const progress = await page.locator('.result-track').evaluate(el => {
    const style = getComputedStyle(el, '::after');
    const frames = el.getAnimations({ subtree: true })[0].effect.getKeyframes();
    return [style.animationDuration, style.transformOrigin.split(' ')[0], frames[0].transform, frames.at(-1).transform];
  });
  assert.deepEqual(progress, ['1.5s', '0px', 'scaleX(0)', 'scaleX(1)']);
  await waitView(page, 'remote');
  assert.ok(Date.now() - startSplash >= 1200 && Date.now() - startSplash < 2100);
  assert.equal(await page.locator('#remote-device').textContent(), tv.name);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);

  const layout = await remote.evaluate(root => {
    const css = el => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return [rect.width, rect.height, style.backgroundColor, style.color, style.transitionDuration];
    };
    return {
      utility: [...root.querySelectorAll('.utility button')].map(el => ({
        label: el.getAttribute('aria-label'), text: el.textContent.trim(), size: css(el),
        icons: [...el.querySelectorAll('svg')].filter(icon => icon.getBoundingClientRect().width > 0).length,
      })),
      pad: css(root.querySelector('.dpad')),
      padBackground: getComputedStyle(root.querySelector('.dpad'), '::after').backgroundColor,
      ok: css(root.querySelector('.ok')),
      power: css(root.querySelector('[data-key=POWER]')),
      powerIcon: getComputedStyle(root.querySelector('[data-key=POWER] svg')).stroke,
      rocker: css(root.querySelector('.volume-rocker')),
      volume: Array.from(root.querySelectorAll('.volume-rocker button'), css),
      mute: css(root.querySelector('[data-key=MUTE]')),
      body: getComputedStyle(document.documentElement).backgroundColor,
    };
  });
  assert.deepEqual(layout.utility.map(item => item.label), ['Power', 'Open YouTube on TV', 'TV keyboard']);
  assert.equal(await page.locator('#keyboard-toggle, #letter-pad').count(), 0);
  for (const item of layout.utility) {
    assert.equal(item.icons, 1);
    assert.equal(item.text, '');
    assert.ok(Math.abs(item.size[0] - layout.power[0]) < 0.02);
    assert.equal(item.size[1], layout.power[1]);
  }
  assert.equal(layout.pad[0], width - 24);
  assert.equal(layout.pad[0], layout.pad[1]);
  assert.ok(Math.abs(layout.ok[0] / layout.pad[0] - .34) < .002);
  assert.equal(layout.ok[2], 'rgb(255, 138, 61)');
  assert.equal(layout.padBackground, 'rgb(48, 50, 57)');
  assert.equal(layout.power[2], 'rgb(66, 35, 41)');
  assert.equal(layout.powerIcon, 'rgb(255, 107, 107)');
  assert.equal(layout.power[4], '0.12s, 0.12s');
  assert.equal(layout.body, 'rgb(16, 17, 20)');
  for (const size of layout.volume) {
    assert.ok(Math.abs(size[0] - layout.mute[0]) < 0.02);
    assert.equal(size[1], 48);
    assert.equal(size[2], 'rgb(36, 76, 73)');
    assert.equal(size[3], 'rgb(143, 227, 207)');
  }
  if (width === 390) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: '[data-key="POWER"]' });
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: ['active', 'focus-visible'] });
    await page.waitForFunction(() => {
      const css = getComputedStyle(document.querySelector('[data-key="POWER"]'));
      return css.transform === 'matrix(0.95, 0, 0, 0.95, 0, 0)' && css.backgroundColor === 'rgb(59, 59, 59)';
    });
    const access = await page.locator('[data-key="POWER"]').evaluate(el => {
      const css = getComputedStyle(el);
      return { highlight: css.webkitTapHighlightColor, focus: css.outlineWidth };
    });
    assert.deepEqual(access, { highlight: 'rgba(0, 0, 0, 0)', focus: '2px' });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await page.locator('[data-key="POWER"]').evaluate(el => getComputedStyle(el).transform), 'none');
    await cdp.send('CSS.forcePseudoState', { nodeId, forcedPseudoClasses: [] });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  }
  const hapticsBefore = (await calls(page, 'impact')).length;
  for (const key of allKeys) await page.locator(`[data-key="${key}"]`).click();
  await button(page, 'TV keyboard').click({delay:600});
  for (const digit of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
    const key = page.locator(`[data-key="DIGIT_${digit}"]`);
    assert.ok((await key.boundingBox()).height >= 64);
    await key.click();
  }
  assert.equal((await calls(page, 'sendKey')).length, 25);
  assert.equal((await calls(page, 'impact')).length - hapticsBefore, 26);
  await button(page, 'Return to remote').click();

  await click(page, 'Settings');
  await waitView(page, 'settings');
  await page.getByText('1.0.0', { exact: true }).waitFor();
  assert.equal(await page.locator('#settings-address').textContent(), '192.0.2.10');
  assert.equal(await page.locator('#settings-connection').textContent(), 'Connected');
  await page.getByText('About', { exact: true }).click();
  await page.getByText('Hero Remote · Graphite Edition', { exact: true }).waitFor();
  await page.getByText('Designed & engineered by BjjHero.', { exact: true }).waitFor();
  const website = page.getByRole('link', { name: 'bjjhero.dev', exact: true });
  const websiteUrl = 'https://bjjhero.dev/';
  assert.equal(await website.getAttribute('href'), 'https://bjjhero.dev');
  assert.equal(await website.getAttribute('target'), null);
  await page.route(websiteUrl, route => route.fulfill({ status: 204 }));
  const [websiteResponse] = await Promise.all([
    page.waitForResponse(websiteUrl),
    website.click(),
  ]);
  assert.equal(websiteResponse.request().isNavigationRequest(), true);
  assert.equal(page.url(), appUrl);
  const connectedScan = await scanBy('Discover devices');
  await live(connectedScan, 1, [tv, second]);
  await page.getByRole('button', { name: /Living room TV/ }).click();
  await page.waitForSelector('#connection-result[data-outcome="already"]');
  assert.equal(await page.textContent('#result-title'), 'Already connected');
  await waitView(page, 'remote');
  await click(page, 'OK');
  assert.deepEqual((await calls(page, 'sendKey')).at(-1), { key: 'OK', sessionId: 'paired-session', pressId: 26 });
  assert.deepEqual(await calls(page, 'disconnect'), []);
  assert.deepEqual(await calls(page, 'connectRemote'), []);

  await click(page, 'Settings');
  await click(page, 'Disconnect');
  await waitView(page, 'disconnected');
  assert.equal(await page.evaluate(() => localStorage.getItem('tv-host')), '192.0.2.10');
  assert.equal(await page.evaluate(() => localStorage.getItem('tv-auto-connect-off')), '1');
  await click(page, 'Connect using IP');
  await waitView(page, 'manual');
  await click(page, 'Test connection');
  await page.getByText(/Remote: Available/).waitFor();
  await click(page, 'Connect to paired TV');
  await waitView(page, 'connecting');
  await page.evaluate(() => window.mock.emitConnection({ state: 'reconnecting', host: '192.0.2.10', message: 'TV did not respond.' }));
  await waitView(page, 'failure');
  await page.getByText('Hero Remote is retrying automatically.', { exact: true }).waitFor();
  await click(page, 'Try again');
  await waitView(page, 'connecting');
  assert.equal((await calls(page, 'connectRemote')).at(-1).retry, true);
  assert.deepEqual(errors, []);
  await page.close();
}

for (const [width, height] of [[280, 550], [360, 720], [390, 844], [430, 932]]) {
  test(`Remote controls, discovery and pairing at ${width}×${height}`, async ({ browser }) => {
    await testFlow(browser, width, height);
  });
}

test('Saved connection, disconnect persistence and discovery errors', async ({ browser }) => {
  const page = await openPage(browser, 390, 844, true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await waitView(page, 'connecting');
  await page.waitForFunction(() => window.mock.calls.some(call => call.method === 'connectRemote'));
  assert.equal((await calls(page, 'connectRemote'))[0].host, '192.0.2.10');
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'auto', host: '192.0.2.10' }));
  await waitView(page, 'result');
  assert.equal(await page.locator('.success-mark').evaluate(el => getComputedStyle(el).animationName), 'none');
  await waitView(page, 'remote');
  await page.locator('#startup').waitFor({ state: 'detached' });
  await click(page, 'Settings');
  await click(page, 'Disconnect');
  await waitView(page, 'disconnected');
  await page.reload();
  await waitView(page, 'disconnected');
  assert.deepEqual(await calls(page, 'connectRemote'), []);
  assert.equal(await button(page, 'Retry last device').isEnabled(), true);
  await click(page, 'Discover devices');
  await page.waitForFunction(() => window.mock.scans.length === 1);
  await page.evaluate(() => {
    const scan = window.mock.scans[0];
    scan.resolve({ scanId: scan.id, revision: 1, devices: [] });
  });
  await page.getByText(/No Android TVs found/).waitFor();
  await click(page, 'Scan again');
  await page.waitForFunction(() => window.mock.scans.length === 2);
  await page.evaluate(() => window.mock.scans[1].reject(new Error('Android blocked local network discovery.')));
  await page.getByText('Android blocked local network discovery.', { exact: true }).waitFor();
  await page.close();
});

for (const code of ['PAIRING_REQUIRED', 'TV_IDENTITY_CHANGED', 'PAIRING_REJECTED']) {
  test(`Recovery starts pairing for ${code}`, async ({ browser }) => {
    const page = await openPage(browser, 390, 844, true);
    await page.waitForFunction(() => window.mock.calls.some(call => call.method === 'connectRemote'));
    await page.evaluate(code => window.mock.emitConnection({
      state: 'disconnected', host: '192.0.2.10', message: 'Pair the TV again.', code,
    }), code);
    await waitView(page, 'failure');
    assert.equal(await button(page, 'Pair TV').count(), 1);
    await click(page, 'Pair TV');
    await waitView(page, 'pairing');
    assert.equal((await calls(page, 'beginPairing'))[0].host, '192.0.2.10');
    assert.equal((await calls(page, 'connectRemote')).length, 1);
    await page.close();
  });
}

for (const phase of ['begin', 'finish']) {
  test(`cancels pairing during ${phase} and ignores the late result`, async ({ browser }) => {
    const page = await openPage(browser, 390, 844);
    try {
      await page.locator('#startup').waitFor({ state: 'detached' });
      await page.evaluate(phase => { window.mock.holdPair = phase; }, phase);
      await click(page, 'Connect using IP');
      await page.getByLabel('TV IP address').fill('192.0.2.10');
      await click(page, 'Pair TV');
      if (phase === 'finish') {
        await page.getByLabel('Six-character code shown on the TV').fill('ABCDEF');
        await click(page, 'Submit code');
        const [request] = await calls(page, 'finishPairing');
        const [attempt] = await calls(page, 'beginPairing');
        assert.equal(request.pairingId, attempt.pairingId);
      }
      await page.waitForFunction(() => window.mock.pairingCalls.length === 1);
      assert.equal(await button(page, 'Cancel pairing').isEnabled(), true);
      await click(page, 'Cancel pairing');
      await waitView(page, 'disconnected');
      assert.equal((await calls(page, 'disconnect')).length, 1);
      await page.evaluate(phase => {
        const pending = window.mock.pairingCalls[0];
        if (phase === 'begin') {
          pending.reject(Object.assign(new Error('Pairing cancelled'), { code: 'PAIRING_CANCELLED' }));
        } else {
          pending.resolve({ state: 'connecting', revision: 99, host: '192.0.2.10' });
        }
        window.mock.expire(window.mock.pairingId);
      }, phase);
      await click(page, 'Connect using IP');
      assert.equal(await page.getByLabel('TV IP address').inputValue(), '');
      assert.equal(await view(page, 'failure').isVisible(), false);
      assert.equal(await view(page, 'pairing').isVisible(), false);
      assert.equal(await view(page, 'connecting').isVisible(), false);
    } finally {
      await page.close();
    }
  });
}

test('Bluetooth uses existing controls and preserves saved Wi-Fi preferences', async ({ browser }) => {
  const page = await openPage(browser, 360, 740, true);
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' }));
  await page.click('#settings-toggle');
  await page.click('#use-bluetooth');
  await page.click('#bt-actions [data-action="bluetooth"]');
  await waitView(page, 'settings');
  await click(page, 'Done');
  await page.click('[data-key="OK"]');
  assert.equal(await page.textContent('#remote-device'), 'Mi TV');
  assert.equal(await page.evaluate(() => window.mock.calls.find(c => c.method === 'sendKey').options.sessionId), 'bt');
  await page.click('#settings-toggle');
  await page.click('#disconnect');
  await page.waitForSelector('[data-screen="disconnected"]:visible');
  assert.deepEqual(await page.evaluate(() => ['tv-host', 'tv-device-name', 'tv-auto-connect-off'].map(k => localStorage.getItem(k))),
    ['192.0.2.10', 'Living room TV', null]);
  await page.reload();
  await waitView(page, 'disconnected');
  assert.equal((await calls(page, 'restoreBluetooth')).length, 0);
  assert.equal((await calls(page, 'connectRemote')).length, 0);
  await page.click('[data-screen="disconnected"] [data-action="reconnect-bluetooth"]');
  await page.click('[data-key="OK"]');
  assert.deepEqual(await calls(page, 'openBluetooth'), [{ reconnect: true, savedHost: '192.0.2.10' }]);
  assert.equal(await page.textContent('#remote-device'), 'Mi TV');
  await page.close();
});

test('YouTube and automatic fallback follow the active session', async ({ browser }) => {
  const page = await openPage(browser, 360, 740, true);
  await waitView(page, 'connecting');
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' }));
  await page.click('#youtube');
  assert.deepEqual(await calls(page, 'launchYouTube'), [{ sessionId: 'wifi' }]);
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'bt', bluetoothName: 'Mi TV' }));
  await page.click('#youtube');
  assert.equal((await calls(page, 'launchYouTube')).length, 1);
  await page.getByRole('alertdialog', {name: 'YouTube shortcut requires Wi-Fi'}).getByRole('button').click();
  await page.waitForSelector('#remote-notice', {state:'hidden'});
  assert.equal(await page.textContent('#transport'), 'Bluetooth');
  await page.click('#settings-toggle');
  await page.click('#fallback');
  assert.deepEqual(await calls(page, 'setFallback'), [{ enabled: false }]);
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'again', host: '192.0.2.10' }));
  await click(page, 'Done');
  await page.click('#youtube');
  assert.equal((await calls(page, 'launchYouTube')).at(-1).sessionId, 'again');
  await page.close();
});

test('Settings switch keeps Bluetooth on failure and preserves automatic fallback on Wi-Fi activation', async ({ browser }) => {
  const page = await openPage(browser, 280, 550, true);
  await waitView(page, 'connecting');
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' }));
  await waitView(page, 'remote');
  assert.equal(await page.isVisible('#connection-choice'), false);
  await page.click('#settings-toggle');
  assert.equal(await page.getAttribute('#use-wifi', 'aria-pressed'), 'true');
  await page.click('#use-bluetooth');
  assert.deepEqual(await calls(page, 'openBluetooth'), []);
  assert.equal(await page.isVisible('#wifi-actions'), false);
  await page.getByText('About', { exact: true }).click();
  await page.getByText('Hero Remote · Graphite Edition', {exact:true}).waitFor();
  await page.getByText('About', { exact: true }).click();
  await button(page, 'Done').waitFor();
  await page.click('#bt-actions [data-action="bluetooth"]');
  await waitView(page, 'result');
  await waitView(page, 'settings');
  assert.equal(await page.getAttribute('#use-bluetooth', 'aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 280);
  await page.evaluate(() => { window.mock.failSwitch = true; });
  await page.click('#use-wifi');
  assert.deepEqual(await calls(page, 'switchToWifi'), []);
  await page.click('#switch-wifi');
  await page.waitForSelector('#connection-result[data-outcome="error"]');
  const startError = Date.now();
  await waitView(page, 'settings');
  assert.ok(Date.now() - startError >= 1200 && Date.now() - startError < 2100);
  assert.equal(await page.textContent('#settings-status'), 'Wi-Fi unavailable. Still on Bluetooth.');
  assert.equal(await page.getAttribute('#fallback', 'aria-pressed'), 'true');
  assert.equal(await page.getAttribute('#use-wifi', 'aria-pressed'), 'true');
  await page.evaluate(() => { window.mock.failSwitch = false; });
  await page.click('#switch-wifi');
  await waitView(page, 'result');
  await waitView(page, 'settings');
  await page.waitForSelector('#use-wifi[aria-pressed="true"]');
  assert.equal(await page.getAttribute('#fallback', 'aria-pressed'), 'true');
  assert.equal(await page.evaluate(() => localStorage.getItem('fallback-off')), null);
  await click(page, 'Done');
  await page.click('[data-key="OK"]');
  assert.equal((await calls(page, 'sendKey')).at(-1).sessionId, 'switched');
  await page.reload();
  await page.waitForFunction(() => window.mock.calls.some(c => c.method === 'connectRemote'));
  assert.equal((await calls(page, 'restoreBluetooth')).length, 0);
  await page.close();
});

for (const saved of [true, false]) {
  test('Restores Bluetooth directly on launch, saved Wi-Fi = ' + saved, async ({ browser }) => {
    const page = await openPage(browser, 360, 740, saved);
    if (saved) {
      await page.waitForFunction(() => window.mock.calls.some(c => c.method === 'connectRemote'));
    } else {
      await waitView(page, 'disconnected');
    }
    await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'bt', bluetoothName: 'Mi TV' }));
    await waitView(page, 'remote');
    await page.reload();
    await waitView(page, 'remote');
    assert.equal((await calls(page, 'restoreBluetooth')).length, 1);
    assert.equal((await calls(page, 'connectRemote')).length, 0);
    assert.equal((await calls(page, 'discoverDevices')).length, 0);
    await page.click('[data-key="OK"]');
    assert.equal((await calls(page, 'sendKey')).at(-1).sessionId, 'restored');
    await page.evaluate(() => sessionStorage.setItem('fail-bt', '1'));
    await page.reload();
    if (saved) {
      await page.waitForFunction(() => window.mock.calls.some(c => c.method === 'connectRemote'));
      assert.equal(await page.evaluate(() => localStorage.getItem('last-transport')), 'bluetooth');
      assert.deepEqual(await page.evaluate(() => window.mock.calls.map(c => c.method)
        .filter(method => ['restoreBluetooth', 'connectRemote'].includes(method))), ['restoreBluetooth', 'connectRemote']);
      assert.equal((await calls(page, 'connectRemote'))[0].host, '192.0.2.10');
      await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' }));
      await waitView(page, 'remote');
      assert.equal(await page.evaluate(() => localStorage.getItem('last-transport')), 'wifi');
    } else {
      await waitView(page, 'failure');
      assert.equal((await calls(page, 'connectRemote')).length, 0);
      assert.equal(await page.evaluate(() => localStorage.getItem('last-transport')), 'bluetooth');
    }
    await page.close();
  });
}

for (const mode of ['cancel', 'timeout', 'reject']) {
  test('Bluetooth startup Wi-Fi fallback: ' + mode, async ({ browser }) => {
    const page = await openPage(browser, 360, 740, true);
    await page.waitForFunction(() => window.mock.calls.some(c => c.method === 'connectRemote'));
    await page.evaluate(mode => {
      localStorage.setItem('last-transport', 'bluetooth');
      sessionStorage.setItem(mode === 'reject' ? 'reject-bt' : 'wait-bt', '1');
    }, mode);
    await page.reload();
    await page.waitForFunction(() => window.mock.calls.some(c => c.method === 'restoreBluetooth'));
    if (mode !== 'reject') {
      assert.equal((await calls(page, 'connectRemote')).length, 0);
      if (mode === 'cancel') {
        await click(page, 'Cancel');
        await waitView(page, 'disconnected');
        assert.equal((await calls(page, 'connectRemote')).length, 0);
        await page.close();
        return;
      }
      await page.evaluate(() => window.mock.emitConnection({ state: 'disconnected', code: 'BT_RESTORE', message: 'Timed out' }));
    }
    await page.waitForFunction(() => window.mock.calls.some(c => c.method === 'connectRemote'));
    assert.equal((await calls(page, 'connectRemote')).length, 1);
    await page.close();
  });
}

test('Holding left and right seeks with repeating haptics and no extra tap', async ({ browser }) => {
  const page = await openPage(browser, 360, 740);
  await waitView(page, 'disconnected');
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'bt', bluetoothName: 'Mi TV' }));
  await waitView(page, 'remote');
  await page.waitForSelector('#startup', {state:'detached'});
  const cdp = await page.context().newCDPSession(page);
  for (const [index, key] of ['RIGHT', 'LEFT'].entries()) {
    const button = page.locator('[data-key="' + key + '"]');
    const before = (await calls(page, 'impact')).length;
    const box = await button.boundingBox();
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x: box.x + 20, y: box.y + 20}]});
    await page.waitForSelector('.holding');
    await page.waitForFunction(count => window.mock.calls.filter(c => c.method === 'impact').length >= count, before + 3);
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await page.waitForFunction(count => window.mock.calls.filter(c => c.method === 'seek').length === count, 2 * (index + 1));
    const [down, up] = (await calls(page,'seek')).slice(-2);
    assert.equal(down.forward, key === 'RIGHT');
    assert.equal(down.pressed, true);
    assert.deepEqual(up, { ...down, pressed: false });
    assert.equal((await calls(page, 'sendKey')).length, index);
    await button.tap();
    assert.equal((await calls(page, 'sendKey')).at(-1).key, key);
  }
  await page.close();
});

test('Vertical holds repeat, cancel stops feedback and media buttons still skip', async ({ browser }) => {
  const page = await openPage(browser, 360, 740);
  await waitView(page, 'disconnected');
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' }));
  await waitView(page, 'remote');
  await page.waitForSelector('#startup', {state:'detached'});
  const cdp = await page.context().newCDPSession(page);
  for (const key of ['UP', 'DOWN', 'NEXT', 'PREVIOUS']) {
    const box = await page.locator('[data-key="' + key + '"]').boundingBox();
    const start = (await calls(page, 'sendKey')).length;
    await cdp.send('Input.dispatchTouchEvent', {type:'touchStart', touchPoints:[{x:box.x + 20, y:box.y + 20}]});
    if (key === 'UP' || key === 'DOWN') {
      await page.waitForFunction(n => window.mock.calls.filter(c => c.method === 'sendKey').length >= n + 3, start);
      await cdp.send('Input.dispatchTouchEvent', {type:'touchCancel', touchPoints:[]});
      await page.waitForSelector('.holding', {state:'detached'});
      const count = (await calls(page, 'impact')).length;
      await page.waitForTimeout(300);
      assert.equal((await calls(page, 'impact')).length, count);
    } else {
      await page.waitForTimeout(550);
      await cdp.send('Input.dispatchTouchEvent', {type:'touchEnd', touchPoints:[]});
      await page.waitForFunction(n => window.mock.calls.filter(c => c.method === 'sendKey').length > n, start);
      assert.equal((await calls(page, 'sendKey')).length, start + 1);
    }
    assert.ok((await calls(page, 'sendKey')).slice(start).every(cmd => cmd.key === key));
  }
  assert.deepEqual(await calls(page, 'seek'), []);
  await page.close();
});

test('Voice commands use the current TV session and discard cancelled results', async ({ browser }) => {
  const page = await openPage(browser, 360, 720);
  await waitView(page, 'disconnected');
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'bt', bluetoothName: 'Mi TV' }));
  await waitView(page, 'remote');
  await click(page, 'Voice commands');
  await page.click('#voice-talk');
  await page.waitForFunction(() => window.mock.calls.some(c => c.method === 'sendKey'));
  assert.deepEqual(await calls(page, 'sendKey'), [{ sessionId: 'bt', key: 'VOLUME_UP', pressId: 1 }]);
  assert.deepEqual(await calls(page, 'listen'), [{ system: false }]);
  await page.evaluate(() => { window.mock.systemOnly = true; window.mock.delay = true; });
  await click(page, 'Voice commands');
  await page.locator('#voice-system').waitFor();
  assert.ok(await page.isDisabled('#voice-talk'));
  await page.check('#voice-system');
  await page.click('#voice-talk');
  await page.waitForFunction(() => window.mock.finishVoice);
  await page.evaluate(() => {
    window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' });
    window.mock.finishVoice({ text: 'go home' });
  });
  await page.locator('#voice-panel').waitFor({ state: 'hidden' });
  assert.equal((await calls(page, 'cancel')).length, 1);
  assert.equal((await calls(page, 'sendKey')).length, 1);
  await page.close();
});

test('YouTube voice search isolates titles from keys and supports direct and focused search', async ({ browser }) => {
  const page = await openPage(browser, 320, 600);
  await waitView(page, 'disconnected');
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' }));
  await waitView(page, 'remote');
  async function dictate(phrase, mode, field = false) {
    await page.evaluate(value => window.mock.phrase = value, phrase);
    await page.click('#voice-toggle');
    if (mode) await page.click('#voice-youtube');
    if (field) await page.check('#voice-field input');
    await page.click('#voice-talk');
    await page.locator('#voice-panel').waitFor({ state: 'hidden' });
  }
  await dictate('Go home', true);
  await dictate('Search YouTube for ocean waves', false);
  await dictate('Jazz 2', true, true);
  assert.deepEqual(await calls(page, 'launchYouTube'), [
    { sessionId: 'wifi', query: 'Go home' }, { sessionId: 'wifi', query: 'ocean waves' }
  ]);
  assert.equal((await calls(page, 'typeSearchCharacter')).map(c => c.character).join(''), 'jazz 2');
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'bt', bluetoothName: 'TV' }));
  await waitView(page, 'remote');
  await dictate('Café', true);
  assert.equal((await calls(page, 'typeSearchCharacter')).filter(c => c.sessionId === 'bt').map(c => c.character).join(''), 'cafe');
  assert.deepEqual(await calls(page, 'sendKey'), []);
  await page.close();
});

test('Android speech errors show the cause and the external dialog handles both modes', async ({ browser }) => {
  const page = await openPage(browser, 360, 740);
  await waitView(page, 'disconnected');
  await page.evaluate(() => {
    window.mock.voiceError = 'ANDROID_2';
    window.mock.phrase = 'select';
    window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' });
  });
  await waitView(page, 'remote');
  await page.click('#voice-toggle');
  assert.ok(await page.isHidden('#voice-dialog'));
  await page.check('#voice-system');
  await page.click('#voice-talk');
  assert.match(await page.textContent('#voice-status'), /network error.*Android 2/);
  assert.deepEqual(await calls(page, 'listen'), [{ system: true }]);
  assert.deepEqual(await calls(page, 'sendKey'), []);
  await page.click('#voice-dialog');
  assert.equal((await calls(page, 'sendKey'))[0].key, 'OK');
  await page.evaluate(() => { window.mock.systemOnly = window.mock.dialogOnly = true; window.mock.phrase = 'ocean'; });
  await page.click('#voice-toggle', { delay: 600 });
  await page.click('#voice-youtube');
  assert.ok(await page.isChecked('#voice-system'));
  assert.ok(await page.isHidden('#voice-talk'));
  await page.click('#voice-dialog');
  assert.deepEqual(await calls(page, 'launchYouTube'), [{ sessionId: 'wifi', query: 'ocean' }]);
  await page.close();
});

test('Speech dialog preference survives restart, requires a tap, and can be cleared', async ({ browser }) => {
  const page = await openPage(browser, 360, 740);
  async function connect() {
    const saved = await page.evaluate(() => !!localStorage.getItem('tv-host'));
    await waitView(page, saved ? 'connecting' : 'disconnected');
    await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' }));
    await waitView(page, 'remote');
    if (await page.evaluate(() => localStorage.getItem('voice-use-android') === 'yes')) {
      assert.deepEqual(await calls(page, 'openSpeechDialog'), []);
      await page.evaluate(() => window.mock.phrase = 'go home');
      await page.tap('#voice-toggle');
      await page.waitForFunction(() => window.mock.calls.some(c => c.method === 'sendKey'));
      assert.ok(await page.isHidden('#voice-panel'));
      assert.deepEqual(await calls(page, 'openSpeechDialog'), [{ system: true }]);
      assert.equal((await calls(page, 'sendKey'))[0].key, 'HOME');
      await page.click('#voice-toggle', { delay: 600 });
    } else {
      await page.tap('#voice-toggle');
    }
    await page.locator('#voice-system').waitFor();
  }
  await connect();
  await page.check('#voice-system');
  await page.reload();
  await connect();
  assert.ok(await page.isChecked('#voice-system'));
  assert.ok(await page.isVisible('#voice-dialog'));
  assert.deepEqual(await calls(page, 'openSpeechDialog'), [{ system: true }]);
  assert.deepEqual(await calls(page, 'listen'), []);
  await page.click('#voice-youtube');
  assert.match(await page.textContent('#voice-hint'), /Android dialog/);
  await page.uncheck('#voice-system');
  await page.reload();
  await connect();
  assert.ok(!await page.isChecked('#voice-system'));
  assert.ok(await page.isHidden('#voice-dialog'));
  assert.ok(await page.isEnabled('#voice-talk'));
  await page.close();
});

test('Direct mic dismisses on cancel and ignores results from a previous TV', async ({ browser }) => {
  const page = await openPage(browser, 360, 740);
  await waitView(page, 'disconnected');
  await page.evaluate(() => {
    localStorage.setItem('voice-use-android', 'yes');
    window.mock.cancelDialog = true;
    window.mock.emitConnection({ state: 'connected', sessionId: 'bt', bluetoothName: 'TV' });
  });
  await waitView(page, 'remote');
  await page.tap('#voice-toggle');
  await page.waitForFunction(() => window.mock.calls.some(c => c.method === 'openSpeechDialog'));
  assert.ok(await page.isHidden('#voice-panel'));
  await page.evaluate(() => { window.mock.cancelDialog = false; window.mock.delay = true; });
  await page.tap('#voice-toggle');
  await page.waitForFunction(() => !!window.mock.finishVoice);
  assert.ok(await page.isHidden('#voice-panel'));
  await page.evaluate(() => {
    window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' });
    window.mock.finishVoice({ text: 'go home' });
  });
  await waitView(page, 'remote');
  assert.deepEqual(await calls(page, 'sendKey'), []);
  assert.ok(await page.isHidden('#voice-panel'));
  await page.close();
});

test('YouTube hold opens one search dialog and consumes the release click', async ({ browser }) => {
  const page = await openPage(browser, 360, 740);
  await waitView(page, 'disconnected');
  await page.evaluate(() => {
    window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' });
    window.mock.phrase = 'go home';
  });
  await waitView(page, 'remote');
  await page.click('#youtube', { delay: 650 });
  await page.locator('#voice-system').waitFor();
  assert.equal(await page.getAttribute('#voice-youtube', 'aria-pressed'), 'true');
  assert.deepEqual(await calls(page, 'openSpeechDialog'), []);
  await page.check('#voice-system');
  await page.click('#voice-close');
  const box = await page.locator('#youtube').boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForFunction(() => window.mock.calls.some(c => c.method === 'launchYouTube'));
  await page.mouse.up();
  assert.ok(await page.isHidden('#voice-panel'));
  assert.deepEqual(await calls(page, 'openSpeechDialog'), [{ system: true }]);
  assert.deepEqual(await calls(page, 'launchYouTube'), [{ sessionId: 'wifi', query: 'go home' }]);
  assert.deepEqual(await calls(page, 'sendKey'), []);
  await page.evaluate(() => window.mock.cancelDialog = true);
  await page.click('#youtube', { delay: 650 });
  assert.equal((await calls(page, 'launchYouTube')).length, 1);
  await page.tap('#youtube');
  assert.deepEqual((await calls(page, 'launchYouTube')).at(-1), { sessionId: 'wifi' });
  await page.evaluate(() => {
    window.mock.cancelDialog = false;
    window.mock.phrase = 'Jazz 2';
    window.mock.emitConnection({ state: 'connected', sessionId: 'bt', bluetoothName: 'TV' });
  });
  await waitView(page, 'remote');
  await page.click('#youtube', { delay: 650 });
  await page.waitForFunction(() => window.mock.calls.filter(c => c.method === 'typeSearchCharacter').length === 6);
  assert.equal((await calls(page, 'typeSearchCharacter')).map(c => c.character).join(''), 'jazz 2');
  assert.equal((await calls(page, 'launchYouTube')).length, 2);
  assert.equal((await calls(page, 'openSpeechDialog')).length, 3);
  await page.close();
});

test('Home widget needs no lock-screen setting on either transport', async ({ browser }) => {
  const page = await openPage(browser, 360, 740);
  await waitView(page, 'disconnected');
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' }));
  await waitView(page, 'remote');
  await page.click('#settings-toggle');
  for (const tab of ['#use-bluetooth', '#use-wifi']) {
    await page.click(tab);
    assert.equal(await page.locator('#quick-controls').count(), 0);
    assert.ok(!(await view(page, 'settings').innerText()).includes('Lock-screen'));
  }
  await click(page, 'Done');
  assert.deepEqual(await calls(page, 'setQuickControls'), []);
  assert.deepEqual(await calls(page, 'sendKey'), []);
  await page.close();
});

test('Phone keyboard sends Wi-Fi text, edits separately, and falls back only when unsupported', async ({ browser }) => {
  const page = await openPage(browser, 280, 550);
  await waitView(page, 'disconnected');
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' }));
  await waitView(page, 'remote');
  await page.click('#keypad-toggle');
  assert.ok(await page.locator('#keyboard-text').evaluate(el => el === document.activeElement));
  await page.fill('#keyboard-text', 'Café @ Example.com');
  assert.deepEqual(await calls(page, 'insertText'), []);
  await page.click('#keyboard-send');
  assert.deepEqual(await calls(page, 'insertText'), [{sessionId: 'wifi', text: 'Café @ Example.com'}]);
  assert.deepEqual(await calls(page, 'keyboardKey'), []);
  await page.click('[data-edit=BACKSPACE]');
  await page.click('[data-edit=ENTER]');
  await page.evaluate(() => window.mock.noIme = true);
  await page.fill('#keyboard-text', 'abc.5');
  await page.press('#keyboard-text', 'Enter');
  await page.waitForFunction(() => !document.querySelector('#keyboard-text').value);
  assert.deepEqual((await calls(page, 'keyboardKey')).map(c=>c.key), ['BACKSPACE','ENTER',...'abc.5']);
  await page.click('#keyboard-close');
  await page.close();
});

test('Bluetooth keyboard preserves case and symbols, rejects unsupported input and stops on session change', async ({ browser }) => {
  const page = await openPage(browser, 360, 740);
  await waitView(page, 'disconnected');
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'bt', bluetoothName: 'TV' }));
  await waitView(page, 'remote');
  await page.click('#keypad-toggle');
  await page.fill('#keyboard-text', 'abcé');
  await page.click('#keyboard-send');
  assert.deepEqual(await calls(page, 'keyboardKey'), []);
  await page.fill('#keyboard-text', 'Az @9?!');
  await page.click('#keyboard-send');
  await page.waitForFunction(() => !document.querySelector('#keyboard-text').value);
  assert.equal((await calls(page, 'keyboardKey')).map(c=>c.key).join(''), 'Az @9?!');
  await page.fill('#keyboard-text', 'x'.repeat(160));
  await page.click('#keyboard-send');
  await page.waitForFunction(() => window.mock.calls.some(c=>c.method==='keyboardKey' && c.options.key==='x'));
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'wifi', host: '192.0.2.10' }));
  await waitView(page, 'remote');
  const keys = await calls(page, 'keyboardKey');
  assert.ok(keys.length < 167 && keys.every(c => c.sessionId === 'bt'));
  assert.deepEqual(await calls(page, 'insertText'), []);
  assert.ok(await page.isHidden('#phone-keyboard'));
  assert.equal(await page.inputValue('#keyboard-text'), '');
  await page.close();
});

for (const bluetooth of [false, true]) {
  /* Paused inline letter pad from 1.6.
  test('Inline keyboard types and switches pads on ' + (bluetooth ? 'Bluetooth' : 'Wi-Fi'), async ({ browser }) => {
    const page = await openPage(browser, bluetooth ? 360 : 280, 740);
    await waitView(page, 'disconnected');
    await page.evaluate(bt => window.mock.emitConnection({ state: 'connected', sessionId: 'tv',
      ...(bt ? { bluetoothName: 'Stick' } : { host: '192.0.2.10' }) }), bluetooth);
    await waitView(page, 'remote');
    await page.tap('#keyboard-toggle');
    assert.ok(await page.isVisible('#letter-pad'));
    assert.ok(await page.isHidden('#direction-pad'));
    assert.ok(await page.isHidden('#phone-keyboard'));
    assert.ok(await page.locator('#letter-pad').evaluate(el => el.scrollWidth <= el.clientWidth));
    await page.tap('#letter-shift');
    for (const k of ['A', 'b', ' ', '4', 'BACKSPACE']) await page.tap('[data-type="' + k + '"]');
    await page.tap('#letter-symbols');
    await page.tap('[data-type="?"]');
    await page.tap('[data-type="ENTER"]');
    await page.waitForFunction(() => window.mock.calls.some(c => c.method === 'keyboardKey' && c.options.key === 'ENTER'));
    const keys = await page.evaluate(() => window.mock.calls.filter(c => ['keyboardKey','insertText'].includes(c.method))
      .map(c => c.options.key ?? c.options.text));
    assert.deepEqual(keys, ['A','b',' ','4','BACKSPACE','?','ENTER']);
    assert.equal((await calls(page,'insertText')).length, bluetooth ? 0 : 2);
    await page.tap('#keypad-toggle');
    assert.ok(await page.isHidden('#letter-pad'));
    assert.ok(await page.isVisible('#keypad'));
    await page.tap('#keyboard-toggle');
    assert.ok(await page.isHidden('#keypad'));
    assert.ok(await page.isVisible('[data-type="a"]'));
    await page.tap('#keyboard-toggle');
    assert.ok(await page.isVisible('#direction-pad'));
    assert.deepEqual(await calls(page, 'sendKey'), []);
    await page.close();
  });
  */
}

for (const bluetooth of [false, true]) {
  test('Touchpad gestures and mode switching on ' + (bluetooth ? 'Bluetooth' : 'Wi-Fi'), async ({ browser }) => {
    const page = await openPage(browser, 360, 740);
    await waitView(page, 'disconnected');
    await page.evaluate(bt => window.mock.emitConnection({ state: 'connected', sessionId: 'pad',
      ...(bt ? { bluetoothName: 'TV' } : { host: '192.0.2.10' }) }), bluetooth);
    await waitView(page, 'remote');
    const cdp = await page.context().newCDPSession(page);
    const box = await page.locator('.ok').boundingBox();
    const point = (dx=0, dy=0, id=1) => ({ x: box.x + box.width/2 + dx, y: box.y + box.height/2 + dy, id });
    const touch = (type,...touchPoints) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints});
    const down = () => touch('touchStart',point());
    const move = (x,y) => touch('touchMove',point(x,y));
    const up = () => touch('touchEnd');
    const sent = async () => (await calls(page,'sendKey')).map(c=>c.key);
    await page.tap('.ok');
    await down();
    await page.waitForSelector('#touchpad:visible');
    await up();
    assert.deepEqual(await sent(), ['OK']);
    await page.click('#keypad-toggle',{delay:600});
    assert.ok(await page.isVisible('#keypad'));
    await page.tap('#keypad-toggle');
    assert.ok(await page.isVisible('#touchpad'));
    await page.tap('#gesture-help');
    assert.ok(await page.isVisible('#gesture-guide'));
    await page.tap('#gesture-guide button');
    const pulses = async () => (await calls(page,'impact')).length;
    const initial = await pulses();
    await down(); await up();
    await page.waitForFunction(() => window.mock.calls.filter(c=>c.method==='sendKey').length === 2);
    await down(); await up(); await down(); await up();
    await touch('touchStart',point(-30),point(30,0,2)); await up();
    for (const [x,y] of [[45,0],[-45,0],[0,45],[0,-45]]) {
      await down(); await move(x,y); await up();
    }
    assert.deepEqual(await sent(), ['OK','OK','PLAY_PAUSE','BACK','RIGHT','LEFT','DOWN','UP']);
    assert.equal(await pulses(), initial + 7);
    await down(); await move(0,110);
    assert.ok((await page.getAttribute('#trail','points')).includes(' '));
    assert.equal(await page.getAttribute('#touchpad','data-direction'), 'DOWN');
    await page.waitForFunction(() => window.mock.calls.filter(c=>c.method==='sendKey').length >= 11);
    await touch('touchCancel');
    const count = (await sent()).length;
    await page.waitForTimeout(350);
    assert.equal((await sent()).length, count);
    assert.ok((await sent()).slice(8).every(k => k === 'DOWN'));
    assert.equal(await pulses(), initial + 7);
    for (const distance of [-90,90]) {
      await down();
      await page.waitForFunction(() => document.querySelector('#touch-hint').textContent.includes('seek'));
      const before = await pulses();
      await move(distance,0);
      assert.equal(await pulses(), before);
      if (distance < 0) await up(); else await touch('touchCancel');
      assert.equal(await pulses(), before + (distance < 0 ? 1 : 0));
      const [start,stop] = (await calls(page,'seek')).slice(-2);
      assert.equal(start.sessionId, 'pad');
      assert.equal(start.forward, distance > 0);
      assert.equal(start.pressed, true);
      assert.deepEqual(stop, {...start,pressed:false});
    }
    assert.equal((await sent()).length, count);
    await page.click('#exit-touchpad');
    assert.ok(await page.isVisible('#direction-pad'));
    await page.tap('.ok');
    assert.equal((await sent()).at(-1), 'OK');
    await page.close();
  });
}

test('Touchpad remembers sensitivity and cancels pending selection on reconnect', async ({browser}) => {
  const page = await openPage(browser, 280, 550, true);
  async function connect() {
    await waitView(page,'connecting');
    await page.evaluate(()=>window.mock.emitConnection({state:'connected',sessionId:'pad',host:'192.0.2.10'}));
    await waitView(page,'remote');
  }
  await connect();
  await page.click('.ok',{delay:600});
  await page.click('#settings-toggle');
  await page.selectOption('#touch-sensitivity','high');
  await click(page,'Done');
  await page.reload();
  await connect();
  assert.ok(await page.isVisible('#touchpad'));
  assert.equal(await page.inputValue('#touch-sensitivity'),'high');
  const pad=await page.locator('#touchpad').boundingBox();
  await page.mouse.move(pad.x+90,pad.y+110);
  await page.mouse.down(); await page.mouse.move(pad.x+108,pad.y+110); await page.mouse.up();
  assert.equal((await calls(page,'sendKey'))[0].key, 'RIGHT');
  await page.tap('#touchpad');
  await page.evaluate(()=>window.mock.emitConnection({state:'connected',sessionId:'new',bluetoothName:'TV'}));
  await waitView(page,'remote');
  assert.equal((await calls(page,'sendKey')).length, 1);
  await page.close();
});

for (const bluetooth of [false,true]) {
  test('Launcher learns, saves and replays on ' + (bluetooth ? 'Bluetooth' : 'Wi-Fi'), async ({browser}) => {
    const page = await openPage(browser, 320, 640);
    await waitView(page,'disconnected');
    const connect = async (bt,sessionId) => {
      await page.evaluate(({bt,sessionId}) => window.mock.emitConnection({ state:'connected', sessionId,profileId:'wifi:192.0.2.10',
        ...(bt ? {bluetoothName:'TV'} : {host:'192.0.2.10'}) }),{bt,sessionId});
      await waitView(page,'remote');
    };
    await connect(bluetooth,'first');
    await page.evaluate(() => window.mock.phrase = 'Open apps');
    const panel = page.locator('#launcher');
    const choose = name => panel.getByRole('button',{name,exact:true}).click();
    const sent = async () => (await calls(page,'sendKey')).map(c => c.key);
    await click(page,'Voice commands'); await page.click('#voice-talk');
    await choose('+ Add app');
    await panel.getByPlaceholder('App name').fill('Local <TV>');
    await choose('Start from Home');
    await choose('DOWN');
    assert.equal(await panel.getByText('Save shortcut').isDisabled(),true);
    await choose('OK');
    await choose('RIGHT');
    await choose('OK');
    await choose('Save shortcut');
    const route = ['HOME','DOWN','OK','RIGHT','OK'];
    assert.deepEqual(await sent(),route);
    await panel.locator('.app-grid button').click({delay:630});
    await panel.getByLabel('App name').fill('My TV');
    await choose('Save changes');
    await choose('My TV');
    await panel.waitFor({state:'hidden'});
    assert.deepEqual(await sent(),[...route,...route]);
    await click(page,'Voice commands'); await page.click('#voice-talk');
    await choose('My TV');
    await choose('Stop');
    await page.waitForTimeout(1450);
    assert.deepEqual(await sent(),[...route,...route,'HOME']);
    await choose('My TV');
    await connect(!bluetooth,'second');
    await page.waitForTimeout(1500);
    assert.deepEqual(await sent(),[...route,...route,'HOME','HOME']);
    await click(page,'Voice commands'); await page.click('#voice-talk');
    await choose('My TV');
    await panel.waitFor({state:'hidden'});
    assert.deepEqual((await calls(page,'sendKey')).filter(c => c.sessionId==='second').map(c=>c.key),route);
    await click(page,'Voice commands'); await page.click('#voice-talk');
    await choose('Manage apps');
    await choose('My TV');
    await choose('Remove shortcut');
    await choose('Confirm removal');
    assert.equal(await panel.locator('.app-grid button').count(),0);
    await page.close();
  });
}

for (const bluetooth of [true,false]) {
  test('Advanced voice on '+ (bluetooth ? 'Bluetooth':'Wi-Fi'), async ({browser}) => {
    const page = await openPage(browser,360,740);
    await waitView(page,'disconnected');
    await page.evaluate(bt => {
      localStorage.setItem('voice-use-android','yes');
      window.mock.emitConnection({state:'connected',sessionId:'advanced',
        ...(bt ? {bluetoothName:'TV'} : {host:'192.0.2.10'})});
    },bluetooth);
    await waitView(page,'remote');
    const say = async phrase => {
      await page.evaluate(text => window.mock.phrase = text,phrase);
      await page.tap('#voice-toggle');
    };
    const sent = async () => (await calls(page,'sendKey')).map(c => c.key);
    await say('Open apps');
    const panel = page.locator('#launcher');
    const choose = name => panel.getByRole('button',{name,exact:true}).click();
    await choose('+ Add app');
    await panel.getByPlaceholder('App name').fill('Netflix');
    await choose('Start from Home');
    await choose('RIGHT');
    await choose('OK');
    await choose('Save shortcut');
    await choose('Done');
    await say('Open Netflix');
    await page.waitForFunction(()=>window.mock.calls.filter(c=>c.method==='sendKey').length===6);
    await panel.waitFor({state:'hidden'});
    await say('Move right twice then select');
    await page.waitForFunction(()=>window.mock.calls.filter(c=>c.method==='sendKey').length===9);
    await page.locator('#voice-panel').waitFor({state:'hidden'});
    assert.deepEqual(await sent(), ['HOME','RIGHT','OK','HOME','RIGHT','OK','RIGHT','RIGHT','OK']);
    await say('Go home then volume up by three');
    await page.click('#voice-close');
    await page.waitForTimeout(1400);
    assert.equal((await sent()).length,10);
    await say('Go home then turn off');
    await page.waitForFunction(()=>document.querySelector('#voice-status').textContent.includes('not recognized'));
    await page.click('#voice-close');
    assert.equal((await sent()).length,10);
    await say('Go home then select');
    await page.waitForFunction(()=>window.mock.calls.filter(c=>c.method==='sendKey').length===11);
    await page.evaluate(()=>window.mock.emitConnection({state:'connected',sessionId:'replacement',host:'192.0.2.11'}));
    await page.waitForTimeout(1400);
    assert.equal((await sent()).length,11);
    await page.close();
  });
}

test('Personalization survives restart and reset preserves unrelated choices', async ({browser}) => {
  const page = await openPage(browser, 280, 550, true);
  async function connect() {
    await waitView(page,'connecting');
    await page.evaluate(()=>window.mock.emitConnection({state:'connected',sessionId:'look',host:'192.0.2.10'}));
    await waitView(page,'remote');
  }
  const choose = name => page.locator('#look').getByRole('button',{name,exact:true}).click();
  const theme = () => page.getAttribute('html','data-theme');
  await connect();
  assert.equal(await page.locator('#apps-toggle').count(),0);
  await page.click('#settings-toggle');
  await page.selectOption('#touch-sensitivity','high');
  await page.click('#personalize');
  await choose('System');
  await page.emulateMedia({colorScheme:'light'});
  await page.waitForSelector('html[data-theme=Light]');
  await page.emulateMedia({colorScheme:'dark'});
  await page.waitForSelector('html[data-theme=Dark]');
  await page.click('#look [data-option=mode][value=Light]');
  await choose('Iris');
  await choose('Strong');
  assert.equal((await calls(page,'impact')).at(-1).style, 'HEAVY');
  await choose('Off');
  await page.click('#look summary');
  await choose('Move Volume up');
  assert.ok(await page.locator('#look').evaluate(el=>el.scrollWidth <= el.clientWidth));
  await choose('Done');
  await click(page,'Done');
  await page.reload();
  await connect();
  assert.equal(await theme(),'Light');
  assert.equal(await page.getAttribute('html','data-accent'),'Iris');
  assert.equal(await page.locator('#remote-controls > :nth-child(3)').getAttribute('aria-label'), 'Volume');
  await click(page,'Volume up');
  assert.equal((await calls(page,'sendKey')).at(-1).key,'VOLUME_UP');
  assert.equal((await calls(page,'impact')).length,0);
  await page.click('#settings-toggle');
  await page.click('#personalize');
  await choose('Restore defaults');
  assert.equal(await theme(),'Dark');
  assert.equal(await page.getAttribute('html','data-accent'),'Ember');
  assert.equal((await calls(page,'impact')).at(-1).style,'LIGHT');
  await choose('Done');
  assert.equal(await page.inputValue('#touch-sensitivity'),'high');
  await click(page,'Done');
  assert.equal(await page.locator('#remote-controls > :nth-child(3)').getAttribute('aria-label'), 'Navigation');
  await page.close();
});

for (const bluetooth of [false,true]) {
  test('Sleep timer on ' + (bluetooth ? 'Bluetooth' : 'Wi-Fi'), async ({browser}) => {
    const page = await openPage(browser, bluetooth ? 280 : 360, bluetooth ? 550 : 740);
    await waitView(page, 'disconnected');
    await page.evaluate(bt => window.mock.emitConnection({state:'connected',sessionId:'timer',
      ...(bt ? {bluetoothName:'TV'} : {host:'192.0.2.10'})}),bluetooth);
    await waitView(page,'remote');
    await page.click('[data-key=POWER]',{delay:680});
    await page.waitForSelector('#sleep:visible');
    assert.equal((await calls(page,'sendKey')).length,0);
    await click(page,'90 min');
    await page.click('#sleep-start');
    await page.waitForSelector('#sleep-chip:visible');
    assert.match(await page.textContent('#sleep-chip'), /1:(30:00|29:59)/);
    await page.click('#sleep-chip');
    await page.fill('#sleep-minutes','721');
    assert.equal(await page.isDisabled('#sleep-start'),true);
    await page.fill('#sleep-minutes','1');
    await click(page,'Replace timer');
    await page.waitForTimeout(1650);
    assert.match(await page.textContent('#sleep-chip'), /00:5\d/);
    await page.click('#settings-toggle');
    await page.click('#sleep-settings');
    await click(page,'Cancel timer');
    await page.locator('#sleep').waitFor({state:'hidden'});
    const timers = (await calls(page,'sleepTimer')).filter(t=> t.minutes !== undefined);
    assert.deepEqual(timers.map(t=>t.minutes),[90,1,0]);
    assert.ok(timers.every(t=>t.sessionId==='timer'));
    await click(page,'Done');
    assert.ok(await page.isHidden('#sleep-chip'));
    await click(page,'Power');
    assert.deepEqual((await calls(page,'sendKey')).map(c=>c.key),['POWER']);
    await page.click('[data-key=POWER]',{delay:680});
    await page.click('#sleep-start');
    await page.waitForSelector('#sleep-chip:visible');
    await page.evaluate(()=>window.mock.emitConnection({state:'connected', sessionId:'replacement', host:'192.0.2.33'}));
    await waitView(page,'remote');
    assert.ok(await page.isHidden('#sleep-chip'));
    await page.close();
  });
}

test('My TVs migrates, renames, switches and forgets a Wi-Fi TV without mixing shortcuts', async ({browser}) => {
  const page = await openPage(browser,320,640,true);
  const connect = async (host,sessionId) => {
    await page.evaluate(([host,sessionId])=>window.mock.emitConnection({state:'connected',sessionId,host,profileId:'wifi:'+host}),[host,sessionId]);
    await waitView(page,'remote');
  };
  await waitView(page,'connecting');
  await connect('192.0.2.10','living');
  await page.click('#settings-toggle');
  await page.selectOption('#touch-sensitivity','high');
  await click(page,'My TVs');
  await click(page,'Manage Living room TV');
  await page.getByLabel('TV name').fill('Den');
  await click(page,'Save changes');
  await page.click('#tv-picker header button');
  await click(page,'Done');
  assert.equal(await page.textContent('#remote-device'),'Den');
  await page.evaluate(()=>localStorage.setItem('tv-favorites-v1','[{"name":"Kids","path":["OK"]}]'));
  await connect('192.0.2.20','bedroom');
  assert.equal(await page.inputValue('#touch-sensitivity'),'normal');
  assert.equal(await page.evaluate(()=>localStorage.getItem('tv-favorites-v1')),null);
  await page.click('#remote-device');
  await page.locator('.tv-row').filter({hasText:'Den'}).locator('button').first().click();
  await waitView(page,'connecting');
  assert.equal((await calls(page,'connectRemote')).at(-1).host,'192.0.2.10');
  await connect('192.0.2.10','again');
  assert.equal(await page.inputValue('#touch-sensitivity'),'high');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('tv-favorites-v1'))[0].name),'Kids');
  await page.reload();
  await waitView(page,'connecting');
  await connect('192.0.2.10','restored');
  assert.equal(await page.textContent('#remote-device'),'Den');
  await page.click('#remote-device');
  await click(page,'Manage 192.0.2.20');
  await click(page,'Forget TV');
  await click(page,'Confirm removal');
  await page.waitForSelector('#tv-picker .tv-row');
  assert.equal(await page.locator('.tv-row').count(),1);
  assert.equal((await calls(page,'forgetTv'))[0].profileId,'wifi:192.0.2.20');
  await page.close();
});

test('My TVs selects the right Bluetooth profile even with identical names', async ({browser}) => {
  const page = await openPage(browser,280,550);
  await waitView(page,'disconnected');
  for (const id of ['first','second']) {
    await page.evaluate(id=>window.mock.emitConnection({state:'connected',sessionId:id,bluetoothName:'Mi TV',profileId:'bt:'+id}),id);
    await waitView(page,'remote');
  }
  await page.click('#remote-device');
  assert.equal(await page.locator('.tv-row').count(),2);
  await page.locator('.tv-row').first().locator('button').first().click();
  await waitView(page,'remote');
  assert.equal((await calls(page,'restoreBluetooth')).at(-1).profileId,'bt:first');
  assert.equal(await page.evaluate(()=>localStorage.getItem('selected-tv')),'bt:first');
  await page.click('[data-key="OK"]');
  assert.equal((await calls(page,'sendKey')).at(-1).sessionId,'restored');
  await page.close();
});

test('My TVs remembers a linked TV preference independently of the last transport', async ({browser}) => {
  const page = await openPage(browser,360,740,true);
  await waitView(page,'connecting');
  await page.evaluate(()=>window.mock.emitConnection({state:'connected',sessionId:'wifi',host:'192.0.2.10'}));
  await waitView(page,'remote');
  await page.evaluate(()=>window.mock.emitConnection({state:'connected',sessionId:'bt',
    bluetoothName:'Android TV',profileId:'wifi:192.0.2.10'}));
  await waitView(page,'remote');
  await page.click('#remote-device');
  await click(page,'Manage Living room TV');
  await page.getByLabel('Connect first').selectOption('wifi');
  await click(page,'Save changes');
  await page.reload();
  await page.waitForFunction(()=>window.mock.calls.some(c=>c.method==='connectRemote'));
  assert.equal((await calls(page,'restoreBluetooth')).length,0);
  assert.equal((await calls(page,'connectRemote'))[0].host,'192.0.2.10');
  await page.close();
});

for (const bt of [false,true]) {
  test('Instant typing follows edits and remembers the mode on '+ (bt?'Bluetooth':'Wi-Fi'),async ({browser})=>{
    const page = await openPage(browser,360,740);
    await waitView(page,'disconnected');
    await page.evaluate(bt=>window.mock.emitConnection({state:'connected',sessionId:'typing',
      ...(bt ? {bluetoothName:'TV'} : {host:'192.0.2.10'})}),bt);
    await waitView(page,'remote');
    await page.tap('#keypad-toggle');
    assert.equal((await calls(page,'pasteText')).length,0);
    await page.click('#keyboard-paste');
    assert.equal(await page.inputValue('#keyboard-text'),'hello');
    assert.equal((await calls(page,'keyboardKey')).length,0);
    await page.fill('#keyboard-text','');
    await page.click('#keyboard-live');
    await page.fill('#keyboard-text','cat');
    const waitKeys = n => page.waitForFunction(n=>window.mock.calls.filter(c=>c.method==='keyboardKey').length===n,n);
    await waitKeys(3);
    await page.fill('#keyboard-text','car');
    await waitKeys(5);
    await page.click('[data-edit=BACKSPACE]');
    await page.click('[data-edit=ENTER]');
    assert.deepEqual((await calls(page,'keyboardKey')).map(c=>c.key),['c','a','t','BACKSPACE','r','BACKSPACE','ENTER']);
    await page.mouse.click(10,10);
    assert.ok(await page.isHidden('#phone-keyboard'));
    await page.tap('#keypad-toggle');
    assert.equal(await page.getAttribute('#keyboard-live','aria-pressed'),'true');
    const grip = await page.locator('#keyboard-handle').boundingBox();
    await page.mouse.move(grip.x+30,grip.y+20);
    await page.mouse.down();
    await page.mouse.move(grip.x+30,grip.y+100);
    await page.mouse.up();
    assert.ok(await page.isHidden('#phone-keyboard'));
    await page.close();
  });
}

test('Third shortcut swaps tap and hold and restores keyboard default', async ({browser})=>{
  const page = await openPage(browser,320,640,true);
  await waitView(page,'connecting');
  await page.evaluate(()=>window.mock.emitConnection({state:'connected',sessionId:'test',host:'192.0.2.10'}));
  await waitView(page,'remote');
  await page.click('#settings-toggle');
  await page.click('#personalize');
  await page.click('#look [value=Numbers]');
  await page.click('#look-close');
  await click(page,'Done');
  await click(page,'Numeric keypad');
  assert.ok(await page.isVisible('#keypad'));
  await click(page,'Return to remote');
  await page.click('#keypad-toggle',{delay:620});
  assert.ok(await page.isVisible('#phone-keyboard'));
  await page.click('#keyboard-close');
  await page.click('#settings-toggle');
  await page.click('#personalize');
  await page.click('#look-reset');
  await page.click('#look-close');
  await click(page,'Done');
  await click(page,'TV keyboard');
  assert.ok(await page.isVisible('#phone-keyboard'));
  await page.close();
});

for (const link of ['Wi-Fi', 'Bluetooth']) {
  test('connection snapshot and saved recovery mode on ' + link, async ({browser}) => {
    const page = await openPage(browser, 360, 740, true);
    try {
      await page.waitForSelector('[data-screen=connecting]:visible');
      await page.evaluate(link => window.mock.emitConnection({
        state:'connected', sessionId:'live', ...(link === 'Bluetooth' ? {bluetoothName:'Stick'} : {host:'192.0.2.10'})
      }), link);
      await page.waitForSelector('.ok:visible');
      await page.click('#settings-toggle');
      await page.click('#diagnostics-toggle');
      const dialog = page.locator('#diagnostics');
      await dialog.locator('select:enabled').waitFor();
      assert.equal(await dialog.locator('select').inputValue(),'Balanced');
      assert.ok((await dialog.innerText()).includes(link));
      assert.ok((await dialog.innerText()).includes('1.2 ms'));
      for (const mode of ['Performance','Saver']) {
        await dialog.locator('select').selectOption(mode);
        await dialog.locator('select:enabled').waitFor();
        await dialog.getByText('Done').click();
        await page.click('#diagnostics-toggle');
        await dialog.locator('select:enabled').waitFor();
        assert.equal(await dialog.locator('select').inputValue(),mode);
      }
      assert.equal((await calls(page,'sendKey')).length,0);
      assert.equal((await calls(page,'disconnect')).length,0);
    } finally { await page.close(); }
  });
}

test('Remote warnings leave the small-screen layout unchanged and consume dismissal taps', async ({ browser }) => {
  const page = await openPage(browser,280,550,true);
  try {
    await waitView(page,'connecting');
    await page.evaluate(() => window.mock.emitConnection({state:'connected',sessionId:'bt',bluetoothName:'Stick'}));
    await page.waitForSelector('.ok:visible');
    const layout = () => page.evaluate(() => [document.documentElement.scrollHeight,window.scrollY,
      ...['.ok','#youtube','#remote-controls'].map(s => document.querySelector(s).getBoundingClientRect().top)]);
    const before = await layout();
    await page.tap('#youtube');
    const dialog = page.getByRole('alertdialog');
    await dialog.waitFor();
    assert.deepEqual(await layout(),before);
    await page.touchscreen.tap(8,8);
    await dialog.waitFor({state:'hidden'});
    assert.deepEqual(await layout(),before);
    assert.equal((await calls(page,'sendKey')).length,0);
    await page.evaluate(() => { window.mock.rejectKey = true; });
    await page.tap('.ok');
    await dialog.waitFor();
    assert.match(await dialog.innerText(),/Could not send/);
    await page.tap('#notice-message');
    await dialog.waitFor({state:'hidden'});
    assert.equal((await calls(page,'sendKey')).length,1);
    await page.tap('#youtube');
    await dialog.waitFor();
    await page.evaluate(() => window.mock.emitConnection({state:'connected',sessionId:'new',host:'192.0.2.10'}));
    await dialog.waitFor({state:'hidden'});
  } finally { await page.close(); }
});

test('Fallback opt-out survives a Wi-Fi switch and blocks a failed Bluetooth startup handoff', async ({browser}) => {
  const page = await openPage(browser, 360, 740, true);
  try {
    await waitView(page,'connecting');
    const bluetooth = () => page.evaluate(() => window.mock.emitConnection({
      state:'connected', sessionId:'bt', bluetoothName:'Stick', profileId:'wifi:192.0.2.10'
    }));
    await bluetooth();
    await waitView(page,'remote');
    await page.click('#settings-toggle');
    assert.equal(await page.textContent('#fallback'), 'Automatic fallback · On');
    await page.click('#fallback');
    await page.waitForSelector('#fallback[aria-pressed="false"]');
    await page.click('#use-wifi');
    await page.click('#switch-wifi');
    await waitView(page,'result');
    await waitView(page,'settings');
    assert.equal(await page.getAttribute('#fallback','aria-pressed'),'false');
    await bluetooth();
    await waitView(page,'result');
    await waitView(page,'settings');
    assert.equal(await page.getAttribute('#fallback','aria-pressed'),'false');
    await page.evaluate(() => sessionStorage.setItem('fail-bt','1'));
    await page.reload();
    await waitView(page,'failure');
    assert.equal((await calls(page,'restoreBluetooth')).length,1);
    assert.equal((await calls(page,'connectRemote')).length,0);
  } finally { await page.close(); }
});

test('Existing Off stays with its TV and a newly linked TV defaults to On', async ({browser}) => {
  const page = await openPage(browser,360,740,true);
  try {
    await waitView(page,'connecting');
    await page.evaluate(() => {
      const id='wifi:192.0.2.10';
      localStorage.setItem('selected-tv',id);
      localStorage.setItem('saved-tvs-v1',JSON.stringify([{id,host:'192.0.2.10',bluetooth:'Stick',last:'wifi',automatic:false}]));
      localStorage.setItem('fallback-off','1');
    });
    await page.reload();
    await waitView(page,'connecting');
    const link = (id) => page.evaluate(profileId => window.mock.emitConnection({
      state:'connected', profileId, sessionId:profileId, bluetoothName:'Stick'
    }), id);
    await link('wifi:192.0.2.10');
    await waitView(page,'remote');
    await page.click('#settings-toggle');
    for (const [id, expected] of [['wifi:192.0.2.20','true'],['wifi:192.0.2.10','false']]) {
      await link(id);
      await waitView(page,'result');
      await waitView(page,'settings');
      assert.equal(await page.getAttribute('#fallback','aria-pressed'),expected);
    }
    assert.equal((await calls(page,'setFallback')).length,0);
  } finally { await page.close(); }
});
