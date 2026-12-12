// Only load YouTube when a clip arrives. The regular Vidstack provider discards
// the timestamp when it converts the watch URL to a YouTube video ID.
let apiPromise;

export function loadYouTubeApi() {
  if (globalThis.YT?.Player) return Promise.resolve(globalThis.YT);
  if (!apiPromise) {
    apiPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      const fail = () => {
        clearTimeout(timeout);
        script.remove();
        reject(new Error('YouTube IFrame API unavailable'));
      };
      const timeout = setTimeout(fail, 10000);
      globalThis.onYouTubeIframeAPIReady = () => {
        clearTimeout(timeout);
        resolve(globalThis.YT);
      };
      script.onerror = fail;
      script.src = 'https://www.youtube.com/iframe_api';
      document.head.appendChild(script);
    }).catch((err) => {
      apiPromise = null;
      throw err;
    });
  }
  return apiPromise;
}

export function playYouTubeClip(element, clip, { duration, volume, muteVideo, onStart, onBlocked, onDone }) {
  // The worker may have shortened the message to the server's maximum duration.
  // YouTube's "end" is absolute, whereas message.duration is relative to start.
  const limit = Number.isFinite(duration) && duration > 0 ? duration : 3600;
  const end = Math.min(clip.end ?? Infinity, clip.start + limit);
  let player;
  let ready = false;
  let started = false;
  let stopped = false;
  let timer = setTimeout(finish, 15000);

  function setVolume(value) {
    volume = value;
    if (!ready || stopped) return;
    if (muteVideo || volume === 0) player.mute();
    else {
      player.setVolume(Math.round(volume * 100));
      player.unMute();
    }
  }

  function destroy() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    player?.destroy();
  }

  function finish() {
    if (stopped) return;
    destroy();
    onDone();
  }

  loadYouTubeApi()
    .then((YT) => {
      if (stopped) return;
      const target = document.createElement('div');
      element.appendChild(target);
      player = new YT.Player(target, {
        width: '100%',
        height: '100%',
        videoId: clip.id,
        playerVars: {
          origin: location.origin,
          start: clip.start,
          end,
          controls: 0,
          playsinline: 1,
          disablekb: 1,
          rel: 0,
        },
        events: {
          onReady() {
            if (stopped) return;
            ready = true;
            // Apply the volume before playing so even the first frame honours mute.
            setVolume(volume);
            player.playVideo();
          },
          onStateChange({ data }) {
            if (stopped) return;
            if (data === YT.PlayerState.ENDED) finish();
            if (data !== YT.PlayerState.PLAYING || started) return;
            started = true;
            clearTimeout(timer);
            // Do not restart the budget if YouTube buffers and resumes.
            timer = setTimeout(finish, (end - clip.start) * 1000);
            onStart();
          },
          onAutoplayBlocked() {
            if (stopped) return;
            onBlocked();
            finish();
          },
          onError: finish,
        },
      });
    })
    .catch(finish);

  return { setVolume, destroy };
}
