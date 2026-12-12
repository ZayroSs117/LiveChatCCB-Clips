import { describe, it, expect } from 'vitest';
import { parseTime, formatTime, parseClock, splitClock, parseYouTubeUrl, makeClip, discordCommand } from '../../components/client/youtubeClip.js';

const id = 'M7lc1UVf-VE';
const base = 'https://www.youtube.com/watch?v=' + id;
describe('YouTube timeline and Discord fields', () => {
  it.each([
    ['0', '0', 0], ['01', '2', 62], ['12', '34', 754], ['59', '59', 3599],
    ['60', '00', 3600], ['62', '03', 3723], ['120', '01', 7201],
  ] as const)('converts %s min %s s without wrapping at one hour', (m, s, total) => {
    expect(parseClock(m, s)).toBe(total);
    expect(splitClock(total)).toEqual([m.padStart(2, '0'), s.padStart(2, '0')]);
  });

  it('rejects incomplete or impossible clock fields', () => {
    for (const [m, s] of [['', '10'], ['1', ''], ['0', '60'], ['-1', '1'], ['7', '-2'],
      ['1.5', '34'], ['12', '003'], ['30s', '0'], ['1', '1.2'], ['999999999', '0']]) {
      expect(parseClock(m, s)).toBeNull();
    }
    expect(splitClock(null)).toEqual(['', '']);
  });

  it('keeps the duration and absolute timestamps across a minute change', () => {
    const start = parseClock('12', '58')!;
    const end = start + 7;
    expect(splitClock(end)).toEqual(['13', '05']);
    const clip = makeClip(parseYouTubeUrl(base), start, end, 900);
    expect(discordCommand(clip)).toBe('/msg lien:' + base + '&t=778s&end=785 temps:7');
    expect(makeClip(parseYouTubeUrl(base), start, end, 780)).toBeNull();
  });

  it.each([
    [base, 0, null],
    [base + '&t=1m12s&end=82', 72, 82],
    ['youtu.be/' + id + '?si=ignore-me&t=12s', 12, null],
    ['https://m.youtube.com/watch?v=' + id + '#t=12', 12, null],
    ['https://www.youtube-nocookie.com/embed/' + id + '?start=10&end=14', 10, 14],
    ['https://music.youtube.com/watch?v=' + id + '&time_continue=90', 90, null],
    ['https://www.youtube.com/live/' + id + '?t=1h02m03s', 3723, null],
    ['<https://youtu.be/' + id + '#t=1:20>', 80, null],
  ] as const)('reads %s', (url, start, end) => {
    expect(parseYouTubeUrl(url)).toEqual({ id, start, end, isShort: false });
  });

  it.each([
    'https://youtube.com.example.org/watch?v=' + id, 'https://example.org@youtu.be/' + id,
    'javascript:alert(1)', 'https://youtube.com/playlist?list=' + id, base + 'a', base + '&t=-1',
    base + '&t=0&end=0', base + '&t=80&end=79', base + '&start=1:61', base + '&end=abc',
  ])('rejects invalid media or times in %s', (url) => {
    expect(parseYouTubeUrl(url)).toBeNull();
  });

  it('encodes an absolute end and a relative duration, dropping tracking and playlist parameters', () => {
    const video = parseYouTubeUrl(base + '&list=secret&si=ignore&t=12s');
    const clip = makeClip(video, 72, 87, 100);
    expect(clip).toEqual({ url: base + '&t=72s&end=87', seconds: 15 });
    expect(parseYouTubeUrl(clip!.url)).toMatchObject({ start: 72, end: 87 });
  });

  it('keeps Shorts in portrait and a start at zero', () => {
    const video = parseYouTubeUrl('https://youtube.com/shorts/' + id);
    const clip = makeClip(video, 0, 10, 10);
    expect(parseYouTubeUrl(clip!.url)).toEqual({ id, isShort: true, start: 0, end: 10 });
  });

  it('copies the French slash command on one line with both fields, without share parameters', () => {
    const video = parseYouTubeUrl('https://youtu.be/' + id + '?si=discard&t=14s');
    const clip = makeClip(video, 14, 19, 255);
    expect(discordCommand(clip)).toBe('/msg lien:' + base + '&t=14s&end=19 temps:5');
    expect(discordCommand(clip, '/cmsg')).toBe('/cmsg lien:' + base + '&t=14s&end=19 temps:5');
  });

  it('copies the current range after edits and rejects unavailable commands or selections', () => {
    const video = parseYouTubeUrl('https://www.youtube.com/shorts/' + id);
    expect(discordCommand(makeClip(video, 0, 15, 60))).toBe(
      '/msg lien:https://www.youtube.com/shorts/' + id + '?t=0s&end=15 temps:15',
    );
    expect(discordCommand(makeClip(video, 5, 6, 60))).toMatch(/\?t=5s&end=6 temps:1$/);
    expect(discordCommand(makeClip(video, 10, 4, 60))).toBeNull();
    expect(discordCommand(makeClip(video, 0, 15, 60), '/stop')).toBeNull();
  });

  it('limits the duration, not the position in long videos', () => {
    const video = parseYouTubeUrl(base);
    expect(makeClip(video, 7200, 10800, 10800)?.seconds).toBe(3600);
    for (const [a, b] of [[-1, 0], [1, 1], [1, 0], [0, 3601], [10000, 10801], [NaN, 5], [1.5, 5]]) {
      expect(makeClip(video, a, b, 10800)).toBeNull();
    }
  });

  it('round-trips timestamps without wrapping at the hour', () => {
    for (const s of [0, 1, 59, 60, 3599, 3600, 3723, 86400]) expect(parseTime(formatTime(s))).toBe(s);
    expect(parseTime('90:00')).toBe(5400);
    for (const value of ['', '1:', '01:99', '1.2', '3s1h', '-20', '3000000000000']) expect(parseTime(value)).toBeNull();
  });
});
