import { win32 } from 'node:path';
import type { App } from 'electron';

// Keep the original LiveChatCCB Desktop login item independent of Clips.
const name = 'LiveChatCCB Clips';
type LoginApi = Pick<App, 'isPackaged' | 'getLoginItemSettings' | 'setLoginItemSettings'>;

export function windowsStartup(app: LoginApi, platform: string, executable: string | undefined) {
  if (platform !== 'win32' || !app.isPackaged || !executable ||
      !win32.isAbsolute(executable) || !/\.exe$/i.test(executable) || /["\r\n]/.test(executable)) {
    return null;
  }
  // Electron 33 writes an explicit path verbatim. Quote paths containing spaces on both calls.
  const path = '"' + executable + '"';
  const read = () => app.getLoginItemSettings({ path }).launchItems.some(
    item => item.scope === 'user' && item.name === name && item.enabled,
  );
  return {
    read,
    update(previous: boolean, requested: boolean) {
      // Saving volume or layout must not undo changes made in Windows Task Manager.
      if (previous === requested) return read();
      app.setLoginItemSettings({ name, path, openAtLogin: requested, enabled: requested });
      if (read() !== requested) throw new Error('Windows a refusé la modification du démarrage de Clips.');
      return requested;
    },
  };
}
