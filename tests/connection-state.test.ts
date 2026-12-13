import { describe, expect, it } from 'vitest';
import { newerConnectionState, type ConnectionState } from '../src/services/remote';

describe('native connection snapshots', () => {
  const connecting = { state: 'connecting', revision: 1 } satisfies ConnectionState;
  const ready = { state: 'connected', revision: 2, sessionId: 'first-session' } satisfies ConnectionState;
  const reconnecting = {
    state: 'reconnecting', revision: 3, message: 'TV did not activate the remote.',
  } satisfies ConnectionState;

  it('accepts a ready snapshot when the connection event was missed', () => {
    expect(newerConnectionState(connecting, ready)).toBe(ready);
  });

  it('keeps newer failures when an older connection reply arrives later', () => {
    expect(newerConnectionState(ready, reconnecting)).toBe(reconnecting);
    expect(newerConnectionState(reconnecting, ready)).toBe(reconnecting);
    expect(newerConnectionState(ready, { ...ready })).toBe(ready);
  });

  it('requires a native session ID to accept a connected state', () => {
    expect(newerConnectionState(connecting, { ...ready, sessionId: '' })).toBe(connecting);
  });
});
