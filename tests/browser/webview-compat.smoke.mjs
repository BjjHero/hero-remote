import assert from 'node:assert/strict';
import { chromium, test } from '@playwright/test';
import { appUrl, readApkEntry, servePackagedWeb } from './packaged-web.mjs';

const config = JSON.parse(readApkEntry('assets/capacitor.config.json'));
const errorUrl = new URL(config.server.errorPath, appUrl).href;

async function openWithWebViewGate(page, majorVersion) {
  const html = readApkEntry('assets/public/index.html').toString('utf8');
  await servePackagedWeb(page);
  // Match Capacitor's native choice of URL before loading the main page.
  if (majorVersion < config.android.minWebViewVersion) {
    await page.goto(errorUrl);
    return;
  }
  await page.route(appUrl, route => {
    // Older Capacitor hosts inject the fallback bridge right after <head>, before the CSP.
    const withBridge = html.replace('<head>', `<head><script>(${nativeBridge})();</script>`);
    return route.fulfill({ body: withBridge, contentType: 'text/html' });
  });
  await page.goto(appUrl);
}

function nativeBridge() {
  window.androidBridge = {};
  window.calls = [];
  localStorage.setItem('tv-host', '192.0.2.10');
  window.addEventListener('DOMContentLoaded', () => {
    document.documentElement.dataset.startupVisible = 'true';
    window.dispatchEvent(new Event('mi-remote-startup-visible'));
  });
  window.Capacitor = {
    PluginHeaders: [{
      name: 'Remote',
      methods: ['addListener', 'getConnectionState', 'getAppVersion', 'connectRemote', 'sendKey', 'discoverDevices']
        .map(name => ({ name, rtype: name === 'addListener' ? 'callback' : 'promise' })),
    }],
    async nativeCallback() { return 'listener'; },
    async nativePromise(_plugin, method, options) {
      window.calls.push({ method, options });
      if (method === 'getConnectionState') return { state: 'disconnected', revision: 1 };
      if (method === 'getAppVersion') return { version: '1.0.0' };
      if (method === 'connectRemote') {
        return { state: 'connected', revision: 2, host: options.host, sessionId: 'verified' };
      }
      if (method === 'discoverDevices') return { devices: [] };
    },
  };
}

for (const majorVersion of [88, 100, 110]) {
  test(`The packaged gate admits WebView ${majorVersion} and the fallback bridge starts the remote`, async ({ page }) => {
    await openWithWebViewGate(page, majorVersion);
    assert.equal(page.url(), appUrl);
    await page.locator('#startup').waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'OK', exact: true }).waitFor();
    assert.ok(await page.evaluate(() => window.calls.some(({ method }) => method === 'connectRemote')));
  });
}

test('The packaged gate sends WebView 87 to the script-free error page', async ({ page }) => {
  await openWithWebViewGate(page, 87);
  assert.equal(page.url(), errorUrl);
  await page.getByRole('heading', { name: 'Hero Remote could not start' }).waitFor();
  assert.equal(await page.locator('script').count(), 0);
});

test('Packaged startup, layout and remote work in the Chromium 88 engine', async () => {
  const executablePath = process.env.HERO_REMOTE_LEGACY_CHROMIUM;
  test.skip(!executablePath, 'Set HERO_REMOTE_LEGACY_CHROMIUM to a Chromium 88 executable');
  const browser = await chromium.launch({
    executablePath,
    args: ['--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  try {
    const majorVersion = Number(browser.version().split('.')[0]);
    assert.equal(majorVersion, 88);
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await openWithWebViewGate(page, majorVersion);
    assert.equal(page.url(), appUrl);
    assert.equal(await page.evaluate(() => document.querySelector('#app').getAttribute('aria-hidden')), 'true');
    assert.equal(await page.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Tab', cancelable: true,
    }))), false);
    // Use DOM APIs because Playwright's actionability checks require a newer engine.
    await page.waitForFunction(() => !document.querySelector('#startup'));
    const remote = await page.evaluate(() => {
      const pad = document.querySelector('.dpad').getBoundingClientRect();
      const ok = document.querySelector('button[data-key="OK"]').getBoundingClientRect();
      return {
        hidden: document.querySelector('#app').getAttribute('aria-hidden'),
        padWidth: pad.width,
        padHeight: pad.height,
        height: document.querySelector('.remote').getBoundingClientRect().height,
        okX: ok.left + ok.width / 2,
        okY: ok.top + ok.height / 2,
      };
    });
    assert.equal(remote.hidden, null);
    assert.ok(Math.abs(remote.padWidth - remote.padHeight) < 1);
    assert.ok(remote.height >= 844);
    await page.mouse.click(remote.okX, remote.okY);
    await page.waitForFunction(() => window.calls.some(item => item.method === 'sendKey'));
    assert.deepEqual(await page.evaluate(() => window.calls.find(item => item.method === 'sendKey').options), {
      key: 'OK', sessionId: 'verified', pressId: 1,
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
