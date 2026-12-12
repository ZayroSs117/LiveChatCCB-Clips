// Shared by the local editor and the receiving overlay. Times are absolute seconds.
export const MAX_CLIP_SECONDS = 3600;

function wholeSeconds(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 2147483647;
}

export function parseTime(value) {
  const text = String(value ?? '').trim().toLowerCase();
  if (!text) return null;
  let seconds;
  if (/^\d+(?::[0-5]\d){0,2}$/.test(text)) {
    seconds = text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  } else {
    const units = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(text);
    if (!units) return null;
    seconds = Number(units[1] || 0) * 3600 + Number(units[2] || 0) * 60 + Number(units[3] || 0);
  }
  return wholeSeconds(seconds) ? seconds : null;
}

export function formatTime(seconds) {
  const pad = (n) => String(n).padStart(2, '0');
  const hours = Math.floor(seconds / 3600);
  return (hours ? hours + ':' : '') + pad(Math.floor(seconds / 60) % 60) + ':' + pad(Math.floor(seconds % 60));
}

// Minutes in the editor are totals, so a long video never wraps back to zero.
export function parseClock(minutes, seconds) {
  if (!/^\d+$/.test(minutes) || !/^[0-5]?\d$/.test(seconds)) return null;
  const total = Number(minutes) * 60 + Number(seconds);
  return wholeSeconds(total) ? total : null;
}

export function splitClock(time) {
  if (!wholeSeconds(time)) return ['', ''];
  return [Math.floor(time / 60), time % 60].map(n => String(n).padStart(2, '0'));
}

const YOUTUBE_HOSTS = new Set([
  'youtube.com', 'www.youtube.com', 'music.youtube.com', 'm.youtube.com',
  'youtube-nocookie.com', 'www.youtube-nocookie.com', 'youtu.be', 'www.youtu.be',
]);

export function parseYouTubeUrl(raw) {
  if (typeof raw !== 'string') return null;
  const text = raw.trim().replace(/^<([^<>]+)>$/, '$1');
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text);
  } catch {
    return null;
  }
  if (!YOUTUBE_HOSTS.has(url.hostname) || url.username || url.password || url.port) return null;
  const path = url.pathname.replace(/\/$/, '').slice(1);
  const isShort = path.startsWith('shorts/');
  let id;
  if (url.hostname === 'youtu.be' || url.hostname === 'www.youtu.be') id = path;
  else if (path === 'watch') id = url.searchParams.get('v');
  else id = /^(?:shorts|embed|live|v)\/([^/]+)$/.exec(path)?.[1];
  if (!id || !/^[\w-]{11}$/.test(id)) return null;

  const query = url.searchParams;
  const hash = new URLSearchParams(url.hash.slice(1));
  const start = parseTime(query.get('t') ?? query.get('start') ?? query.get('time_continue')
    ?? hash.get('t') ?? hash.get('start') ?? '0');
  const rawEnd = query.get('end') ?? hash.get('end');
  const end = parseTime(rawEnd);
  if (start === null || (rawEnd !== null && (end === null || end <= start))) return null;
  return { id, isShort, start, end };
}

// Use a host recognised by the public bot. Do not copy playlist or share parameters.
export function makeClip(video, start, end, duration) {
  if (!video || !wholeSeconds(start) || !wholeSeconds(end) || end <= start || end - start > MAX_CLIP_SECONDS) return null;
  if (duration > 0 && end > Math.ceil(duration)) return null;
  const path = video.isShort ? 'shorts/' + video.id + '?' : 'watch?v=' + video.id + '&';
  const url = 'https://www.youtube.com/' + path + 't=' + start + 's&end=' + end;
  return { url, seconds: end - start };
}

// Discord can ask which /msg to use before parsing these name:value options.
// Always use the clean URL and relative duration returned by makeClip.
export function discordCommand(clip, command = '/msg') {
  if (!clip || (command !== '/msg' && command !== '/cmsg')) return null;
  return command + ' lien:' + clip.url + ' temps:' + clip.seconds;
}
