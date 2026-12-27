import assert from 'node:assert/strict';
import { test } from '@playwright/test';
import { appUrl, readApkEntry, servePackagedWeb } from './packaged-web.mjs';

async function setup(browser, width, height, mode, reducedMotion = 'no-preference') {
  const page = await browser.newPage({ viewport: { width, height }, isMobile: true, hasTouch: true, reducedMotion });
  page.setDefaultTimeout(6500);
  let releaseScript;
  const scriptAllowed = new Promise(resolve => { releaseScript = resolve; });
  await servePackagedWeb(page, async path => {
    if (/^assets\/index-.*\.js$/.test(path)) await scriptAllowed;
  });

  await page.addInitScript(({ mode }) => {
    if (mode === 'web') return;
    const listeners = {};
    let state = { state: 'disconnected', revision: 1 };
    const mock = window.mock = {
      calls: [],
      startupExitDuration: null,
      presentStartup({ x, y, size } = {}) {
        const overlay = document.getElementById('startup');
        for (const [property, value] of Object.entries({ x, y, size })) {
          if (value !== undefined) overlay.style.setProperty('--startup-logo-' + property, value + 'px');
        }
        this.presentedAt = performance.now();
        document.documentElement.dataset.startupVisible = 'true';
        window.dispatchEvent(new Event('mi-remote-startup-visible'));
      },
      setState(next) {
        state = { ...next, revision: state.revision + 1 };
        listeners.connectionChanged?.(state);
      },
    };
    const initialState = new Promise((resolve, reject) => {
      mock.releaseInitial = () => resolve(state);
      mock.failInitial = () => reject(new Error('Bridge unavailable'));
    });
    let initial = true;
    if (mode === 'saved' || mode === 'connected') {
      localStorage.setItem('tv-host', '192.0.2.10');
      localStorage.setItem('tv-device-name', 'Living room TV');
    }
    if (mode === 'connected') state = { state: 'connected', revision: 1, host: '192.0.2.10', sessionId: 'preexisting' };
    window.addEventListener('animationstart', event => {
      if (event.target.id === 'startup') {
        mock.startupExitDuration = getComputedStyle(event.target).animationDuration;
        mock.fadeAt = performance.now();
      }
    });
    new MutationObserver(records => {
      if (records.some(record => [...record.removedNodes].some(node => node.id === 'startup'))) {
        mock.removedAt = performance.now();
      }
    }).observe(document, { childList: true, subtree: true });
    window.androidBridge = {};
    window.Capacitor = {
      PluginHeaders: [{
        name: 'Remote',
        methods: ['addListener', 'getConnectionState', 'getAppVersion', 'connectRemote', 'sendKey'].map(name => ({
          name, rtype: name === 'addListener' ? 'callback' : 'promise',
        })),
      }],
      async nativeCallback(_plugin, _method, { eventName }, callback) {
        listeners[eventName] = callback;
        return eventName;
      },
      async nativePromise(_plugin, method, options) {
        mock.calls.push({ method, options });
        if (method === 'getConnectionState') {
          if (!initial) return state;
          initial = false;
          return initialState;
        }
        if (method === 'getAppVersion') return { version: '1.0.0' };
        if (method === 'connectRemote') {
          // Keep this unresolved until the end of the test. The splash must still leave.
          return new Promise(() => {});
        }
      },
    };
  }, { mode });

  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(appUrl, { waitUntil: 'commit' });
  const startup = page.locator('#startup');
  await startup.waitFor();
  await startup.locator('img').evaluate(img => img.decode());
  const info = await startup.evaluate(el => ({
    background: getComputedStyle(el).backgroundColor,
    pageBackground: getComputedStyle(document.documentElement).backgroundColor,
    title: el.querySelector('.startup-title').textContent,
    edition: el.querySelector('.startup-edition').textContent,
    tagline: el.querySelector('.startup-tagline').textContent,
    footer: [...el.querySelectorAll('footer p')].map(item => item.textContent),
    logo: el.querySelector('img').getBoundingClientRect().toJSON(),
    footerRect: el.querySelector('footer').getBoundingClientRect().toJSON(),
    copyRect: el.querySelector('.startup-copy').getBoundingClientRect().toJSON(),
    currentWidth: el.getBoundingClientRect().width,
    clientWidth: el.clientWidth,
    scrollWidth: el.scrollWidth,
    clientHeight: el.clientHeight,
    scrollHeight: el.scrollHeight,
    svg: decodeURIComponent(el.querySelector('img').getAttribute('src')),
  }));
  assert.equal(info.background, 'rgb(16, 17, 20)');
  assert.equal(info.pageBackground, info.background);
  assert.equal(info.title, 'Hero Remote');
  assert.equal(info.edition, 'GRAPHITE EDITION');
  assert.equal(info.tagline, 'Your TV. Your control.');
  assert.deepEqual(info.footer, ['No ads. No accounts. No servers.', 'Designed & engineered by BjjHero.', 'bjjhero.dev']);
  assert.match(info.svg, /stroke=['"]#FF8A3D['"]/);
  assert.equal(info.logo.width, info.logo.height);
  assert.equal(info.logo.x + info.logo.width / 2, width / 2);
  assert.equal(info.logo.y + info.logo.height / 2, height / 2);
  assert.ok(info.copyRect.top >= info.logo.bottom);
  assert.ok(info.footerRect.top >= info.copyRect.top);
  assert.ok(info.footerRect.bottom <= height);
  assert.equal(info.currentWidth, width);
  assert.equal(info.scrollWidth, info.clientWidth);
  assert.equal(await page.locator('#app').getAttribute('inert'), '');
  releaseScript();
  return { page, startup, errors };
}

const visible = (page, screen) => page.locator(`[data-screen="${screen}"]`).waitFor();
const called = (page, method) => page.evaluate(method => window.mock.calls.filter(item => item.method === method), method);

for (const [width, height] of [[280, 550], [360, 720], [390, 844], [430, 932], [640, 280], [568, 320]]) {
  test(`Graphite startup and warm return at ${width}×${height}`, async ({ browser }) => {
    const { page, startup, errors } = await setup(browser, width, height, 'saved');
    await page.waitForFunction(() => window.mock.calls.some(event => event.method === 'getConnectionState'));
    assert.equal(await startup.isVisible(), true);
    assert.equal(await page.locator('[data-screen="remote"]').isVisible(), false);
    await page.evaluate(() => window.mock.releaseInitial());
    await page.waitForFunction(() => window.mock.calls.some(event => event.method === 'connectRemote'));
    assert.equal((await called(page, 'connectRemote'))[0].options.host, '192.0.2.10');
    assert.equal(await startup.isVisible(), true);
    assert.equal(await page.locator('#app').getAttribute('inert'), '');
    const geometry = { x: width / 2 + 6, y: height / 2 - 5, size: height < 420 ? 62 : 94 };
    await page.evaluate(geometry => window.mock.presentStartup(geometry), geometry);
    const logo = await startup.locator('img').boundingBox();
    assert.equal(logo.x + logo.width / 2, geometry.x);
    assert.equal(logo.y + logo.height / 2, geometry.y);
    assert.equal(logo.width, geometry.size);
    assert.equal(await startup.locator('.startup-copy').evaluate(el => el.getBoundingClientRect().top), logo.y + logo.height + 4);
    assert.ok((await startup.locator('footer').boundingBox()).y + (await startup.locator('footer').boundingBox()).height <= height);
    if (width === 390) {
      await page.evaluate(() => window.mock.setState({ state: 'reconnecting', host: '192.0.2.10', message: 'TV not ready yet' }));
      await visible(page, 'result');
      assert.equal(await page.getAttribute('#connection-result', 'data-outcome'), 'error');
      assert.equal(await startup.isVisible(), true);
      await page.evaluate(() => window.mock.setState({ state: 'connecting', host: '192.0.2.10' }));
    }
    await startup.waitFor({ state: 'detached' });
    await visible(page, 'connecting');
    const timing = await page.evaluate(() => ({
      duration: window.mock.startupExitDuration,
      visible: window.mock.fadeAt - window.mock.presentedAt,
      exit: window.mock.removedAt - window.mock.fadeAt,
    }));
    assert.equal(timing.duration, '0.2s');
    assert.ok(timing.visible >= 1300 && timing.visible < 1950, JSON.stringify(timing));
    assert.ok(timing.exit >= 175, JSON.stringify(timing));
    assert.equal(await page.locator('#app').getAttribute('inert'), null);
    assert.equal(await page.locator('[data-screen="remote"]').isVisible(), false);
    await page.evaluate(() => window.mock.setState({ state: 'connected', host: '192.0.2.10', sessionId: 'ready' }));
    await visible(page, 'remote');
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
    await cdp.send('Page.setWebLifecycleState', { state: 'active' });
    const reads = (await called(page, 'getConnectionState')).length;
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await page.waitForFunction(reads => window.mock.calls.filter(event => event.method === 'getConnectionState').length > reads, reads);
    assert.equal(await startup.count(), 0);
    await page.getByRole('button', { name: 'OK', exact: true }).click();
    assert.equal((await called(page, 'sendKey'))[0].options.sessionId, 'ready');
    assert.equal((await called(page, 'connectRemote')).length, 1);
    assert.deepEqual(errors, []);
    await page.close();
  });
}

for (const [mode, expected] of [['fresh', 'disconnected'], ['connected', 'remote'], ['failure', 'failure'], ['web', 'disconnected']]) {
  test(`Reduced motion reveals the ${mode} screen`, async ({ browser }) => {
    const { page, startup, errors } = await setup(browser, 390, 844, mode, 'reduce');
    if (mode !== 'web') {
      await page.waitForFunction(() => window.mock.calls.some(event => event.method === 'getConnectionState'));
      await page.evaluate(mode => {
        window.mock.presentStartup();
        if (mode === 'failure') window.mock.failInitial();
        else window.mock.releaseInitial();
      }, mode);
    }
    await startup.waitFor({ state: 'detached' });
    await visible(page, expected);
    if (mode !== 'web') {
      assert.equal(await page.evaluate(() => window.mock.startupExitDuration), null);
      assert.ok(await page.evaluate(() => window.mock.removedAt - window.mock.presentedAt >= 1500 && window.mock.removedAt - window.mock.presentedAt < 2000));
      assert.deepEqual(await called(page, 'connectRemote'), []);
    }
    assert.deepEqual(errors, []);
    await page.close();
  });
}

test('Missing native signal and fade animation leave the app interactive', async ({ browser }) => {
  const { page, startup, errors } = await setup(browser, 390, 844, 'fresh');
  await startup.evaluate(overlay => overlay.style.setProperty('animation', 'none', 'important'));
  await page.evaluate(() => window.mock.releaseInitial());
  await startup.waitFor({ state: 'detached', timeout: 10_000 });
  await page.getByRole('button', { name: 'Discover devices', exact: true }).waitFor();
  assert.equal(await page.locator('#app').getAttribute('inert'), null);
  assert.deepEqual(errors, []);
  await page.close();
});

test('APK includes a script-free startup error page for incompatible WebViews', async ({ page }) => {
  const config = JSON.parse(readApkEntry('assets/capacitor.config.json'));
  assert.equal(config.android.minWebViewVersion, 88);
  await servePackagedWeb(page);
  await page.goto(new URL(config.server.errorPath, appUrl).href);
  await page.getByRole('heading', { name: 'Hero Remote could not start' }).waitFor();
  await page.getByText(/Update Android System WebView or Chrome/).waitFor();
  assert.equal(await page.locator('script').count(), 0);
});

test('Packaged content security policy blocks inline scripts and allows the branded page', async ({ browser }) => {
  const page = await browser.newPage();
  try {
    await servePackagedWeb(page);
    await page.goto(appUrl);
    await page.getByRole('heading', { name: 'Hero Remote' }).waitFor();
    const verdict = await page.evaluate(async () => {
      const violation = new Promise(resolve => {
        document.addEventListener('securitypolicyviolation', event => resolve(event.effectiveDirective), { once: true });
      });
      const script = document.createElement('script');
      script.textContent = 'window.releasePolicyProbe = true';
      document.head.append(script);
      return {
        directive: await violation,
        executed: window.releasePolicyProbe === true,
        background: getComputedStyle(document.body).backgroundColor,
      };
    });
    assert.equal(verdict.directive, 'script-src-elem');
    assert.equal(verdict.executed, false);
    assert.equal(verdict.background, 'rgb(16, 17, 20)');
  } finally {
    await page.close();
  }
});
