import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  nativeImage,
  powerMonitor,
  safeStorage,
  screen,
  shell,
  Tray,
} from 'electron';
import { openClipEditor } from './clip-editor';
import { overlayBounds } from './overlay-bounds';
import { windowsStartup } from './windows-startup';
import { checkForUpdate } from './github-updates';
import { createUpdateManager } from './update-manager';
import { prepareUpdate } from './installed-update';
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import fs from 'fs/promises';
import os from 'os';
import path from 'path';
import { initLogger, log } from './logger';
import {
  assertHttpUrl,
  clampOverlaySize,
  clampVolume,
  errMessage,
  isPresenceArray,
  isPresenceEntry,
  normalizeSettings,
  overlayRetryDelayMs,
  DEFAULT_BACKEND_URL,
  DEFAULT_SETTINGS,
  type AppSettings,
  type PresenceEntry,
} from './utils';
import { startLocalServer, stopLocalServer, getLocalObsUrl, getLocalServerOrigin, setLocalServerVolume, type RemoteStatusEvent } from './local-server';

type OverlayStatusType = 'idle' | 'loading' | 'connected' | 'error';

type DisplayInfo = {
  id: number;
  label: string;
  primary: boolean;
  bounds: Electron.Rectangle;
  workArea: Electron.Rectangle;
};

const FORMAT_ALLOWLIST: readonly string[] = ['landscape', 'square', 'portrait', 'stop'];

let controlWindow: BrowserWindow | null = null;
let overlayWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let isQuitting = false;
let statusType: OverlayStatusType = 'idle';
let statusMessage = 'Prêt';
let settings = { ...DEFAULT_SETTINGS };
if (process.platform === 'win32') app.setAppUserModelId('fr.livechat.ccb.clips');
const startup = windowsStartup(app, process.platform, process.execPath);
const controlFile = path.join(__dirname, 'renderer', 'index.html');
const updates = createUpdateManager(Boolean(startup), {
  check: () => checkForUpdate(app.getVersion()),
  prepare: release => prepareUpdate(release, app.getPath('userData')),
  notify: state => {
    if (controlWindow && !controlWindow.isDestroyed()) controlWindow.webContents.send('update:state', state);
  },
  quit: () => setImmediate(() => app.quit()),
});
let isLocalServerRunning = false;
// HTTP status of the last overlay page load: did-finish-load also fires on 429/502 error pages.
let overlayHttpStatus = 0;
let overlayRetryAttempt = 0;
let overlayRetryTimer: ReturnType<typeof setTimeout> | null = null;
// Set by auth:error; did-finish-load must not turn the status back to "connected" until the token changes.
let tokenRejected = false;
// Last server:status relayed by the overlay page, replayed to the control window when it loads late.
let lastServerStatus: { botOnline: boolean; maintenance: boolean } | null = null;

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'settings-clips.json');
}

// Electron requires this decision before app.ready. Leave token decryption
// and all other settings to the asynchronous load after ready.
function useSoftwareRendering(): boolean {
  try {
    return JSON.parse(readFileSync(getSettingsPath(), 'utf8'))?.softwareRendering === true;
  } catch {
    return false;
  }
}

// On Windows, GPU composition can leave opaque borders around the transparent
// overlay. Keep video decoding available unless the user chose full software rendering.
const compositingSwitch = 'disable-gpu-compositing';
if (process.platform === 'win32' && !app.commandLine.hasSwitch(compositingSwitch)) {
  app.commandLine.appendSwitch(compositingSwitch);
}
const softwareRendering = useSoftwareRendering();
if (softwareRendering) app.disableHardwareAcceleration();

const ENCRYPTED_PREFIX = 'enc1:';

function encryptToken(plainText: string): string {
  if (!plainText) return '';
  if (!safeStorage.isEncryptionAvailable()) return plainText;
  try {
    return ENCRYPTED_PREFIX + safeStorage.encryptString(plainText).toString('base64');
  } catch {
    return plainText;
  }
}

function decryptToken(stored: string): string {
  if (!stored) return '';
  if (!stored.startsWith(ENCRYPTED_PREFIX)) return stored;
  if (!safeStorage.isEncryptionAvailable()) return '';
  try {
    const buf = Buffer.from(stored.slice(ENCRYPTED_PREFIX.length), 'base64');
    return safeStorage.decryptString(buf);
  } catch {
    return '';
  }
}

