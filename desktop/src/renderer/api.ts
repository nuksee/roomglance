import type { Api, Bridge, Method } from '../ipc';

declare global {
  interface Window {
    blink: Bridge;
  }
  // Filled in by build.mjs.
  const __APP_NAME__: string;
  const __APP_VERSION__: string;
  const __LICENSES__: string;
}

async function call<M extends Method>(method: M, ...args: Parameters<Api[M]>): Promise<Awaited<ReturnType<Api[M]>>> {
  const reply = await window.blink.call(method, ...args);
  if (!reply.ok) throw new Error(reply.message);
  return reply.value as Awaited<ReturnType<Api[M]>>;
}

export const api: Api = {
  restore: () => call('restore'),
  login: (email, password) => call('login', email, password),
  verify: (code) => call('verify', code),
  startDemo: () => call('startDemo'),
  signOut: () => call('signOut'),
  cameras: () => call('cameras'),
  photo: (id) => call('photo', id),
  takePhoto: (id) => call('takePhoto', id),
  setMotion: (id, enabled) => call('setMotion', id, enabled),
  clips: () => call('clips'),
  startLive: (streamId, cameraId) => call('startLive', streamId, cameraId),
  stopLive: (streamId) => call('stopLive', streamId),
  startTalk: (streamId) => call('startTalk', streamId),
  talkAudio: (streamId, samples) => call('talkAudio', streamId, samples),
  stopTalk: (streamId) => call('stopTalk', streamId),
};

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');
