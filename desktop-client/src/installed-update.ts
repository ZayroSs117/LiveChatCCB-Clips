import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { downloadUpdate, type Release } from './github-updates';

function startHelper(helper: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(helper, args, {
      windowsHide: true,
      // Keep the worker outside Electron's Windows job when the main process exits.
      detached: true,
      cwd: path.dirname(helper),
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const timeout = setTimeout(fail, 20_000);
    function fail() {
      clearTimeout(timeout);
      child.stdout.destroy();
      child.unref();
      reject(new Error('Le programme de mise à jour n’est pas prêt.'));
    }
    child.once('error', fail);
    child.once('exit', fail);
    let reply = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', chunk => {
      reply += chunk;
      if (reply.trim() !== 'READY') return;
      clearTimeout(timeout);
      child.off('exit', fail);
      child.stdout.destroy();
      child.unref();
      resolve();
    });
  });
}

export async function prepareUpdate(release: Release, userData: string) {
  // Both the worker and the verified NSIS installer must survive removal of
  // the old application directory. Neither runs from inside that directory.
  const id = randomBytes(12).toString('hex');
  const cache = path.join(userData, 'updates');
  const folder = path.join(cache, id);
  const setup = path.join(folder, 'LiveChatCCB-Clips-Setup.exe');
  const helper = path.join(cache, 'ClipsUpdate.exe');
  const temporary = path.join(cache, id + '.tmp');
  await mkdir(cache, { recursive: true });
  await mkdir(folder);
  try {
    await downloadUpdate(release, setup);
    await writeFile(temporary, await readFile(path.join(__dirname, 'ClipsUpdate.exe')), { flag: 'wx' });
    await rename(temporary, helper);
    await startHelper(helper, [
      id, release.sha256, String(release.size), release.version, String(process.pid),
    ]);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    await unlink(setup).catch(() => undefined);
    await rmdir(folder).catch(() => undefined);
    throw error;
  }
}