function getDisplayList(): DisplayInfo[] {
  return screen.getAllDisplays().map((display) => ({
    id: display.id,
    label: display.label || `Écran ${display.id}`,
    primary: display.id === screen.getPrimaryDisplay().id,
    bounds: display.bounds,
    workArea: display.workArea,
  }));
}

function getSelectedDisplay() {
  const displays = screen.getAllDisplays();
  const selectedDisplay = displays.find((display) => display.id === settings.screenId);

  if (selectedDisplay) {
    return selectedDisplay;
  }

  return screen.getPrimaryDisplay();
}

// The overlay goes through the local server, whose Node socket holds the only backend connection:
// some networks let Node reach the backend but not the overlay page's own WebSocket.
function getOverlayUrl() {
  const guildId = encodeURIComponent(settings.guildId);
  const size = settings.overlaySize;
  const position = encodeURIComponent(settings.overlayPosition);
  // volume avoids a first media at full volume before __setVolume runs.
  return `${getLocalServerOrigin()}/client?guildId=${guildId}&client=desktop&size=${size}&position=${position}&volume=${settings.volume}`;
}

function handleRemoteStatus(event: RemoteStatusEvent) {
  controlWindow?.webContents.send('local-server:remote-status', event);
  // A rejected token never fixes itself: keep the status red until the user pastes a new one.
  if (event.type === 'auth_error' && event.tokenRejected) {
    tokenRejected = true;
    overlayWindow?.hide();
    updateStatus('error', 'Token invalide — refais /client sur Discord et colle le nouveau token');
  }
}

function updateStatus(type: OverlayStatusType, message: string) {
  if (type !== statusType || message !== statusMessage) {
    const line = `overlay ${type}: ${message}`;
    if (type === 'error') log.warn(line);
    else log.info(line);
  }
  statusType = type;
  statusMessage = message;
  controlWindow?.webContents.send('overlay:status', { type, message });
}

async function loadSettingsFromDisk() {
  try {
    let content: string;
    let firstRun = false;
    try {
      content = await fs.readFile(getSettingsPath(), 'utf-8');
    } catch (error) {
      // Reuse the installed client's profile for Windows safeStorage. Never overwrite its settings.
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      content = await fs.readFile(path.join(app.getPath('userData'), 'settings.json'), 'utf-8');
      firstRun = true;
    }
    const parsed = JSON.parse(content) as Partial<AppSettings>;
    if (parsed.clientToken) {
      parsed.clientToken = decryptToken(parsed.clientToken);
    }
    settings = normalizeSettings({ ...parsed, startMinimized: !firstRun && parsed.startMinimized });
  } catch {
    settings = { ...DEFAULT_SETTINGS };
  }
  // The Windows setting takes precedence over any imported or old client preference.
  settings.launchAtStartup = startup?.read() ?? false;
}

async function saveSettingsToDisk() {
  await fs.mkdir(path.dirname(getSettingsPath()), { recursive: true });
  const toWrite = { ...settings, clientToken: encryptToken(settings.clientToken) };
  await fs.writeFile(getSettingsPath(), `${JSON.stringify(toWrite, null, 2)}\n`, 'utf-8');
}

function getOverlayBounds() {
  return overlayBounds(getSelectedDisplay().bounds, settings.overlaySize, settings.overlayPosition);
}

function applyOverlayPlacement() {
  if (!overlayWindow) return;
  overlayWindow.setBounds(getOverlayBounds(), false);
}

async function applyMediaVolume() {
  if (!overlayWindow) {
    return;
  }

  const vol = settings.volume / 100;
  const script = `
    if (typeof window.__setVolume === 'function') {
      window.__setVolume(${vol});
    } else {
      document.querySelectorAll('audio,video').forEach(el => {
        el.volume = ${vol};
        el.muted = ${vol === 0};
      });
    }
  `;

  await overlayWindow.webContents.executeJavaScript(script, true).catch(() => undefined);
}

function getTrayIconPath(): string {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(__dirname, '..', 'build', 'icon.ico');
}

function showControlWindow() {
  if (!controlWindow) return;
  if (controlWindow.isMinimized()) controlWindow.restore();
  controlWindow.show();
  controlWindow.focus();
}

