import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { playYouTubeClip } from '../../components/client/youtubePlayback.js';

type PlayerOptions = {
  videoId: string;
  playerVars: { start: number; end: number; origin: string };
  events: {
    onReady(): void;
    onStateChange(state: { data: number }): void;
    onError(): void;
    onAutoplayBlocked(): void;
  };
};

function setup(end: number | null = 93, muteVideo = false) {
  const clip = { id: 'M7lc1UVf-VE', start: 85, end };
  const opts = { duration: 10, volume: 0.3, muteVideo, onStart: vi.fn(), onDone: vi.fn(), onBlocked: vi.fn() };
  const player = { playVideo: vi.fn(), destroy: vi.fn(), setVolume: vi.fn(), mute: vi.fn(), unMute: vi.fn() };
  let settings: PlayerOptions;
  const Player = vi.fn(function (_target, options: PlayerOptions) {
    settings = options;
    return player;
  });
  vi.stubGlobal('document', { createElement: vi.fn() });
  vi.stubGlobal('location', { origin: 'http://localhost:3001' });
  vi.stubGlobal('YT', { Player, PlayerState: { ENDED: 0, PLAYING: 1 } });
  const controller = playYouTubeClip({ appendChild: vi.fn() }, clip, opts);
  return { controller, opts, player, Player, settings: () => settings };
}

describe('YouTube clip playback', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('uses the URL start and absolute end, starting the clock only on first playback', async () => {
    const { opts, player, settings } = setup();
    await vi.advanceTimersByTimeAsync(5000);
    const { events, videoId, playerVars } = settings();
    expect(videoId).toBe('M7lc1UVf-VE');
    expect(playerVars).toMatchObject({ start: 85, end: 93, origin: 'http://localhost:3001' });
    events.onReady();
    expect(player.setVolume).toHaveBeenCalledWith(30);
    expect(player.playVideo).toHaveBeenCalledOnce();
    expect(opts.onStart).not.toHaveBeenCalled();
    events.onStateChange({ data: 1 });
    vi.advanceTimersByTime(6000);
    events.onStateChange({ data: 1 });
    expect(opts.onStart).toHaveBeenCalledOnce();
    vi.advanceTimersByTime(1999);
    expect(opts.onDone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(opts.onDone).toHaveBeenCalledOnce();
    expect(player.destroy).toHaveBeenCalledOnce();
  });

  it.each([null, 120])(
    'honours the worker duration for end=%s, including when a separate audio track plays',
    async (end) => {
      const { controller, player, settings, opts } = setup(end, true);
      await Promise.resolve();
      const { events, playerVars } = settings();
      expect(playerVars.end).toBe(95);
      events.onReady();
      controller.setVolume(0.7);
      expect(player.mute).toHaveBeenCalled();
      expect(player.unMute).not.toHaveBeenCalled();
      events.onStateChange({ data: 1 });
      vi.advanceTimersByTime(10000);
      expect(opts.onDone).toHaveBeenCalledOnce();
    },
  );

  it('applies volume while loading and finishes only once when YouTube ends early', async () => {
    const { opts, controller, player, settings } = setup();
    controller.setVolume(0);
    await Promise.resolve();
    const { events } = settings();
    events.onReady();
    expect(player.mute).toHaveBeenCalledOnce();
    controller.setVolume(0.8);
    expect(player.setVolume).toHaveBeenCalledWith(80);
    expect(player.unMute).toHaveBeenCalledOnce();
    events.onStateChange({ data: 0 });
    events.onError();
    vi.runAllTimers();
    expect(opts.onDone).toHaveBeenCalledOnce();
    expect(player.destroy).toHaveBeenCalledOnce();
  });

  it('cancels a queued player creation when stopped immediately', async () => {
    const { controller, Player, opts } = setup();
    controller.destroy();
    await vi.runAllTimersAsync();
    expect(Player).not.toHaveBeenCalled();
    expect(opts.onDone).not.toHaveBeenCalled();
  });

  it('ignores stale callbacks after /stop', async () => {
    const { controller, player, settings, opts } = setup();
    await Promise.resolve();
    controller.destroy();
    settings().events.onReady();
    settings().events.onStateChange({ data: 1 });
    settings().events.onError();
    vi.runAllTimers();
    expect(player.destroy).toHaveBeenCalledOnce();
    expect(player.playVideo).not.toHaveBeenCalled();
    expect(opts.onStart).not.toHaveBeenCalled();
    expect(opts.onDone).not.toHaveBeenCalled();
  });

  it('advances the queue on blocked autoplay or stalled loading', async () => {
    const blocked = setup();
    await Promise.resolve();
    blocked.settings().events.onAutoplayBlocked();
    expect(blocked.opts.onBlocked).toHaveBeenCalledOnce();
    expect(blocked.opts.onDone).toHaveBeenCalledOnce();
    const stalled = setup();
    await vi.advanceTimersByTimeAsync(15000);
    expect(stalled.player.destroy).toHaveBeenCalledOnce();
    expect(stalled.opts.onDone).toHaveBeenCalledOnce();
  });
});
