import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkForUpdate, downloadUpdate } from '../../../desktop-client/src/github-updates';

const repo = 'ZayroSs117/LiveChatCCB-Clips';
const name = 'LiveChatCCB-Clips-Setup.exe';
const url = `https://github.com/${repo}/releases/download/clips-1.3.6.10/${name}`;
const payload = Buffer.from('MZ offline test');
const sha256 = createHash('sha256').update(payload).digest('hex');
const update = { version: '1.3.6.10', url, size: payload.length, sha256, notes: 'Notes' };
const asset = { name, state: 'uploaded', size: update.size, digest: 'sha256:' + sha256, browser_download_url: url };
const metadata = { tag_name: 'clips-1.3.6.10', draft: false, prerelease: false, body: 'Notes', assets: [asset] };
const request = vi.fn<typeof fetch>();

beforeEach(() => {
  request.mockReset();
  vi.stubGlobal('fetch', request);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('checkForUpdate', () => {
  it('uses the public repository without credentials and compares version components numerically', async () => {
    request.mockResolvedValueOnce(Response.json(metadata));
    await expect(checkForUpdate('1.3.6-clips.9')).resolves.toEqual(update);
    expect(request).toHaveBeenCalledWith(`https://api.github.com/repos/${repo}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'LiveChatCCB-Clips' },
      credentials: 'omit', redirect: 'error', signal: expect.any(AbortSignal),
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it.each(['1.3.6.10', '1.3.6-clips.11', '1.4.0-clips.1', '2.0.0-clips.1'])(
    'does not reinstall or downgrade %s', async version => {
      request.mockResolvedValueOnce(Response.json(metadata));
      expect(await checkForUpdate(version)).toBeNull();
    });

  it.each([{ draft: true }, { prerelease: true }, { tag_name: 'clips-1.3.6.10-beta' }, { tag_name: 'v1.3.6.10' }])(
    'ignores unpublished or unrelated builds %o', async fields => {
      request.mockResolvedValueOnce(Response.json({ ...metadata, ...fields }));
      expect(await checkForUpdate('1.3.6-clips.9')).toBeNull();
    });

  it.each([
    { name: 'LiveChatCCB-Clips.exe' }, { name: 'other.exe' }, { state: 'starter' }, { digest: undefined }, { digest: 'sha256:0123' },
    { digest: 'sha1:' + sha256 }, { size: 0 }, { size: 1.5 }, { size: 512 * 1024 * 1024 },
    { browser_download_url: url.replace(repo, 'another/repo') }, { browser_download_url: url.replace('https:', 'http:') },
  ])('refuses unusable or mismatched assets %o', async fields => {
    request.mockResolvedValueOnce(Response.json({ ...metadata, assets: [{ ...asset, ...fields }] }));
    await expect(checkForUpdate('1.3.6-clips.9')).rejects.toThrow();
  });

  it('reports throttling instead of saying the current build is up to date', async () => {
    request.mockResolvedValueOnce(new Response('', { status: 403 }));
    await expect(checkForUpdate('1.3.6-clips.9')).rejects.toThrow(/403/);
  });
});

describe('downloadUpdate', () => {
  let directory: string;
  let destination: string;
  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'clips-update-test-'));
    destination = join(directory, 'pending.exe');
  });
  afterEach(async () => {
    await unlink(destination).catch(() => undefined);
    await rmdir(directory);
  });
  async function expectMissing() {
    await expect(readFile(destination)).rejects.toMatchObject({ code: 'ENOENT' });
  }

  it('streams a GitHub CDN response, checks its length and SHA-256, and preserves every chunk', async () => {
    const cdn = 'https://release-assets.githubusercontent.com/github-production-release-asset/test';
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(payload.subarray(0, 3));
        controller.enqueue(payload.subarray(3));
        controller.close();
      },
    });
    request.mockResolvedValueOnce(Response.redirect(cdn, 302))
      .mockResolvedValueOnce(new Response(stream, { headers: { 'Content-Length': String(payload.length) } }));
    await downloadUpdate(update, destination);
    expect(request.mock.calls.map(args => args[0])).toEqual([url, cdn]);
    expect(request.mock.calls[0][1]?.signal).toBe(request.mock.calls[1][1]?.signal);
    expect(request.mock.calls[1][1]).toMatchObject({ redirect: 'manual', credentials: 'omit' });
    expect(await readFile(destination)).toEqual(payload);
  });

  it('never overwrites or removes a pre-existing destination', async () => {
    await writeFile(destination, 'existing');
    await expect(downloadUpdate(update, destination)).rejects.toMatchObject({ code: 'EEXIST' });
    expect(await readFile(destination, 'utf8')).toBe('existing');
    expect(request).not.toHaveBeenCalled();
  });

  it('validates the initial download URL again before any request', async () => {
    await expect(downloadUpdate({ ...update, url: 'https://invalid.example/file' }, destination)).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
    await expectMissing();
  });

  it.each(['https://release-assets.githubusercontent.com.invalid.example/file',
    'http://objects.githubusercontent.com/file', 'https://user@objects.githubusercontent.com/file',
    'https://objects.githubusercontent.com:8080/file'])('blocks redirect to %s', async location => {
    request.mockResolvedValueOnce(Response.redirect(location, 302));
    await expect(downloadUpdate(update, destination)).rejects.toThrow(/Redirection/);
    expect(request).toHaveBeenCalledTimes(1);
    await expectMissing();
  });

  it.each([
    ['HTTP error', () => new Response(null, { status: 500 })],
    ['wrong length header', () => new Response(payload, { headers: { 'Content-Length': '1' } })],
    ['truncated download', () => new Response(payload.subarray(1))],
    ['unbounded stream', () => new Response(Buffer.alloc(payload.length + 1))],
    ['digest mismatch', () => new Response(Buffer.alloc(payload.length))],
    ['interrupted stream', () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(payload.subarray(0, 1)); },
      pull(controller) { controller.error(new Error('interrupted')); },
    }))],
  ] as const)('removes its own incomplete file on %s', async (_label, response) => {
    request.mockResolvedValueOnce(response());
    await expect(downloadUpdate(update, destination)).rejects.toThrow();
    await expectMissing();
  });
});