function createTray() {
  let icon: Electron.NativeImage;
  try {
    icon = nativeImage.createFromPath(getTrayIconPath());
    tray = new Tray(icon);
  } catch (err) {
    log.error(`tray icon failed: ${errMessage(err)}`);
    controlWindow?.show();
    return;
  }
  // tray is guaranteed non-null here: catch block returns early on failure
  tray!.setToolTip('LiveChatCCB Clips');

  tray!.on('click', () => {
    if (!controlWindow) return;
    if (controlWindow.isVisible()) {
      controlWindow.hide();
    } else {
      showControlWindow();
    }
  });

  const contextMenu = Menu.buildFromTemplate([
    { label: 'Ouvrir', click: () => showControlWindow() },
    { label: 'Créer un extrait YouTube', click: () => void openClipEditor() },
    { type: 'separator' },
    {
      label: 'Quitter',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray!.setContextMenu(contextMenu);
}

function createControlWindow() {
  controlWindow = new BrowserWindow({
    width: 480,
    height: 720,
    minWidth: 460,
    minHeight: 660,
    title: 'LiveChatCCB Clips',
    backgroundColor: '#141414',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  controlWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  controlWindow.webContents.on('will-navigate', event => event.preventDefault());
  controlWindow.webContents.once('did-finish-load', () => {
    log.info('control window ready');
  });
  controlWindow.loadFile(controlFile);

  controlWindow.once('ready-to-show', () => {
    if (!settings.startMinimized) {
      controlWindow?.show();
    }
  });

  // Hide to tray on close instead of quitting
  controlWindow.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault();
      controlWindow?.hide();
    }
  });

  controlWindow.on('closed', () => {
    controlWindow = null;
    destroyOverlayWindow();
  });
}

function cancelOverlayRetry() {
  if (overlayRetryTimer) clearTimeout(overlayRetryTimer);
  overlayRetryTimer = null;
}

// Network not ready at Windows startup, a deploy, a Cloudflare error page: reload until the page answers 200.
function scheduleOverlayRetry(reason: string) {
  if (!overlayWindow || overlayRetryTimer) return;
  overlayWindow.hide();
  const delay = overlayRetryDelayMs(overlayRetryAttempt);
  overlayRetryAttempt += 1;
  updateStatus('error', `${reason} — nouvel essai dans ${Math.round(delay / 1000)} s`);
  overlayRetryTimer = setTimeout(() => {
    overlayRetryTimer = null;
    reloadOverlay();
  }, delay);
}

function reloadOverlay() {
  if (!overlayWindow) return;
  overlayWindow.hide();
  updateStatus('loading', `Connexion à ${settings.backendUrl}`);
  overlayHttpStatus = 0;
  overlayWindow.loadURL(getOverlayUrl()).catch(() => undefined);
}

function destroyOverlayWindow() {
  cancelOverlayRetry();
  overlayRetryAttempt = 0;
  if (!overlayWindow) {
    return;
  }

  overlayWindow.destroy();
  overlayWindow = null;
}

function createOverlayWindow() {
  const win = new BrowserWindow({
    ...getOverlayBounds(),
    show: false,
    frame: false,
    thickFrame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    focusable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    title: 'LiveChat overlay',
    webPreferences: {
      preload: path.join(__dirname, 'overlay-preload.js'),
      partition: 'clips-overlay',
      backgroundThrottling: false,
      nodeIntegration: false,
      contextIsolation: true,
      autoplayPolicy: 'no-user-gesture-required',
    },
  });

  overlayWindow = win;
  win.setIgnoreMouseEvents(true);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  const contents = win.webContents;
  contents.setUserAgent(
    contents.getUserAgent().replace(/ Electron\/[\d.]+/, ''),
  );

  // The socket stays connected while hidden. Never expose a loading page,
  // an error response, or an empty transparent surface above the game.
  let generation = 0;
  let ready = false;
  let hasContent = false;
  function resetPage() {
    generation++;
    ready = false;
    hasContent = false;
    win.hide();
  }
  function refreshVisibility() {
    if (win !== overlayWindow || win.isDestroyed()) return;
    if (ready && hasContent && !tokenRejected) {
      if (!win.isVisible()) win.showInactive();
    } else if (win.isVisible()) {
      win.hide();
    }
  }
  contents.ipc.on('overlay:content-visible', (event, visible: unknown) => {
    if (event.senderFrame !== contents.mainFrame) return;
    hasContent = visible === true;
    refreshVisibility();
  });
  contents.on('did-start-navigation', event => {
    if (event.isMainFrame && !event.isSameDocument) resetPage();
  });
  contents.on('render-process-gone', (_event, details) => {
    if (win !== overlayWindow || win.isDestroyed()) return;
    resetPage();
    scheduleOverlayRetry(`Lecteur interrompu (${details.reason})`);
  });

  // The overlay page's own socket is invisible otherwise: Chromium reports failed scripts and WebSockets here.
  contents.on('console-message', (_event, level, message, line) => {
    if (level >= 2) log.warn(`overlay console (line ${line}): ${message}`);
  });

  contents.on('did-navigate', (_event, _url, httpResponseCode) => {
    overlayHttpStatus = httpResponseCode;
  });

  contents.on('did-finish-load', async () => {
    const navigation = generation;
    const current = () => win === overlayWindow && !win.isDestroyed() && generation === navigation;
    if (!current()) return;
    if (overlayHttpStatus !== 200) {
      scheduleOverlayRetry(`Le serveur a répondu ${overlayHttpStatus}`);
      return;
    }
    if (!contents.getURL().startsWith(getLocalServerOrigin() + '/client?')) {
      scheduleOverlayRetry('Page de lecture inattendue');
      return;
    }
    const valid = await contents.insertCSS(`
      head, title, script, style, #disappear, #empty-state { display: none !important; }
      html, body { background: transparent !important; }
    `, { cssOrigin: 'user' }).then(() => contents.executeJavaScript(`
      document.contentType === 'text/html' &&
      document.documentElement.dataset.overlayReady === 'clips' &&
      getComputedStyle(document.head).display === 'none' &&
      getComputedStyle(document.getElementById('overlay-root')).position === 'fixed' &&
      typeof window.__updateLayoutSettings === 'function'
    `)).catch(() => false);
    if (!current()) return;
    if (valid !== true) {
      scheduleOverlayRetry('Lecteur incomplet, affichage suspendu');
      return;
    }
    cancelOverlayRetry();
    overlayRetryAttempt = 0;
    await applyMediaVolume();
    if (!current()) return;
    ready = true;
    refreshVisibility();
    if (!tokenRejected) updateStatus('connected', `Connecté à ${settings.guildId}`);
  });

  contents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    if (win !== overlayWindow || !isMainFrame) {
      return;
    }

    // -3 (ERR_ABORTED) is a load replaced by a newer one, not a failure.
    if (errorCode === -3) return;
    scheduleOverlayRetry(`Impossible de charger l'overlay (${errorCode}) ${errorDescription}`);
  });

  contents.on('will-navigate', event => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.session.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));

  win.on('closed', () => {
    if (win !== overlayWindow) return;
    overlayWindow = null;
    lastServerStatus = null;
  });
}

