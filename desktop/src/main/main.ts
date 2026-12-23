import { app, BrowserWindow, ipcMain, Menu, protocol, session } from 'electron';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { color } from '../../../src/ui/theme';
import type { Api, LiveEnded, Method, Reply } from '../ipc';
import * as account from './account';
import { blinkFetch } from './http';
import { startLive, startTalk, stopAllLive, stopLive, stopTalk, takeBody, talkAudio } from './live';

// src/api/blink.ts calls the global fetch.
globalThis.fetch = blinkFetch as typeof fetch;

const ORIGIN = 'blink://app';
const FILES: Record<string, string> = {
  '/index.html': 'text/html; charset=utf-8',
  '/app.js': 'text/javascript; charset=utf-8',
  '/mic-worklet.js': 'text/javascript; charset=utf-8',
  '/style.css': 'text/css; charset=utf-8',
};
const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:; media-src blob:; " +
  "connect-src 'self'; base-uri 'none'; form-action 'none'";

let window: BrowserWindow | null = null;

protocol.registerSchemesAsPrivileged([
  { scheme: 'blink', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

async function serve(request: Request): Promise<Response> {
  const { host, pathname } = new URL(request.url);
  if (host === 'app') {
    const live = /^\/live\/([\w-]+)$/.exec(pathname);
    const body = live && takeBody(live[1]);
    if (body) return new Response(body, { headers: { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' } });
    const type = FILES[pathname];
    if (type) {
      const file = await readFile(join(__dirname, 'ui', pathname));
      return new Response(new Uint8Array(file), {
        headers: { 'Content-Type': type, 'Content-Security-Policy': CSP },
      });
    }
  }
  return new Response('Not found', { status: 404 });
}

const api: Api = {
  restore: account.restore,
  login: account.login,
  verify: account.verify,
  startDemo: account.startDemo,
  signOut: async () => {
    await stopAllLive();
    await account.signOut();
  },
  cameras: account.listCameras,
  photo: account.photo,
  takePhoto: account.takePhoto,
  setMotion: account.setMotion,
  clips: account.listClips,
  startLive: (streamId, cameraId) =>
    startLive(streamId, cameraId, (error) => {
      const event: LiveEnded = { streamId, error };
      if (window && !window.isDestroyed()) window.webContents.send('liveEnded', event);
    }),
  stopLive,
  startTalk,
  talkAudio,
  stopTalk,
};

function registerApi() {
  for (const method of Object.keys(api) as Method[]) {
    ipcMain.handle(method, async (event, ...args: unknown[]): Promise<Reply> => {
      if (!event.senderFrame?.url.startsWith(`${ORIGIN}/`)) return { ok: false, message: 'Not allowed.' };
      try {
        const value = await (api[method] as (...a: unknown[]) => Promise<unknown>)(...args);
        return { ok: true, value };
      } catch (e) {
        return { ok: false, message: e instanceof Error ? e.message : 'Something went wrong.' };
      }
    });
  }
}

function createWindow() {
  window = new BrowserWindow({
    width: 1200,
    height: 760,
    minWidth: 760,
    minHeight: 480,
    backgroundColor: color.bg,
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  window.once('ready-to-show', () => window?.show());
  window.on('closed', () => (window = null));
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (e) => e.preventDefault());
  // A reload or crash forgets its streams; don't leave cameras running.
  window.webContents.on('did-start-navigation', (e) => {
    if (e.isMainFrame && !e.isSameDocument) void stopAllLive();
  });
  window.webContents.on('render-process-gone', () => void stopAllLive());
  void window.loadURL(`${ORIGIN}/index.html`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });

  // Tell Blink the live sessions are over before quitting, but don't hang.
  let stopped = false;
  app.on('before-quit', (e) => {
    if (stopped) return;
    e.preventDefault();
    stopped = true;
    const timeout = new Promise((r) => setTimeout(r, 2000));
    void Promise.race([stopAllLive().catch(() => undefined), timeout]).then(() => app.quit());
  });
  app.on('window-all-closed', () => app.quit());

  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    // Or Chromium downloads a dictionary from Google; the window's own
    // `spellcheck: false` doesn't stop that.
    session.defaultSession.setSpellCheckerLanguages([]);
    session.defaultSession.setPermissionRequestHandler((_wc, permission, allow, details) => {
      // The microphone, for push to talk. Never the webcam.
      const micOnly = 'mediaTypes' in details && details.mediaTypes?.join() === 'audio';
      allow(permission === 'fullscreen' || (permission === 'media' && micOnly));
    });
    protocol.handle('blink', serve);
    registerApi();
    createWindow();
  });
}
