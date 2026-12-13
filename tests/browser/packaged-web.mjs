import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

const apk = resolve(process.env.MI_REMOTE_TEST_APK ?? 'android/app/build/outputs/apk/debug/app-debug.apk');
const types = new Map([
  ['html', 'text/html'], ['js', 'text/javascript'], ['css', 'text/css'], ['svg', 'image/svg+xml'],
]);

export const appUrl = 'https://mi-remote.test/';

export function readApkEntry(path) {
  return execFileSync('unzip', ['-p', apk, path]);
}

export async function servePackagedWeb(page, beforeResponse = async () => {}) {
  await page.route('**/*', async route => {
    const url = route.request().url();
    if (!url.startsWith(appUrl)) return route.abort();
    const path = new URL(url).pathname.slice(1) || 'index.html';
    await beforeResponse(path);
    const body = readApkEntry(`assets/public/${path}`);
    return route.fulfill({ body, contentType: types.get(path.split('.').at(-1)) });
  });
}
