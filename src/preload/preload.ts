import { contextBridge, ipcRenderer } from 'electron';
import type { WhiteboardApi } from '../shared/types';

const call = (ch: string) => (...a: unknown[]) => ipcRenderer.invoke(ch, ...a) as Promise<any>;

const api: WhiteboardApi = {
  startup: call('startup'),
  settings: { set: call('settings:set') },
  boards: {
    list: call('boards:list'),
    create: call('boards:create'),
    load: call('boards:load'),
    save: call('boards:save'),
    saveThumb: call('boards:saveThumb'),
    thumb: call('boards:thumb'),
    rename: call('boards:rename'),
    duplicate: call('boards:duplicate'),
    trash: call('boards:trash'),
    restore: call('boards:restore'),
    deleteForever: call('boards:deleteForever'),
    backups: call('boards:backups'),
    restoreBackup: call('boards:restoreBackup'),
    importPortable: call('boards:import'),
  },
  assets: { put: call('assets:put'), get: call('assets:get') },
  files: {
    save: call('files:save'),
    savePdf: call('files:savePdf'),
    pickImages: call('files:pickImages'),
    pickBoard: call('files:pickBoard'),
    readBoard: call('files:readBoard'),
    reveal: call('files:reveal'),
  },
  clipboard: { exec: call('clipboard:exec') },
  setChrome: call('chrome'),
  onFlush: (cb) => {
    ipcRenderer.on('flush', () => {
      void cb()
        .catch((e) => String(e))
        .then((error) => ipcRenderer.send('flushed', error));
    });
  },
  onOpenFile: (cb) => {
    ipcRenderer.on('open-file', (_e, p: string) => cb(p));
  },
};

contextBridge.exposeInMainWorld('api', api);
