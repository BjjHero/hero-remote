import type { CapacitorConfig } from '@capacitor/cli';
import { minimumWebViewVersion } from './webview-target.ts';

const config: CapacitorConfig = {
  appId: 'com.miremote.app',
  appName: 'Hero Remote',
  webDir: 'dist',
  server: {
    errorPath: 'startup-error.html',
  },
  android: {
    minWebViewVersion: minimumWebViewVersion,
    backgroundColor: '#101114',
    // Bridge call arguments can contain the TV address and one-time pairing code.
    loggingBehavior: 'none'
  }
};

export default config;
