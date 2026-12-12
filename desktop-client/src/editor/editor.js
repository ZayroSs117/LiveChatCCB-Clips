import { parseYouTubeUrl, formatTime, parseTime, parseClock, splitClock, makeClip, discordCommand, MAX_CLIP_SECONDS } from './youtubeClip.js';
import { loadYouTubeApi } from './youtubePlayback.js';

const $ = (id) => document.getElementById(id);
const start = { min: $('startMin'), sec: $('startSec') };
const end = { min: $('endMin'), sec: $('endSec') };
const duration = $('duration');
const fields = [start.min, start.sec, end.min, end.sec, duration];
const track = $('track');
const presets = [...document.querySelectorAll('[data-seconds]')];
const steps = [...document.querySelectorAll('[data-step]')];
const handles = [$('inHandle'), $('outHandle')];

let video = null;
let player = null;
let ready = false;
let length = 0;
let failed = false;
let manualOnly = false;
let previewing = false;
let previewStarted = false;
let loadTimer;
let noticeTimer;
let drag = null;
let fullTimeline = false;
let left = 0;
let span = 0;
let edited = false;
let byDuration = false;

function read(clock) {
  return parseClock(clock.min.value, clock.sec.value);
}

function write(clock, time) {
  [clock.min.value, clock.sec.value] = splitClock(time);
}

function readDuration() {
  return /^\d+$/.test(duration.value) ? Number(duration.value) : null;
}

// Keep the requested duration stable even while typing a multi-digit minute.
// Only direct edits of the end (or trimming on the timeline) change the span.
function syncEnd() {
  byDuration = true;
  const a = read(start);
  const seconds = readDuration();
  write(end, a !== null && seconds > 0 && seconds <= MAX_CLIP_SECONDS ? a + seconds : null);
}

function syncDuration() {
  byDuration = false;
  const a = read(start);
  const b = read(end);
  duration.value = a !== null && b !== null && b > a ? String(b - a) : '';
}

function selection() {
  return makeClip(video, read(start), read(end), length);
}

function showError(message) {
  const alert = $('error');
  // Keep the inputs still while a timestamp is partially typed.
  alert.classList.toggle('timing', Boolean(video && (!failed || manualOnly)));
  alert.textContent = message;
  alert.hidden = !message;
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
  const a = read(start);
  const b = read(end);
  const clip = selection();
  const canEdit = video && (!failed || manualOnly);
  for (const control of [...fields, ...steps]) control.disabled = !canEdit;
  for (const control of [$('markStart'), $('markEnd')]) control.disabled = !ready;
  $('preview').disabled = !ready || !clip;
  $('preview').querySelector('span').textContent = previewing ? 'Arrêter l’aperçu' : 'Lire l’extrait';
  $('preview').querySelector('use').setAttribute('href', previewing ? '#pause' : '#play');
  for (const id of ['copy', 'copyHidden', 'copyLink', 'copyTime']) $(id).disabled = !clip || !canEdit;
  $('seconds').textContent = clip?.seconds ?? '—';
  $('badge').textContent = clip ? formatTime(a) + ' → ' + formatTime(b) : '—';
  for (const button of presets) {
    button.setAttribute('aria-pressed', String(Number(button.dataset.seconds) === clip?.seconds));
    button.disabled = !canEdit || a === null || (length > 0 && a + Number(button.dataset.seconds) > length);
  }
  $('length').textContent = length ? formatTime(length) : '--:--';
  track.classList.toggle('inactive', !length || !ready);
  updateTimeline(a ?? 0, b ?? 0);
  for (const [i, handle] of handles.entries()) {
    const value = Math.min(length, (i ? b : a) ?? 0);
    handle.disabled = !length || !ready;
    handle.setAttribute('aria-valuemin', '0');
    handle.setAttribute('aria-valuemax', String(length));
    handle.setAttribute('aria-valuenow', String(value));
    handle.setAttribute('aria-valuetext', formatTime(value));
    const percent = span ? Math.max(0, Math.min(100, (value - left) * 100 / span)) : i * 100;
    track.style.setProperty(i ? '--out' : '--in', percent + '%');
  }
  for (const input of fields) input.removeAttribute('aria-invalid');
  if (!canEdit) return;
  const invalid = (inputs, message) => {
    for (const input of inputs) input.setAttribute('aria-invalid', 'true');
    showError(message);
  };
  const seconds = readDuration();
  if (byDuration && !(seconds > 0 && seconds <= MAX_CLIP_SECONDS)) {
    invalid([duration], 'Saisis une durée de 1 à 3 600 secondes.');
  } else if (a === null || b === null) {
    const clock = a === null ? start : end;
    if (parseClock('0', clock.sec.value) === null) invalid([clock.sec], 'Saisis les secondes de 0 à 59.');
    else invalid([clock.min], 'Saisis les minutes en chiffres entiers, à partir de 0.');
  } else if (length && a >= length) invalid([start.min, start.sec], 'Le début doit précéder la fin de la vidéo (' + formatTime(length) + ').');
  else if (b <= a) invalid([end.min, end.sec], 'Choisis une fin après le début du passage.');
  else if (length && b > length) invalid([end.min, end.sec], 'Le passage dépasse la fin de la vidéo (' + formatTime(length) + ').');
  else if (b - a > MAX_CLIP_SECONDS) invalid([duration], 'Choisis un extrait de 3 600 secondes maximum.');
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
  ready = failed = manualOnly = previewing = previewStarted = false;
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
  edited = false;
  write(start, 0);
  write(end, 10);
  syncDuration();
  $('clear').hidden = !$('url').value;
  showError('');
  render();
}

