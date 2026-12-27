import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';

export interface ProbeResult {
  host: string;
  remoteAvailable: boolean;
  pairingAvailable: boolean;
}

export interface DiscoveredDevice {
  id: number;
  name: string;
  addresses: string[];
  port: number;
  serviceType: string;
}

export interface DiscoveredTarget {
  host: string;
  action: 'current' | 'connect' | 'pair';
}

export interface DiscoverySnapshot {
  scanId: string;
  revision: number;
  devices: DiscoveredDevice[];
}

type Digit = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export type RemoteKey =
  | 'POWER' | 'UP' | 'DOWN' | 'LEFT' | 'RIGHT' | 'OK' | 'BACK' | 'HOME' | 'MENU'
  | 'VOLUME_UP' | 'VOLUME_DOWN' | 'MUTE' | 'PLAY_PAUSE' | 'PREVIOUS' | 'NEXT'
  | `DIGIT_${Digit}`;

export type ConnectionState = { revision: number; lastPress?: number; profileId?: string; automatic?: boolean; bluetoothName?: string; message?: string; host?: string; code?: string } & (
  | { state: 'connected'; sessionId: string }
  | { state: 'connecting' | 'reconnecting' | 'disconnected' }
);

export function newerConnectionState(current: ConnectionState, next: ConnectionState): ConnectionState {
  if (!next || !Number.isSafeInteger(next.revision) || next.revision <= current.revision) return current;
  if (next.state === 'connected') {
    return typeof next.sessionId === 'string' && next.sessionId.length > 0 ? next : current;
  }
  return ['connecting', 'reconnecting', 'disconnected'].includes(next.state) ? next : current;
}

export type PowerMode = 'Performance' | 'Balanced' | 'Saver';
export type Diagnostics = {
  mode: PowerMode; revision: number; fallback: string; retries: number;
  seconds?: number; lastLoss?: number; sendUs?: number;
};

export interface RemotePlugin {
  diagnostics(options: {mode?: PowerMode}): Promise<Diagnostics>;
  sleepTimer(options: {sessionId: string; minutes?: number}): Promise<{sessionId: string; remaining: number; message: string}>;
  pasteText(options: { sessionId: string }): Promise<{text: string}>;
  insertText(options: { sessionId: string; text: string }): Promise<void>;
  keyboardKey(options: { sessionId: string; key: string }): Promise<void>;
  typeSearchCharacter(options: { sessionId: string; character: string }): Promise<void>;
  launchYouTube(options: { sessionId: string; query?: string }): Promise<void>;
  switchToWifi(options: { host: string; sessionId: string }): Promise<ConnectionState>;
  setFallback(options: { enabled: boolean }): Promise<void>;
  forgetTv(options: {profileId: string; savedHost?: string}): Promise<void>;
  restoreBluetooth(options?: {profileId?: string; savedHost?: string}): Promise<ConnectionState>;
  openBluetooth(options: { separate?: boolean; reconnect: boolean; savedHost?: string }): Promise<ConnectionState | undefined>;
  discoverDevices(options: { scanId: string }): Promise<DiscoverySnapshot>;
  cancelDiscovery(options: { scanId: string }): Promise<void>;
  selectDiscoveredDevice(options: {
    scanId: string;
    deviceId: number;
    lastSavedHost?: string;
  }): Promise<DiscoveredTarget>;
  probe(options: { host: string }): Promise<ProbeResult>;
  beginPairing(options: { host: string; pairingId: string }): Promise<void>;
  finishPairing(options: { pairingId: string; code: string }): Promise<ConnectionState>;
  connectRemote(options: { host: string; retry?: boolean; savedHost?: string }): Promise<ConnectionState>;
  getConnectionState(): Promise<ConnectionState>;
  seek(options: { sessionId: string; id: number; forward: boolean; pressed: boolean }): Promise<void>;
  sendKey(options: { key: RemoteKey; sessionId: string; pressId: number }): Promise<void>;
  disconnect(): Promise<ConnectionState>;
  getAppVersion(): Promise<{ version: string }>;
  addListener(eventName: 'pairingExpired', listener: (event: { pairingId: string }) => void): Promise<PluginListenerHandle>;
  addListener(eventName: 'discoveryChanged', listener: (snapshot: DiscoverySnapshot) => void): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'connectionChanged',
    listener: (connection: ConnectionState) => void
  ): Promise<PluginListenerHandle>;
}

export const Remote = registerPlugin<RemotePlugin>('Remote');
