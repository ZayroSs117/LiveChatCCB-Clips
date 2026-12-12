import { parseYouTubeUrl, formatTime, parseTime, makeClip, discordCommand, MAX_CLIP_SECONDS } from './youtubeClip.js';
import { loadYouTubeApi } from './youtubePlayback.js';

const $ = (id) => document.getElementById(id);
const start = $('start');
const end = $('end');
const track = $('track');
const presets = [...document.querySelectorAll('[data-seconds]')];
const steps = [...document.querySelectorAll('[data-step]')];
const handles = [$('inHandle'), $('outHandle')];

let video = null;
let player = null;
let ready = false;
let length = 0;
let failed = false;
let previewing = false;
let previewStarted = false;
let loadTimer;
let noticeTimer;
let drag = null;
let fullTimeline = false;
let left = 0;
let span = 0;

function selection() {
  return makeClip(video, parseTime(start.value), parseTime(end.value), length);
}

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

// On a long video, a five-second selection can be narrower than a pixel.
// Keep a close view around the clip, with a way back to the whole timeline.
function updateTimeline(a, b) {
  const canZoom = length > 90 && b > a && b <= length && b - a < length / 2;
  if (!drag) {
    span = canZoom && !fullTimeline ? Math.max(60, (b - a) * 2) : length;
    left = Math.max(0, Math.min(length - span, Math.floor((a + b - span) / 2)));
  }
  $('zoom').hidden = !canZoom;
  $('zoom').textContent = fullTimeline ? 'Zoom sur l’extrait' : 'Vidéo entière';
  $('ruler').hidden = !length;
  $('leftTime').textContent = formatTime(left);
  $('rightTime').textContent = formatTime(left + span);
}

$('zoom').onclick = () => {
  fullTimeline = !fullTimeline;
  render();
};

function render() {
  const a = parseTime(start.value);
  const b = parseTime(end.value);
  const clip = selection();
  const canEdit = video && !failed;
  for (const control of [start, end, ...steps, ...presets]) control.disabled = !canEdit;
  for (const control of [$('markStart'), $('markEnd')]) control.disabled = !ready;
  $('preview').disabled = !ready || !clip;
  $('preview').querySelector('span').textContent = previewing ? 'Arrêter l’aperçu' : 'Lire l’extrait';
  $('preview').querySelector('use').setAttribute('href', previewing ? '#pause' : '#play');
  for (const id of ['copy', 'copyHidden', 'copyLink', 'copyTime']) $(id).disabled = !clip || failed;
  $('seconds').textContent = clip?.seconds ?? '—';
  $('badge').textContent = clip ? clip.seconds + ' s' : '—';
  for (const button of presets) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.seconds) === clip?.seconds));
    button.disabled = !canEdit || (length > 0 && a !== null && a + Number(button.dataset.seconds) > length);
  }
  $('length').textContent = length ? formatTime(length) : '--:--';
  track.classList.toggle('inactive', !length);
  updateTimeline(a ?? 0, b ?? 0);
  for (const [i, handle] of handles.entries()) {
    const value = Math.min(length, (i ? b : a) ?? 0);
    handle.disabled = !length;
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', String(length));
    handle.setAttribute('aria-valuenow', String(value));
    handle.setAttribute('aria-valuetext', formatTime(value));
    const percent = span ? Math.max(0, Math.min(100, (value - left) * 100 / span)) : i * 100;
    track.style.setProperty(i ? '--out' : '--in', percent + '%');
  }
  if (!canEdit) return;
  if (a === null || b === null) showError('Indique un temps en secondes, en mm:ss ou en h:mm:ss.');
  else if (b <= a) showError('Choisis une fin après le début du passage.');
  else if (length && b > length) showError('Le passage dépasse la fin de la vidéo (' + formatTime(length) + ').');
  else if (b - a > MAX_CLIP_SECONDS) showError('Choisis un extrait de 3 600 secondes maximum.');
  else showError('');
}

function clearNotice() {
  clearTimeout(noticeTimer);
  $('notice').textContent = '';
  $('fallback').hidden = true;
}

function stopPreview() {
  if (!previewing) return;
  previewing = false;
  previewStarted = false;
  player?.pauseVideo();
  render();
}

function reset() {
  clearTimeout(loadTimer);
  clearNotice();
  drag = null;
  fullTimeline = false;
  ready = failed = previewing = previewStarted = false;
  length = 0;
  video = null;
  player?.destroy();
  player = null;
  $('player').replaceChildren();
  $('placeholder').hidden = false;
  $('intro').textContent = 'Choisis une vidéo';
  $('hint').textContent = 'Colle son lien pour voir l’aperçu ici.';
  $('position').textContent = '00:00';
  $('cursor').hidden = false;
  $('cursor').style.left = '0%';
  start.value = '00:00';
  end.value = '00:10';
  $('clear').hidden = !$('url').value;
  showError('');
  render();
}