function fail(message, keepEditing = false) {
  clearTimeout(loadTimer);
  clearNotice();
  drag = null;
  ready = previewing = previewStarted = false;
  failed = true;
  manualOnly = keepEditing;
  player?.destroy();
  player = null;
  if (!keepEditing) length = 0;
  $('player').replaceChildren();
  $('placeholder').hidden = false;
  $('intro').textContent = keepEditing ? message : 'Aperçu indisponible';
  $('hint').textContent = keepEditing
    ? 'Tu peux régler et copier le passage. La lecture peut aussi échouer dans l’overlay. Clique sur « Charger » pour réessayer.'
    : 'Réessaie avec « Charger » ou choisis une autre vidéo.';
  $('cursor').hidden = true;
  showError(keepEditing ? '' : message);
  render();
}

function updateDuration() {
  const total = Math.ceil(player.getDuration());
  if (!Number.isFinite(total) || total < 1 || total === length) return;
  // Metadata may arrive only on first playback. Only shorten an automatic end.
  if (!length && !edited && video.end === null && video.start < total) {
    write(end, Math.min(total, video.start + 10));
    syncDuration();
  }
  length = total;
  render();
}

async function load() {
  const request = parseYouTubeUrl($('url').value);
  // Editing the URL resets video immediately. Retrying the player with the same
  // source should keep the selected timestamps, including a custom duration.
  if (request && request.id === video?.id && selection()) {
    request.start = read(start);
    request.end = read(end);
  }
  reset();
  if (!request) {
    showError('Colle un lien de vidéo YouTube valide et vérifie les temps de début et de fin.');
    return;
  }
  video = request;
  write(start, video.start);
  write(end, video.end ?? video.start + 10);
  syncDuration();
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
            if (data === 5) {
              fail('Aperçu indisponible · Erreur YouTube 5', true);
              return;
            }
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
    videoId: video.id, startSeconds: read(start), endSeconds: read(end),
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
  if (previewStarted && time >= read(end)) stopPreview();
}, 100);

function beginEdit() {
  clearNotice();
  stopPreview();
  edited = true;
}

function seekTo(point) {
  if (!ready || point === null || (length && point > length)) return;
  player.seekTo(length ? Math.min(point, length - 0.1) : point, true);
  player.pauseVideo();
}

