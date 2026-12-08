import { contextBridge, ipcRenderer } from 'electron';
import type { Bridge } from '@shared/ipc';

const bridge: Bridge = {
  async invoke(channel, ...args) {
    const r = await ipcRenderer.invoke(channel, ...args);
    if (!r.ok) throw new Error(r.error);
    return r.value;
  },
  on(event, listener) {
    const f = (_: unknown, payload: any) => listener(payload);
    ipcRenderer.on(event, f);
    return () => ipcRenderer.off(event, f);
  },
};

contextBridge.exposeInMainWorld('wincode', bridge);
