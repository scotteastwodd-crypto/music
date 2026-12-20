'use strict';
// Плавный переход: за несколько секунд до конца трека следующий начинает играть тихо и набирает громкость,
// а конец текущего в это время затихает. Старый трек доигрывает второй, невидимый плеер.
// На iPhone выключено: там звук готовится заранее и играет без обработки в браузере.

const crossfadeSeconds = () => (IOS ? 0 : Number(localStorage.crossfade || 0));
let ghost = null; // { audio, gain, url }
let fading = false;
let ghostFor = '';

function ghostPlayer() {
  if (ghost) return ghost;
  const player = new Audio();
  player.preload = 'auto';
  const gain = graph.context.createGain();
  graph.context.createMediaElementSource(player).connect(gain).connect(graph.mix);
  ghost = { audio: player, gain, url: '' };
  return ghost;
}

// Заранее кладём во второй плеер конец текущего трека, чтобы в нужный момент он включился мгновенно.
async function prepareGhost() {
  if (!graph || ghostFor === current) return;
  const id = current;
  ghostFor = id;
  const file = await done(store('files').get(id));
  if (!file || id !== current) return;
  const g = ghostPlayer();
  if (g.url) URL.revokeObjectURL(g.url);
  g.url = URL.createObjectURL(file);
  g.audio.src = g.url;
  g.audio.currentTime = Math.max(0, audio.currentTime);
}

function stopGhost() {
  if (!ghost) return;
  ghost.gain.gain.cancelScheduledValues(0);
  ghost.gain.gain.value = 0;
  ghost.audio.pause();
}

function endFade() {
  fading = false;
  if (!graph) return;
  graph.fade.gain.cancelScheduledValues(0);
  graph.fade.gain.setTargetAtTime(1, graph.context.currentTime, 0.05);
}

async function startCrossfade(seconds) {
  fading = true;
  const { context, fade } = graph;
  const g = ghostPlayer();
  try {
    g.audio.currentTime = audio.currentTime;
    g.audio.playbackRate = audio.playbackRate;
    const now = context.currentTime;
    g.gain.gain.cancelScheduledValues(now);
    g.gain.gain.setValueAtTime(graph.total, now);
    g.gain.gain.linearRampToValueAtTime(0, now + seconds);
    await g.audio.play();
  } catch (e) {
    console.warn('Плавный переход не получился', e);
    stopGhost();
    fading = false;
    return;
  }
  ghostFor = '';
  // новый трек начинается с тишины и за то же время набирает громкость
  fade.gain.cancelScheduledValues(0);
  fade.gain.setValueAtTime(0, context.currentTime);
  fade.gain.linearRampToValueAtTime(1, context.currentTime + seconds);
  step(1, true);
  setTimeout(() => { stopGhost(); fading = false; }, seconds * 1000 + 300);
}

audio.addEventListener('timeupdate', () => {
  const seconds = crossfadeSeconds();
  if (!seconds || fading || !graph || audio.paused || repeatMode === 'one' || sleepAfterTrack) return;
  const length = audio.duration;
  if (!Number.isFinite(length) || length < seconds * 2 + 5) return;
  const left = length - (byId(current)?.trimEnd || 0) - audio.currentTime;
  if (left <= seconds + 6) prepareGhost();
  if (left > seconds || left < 0.5) return;
  if (sleepAt && Date.now() + left * 1000 >= sleepAt) return; // таймер сна выключит раньше
  if (!userQueue.some(byId) && !plan[position + 1] && repeatMode === 'off' && !loops && !continuePlaying()) return; // дальше ничего нет
  if (ghostFor !== current || !ghost?.url) return;
  startCrossfade(Math.min(seconds, left));
});
// поставили на паузу посреди перехода — оба замолкают
audio.addEventListener('pause', () => setTimeout(() => { if (fading && audio.paused) { stopGhost(); endFade(); } }, 400)); // смена трека тоже на миг ставит паузу

function crossfadeSelect() {
  const select = el('select', { className: 'pill' }, ...[0, 2, 4, 6, 8, 10, 12].map((s) => el('option', { value: s, textContent: s ? `Плавный переход: ${s} с` : 'Плавный переход: выключен' })));
  select.value = crossfadeSeconds();
  select.onchange = () => { localStorage.crossfade = select.value; applyVolume(); };
  return select;
}
