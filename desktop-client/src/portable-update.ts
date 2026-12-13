import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rmdir, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { downloadUpdate, type Release } from './github-updates';

const prefix = '.clips-update-';
const candidate = 'next.exe';

// Only acknowledge the boot of the portable copy launched by the waiting helper.
export async function acknowledgeRestart(launcher: string) {
  const id = process.env.CLIPS_UPDATE_ID;
  delete process.env.CLIPS_UPDATE_ID;
  if (!id || !/^[a-f0-9]{24}$/.test(id)) return;
  const folder = path.join(path.dirname(launcher), prefix + id);
  await writeFile(path.join(folder, 'started'), '', { flag: 'wx' });
}

function startHelper(helper: string, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(helper, args, {
      windowsHide: true,
      // Keep the worker outside Electron's Windows job when the main process exits.
      detached: true,
      cwd: path.dirname(helper),
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const timeout = setTimeout(() => {
      child.stdout.removeAllListeners('data');
      child.kill();
      fail();
    }, 20_000);
    function fail() {
      clearTimeout(timeout);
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

export async function prepareUpdate(
  release: Release, launcher: string, userData: string, customProfile: boolean,
) {
  // Stage next to the portable file so File.Replace can swap it on the same volume.
  const id = randomBytes(12).toString('hex');
  const folder = path.join(path.dirname(launcher), prefix + id);
  const next = path.join(folder, candidate);
  // The launching NSIS wrapper removes the extracted Electron directory on exit.
  // Keep the small helper in the client profile so it survives that cleanup.
  const cache = path.join(userData, 'updates');
  const helper = path.join(cache, 'ClipsUpdate.exe');
  const temporary = path.join(cache, id + '.tmp');
  await mkdir(folder);
  try {
    await downloadUpdate(release, next);
    await mkdir(cache, { recursive: true });
    await writeFile(temporary, await readFile(path.join(__dirname, 'ClipsUpdate.exe')), { flag: 'wx' });
    await rename(temporary, helper);
    await startHelper(helper, [
      launcher, id, release.sha256, release.version, String(process.pid), ...(customProfile ? [userData] : []),
    ]);
  } catch (error) {
    await unlink(temporary).catch(() => undefined);
    await unlink(next).catch(() => undefined);
    await rmdir(folder).catch(() => undefined);
    throw error;
  }
}