async function connectOverlay() {
  if (!settings.guildId) {
    updateStatus('error', "Renseigne l'ID du serveur Discord pour connecter la salle.");
    return;
  }

  if (statusType === 'loading' || statusType === 'connected') {
    return;
  }

  if (!overlayWindow) {
    createOverlayWindow();
  }

  if (!overlayWindow) {
    updateStatus('error', 'Impossible de créer la fenêtre overlay.');
    return;
  }

  applyOverlayPlacement();
  updateStatus('loading', `Connexion à ${settings.backendUrl}`);
  overlayWindow.hide();

  if (!isLocalServerRunning) {
    try {
      await startLocalServer(settings, handleRemoteStatus);
      isLocalServerRunning = true;
      controlWindow?.webContents.send('local-server:url-changed', getLocalObsUrl());
    } catch (err: unknown) {
      log.error(`local server failed to start: ${errMessage(err)}`);
      updateStatus('error', `Serveur local impossible à démarrer: ${errMessage(err)}`);
      return;
    }
  }

  cancelOverlayRetry();
  overlayRetryAttempt = 0;
  overlayHttpStatus = 0;
  try {
    await overlayWindow.loadURL(getOverlayUrl());
  } catch (err: unknown) {
    // Only report error if we didn't transition to connected/idle in the meantime
    // ERR_ABORTED: the load was replaced by a newer one (retry, resume), not a failure.
    if ((statusType as string) === 'loading' && !errMessage(err).includes('ERR_ABORTED')) {
      updateStatus('error', `Erreur de chargement: ${errMessage(err)}`);
    }
  }
}