function fail(message) {
  clearTimeout(loadTimer);
  drag = null;
  ready = previewing = previewStarted = false;
  failed = true;
  player?.destroy();
  player = null;
  length = 0;
  $('player').replaceChildren();
  $('placeholder').hidden = false;
  $('intro').textContent = 'Aperçu indisponible';
  $('hint').textContent = 'Réessaie avec « Charger » ou choisis une autre vidéo.';
  showError(message);
  render();
}

function updateDuration() {
  const total = Math.ceil(player.getDuration());
  if (!Number.isFinite(total) || total < 1 || total === length) return;
  // Metadata may arrive only on first playback. Only shorten an automatic end.
  if (!length && video.end === null && video.start < total &&
      parseTime(start.value) === video.start && parseTime(end.value) === video.start + 10) {
    end.value = formatTime(Math.min(total, video.start + 10));
  }
  length = total;
  render();
}

async function load() {
  reset();
  const request = parseYouTubeUrl($('url').value);
  if (!request) {
    showError('Colle un lien de vidéo YouTube valide et vérifie les temps de début et de fin.');
    return;
  }
  video = request;
  start.value = formatTime(video.start);
  end.value = formatTime(video.end ?? video.start + 10);
  $('intro').textContent = 'Chargement de la vidéo…';
  $('hint').textContent = '';
  render();
  loadTimer = setTimeout(() => fail('YouTube ne répond pas. Vérifie ta connexion.'), 18000);
  try {
    const YT = await loadYouTubeApi();
    if (request !== video || failed) return;
    const target = document.createElement('div');
    $('player').appendChild(target);
    player = new YT.Player(target, {
      width: '100%', height: '100%', videoId: video.id,
      playerVars: { origin: location.origin, start: video.start, playsinline: 1, rel: 0, hl: 'fr' },
      events: {
        onReady() {
          if (request !== video || failed) return;
          clearTimeout(loadTimer);
          $('placeholder').hidden = true;
          ready = true;
          updateDuration();
          render();
        },
        onStateChange({ data }) {
          if (request !== video || !ready) return;
          updateDuration();
          if (!previewing) return;
          if (data === YT.PlayerState.PLAYING) previewStarted = true;
          else if (data === YT.PlayerState.ENDED || (previewStarted && data === YT.PlayerState.PAUSED)) stopPreview();
        },
        onError({ data }) {
          if (request !== video || failed) return;
          fail([101, 150].includes(data) ? 'La chaîne interdit la lecture intégrée de cette vidéo.'
            : 'YouTube ne peut pas lire cette vidéo ici (code ' + data + ').');
        },
        onAutoplayBlocked() {
          if (request !== video || !ready) return;
          stopPreview();
          showError('Clique sur Lecture dans la vidéo, puis relance l’aperçu.');
        },
      },
    });
  } catch {
    if (request === video) fail('Le lecteur YouTube est inaccessible. Vérifie ta connexion.');
  }
}

$('source').addEventListener('submit', (event) => {
  event.preventDefault();
  void load();
});
$('url').addEventListener('input', (event) => {
  reset();
  if (event.inputType === 'insertFromPaste' && $('url').value.trim()) void load();
});
$('clear').addEventListener('click', () => {
  $('url').value = '';
  reset();
  $('url').focus();
});

// Keep the native player unrestricted when exploring. A preview is explicitly
// bounded and can be replayed as many times as needed without sending anything.
$('preview').addEventListener('click', () => {
  if (previewing) return stopPreview();
  if (!ready || !selection()) return;
  clearNotice();
  previewing = true;
  previewStarted = false;
  render();
  player.loadVideoById({
    videoId: video.id, startSeconds: parseTime(start.value), endSeconds: parseTime(end.value),
  });
});

setInterval(() => {
  if (!ready) return;
  updateDuration();
  const time = player.getCurrentTime();
  if (!Number.isFinite(time)) return;
  $('position').textContent = formatTime(time);
  $('cursor').hidden = time < left || time > left + span;
  $('cursor').style.left = (span ? Math.max(0, Math.min(100, 100 * (time - left) / span)) : 0) + '%';
  if (previewStarted && time >= parseTime(end.value)) stopPreview();
}, 100);

