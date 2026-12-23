import * as blink from '../../../src/api/blink';
import type { Camera, Session } from '../../../src/api/blink';
import type { CameraInfo, ClipInfo } from '../ipc';
import { demoCameras, demoClips, demoPhoto, resetDemo, setDemoMotion, takeDemoPhoto } from './demo';
import { clearCookies } from './http';

/**
 * The signed-in account. Tokens stay in this process; the window only ever
 * sees camera names, states and pictures.
 */
let session: Session | null = null;
let cameras: Camera[] = [];
let demo = false;

export const inDemo = () => demo;

/** Made-up cameras until sign-out or a restart; nothing is saved or sent. */
export async function startDemo(): Promise<void> {
  resetDemo();
  demo = true;
}

function current(): Session {
  if (!session) throw new blink.BlinkError('Please sign in again.');
  return session;
}

/**
 * Every Blink call returns the session, refreshed or not. Calls overlap, so a
 * slow one can hand back older tokens than we have: keep the newest.
 */
function keep(next: Session) {
  if (session && next.expiresAt >= session.expiresAt) session = next;
}

export async function restore(): Promise<{ email: string } | null> {
  demo = false;
  session = await blink.loadSession();
  return session && { email: session.email };
}

export async function login(email: string, password: string): Promise<'ok' | '2fa'> {
  clearCookies();
  const result = await blink.login(email, password);
  if (result === 'ok') await restore();
  return result;
}

export async function verify(code: string): Promise<void> {
  await blink.verifyTwoFactor(code);
  await restore();
}

export async function signOut(): Promise<void> {
  demo = false;
  session = null;
  cameras = [];
  clearCookies();
  await blink.clearSession();
}

export async function listCameras(): Promise<CameraInfo[]> {
  if (demo) return demoCameras();
  const result = await blink.fetchCameras(current());
  keep(result.session);
  cameras = result.cameras;
  return cameras.map(({ id, name, online, motionEnabled, thumbnailAt }) => ({
    id,
    name,
    online,
    motionEnabled,
    thumbnailAt,
  }));
}

export async function photo(cameraId: number): Promise<string | null> {
  if (demo) return demoPhoto(cameraId);
  const url = cameras.find((c) => c.id === cameraId)?.thumbnailUrl;
  return url ? blink.fetchImageDataUri(current(), url) : null;
}

function cameraById(cameraId: number): Camera {
  const camera = cameras.find((c) => c.id === cameraId);
  if (!camera) throw new blink.BlinkError('That camera is no longer in the list.');
  return camera;
}

export async function takePhoto(cameraId: number): Promise<void> {
  if (demo) return takeDemoPhoto(cameraId);
  keep(await blink.requestSnapshot(current(), cameraById(cameraId)));
}

export async function setMotion(cameraId: number, enabled: boolean): Promise<void> {
  if (demo) return setDemoMotion(cameraId, enabled);
  keep(await blink.setMotionEnabled(current(), cameraById(cameraId), enabled));
}

export async function listClips(): Promise<ClipInfo[]> {
  if (demo) return demoClips();
  const result = await blink.fetchClips(current());
  keep(result.session);
  return result.clips
    .map(({ id, cameraName, createdAt }) => ({ id, cameraName, createdAt }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function openLive(cameraId: number) {
  const camera = cameraById(cameraId);
  const result = await blink.startLiveview(current(), camera);
  keep(result.session);
  return { live: result.live, serial: camera.serial };
}

export async function closeLive(live: blink.LiveviewSession): Promise<void> {
  if (session) await blink.endLiveview(session, live);
}
