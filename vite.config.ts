import { createHash } from 'node:crypto';
import { defineConfig } from 'vite';
import { minimumWebViewVersion } from './webview-target.ts';

export default defineConfig({
  build: {
    target: `chrome${minimumWebViewVersion}`,
  },
  plugins: [{
    name: 'content-security-policy',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html) {
        const startupStyle = html.match(/<style>([\s\S]*?)<\/style>/)?.[1];
        if (startupStyle === undefined) throw new Error('Missing inline startup styles');
        const styleHash = createHash('sha256').update(startupStyle.replace(/\r\n?/g, '\n')).digest('base64');

        // Capacitor runs its bridge at document start, or injects it immediately after <head>.
        // In the fallback, the bridge runs before the parser reaches this policy.
        return [{
          tag: 'meta',
          attrs: {
            'http-equiv': 'Content-Security-Policy',
            content: [
              "default-src 'none'",
              "script-src 'self'",
              `style-src 'self' 'sha256-${styleHash}'`,
              "img-src 'self' data:",
              "base-uri 'none'",
              "form-action 'none'",
            ].join('; '),
          },
          injectTo: 'head-prepend',
        }];
      },
    },
  }],
});