function registerIpc() {
  const checkCaller = (event: Electron.IpcMainInvokeEvent) => {
    if (!controlWindow || event.sender !== controlWindow.webContents ||
        event.senderFrame !== controlWindow.webContents.mainFrame ||
        event.senderFrame.url !== pathToFileURL(controlFile).href) {
      throw new Error('Fenêtre de contrôle requise.');
    }
  };
  ipcMain.handle('update:state', event => {
    checkCaller(event);
    return updates.get();
  });
  ipcMain.handle('update:check', event => {
    checkCaller(event);
    return updates.check();
  });
  ipcMain.handle('update:install', (event, version: unknown) => {
    checkCaller(event);
    if (!controlWindow?.isVisible() || controlWindow.isMinimized()) return updates.get();
    return updates.confirm(version);
  });
  ipcMain.handle('app:get-settings', async () => ({ ...settings, startupAvailable: Boolean(startup) }));

  ipcMain.handle('app:get-version', () => app.getVersion());

  // Events sent before the control window finished loading are lost, so it pulls the current state once ready.
  ipcMain.handle('app:get-state', () => ({
    status: { type: statusType, message: statusMessage },
    server: lastServerStatus,
  }));

  ipcMain.handle('app:open-clip-editor', () => openClipEditor());
  ipcMain.handle('app:get-displays', async () => getDisplayList());

  ipcMain.handle('app:save-settings', async (_event, nextSettings: Partial<AppSettings>) => {
    const prev = settings;
    const next = normalizeSettings(nextSettings);
    next.launchAtStartup = startup?.update(prev.launchAtStartup, nextSettings.launchAtStartup ?? prev.launchAtStartup) ?? false;
    settings = next;
    if (settings.clientToken !== prev.clientToken) tokenRejected = false;
    await saveSettingsToDisk();
    applyOverlayPlacement();
    if (overlayWindow) {
      if (settings.volume >= 0) {
        await applyMediaVolume();
        if (isLocalServerRunning) {
          setLocalServerVolume(settings.volume);
          controlWindow?.webContents.send('local-server:url-changed', getLocalObsUrl());
        }
      }
      const js = `if (typeof window.__updateLayoutSettings === 'function') { window.__updateLayoutSettings(${settings.overlaySize}, '${settings.overlayPosition}'); }`;
      overlayWindow.webContents.executeJavaScript(js).catch(() => undefined);
    }
    if (
      isLocalServerRunning &&
      (settings.backendUrl !== prev.backendUrl ||
        settings.guildId !== prev.guildId ||
        settings.clientToken !== prev.clientToken ||
        settings.localServerPort !== prev.localServerPort)
    ) {
      startLocalServer(settings, handleRemoteStatus)
        .then(() => {
          controlWindow?.webContents.send('local-server:url-changed', getLocalObsUrl());
          // The port or the room may have changed under the overlay page.
          reloadOverlay();
        })
        .catch((err: unknown) => {
          log.error(`OBS server failed to restart: ${errMessage(err)}`);
        });
    }
    controlWindow?.webContents.send('overlay:settings-changed', settings);
    return settings;
  });

  ipcMain.handle('app:test-connection', async (_event, { backendUrl, guildId }) => {
    let validatedBase: string;
    try {
      validatedBase = assertHttpUrl(backendUrl as string).href.replace(/\/$/, '');
    } catch {
      return false;
    }
    try {
      const url = `${validatedBase}/client?guildId=${encodeURIComponent(guildId as string)}`;
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 4000);
      const response = await fetch(url, { signal: controller.signal });
      clearTimeout(id);
      return response.ok;
    } catch {
      return false;
    }
  });

  ipcMain.handle('overlay:trigger-test-format', async (_event, format: string) => {
    if (overlayWindow) {
      const safeFormat = FORMAT_ALLOWLIST.includes(format) ? format : 'stop';
      const js = `if (typeof window.__triggerTestFormat === 'function') { window.__triggerTestFormat('${safeFormat}'); }`;
      await overlayWindow.webContents.executeJavaScript(js).catch(() => undefined);
      return true;
    }
    return false;
  });

  ipcMain.handle('overlay:connect', async () => {
    await connectOverlay();
    return { type: statusType, message: statusMessage };
  });

  ipcMain.handle('overlay:disconnect', async () => {
    destroyOverlayWindow();
    if (isLocalServerRunning) {
      isLocalServerRunning = false;
      await stopLocalServer();
      controlWindow?.webContents.send('local-server:url-changed', '');
    }
    updateStatus('idle', 'Fenêtre overlay fermée');
    return { type: statusType, message: statusMessage };
  });

  ipcMain.handle('local-server:get-url', () => getLocalObsUrl());

  ipcMain.handle('overlay:set-volume', async (_event, nextVolume: number) => {
    settings.volume = clampVolume(nextVolume);
    await saveSettingsToDisk();
    await applyMediaVolume();
    if (isLocalServerRunning) {
      setLocalServerVolume(settings.volume);
      controlWindow?.webContents.send('local-server:url-changed', getLocalObsUrl());
    }
    controlWindow?.webContents.send('overlay:settings-changed', settings);
    return settings.volume;
  });

  ipcMain.handle('overlay:set-size', async (_event, nextSize: number) => {
    if (!Number.isFinite(nextSize)) return settings.overlaySize;
    settings.overlaySize = clampOverlaySize(nextSize);
    applyOverlayPlacement();
    await saveSettingsToDisk();
    if (overlayWindow) {
      const js = `if (typeof window.__updateLayoutSettings === 'function') { window.__updateLayoutSettings(${settings.overlaySize}, '${settings.overlayPosition}'); }`;
      await overlayWindow.webContents.executeJavaScript(js).catch(() => undefined);
    }
    controlWindow?.webContents.send('overlay:settings-changed', settings);
    return settings.overlaySize;
  });

  ipcMain.handle('overlay:preview-size', (_event, nextSize: number) => {
    if (!Number.isFinite(nextSize)) return settings.overlaySize;
    settings.overlaySize = clampOverlaySize(nextSize);
    applyOverlayPlacement();
    if (overlayWindow) {
      const js = `if (typeof window.__updateLayoutSettings === 'function') { window.__updateLayoutSettings(${settings.overlaySize}, '${settings.overlayPosition}'); }`;
      overlayWindow.webContents.executeJavaScript(js).catch(() => undefined);
    }
    return settings.overlaySize;
  });

  ipcMain.handle('overlay:refresh-placement', async () => {
    applyOverlayPlacement();
    return true;
  });

  ipcMain.handle('app:get-presence', async (): Promise<PresenceEntry[]> => {
    if (!settings.clientToken || !settings.guildId) return [];
    try {
      const base = assertHttpUrl(settings.backendUrl).href.replace(/\/$/, '');
      const url = `${base}/api/presence/${encodeURIComponent(settings.guildId)}?token=${encodeURIComponent(settings.clientToken)}`;
      const controller = new AbortController();
      const id = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(id);
      if (!res.ok) return [];
      const data: unknown = await res.json();
      if (!isPresenceArray(data)) return [];
      return data;
    } catch {
      return [];
    }
  });

  // Forward real-time presence events from the overlay window to the control window
  ipcMain.on('presence:update', (_event, data: unknown) => {
    if (!isPresenceArray(data)) return;
    controlWindow?.webContents.send('presence:update', data);
  });

  ipcMain.on('presence:userJoined', (_event, data: unknown) => {
    if (!isPresenceEntry(data)) return;
    controlWindow?.webContents.send('presence:userJoined', data);
  });

  ipcMain.on('presence:userLeft', (_event, data: unknown) => {
    const obj = data as Record<string, unknown>;
    if (typeof obj?.id !== 'string') return;
    controlWindow?.webContents.send('presence:userLeft', data);
  });

  ipcMain.on('server:status', (_event, data: unknown) => {
    const obj = data as Record<string, unknown>;
    if (typeof obj?.botOnline !== 'boolean' || typeof obj?.maintenance !== 'boolean') return;
    if (lastServerStatus?.botOnline !== obj.botOnline || lastServerStatus?.maintenance !== obj.maintenance) {
      log.info(`overlay server:status botOnline=${String(obj.botOnline)} maintenance=${String(obj.maintenance)}`);
    }
    lastServerStatus = { botOnline: obj.botOnline, maintenance: obj.maintenance };
    controlWindow?.webContents.send('server:status', data);
  });

  ipcMain.on('server:maintenance', (_event, data: unknown) => {
    const obj = data as Record<string, unknown>;
    if (typeof obj?.maintenance !== 'boolean') return;
    if (lastServerStatus) lastServerStatus = { ...lastServerStatus, maintenance: obj.maintenance };
    controlWindow?.webContents.send('server:maintenance', data);
  });

  ipcMain.handle('app:open-logs', async () => {
    const dir = app.getPath('logs');
    await fs.mkdir(dir, { recursive: true });
    // openPath resolves with an error message instead of rejecting.
    const error = await shell.openPath(dir);
    if (error) {
      log.warn(`open logs folder failed: ${error}`);
      throw new Error(error);
    }
  });

  ipcMain.handle('clipboard:write', (_event, text: string) => {
    clipboard.writeText(text);
  });

  ipcMain.handle('app:open-external', (_event, url: string) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return;
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return;
    shell.openExternal(parsed.href).catch(() => undefined);
  });

  ipcMain.handle('overlay:test-sound', async () => {
    if (!overlayWindow) return false;
    const vol = settings.volume / 100;
    const script = `
      (() => {
        try {
          const ctx = new AudioContext();
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.frequency.value = 880;
          gain.gain.setValueAtTime(${vol} * 0.4, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.8);
          osc.start();
          osc.stop(ctx.currentTime + 0.8);
        } catch(e) { console.warn('Test sound failed:', e); }
      })();
    `;
    await overlayWindow.webContents.executeJavaScript(script, true).catch(() => undefined);
    return true;
  });
}

