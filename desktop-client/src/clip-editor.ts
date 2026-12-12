import { BrowserWindow, dialog } from 'electron';
import { createServer } from 'node:http';
import { serveBundledAsset } from './bundled-assets';

let editor: BrowserWindow | null = null;

// The player needs an HTTP origin and referer. Use a separate, temporary loopback
// origin with no Socket.IO relay, Electron preload, account settings or client token.
export async function openClipEditor(): Promise<void> {
  if (editor) {
    if (editor.isMinimized()) editor.restore();
    editor.show();
    return;
  }

  const win = new BrowserWindow({
    width: 1040, height: 800, minWidth: 760, minHeight: 610,
    title: 'Extrait YouTube · LiveChatCCB Clips',
    backgroundColor: '#111215', autoHideMenuBar: true, show: false,
    webPreferences: {
      contextIsolation: true, nodeIntegration: false, sandbox: true, partition: 'clips-editor',
    },
  });
  editor = win;
  const web = win.webContents;
  web.setUserAgent(web.getUserAgent().replace(/ Electron\/[\d.]+/, ''));
  web.setWindowOpenHandler(() => ({ action: 'deny' }));
  web.on('will-navigate', (event) => event.preventDefault());
  web.session.setPermissionRequestHandler((_contents, permission, callback) => {
    callback(permission === 'clipboard-sanitized-write');
  });

  const server = createServer((req, res) => {
    const path = req.url?.split('?')[0] ?? '';
    if (req.method !== 'GET' || !path.startsWith('/')) {
      res.writeHead(404).end();
      return;
    }
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', [
      "default-src 'none'", "script-src 'self' https://www.youtube.com https://s.ytimg.com",
      "style-src 'self' 'unsafe-inline'", "frame-src https://www.youtube.com", "img-src https://i.ytimg.com",
      "base-uri 'none'", "form-action 'none'",
    ].join('; '));
    void serveBundledAsset(res, 'editor', path === '/' ? 'index.html' : path.slice(1));
  });
  win.once('closed', () => {
    server.close();
    server.closeAllConnections();
    editor = null;
  });

  try {
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Port local indisponible');
    await win.loadURL('http://127.0.0.1:' + address.port + '/');
    if (!win.isDestroyed()) win.show();
  } catch {
    if (win.isDestroyed()) return;
    win.destroy();
    dialog.showErrorBox('LiveChatCCB Clips', 'Impossible d’ouvrir l’éditeur local. Relance LiveChatCCB Clips.');
  }
}
