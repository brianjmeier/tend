const sizes = { xs: [14, 10], sm: [20, 13], md: [30, 15], lg: [44, 24] };
function slot(name) {
  const [box, glyph] = sizes[name];
  const span = document.createElement('span');
  span.className = 'slot';
  span.style.cssText = `--box:${box}px;--glyph:${glyph}px;--video:${glyph * 4.4 / 2.4}px`;
  span.innerHTML = '<video data-src="../paper-A.mp4" muted loop playsinline aria-hidden="true"></video><img src="static-leaf.svg" alt="" aria-hidden="true">';
  return span;
}
for (const [name, [box, glyph]] of Object.entries(sizes)) {
  const cell = document.createElement('div');
  cell.className = 'cell';
  cell.append(slot(name));
  const text = document.createElement('small');
  text.textContent = `${name.toUpperCase()} · ${box}px box / ${glyph}px glyph`;
  cell.append(text);
  document.querySelector('#sizes').append(cell);
}
for (const element of document.querySelectorAll('[data-slot]')) element.replaceWith(slot(element.dataset.slot));
const videos = [...document.querySelectorAll('video')];
const reduced = document.querySelector('#reduced');
const pause = document.querySelector('#pause');
const status = document.querySelector('#state');
const preference = matchMedia('(prefers-reduced-motion: reduce)');
let paused = false;
function play(video) {
  video.muted = true;
  video.play().catch(() => { status.textContent = 'Playback needs Resume'; });
}
function applyMode() {
  document.body.classList.toggle('reduced', reduced.checked);
  for (const video of videos) {
    video.pause();
    if (reduced.checked) {
      video.removeAttribute('src');
      video.load();
    } else {
      video.src = video.dataset.src;
      video.load();
      if (!paused) play(video);
    }
  }
  status.textContent = reduced.checked ? 'Static · videos unloaded' : paused ? 'Paused' : 'Looping · 9 seconds';
  pause.disabled = reduced.checked;
  document.querySelector('#seam').disabled = reduced.checked;
  document.querySelector('#pose').disabled = reduced.checked;
}
reduced.checked = preference.matches;
reduced.addEventListener('change', applyMode);
preference.addEventListener('change', event => { reduced.checked = event.matches; applyMode(); });
document.querySelector('#bounds').addEventListener('change', event => document.body.classList.toggle('bounds', event.target.checked));
pause.addEventListener('click', () => {
  paused = !paused;
  videos.forEach(video => paused ? video.pause() : play(video));
  pause.textContent = paused ? 'Resume' : 'Pause';
  status.textContent = paused ? 'Paused' : 'Looping · 9 seconds';
});
document.querySelector('#pose').addEventListener('input', event => {
  paused = true;
  videos.forEach(video => { video.pause(); if (video.readyState) video.currentTime = Number(event.target.value); });
  pause.textContent = 'Resume';
  status.textContent = `Paused · ${Number(event.target.value).toFixed(2)}s`;
});
document.querySelector('#seam').addEventListener('click', () => {
  paused = false;
  videos.forEach(video => { if (video.readyState) video.currentTime = 8.25; play(video); });
  pause.textContent = 'Pause';
  status.textContent = 'Playing across the loop join';
});
applyMode();