async function bootstrap() {
  try {
    initLogger(app.getPath('logs'));
  } catch (err) {
    console.error('Log file unavailable:', errMessage(err));
  }
  await loadSettingsFromDisk();
  log.info(
    `start v${app.getVersion()} ${process.platform} ${os.release()} electron ${process.versions.electron}` +
      ` backend=${settings.backendUrl} guild=${settings.guildId || 'none'} token=${settings.clientToken ? 'set' : 'missing'}`,
  );
  registerIpc();
  const rendering = softwareRendering ? 'software' :
    app.commandLine.hasSwitch(compositingSwitch) ? 'software-compositing' : 'default';
  log.info(`overlay rendering=${rendering}`);
  screen.on('display-metrics-changed', applyOverlayPlacement);
  screen.on('display-added', applyOverlayPlacement);
  screen.on('display-removed', applyOverlayPlacement);
  powerMonitor.on('suspend', () => log.info('system suspend'));
  // After sleep the socket is often dead and the page stale: start over.
  powerMonitor.on('resume', () => {
    log.info('system resume: reloading overlay');
    cancelOverlayRetry();
    overlayRetryAttempt = 0;
    reloadOverlay();
  });
  createControlWindow();
  createTray();
  void updates.check();
  updateStatus('idle', statusMessage);

  if (settings.autoConnect && settings.guildId) {
    await connectOverlay();
  }
}