function move(field, value, seek = false) {
  beginEdit();
  const previous = selection()?.seconds ?? 10;
  const limit = length || 2147483647;
  const isStart = field === start;
  const point = Math.max(isStart ? 0 : 1, Math.min(isStart ? limit - 1 : limit, value));
  write(field, point);
  // Marking a distant point with "ici" should leave a usable range.
  if (isStart && point >= (read(end) ?? 0)) write(end, Math.min(point + previous, limit));
  if (!isStart && point <= (read(start) ?? limit)) write(start, Math.max(point - previous, 0));
  syncDuration();
  if (seek) seekTo(point);
  render();
}

$('markStart').onclick = () => move(start, Math.floor(player.getCurrentTime()));
$('markEnd').onclick = () => move(end, Math.ceil(player.getCurrentTime()));
for (const button of presets) {
  button.onclick = () => move(end, read(start) + Number(button.dataset.seconds));
}
function step(field, delta) {
  const value = (read(field) ?? 0) + delta;
  if (field === start && value >= read(end)) return;
  if (field === end && value <= read(start)) return;
  move(field, value, true);
}
for (const button of steps) {
  button.onclick = () => step(button.dataset.field === 'start' ? start : end, Number(button.dataset.step));
}

for (const input of fields) {
  const clock = input === start.min || input === start.sec ? start : end;
  function applyEdit() {
    beginEdit();
    if (input === duration || (clock === start && (byDuration || readDuration() > 0))) syncEnd();
    else syncDuration();
    render();
  }
  input.addEventListener('focus', () => input.select());
  input.addEventListener('input', applyEdit);
  input.addEventListener('blur', () => {
    if (input !== duration && read(clock) !== null) write(clock, read(clock));
  });
  input.addEventListener('paste', (event) => {
    const text = event.clipboardData.getData('text/plain').trim();
    if (!/[:hms]/i.test(text)) return;
    const point = parseTime(text);
    if (point === null) return;
    event.preventDefault();
    if (input === duration) duration.value = String(point);
    else write(clock, point);
    applyEdit();
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === ':' && input === clock.min) {
      event.preventDefault();
      clock.sec.focus();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      stopPreview();
      seekTo(read(input === duration ? start : clock));
      input.blur();
    } else if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      const direction = event.key === 'ArrowUp' ? 1 : -1;
      if (input === duration) {
        duration.value = String(Math.max(1, Math.min(MAX_CLIP_SECONDS, (readDuration() ?? 0) + direction)));
      } else {
        const point = (read(clock) ?? 0) + direction * (input === clock.min ? 60 : 1);
        write(clock, Math.max(0, Math.min(point, (length || 2147483647) - (clock === start ? 1 : 0))));
      }
      applyEdit();
      input.select();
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
  if (!ready || !length || event.button !== 0 || drag) return;
  const field = event.target === handles[0] ? start : event.target === handles[1] ? end : null;
  if (!field) {
    stopPreview();
    player.seekTo(Math.min(trackTime(event), length - 0.1), true);
    return;
  }
  const initial = read(field) ?? 0;
  drag = { field, initial, pointer: event.pointerId, x: event.clientX };
  track.setPointerCapture(event.pointerId);
  player.pauseVideo();
});
track.addEventListener('pointermove', (event) => {
  if (drag?.pointer !== event.pointerId) return;
  const delta = Math.round((event.clientX - drag.x) * span / track.getBoundingClientRect().width);
  const value = Math.max(left, Math.min(left + span, drag.initial + delta));
  const bounded = drag.field === start ? Math.min(value, (read(end) ?? length) - 1)
    : Math.max(value, (read(start) ?? 0) + 1);
  move(drag.field, bounded);
});
track.addEventListener('lostpointercapture', (event) => {
  if (drag?.pointer !== event.pointerId) return;
  const point = read(drag.field);
  drag = null;
  render();
  if (ready && point !== null) player.seekTo(Math.min(point, length - 0.1), true);
});

async function copy(which) {
  const clip = selection();
  if (!clip || (failed && !manualOnly)) return;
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
