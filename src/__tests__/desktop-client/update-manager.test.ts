import { describe, expect, it, vi } from 'vitest';
import { createUpdateManager } from '../../../desktop-client/src/update-manager';
import type { Release } from '../../../desktop-client/src/github-updates';

const release: Release = {
  version: '1.3.6.10', notes: 'Nouveautés', size: 76241900, url: 'https://example.org/', sha256: 'a'.repeat(64),
};
function fixture(supported = true) {
  const actions = {
    check: vi.fn<() => Promise<Release | null>>().mockResolvedValue(release),
    notify: vi.fn(),
    prepare: vi.fn<(release: Release) => Promise<void>>().mockResolvedValue(undefined),
    quit: vi.fn(),
  };
  return { manager: createUpdateManager(supported, actions), ...actions };
}

describe('installed client updates', () => {
  it('only offers a version and waits for an explicit confirmation of that exact version', async () => {
    const { manager, prepare, quit } = fixture();
    await manager.confirm(release.version);
    await manager.check();
    expect(manager.get()).toEqual({ status: 'available', version: release.version, notes: release.notes, size: release.size });
    await manager.confirm('1.3.6.9');
    await manager.confirm({ version: release.version, url: release.url });
    expect(prepare).not.toHaveBeenCalled();
    expect(quit).not.toHaveBeenCalled();
    await manager.confirm(release.version);
    expect(prepare).toHaveBeenCalledWith(release);
    expect(quit).toHaveBeenCalledOnce();
  });

  it('coalesces repeated clicks, does not quit before staging succeeds and never installs twice', async () => {
    const { manager, check, prepare, quit } = fixture();
    await Promise.all([manager.check(), manager.check()]);
    let finish!: () => void;
    prepare.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const pending = manager.confirm(release.version);
    expect((await manager.confirm(release.version)).status).toBe('downloading');
    await manager.check();
    expect(check).toHaveBeenCalledOnce();
    expect(quit).not.toHaveBeenCalled();
    finish();
    expect((await pending).status).toBe('installing');
    await manager.confirm(release.version);
    expect(prepare).toHaveBeenCalledOnce();
    expect(quit).toHaveBeenCalledOnce();
  });

  it('keeps the existing app running on failure and requires another confirmation after a retry', async () => {
    const { manager, check, prepare, quit } = fixture();
    check.mockRejectedValueOnce(new Error('offline'));
    expect((await manager.check()).status).toBe('error');
    await manager.check();
    prepare.mockRejectedValueOnce(new Error('digest mismatch'));
    expect((await manager.confirm(release.version)).status).toBe('error');
    await manager.confirm(release.version);
    await manager.check();
    expect(prepare).toHaveBeenCalledOnce();
    expect(quit).not.toHaveBeenCalled();
  });

  it('clears stale releases and skips unsupported builds', async () => {
    const { manager, check, prepare } = fixture();
    await manager.check();
    check.mockResolvedValueOnce(null);
    expect((await manager.check()).status).toBe('current');
    await manager.confirm(release.version);
    expect(prepare).not.toHaveBeenCalled();
    const dev = fixture(false);
    expect((await dev.manager.check()).status).toBe('unsupported');
    expect(dev.check).not.toHaveBeenCalled();
  });
});
