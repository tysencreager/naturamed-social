// Media viewers: a swipeable carousel, a single image, and a reel player
// with a scrub bar that shows where timestamped notes sit.

import { h, icon, fmtClock, clear } from './dom.js';

export function ratioOf(media, fallback) {
  if (media && media.width && media.height) return media.width / media.height;
  return fallback;
}

// A first-frame thumbnail for a video (poster if we have one).
export function thumbFor(media, { alt = '' } = {}) {
  if (!media) return h('div', { class: 'thumb-empty' }, icon('static', 28));
  if (media.kind === 'video') {
    if (media.poster) return h('img', { src: media.poster, alt, decoding: 'async' });
    const video = h('video', { src: `${media.url}#t=0.1`, muted: true, preload: 'metadata', playsinline: true, tabindex: '-1' });
    video.setAttribute('aria-label', alt);
    return video;
  }
  return h('img', { src: media.url, alt, decoding: 'async' });
}

/* ---------- carousel (also used for a single image) ---------- */

export function createCarousel(mediaList, { label = 'Post' } = {}) {
  const listeners = new Set();
  let index = 0;
  const many = mediaList.length > 1;

  const slides = mediaList.map((media, i) => {
    const alt = many ? `${label}, slide ${i + 1} of ${mediaList.length}` : label;
    const content =
      media.kind === 'video'
        ? h('video', { src: media.url, poster: media.poster || undefined, controls: true, playsinline: true, preload: 'metadata' })
        : h('img', { src: media.url, alt, loading: i < 2 ? 'eager' : 'lazy', decoding: 'async', draggable: false });
    return h('div', { class: 'slide', role: 'group', 'aria-roledescription': 'slide', 'aria-label': alt }, content);
  });

  const track = h('div', { class: 'carousel-track', tabindex: '0', 'aria-label': `${label} slides` }, slides);
  const counter = h('div', { class: 'carousel-counter', 'aria-hidden': 'true' });
  const prev = h('button', { class: 'carousel-nav carousel-prev', type: 'button', 'aria-label': 'Previous slide', onclick: () => goTo(index - 1) }, icon('chevronLeft'));
  const next = h('button', { class: 'carousel-nav carousel-next', type: 'button', 'aria-label': 'Next slide', onclick: () => goTo(index + 1) }, icon('chevronRight'));
  const dots = h('div', { class: 'carousel-dots' });
  const dotEls = mediaList.map((_, i) =>
    h('button', { class: 'dot', type: 'button', 'aria-label': `Go to slide ${i + 1}`, onclick: () => goTo(i) }),
  );
  if (many) dots.append(...dotEls);

  const el = h('div', { class: `carousel${many ? '' : ' is-single'}` }, track, many && prev, many && next);

  function paint() {
    counter.textContent = `${index + 1} / ${mediaList.length}`;
    prev.disabled = index === 0;
    next.disabled = index === mediaList.length - 1;
    dotEls.forEach((dot, i) => {
      dot.classList.toggle('is-active', i === index);
      if (i === index) dot.setAttribute('aria-current', 'true');
      else dot.removeAttribute('aria-current');
    });
  }

  function goTo(i, { instant = false } = {}) {
    const target = Math.max(0, Math.min(mediaList.length - 1, i));
    track.scrollTo({ left: target * track.clientWidth, behavior: instant ? 'instant' : 'smooth' });
  }

  let frame = 0;
  track.addEventListener('scroll', () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      const width = track.clientWidth || 1;
      const current = Math.round(track.scrollLeft / width);
      if (current !== index) {
        index = current;
        slides.forEach((slide, i) => {
          const video = slide.querySelector('video');
          if (video && i !== index) video.pause();
        });
        paint();
        listeners.forEach((fn) => fn(index));
      }
    });
  });
  track.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowRight') (event.preventDefault(), goTo(index + 1));
    if (event.key === 'ArrowLeft') (event.preventDefault(), goTo(index - 1));
  });
  paint();

  return {
    el,
    dots,
    counter: many ? counter : null,
    count: mediaList.length,
    getIndex: () => index,
    getMedia: () => mediaList[index],
    goTo,
    onChange: (fn) => listeners.add(fn),
    // Rings the dots of slides that have open notes.
    setMarkers(indexes) {
      dotEls.forEach((dot, i) => dot.classList.toggle('has-note', indexes.includes(i)));
    },
  };
}

/* ---------- reel player ---------- */

