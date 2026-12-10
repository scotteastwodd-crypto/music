'use strict';
// Управление из шторки и с экрана блокировки (Android). Сам звук играет в приложении,
// а Android получает название, обложку и состояние и присылает нажатия кнопок обратно.

let mediaKey = '';
let mediaArtFor = null;

const toBase64 = (blob) => new Promise((ok) => {
  const reader = new FileReader();
  reader.onload = () => ok(String(reader.result).split(',')[1]);
  reader.onerror = () => ok(null);
  reader.readAsDataURL(blob);
});

// отправляем по очереди, чтобы старое состояние не пришло после нового
let mediaQueue = Promise.resolve();
function updateMedia(force = false) {
  if (notLoaded()) return; // после перезапуска уведомление появится, когда включат музыку
  if (window.desktop?.media) return updateTaskbar();
  if (!window.Capacitor?.isNativePlatform?.()) return;
  mediaQueue = mediaQueue.then(() => sendMedia(force)).catch(console.error);
}

async function sendMedia(force) {
  const track = byId(current);
  if (!track) return;
  const art = mediaArtFor !== track.id ? (track.cover && await toBase64(track.cover)) || '' : undefined;
  const data = {
    title: track.title, artist: track.artist, playing: !audio.paused,
    position: Math.round((audio.currentTime || 0) * 1000), duration: Math.round((audio.duration || track.duration || 0) * 1000),
  };
  const key = `${track.id} ${data.playing} ${data.duration}`;
  if (!force && key === mediaKey && art === undefined) return;
  mediaKey = key;
  if (art !== undefined) {
    data.art = art;
    mediaArtFor = track.id;
  }
  await window.Capacitor.nativePromise('Media', 'update', data);
}

// программа для Windows: кнопки на панели задач, миниплеер в углу экрана и статус в Discord
const overlayCorner = () => localStorage.overlay || 'top-left';
const discordOn = () => localStorage.discord === 'on';
const discordCovers = new Map(); // трек → адрес обложки в интернете (Discord берёт картинку только по ссылке)
function updateTaskbar() {
  const track = byId(current);
  if (!track) return;
  const state = {
    id: track.id, title: track.title, artist: track.artist, playing: !audio.paused, corner: overlayCorner(), discord: discordOn(),
    coverUrl: discordCovers.get(track.id) || '',
  };
  const key = JSON.stringify(state);
  if (key === mediaKey) return;
  mediaKey = key;
  state.position = audio.currentTime || 0;
  state.duration = audio.duration || track.duration || 0;
  const send = (cover) => window.desktop.media(cover === undefined ? state : { ...state, cover });
  if (mediaArtFor === track.id) return send();
  mediaArtFor = track.id;
  send('');
  if (track.cover) toBase64(track.cover).then((data) => { if (current === track.id && data) send(`data:${track.cover.type || 'image/jpeg'};base64,${data}`); });
  if (discordOn() && !discordCovers.has(track.id) && navigator.onLine) {
    discordCovers.set(track.id, '');
    findCovers(track, { quick: true }).then((found) => {
      if (!sureCover(found[0])) return;
      discordCovers.set(track.id, found[0].thumb || found[0].url);
      if (current === track.id) { mediaKey = ''; updateTaskbar(); }
    }).catch(() => {});
  }
}
// позиция для Discord: после перемотки
addEventListener('DOMContentLoaded', () => audio.addEventListener('seeked', () => { if (window.desktop?.media && discordOn()) { mediaKey = ''; updateTaskbar(); } }));

function stopMedia() {
  window.desktop?.media?.(null);
  mediaKey = '';
  mediaArtFor = null;
  if (window.Capacitor?.isNativePlatform?.()) window.Capacitor.nativePromise('Media', 'stop', {}).catch(console.error);
}

window.desktop?.onMediaAction?.((name) => window.onMediaAction(name));

// Продолжить с паузы. После звонка или чужого видео система могла выгрузить файл из плеера
// или приостановить звук: тогда открываем трек заново с того же места.
async function resumePlayback() {
  if (notLoaded()) return continueSession();
  if (!current) return;
  try {
    await graph?.context.resume();
    await audio.play();
  } catch (e) {
    console.warn('Плеер не продолжил, открываю трек заново', e);
    await play(current, null, true, { at: audio.currentTime || 0 });
  }
  setTimeout(() => {
    if (graph && graph.context.state !== 'running' && !audio.paused) graph.context.resume().catch(() => {});
    updateMedia(true); // уведомление показывает, играет ли на самом деле
  }, 800);
}

// вызывается из Android и с панели задач Windows
window.onMediaAction = (name, value) => {
  if (name === 'play') resumePlayback();
  if (name === 'pause') audio.pause();
  if (name === 'next') step(1);
  if (name === 'prev') step(-1);
  if (name === 'seek') audio.currentTime = value / 1000;
};
