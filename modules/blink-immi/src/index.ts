import { requireNativeModule, type EventSubscription } from 'expo-modules-core';

export type ImmiStartOptions = {
  /** Relay host from Blink's liveview `server` URL (IP literal or domain). */
  host: string;
  port: number;
  /** Camera serial as Blink returns it (sent as-is, like blinkpy; max 16 bytes). */
  serial: string;
  /** `client_id` query param from the server URL (0 if absent, e.g. rms relays). */
  clientId: number;
  /** `liveview_token` from the liveview response. Never log this. */
  liveviewToken: string;
  /** Connection id: URL path tail before "__" (e.g. before __IMDS_). */
  connId: string;
  /**
   * Also accept the self-signed certificate of Blink's classic (IP /
   * immedia-semi) relays, recognised by its key. False for
   * rms.blink.amazon.dev relays, which have ordinary certificates.
   */
  blinkCert: boolean;
};

/** Every event carries the stream id passed to `startImmi`. */
export type ImmiEvent = { id: string } & (
  | { type: 'connected'; localUrl: string }
  | { type: 'firstVideo' }
  | { type: 'error'; message: string }
  | { type: 'closed'; reason: string }
  | { type: 'talkStarted' }
  | { type: 'talkStopped'; frames?: number; micPeak?: number; micSilenced?: boolean; videoKb?: number }
  | { type: 'talkError'; message: string }
);

type NativeModule = {
  start(id: string, options: ImmiStartOptions): Promise<{ localUrl: string }>;
  stop(id: string): Promise<void>;
  stopAll(): Promise<void>;
  requestMicPermission(): Promise<{ granted: boolean; canAskAgain?: boolean }>;
  startTalk(id: string): Promise<void>;
  stopTalk(id: string): Promise<void>;
  // SDK 52: native modules are event emitters themselves. `new EventEmitter(native)`
  // would create a detached JS emitter that never receives native events.
  addListener(event: 'onImmiEvent', listener: (e: ImmiEvent) => void): EventSubscription;
};

const native = requireNativeModule<NativeModule>('BlinkImmi');

/**
 * Start (or restart) the stream `id`. Several ids can run at once, one per
 * camera; starting an id that is already running replaces it.
 */
export function startImmi(id: string, options: ImmiStartOptions) {
  return native.start(id, options);
}

export function stopImmi(id: string) {
  return native.stop(id);
}

export function stopAllImmi() {
  return native.stopAll();
}

export function requestMicPermission() {
  return native.requestMicPermission();
}

/**
 * Push to talk on stream `id`: resolves once the camera accepted (speaker on)
 * and the phone mic is streaming to it; rejects if it refused or timed out.
 */
export function startTalk(id: string) {
  return native.startTalk(id);
}

export function stopTalk(id: string) {
  return native.stopTalk(id);
}

/** Listen to events of one stream. */
export function addImmiListener(id: string, listener: (event: ImmiEvent) => void) {
  return native.addListener('onImmiEvent', (event) => {
    if (event.id === id) listener(event);
  });
}
