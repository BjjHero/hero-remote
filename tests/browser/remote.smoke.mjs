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
  page.setDefaultTimeout(6500);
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
        methods: ['addListener', 'getConnectionState', 'getAppVersion', 'sendKey', 'discoverDevices', 'cancelDiscovery',
          'selectDiscoveredDevice', 'connectRemote', 'disconnect', 'probe', 'beginPairing', 'finishPairing'].map(name =>
          ({ name, rtype: name === 'addListener' ? 'callback' : 'promise' })),
      }, { name: 'Haptics', methods: [{ name: 'impact', rtype: 'promise' }] }],
      async nativeCallback(_plugin, _method, { eventName }, callback) {
        listeners[eventName] = callback;
        return eventName;
      },
      async nativePromise(plugin, method, options) {
        mock.calls.push({ plugin, method, options });
        switch (method) {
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
  assert.equal(await view(page, 'success').isVisible(), false);
  assert.equal(await remote.isVisible(), false);
  await page.evaluate(() => window.mock.emitConnection({ state: 'connected', sessionId: 'paired-session', host: '192.0.2.10' }));
  await waitView(page, 'success');
  assert.equal(await remote.isVisible(), false);
  const animation = await page.locator('.success-mark').evaluate(el => getComputedStyle(el).animationName);
  assert.equal(animation, 'confirm');
  await waitView(page, 'remote');
  assert.equal(await page.locator('#remote-device').textContent(), tv.name);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);

  const layout = await remote.evaluate(root => {
    const css = el => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return [rect.width, rect.height, style.backgroundColor, style.color, style.transitionDuration];
    };
    return {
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
  await button(page, 'Numeric keypad').click();
  for (const digit of [1, 2, 3, 4, 5, 6, 7, 8, 9, 0]) {
    const key = page.locator(`[data-key="DIGIT_${digit}"]`);
    assert.ok((await key.boundingBox()).height >= 64);
    await key.click();
  }
  assert.equal((await calls(page, 'sendKey')).length, 25);
  assert.equal((await calls(page, 'impact')).length - hapticsBefore, 26);
  await button(page, 'Numeric keypad').click();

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
  await waitView(page, 'success');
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
