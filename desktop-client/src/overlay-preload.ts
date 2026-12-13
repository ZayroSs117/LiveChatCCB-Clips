import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('livechatOverlay', {
  setContentVisible: (visible: boolean) => {
    ipcRenderer.send('overlay:content-visible', visible === true);
  },
  reportPresence: (data: unknown) => {
    ipcRenderer.send('presence:update', data);
  },
  reportUserJoined: (data: unknown) => {
    ipcRenderer.send('presence:userJoined', data);
  },
  reportUserLeft: (data: unknown) => {
    ipcRenderer.send('presence:userLeft', data);
  },
  reportServerStatus: (data: unknown) => {
    ipcRenderer.send('server:status', data);
  },
  reportMaintenance: (data: unknown) => {
    ipcRenderer.send('server:maintenance', data);
  },
});