app.on('before-quit', () => {
  isQuitting = true;
  if (isLocalServerRunning) {
    isLocalServerRunning = false;
    stopLocalServer().catch(() => undefined);
  }
});

process.on('unhandledRejection', (reason) => {
  log.error(`unhandled rejection: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`);
});

process.on('uncaughtException', (err) => {
  log.error(`uncaught exception: ${err.stack ?? err.message}`);
  dialog.showErrorBox('Erreur inattendue — LiveChatCCB Desktop', err.message);
  app.quit();
});

const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.whenReady().then(() => {
    dialog
      .showMessageBox({
        type: 'info',
        title: 'LiveChatCCB Clips',
        message: 'LiveChatCCB est déjà ouvert.',
        detail: 'Si la version classique est lancée, quitte-la par un clic droit sur son icône près de l’horloge, puis relance Clips.',
        buttons: ['OK'],
      })
      .then(() => app.quit());
  });
} else {
  app.on('second-instance', () => {
    if (!controlWindow) {
      createControlWindow();
    }
    showControlWindow();
  });

  app.whenReady().then(() => {
    bootstrap().catch((err: Error) => {
      log.error(`startup failed: ${err.stack ?? err.message}`);
      dialog.showErrorBox('Erreur au démarrage — LiveChatCCB Desktop', err.message);
      app.quit();
    });

    app.on('activate', () => {
      if (controlWindow) {
        showControlWindow();
      } else {
        createControlWindow();
      }
    });
  });
}

app.on('window-all-closed', () => {
  // Do not quit — tray keeps the app alive
});
