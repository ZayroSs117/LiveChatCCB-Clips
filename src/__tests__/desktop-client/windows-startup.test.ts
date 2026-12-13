import { describe, expect, it, vi } from 'vitest';
import { windowsStartup } from '../../../desktop-client/src/windows-startup';

const exe = 'C:\\Mes applis\\livechat-ccb-clips\\LiveChatCCB Clips.exe';
const name = 'LiveChatCCB Clips';
const entry = { name, scope: 'user', enabled: true };

function fakeApp() {
  const entries = [{ ...entry, name: 'LiveChatCCB Desktop' }, { ...entry, scope: 'machine' }];
  const getLoginItemSettings = vi.fn(() => ({ launchItems: entries }));
  const setLoginItemSettings = vi.fn((options: { openAtLogin: boolean }) => {
    if (options.openAtLogin) entries.push({ ...entry });
    else entries.splice(2);
  });
  return { entries, getLoginItemSettings, setLoginItemSettings, isPackaged: true };
}

describe('Windows startup for the installed client', () => {
  it('registers the quoted installed executable only for the current user', () => {
    const app = fakeApp();
    const startup = windowsStartup(app as never, 'win32', exe)!;
    expect(startup.read()).toBe(false);
    expect(startup.update(false, true)).toBe(true);
    expect(app.setLoginItemSettings).toHaveBeenCalledWith({
      name, path: '"' + exe + '"', enabled: true, openAtLogin: true,
    });
    expect(app.getLoginItemSettings).toHaveBeenCalledWith({ path: '"' + exe + '"' });
    expect(windowsStartup(app as never, 'win32', exe)!.read()).toBe(true);
    expect(startup.update(true, false)).toBe(false);
    expect(app.entries).toHaveLength(2);
  });

  it('does not re-enable a disabled login item when saving other settings', () => {
    const app = fakeApp();
    app.entries.push({ ...entry, enabled: false });
    const startup = windowsStartup(app as never, 'win32', exe)!;
    expect(startup.read()).toBe(false);
    expect(startup.update(true, true)).toBe(false);
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
  });

  it('reports a write that Windows did not apply', () => {
    const app = fakeApp();
    app.setLoginItemSettings.mockImplementation(() => {});
    expect(() => windowsStartup(app as never, 'win32', exe)!.update(false, true)).toThrow('Windows');
  });

  it('never registers development builds, other platforms or missing or malformed launcher paths', () => {
    const app = fakeApp();
    for (const path of [undefined, '', 'relative.exe', 'C:\\bad.txt', 'C:\\bad".exe']) {
      expect(windowsStartup(app as never, 'win32', path)).toBeNull();
    }
    expect(windowsStartup(app as never, 'darwin', exe)).toBeNull();
    app.isPackaged = false;
    expect(windowsStartup(app as never, 'win32', exe)).toBeNull();
    expect(app.setLoginItemSettings).not.toHaveBeenCalled();
  });
});
