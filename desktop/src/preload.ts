import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { METHODS, type Bridge, type LiveEnded } from './ipc';

const bridge: Bridge = {
  call: (method, ...args) =>
    METHODS.includes(method)
      ? ipcRenderer.invoke(method, ...args)
      : Promise.resolve({ ok: false, message: 'Unknown request.' }),
  onLiveEnded: (listener) => {
    const handler = (_: IpcRendererEvent, event: LiveEnded) => listener(event);
    ipcRenderer.on('liveEnded', handler);
    return () => ipcRenderer.off('liveEnded', handler);
  },
};

contextBridge.exposeInMainWorld('blink', bridge);
