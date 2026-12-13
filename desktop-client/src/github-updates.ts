import { createHash } from 'node:crypto';
import { open, unlink } from 'node:fs/promises';

const REPO = 'ZayroSs117/LiveChatCCB-Clips';
const LATEST = `https://api.github.com/repos/${REPO}/releases/latest`;
const EXE = 'LiveChatCCB-Clips-Setup.exe';
const CDN_HOSTS = new Set(['release-assets.githubusercontent.com', 'objects.githubusercontent.com']);
const MAX_EXE_BYTES = 256 * 1024 * 1024;
const MAX_METADATA_BYTES = 1024 * 1024;

export type Release = { version: string; notes: string; url: string; sha256: string; size: number };

function isNewer(version: string, currentVersion: string): boolean {
  // GitHub uses clips-1.3.6.10 and Electron reports 1.3.6-clips.10.
  const installed = currentVersion.replace('-clips.', '.');
  if (!/^\d{1,9}\.\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(installed)) {
    throw new Error('Version installée inconnue.');
  }
  const current = installed.split('.').map(Number);
  const next = version.split('.').map(Number);
  const firstDifference = next.findIndex((value, i) => value !== current[i]);
  return firstDifference !== -1 && next[firstDifference] > current[firstDifference];
}

function validateRelease({ version, url, sha256, size }: Release) {
  const expected = `https://github.com/${REPO}/releases/download/clips-${version}/${EXE}`;
  if (!/^\d{1,9}\.\d{1,9}\.\d{1,9}\.\d{1,9}$/.test(version) || url !== expected ||
      !/^[a-f0-9]{64}$/.test(sha256) || !Number.isSafeInteger(size) || size <= 0 || size > MAX_EXE_BYTES) {
    throw new Error('Impossible de vérifier le fichier de mise à jour sur GitHub.');
  }
}

// Bound both the metadata and the download, even for chunked responses without Content-Length.
async function readBody(response: Response, limit: number, consume: (chunk: Uint8Array) => void | Promise<void>) {
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw new Error(`GitHub n’a pas répondu comme prévu (HTTP ${response.status}).`);
  }
  const reader = response.body.getReader();
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return bytes;
      bytes += value.byteLength;
      if (bytes > limit) throw new Error('La réponse de GitHub dépasse la taille attendue.');
      await consume(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

export async function checkForUpdate(currentVersion: string): Promise<Release | null> {
  const response = await fetch(LATEST, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'LiveChatCCB-Clips' },
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  });
  const chunks: Uint8Array[] = [];
  await readBody(response, MAX_METADATA_BYTES, chunk => { chunks.push(chunk); });
  const release = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (release?.draft !== false || release.prerelease !== false || typeof release.tag_name !== 'string') return null;
  const version = /^clips-(\d{1,9}\.\d{1,9}\.\d{1,9}\.\d{1,9})$/.exec(release.tag_name)?.[1];
  if (!version || !isNewer(version, currentVersion)) return null;

  const files = Array.isArray(release.assets)
    ? release.assets.filter((file: { name?: string }) => file?.name === EXE) : [];
  const asset = files[0];
  if (files.length !== 1 || asset.state !== 'uploaded' || typeof asset.digest !== 'string' ||
      !/^sha256:[a-f0-9]{64}$/i.test(asset.digest)) {
    throw new Error('Le fichier Windows ou son empreinte SHA-256 est indisponible sur GitHub.');
  }
  const update: Release = {
    version,
    notes: typeof release.body === 'string' ? release.body.slice(0, 8000) : '',
    url: asset.browser_download_url,
    sha256: asset.digest.slice(7).toLowerCase(),
    size: asset.size,
  };
  validateRelease(update);
  return update;
}

async function fetchExe(url: string) {
  const signal = AbortSignal.timeout(5 * 60_000);
  for (let redirects = 0; redirects <= 3; redirects++) {
    const response = await fetch(url, { credentials: 'omit', redirect: 'manual', signal });
    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    await response.body?.cancel();
    const location = response.headers.get('location');
    const next = location && new URL(location, url);
    if (!next || next.protocol !== 'https:' || next.username || next.password || next.port ||
        !CDN_HOSTS.has(next.hostname)) break;
    url = next.href;
  }
  throw new Error('Redirection de téléchargement GitHub refusée.');
}

export async function downloadUpdate(release: Release, destination: string): Promise<void> {
  validateRelease(release);
  // Reserve only a new staging file. Never overwrite or remove a pre-existing path.
  const file = await open(destination, 'wx', 0o600);
  let complete = false;
  try {
    const response = await fetchExe(release.url);
    const declared = response.headers.get('content-length');
    if (declared !== null && Number(declared) !== release.size) {
      await response.body?.cancel();
      throw new Error('Taille de téléchargement incorrecte.');
    }
    const hash = createHash('sha256');
    const bytes = await readBody(response, release.size, chunk => {
      hash.update(chunk);
      return file.writeFile(chunk);
    });
    if (bytes !== release.size || hash.digest('hex') !== release.sha256) {
      throw new Error('La taille ou l’empreinte SHA-256 du fichier ne correspond pas à la version publiée.');
    }
    await file.sync();
    await file.close();
    complete = true;
  } finally {
    if (!complete) {
      await file.close().catch(() => undefined);
      await unlink(destination);
    }
  }
}