export function createReelPlayer(media, { label = 'Reel' } = {}) {
  const listeners = new Set();
  const video = h('video', {
    src: media.url,
    poster: media.poster || undefined,
    playsinline: true,
    preload: 'metadata',
    loop: true,
  });
  video.setAttribute('aria-label', label);

  const bigPlay = h('button', { class: 'reel-bigplay', type: 'button', 'aria-label': 'Play' }, icon('play', 34));
  const playBtn = h('button', { class: 'reel-btn', type: 'button', 'aria-label': 'Play' }, icon('play', 18));
  const muteBtn = h('button', { class: 'reel-btn', type: 'button', 'aria-label': 'Mute' }, icon('volume', 18));
  const time = h('span', { class: 'reel-time' }, '0:00');
  const total = h('span', { class: 'reel-time reel-total' }, media.duration ? fmtClock(media.duration) : '0:00');
  const seek = h('input', { class: 'reel-seek', type: 'range', min: '0', max: '1000', value: '0', step: '1', 'aria-label': 'Scrub through the video' });
  const markers = h('div', { class: 'reel-markers', 'aria-hidden': 'true' });
  const error = h('div', { class: 'reel-error', hidden: true });

  // Controls sit under the video so nothing covers the frame being reviewed.
  const controls = h('div', { class: 'reel-controls' }, playBtn, time, h('div', { class: 'reel-bar' }, seek, markers), total, muteBtn);
  const el = h('div', { class: 'reel' }, video, bigPlay, error);

  const duration = () => (Number.isFinite(video.duration) && video.duration > 0 ? video.duration : media.duration || 0);
  let markerTimes = [];
  let scrubbing = false;

  function paintMarkers() {
    clear(markers);
    const d = duration();
    if (!d) return;
    for (const t of markerTimes) {
      const dot = h('span', { class: 'reel-marker' });
      dot.style.setProperty('--at', `${Math.min(100, (t / d) * 100)}%`);
      markers.append(dot);
    }
  }

  function paint() {
    const d = duration();
    const playing = !video.paused && !video.ended;
    el.classList.toggle('is-playing', playing);
    if (playing) el.classList.add('has-started');
    for (const btn of [playBtn, bigPlay]) btn.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    playBtn.replaceChildren(icon(playing ? 'pause' : 'play', 18));
    muteBtn.replaceChildren(icon(video.muted ? 'mute' : 'volume', 18));
    muteBtn.setAttribute('aria-label', video.muted ? 'Unmute' : 'Mute');
    time.textContent = fmtClock(video.currentTime);
    if (d) total.textContent = fmtClock(d);
    if (!scrubbing && d) seek.value = String(Math.round((video.currentTime / d) * 1000));
    seek.style.setProperty('--fill', `${d ? (video.currentTime / d) * 100 : 0}%`);
  }

  const toggle = () => (video.paused ? video.play().catch(() => {}) : video.pause());
  bigPlay.addEventListener('click', toggle);
  playBtn.addEventListener('click', toggle);
  video.addEventListener('click', toggle);
  muteBtn.addEventListener('click', () => {
    video.muted = !video.muted;
    paint();
  });
  seek.addEventListener('input', () => {
    scrubbing = true;
    const d = duration();
    if (d) video.currentTime = (Number(seek.value) / 1000) * d;
  });
  seek.addEventListener('change', () => (scrubbing = false));
  for (const type of ['play', 'pause', 'timeupdate', 'volumechange', 'seeked']) video.addEventListener(type, paint);
  video.addEventListener('timeupdate', () => listeners.forEach((fn) => fn(video.currentTime)));
  video.addEventListener('loadedmetadata', () => (paint(), paintMarkers()));
  video.addEventListener('error', () => {
    error.hidden = false;
    error.textContent = 'This video will not play in this browser. Try opening the link in Safari, or ask for an MP4 version.';
    el.classList.add('has-error');
    controls.hidden = true;
  });
  paint();

  return {
    el,
    controls,
    getTime: () => video.currentTime || 0,
    pause: () => video.pause(),
    seek(t) {
      el.classList.add('has-started');
      video.pause();
      video.currentTime = Math.max(0, Math.min(duration() || t, t));
      paint();
    },
    onTime: (fn) => listeners.add(fn),
    setMarkers(times) {
      markerTimes = times;
      paintMarkers();
    },
    destroy() {
      video.pause();
      video.removeAttribute('src');
      video.load();
    },
  };
}