function move(field, value, seek = false) {
  clearNotice();
  stopPreview();
  const previous = selection()?.seconds ?? 10;
  const limit = length || 2147483647;
  const isStart = field === start;
  const point = Math.max(isStart ? 0 : 1, Math.min(isStart ? limit - 1 : limit, value));
  field.value = formatTime(point);
  // Marking a distant point with "ici" should leave a usable range.
  if (isStart && point >= (parseTime(end.value) ?? 0)) end.value = formatTime(Math.min(point + previous, limit));
  if (!isStart && point <= (parseTime(start.value) ?? limit)) start.value = formatTime(Math.max(point - previous, 0));
  if (ready && seek) {
    player.pauseVideo();
    player.seekTo(Math.min(point, limit - 0.1), true);
  }
  render();
}

$('markStart').onclick = () => move(start, Math.floor(player.getCurrentTime()));
$('markEnd').onclick = () => move(end, Math.ceil(player.getCurrentTime()));
for (const button of presets) {
  button.onclick = () => move(end, (parseTime(start.value) ?? 0) + Number(button.dataset.seconds));
}
function step(field, delta) {
  const value = (parseTime(field.value) ?? 0) + delta;
  if (field === start && value >= parseTime(end.value)) return;
  if (field === end && value <= parseTime(start.value)) return;
  move(field, value, true);
}
for (const button of steps) {
  button.onclick = () => step($(button.dataset.field), Number(button.dataset.step));
}
for (const field of [start, end]) {
  field.addEventListener('focus', () => field.select());
  field.addEventListener('input', () => {
    stopPreview();
    clearNotice();
    render();
  });
  field.addEventListener('change', () => {
    const value = parseTime(field.value);
    if (value !== null) field.value = formatTime(value);
    render();
  });
  field.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') field.blur();
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      step(field, event.key === 'ArrowUp' ? 1 : -1);
    }
  });
}

function trackTime(event) {
  const bounds = track.getBoundingClientRect();
  return left + Math.round(Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)) * span);
}

for (const [i, handle] of handles.entries()) {
  handle.addEventListener('keydown', (event) => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    step(i ? end : start, ['ArrowRight', 'ArrowUp'].includes(event.key) ? 1 : -1);
  });
}

track.addEventListener('pointerdown', (event) => {
  if (!length || event.button !== 0 || drag) return;
  const field = event.target === handles[0] ? start : event.target === handles[1] ? end : null;
  if (!field) {
    stopPreview();
    player.seekTo(Math.min(trackTime(event), length - 0.1), true);
    return;
  }
  const initial = parseTime(field.value) ?? 0;
  drag = { field, initial, pointer: event.pointerId, x: event.clientX };
  track.setPointerCapture(event.pointerId);
  player.pauseVideo();
});
track.addEventListener('pointermove', (event) => {
  if (drag?.pointer !== event.pointerId) return;
  const delta = Math.round((event.clientX - drag.x) * span / track.getBoundingClientRect().width);
  const value = Math.max(left, Math.min(left + span, drag.initial + delta));
  const bounded = drag.field === start ? Math.min(value, (parseTime(end.value) ?? length) - 1)
    : Math.max(value, (parseTime(start.value) ?? 0) + 1);
  move(drag.field, bounded);
});
track.addEventListener('lostpointercapture', (event) => {
  if (drag?.pointer !== event.pointerId) return;
  const point = parseTime(drag.field.value);
  drag = null;
  render();
  if (ready && point !== null) player.seekTo(Math.min(point, length - 0.1), true);
});

async function copy(which) {
  const clip = selection();
  if (!clip || failed) return;
  stopPreview();
  if (ready) player.pauseVideo();
  clearNotice();
  const command = discordCommand(clip, which);
  const value = command ?? (which === 'url' ? clip.url : String(clip.seconds));
  try {
    await navigator.clipboard.writeText(value);
    if (command) {
      const next = which === '/msg' ? 'Ctrl+V, puis Tab si Discord propose plusieurs commandes.' : 'Ctrl+V puis Entrée pour l’envoi discret.';
      $('notice').textContent = which + ' copié avec le lien et la durée (' + clip.seconds + ' s). ' + next;
    } else {
      $('notice').textContent = which === 'url'
        ? 'Lien seul copié. Colle-le dans le champ « lien » de Discord.'
        : 'Durée copiée. Colle ' + clip.seconds + ' dans le champ « temps » de Discord.';
    }
    noticeTimer = setTimeout(clearNotice, 10000);
  } catch {
    $('fallback').hidden = false;
    $('fallback').value = value;
    $('fallback').select();
    $('notice').textContent = 'Appuie sur Ctrl+C pour copier la valeur sélectionnée.';
  }
}
$('copy').onclick = () => copy('/msg');
$('copyHidden').onclick = () => copy('/cmsg');
$('copyLink').onclick = () => copy('url');
$('copyTime').onclick = () => copy('time');
reset();
