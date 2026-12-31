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

async function coverForNotification(blob) {
  try {
    const picture = await createImageBitmap(blob);
    const side = Math.min(picture.width, picture.height), out = Math.min(512, side);
    const canvas = Object.assign(document.createElement('canvas'), { width: out, height: out });
    canvas.getContext('2d').drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, out, out);
    picture.close();
    return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
  } catch {
    return blob.size < 400000 ? toBase64(blob) : null;
  }
}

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
  // в шторку уходит уменьшенная обложка: оригинал бывает на несколько мегабайт, и передача его в Android подвешивала приложение
  const art = mediaArtFor !== track.id ? (track.cover && await coverForNotification(track.cover)) || '' : undefined;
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

// программа для Windows: кнопки на панели задач и миниплеер в углу экрана
const overlayCorner = () => localStorage.overlay || 'top-left';
const overlaySeconds = () => Number(localStorage.overlayTime) || 6;
// Цвета текущей темы: плашка в углу выглядит так же, как само приложение
function overlayTheme() {
  const root = document.documentElement;
  const probe = (prop, value) => {
    const node = document.createElement('i');
    node.style.cssText = `position:fixed;visibility:hidden;${prop}:${value}`;
    document.body.append(node);
    const result = getComputedStyle(node)[prop === 'color' ? 'color' : 'backgroundColor'];
    node.remove();
    return result;
  };
  const backdrop = theme() === 'classic' ? probe('background-color', 'var(--panel)') : probe('background-color', 'var(--player)');
  const under = getComputedStyle(document.querySelector('#backdrop') || root).backgroundColor;
  return {
    name: theme(), bg: backdrop, under,
    accent: probe('color', 'var(--accent)'), muted: probe('color', 'var(--muted)'),
  };
}

// Миниплееру хватает маленькой картинки. Обложки синглов бывают по несколько мегабайт — такие до него не доходили.
async function smallCover(blob) {
  try {
    const picture = await createImageBitmap(blob);
    const side = Math.min(picture.width, picture.height);
    const canvas = Object.assign(document.createElement('canvas'), { width: 192, height: 192 });
    canvas.getContext('2d').drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, 192, 192);
    picture.close();
    return canvas.toDataURL('image/jpeg', 0.85);
  } catch {
    return null;
  }
}

function updateTaskbar() {
  const track = byId(current);
  if (!track) return;
  const state = {
    id: track.id, title: track.title, artist: track.artist, playing: !audio.paused, corner: overlayCorner(), showFor: overlaySeconds(), games: ['show', 'hide'].includes(localStorage.overlayGames) ? localStorage.overlayGames : 'auto',
    theme: overlayTheme(),
  };
  const key = JSON.stringify(state);
  if (key === mediaKey) return;
  mediaKey = key;
  const send = (cover) => window.desktop.media(cover === undefined ? state : { ...state, cover });
  if (mediaArtFor === track.id) return send();
  mediaArtFor = track.id;
  send('');
  if (track.cover) smallCover(track.cover).then((data) => { if (current === track.id && data) send(data); });
}

function stopMedia() {
  window.desktop?.media?.(null);
  mediaKey = '';
  mediaArtFor = null;
  if (window.Capacitor?.isNativePlatform?.()) window.Capacitor.nativePromise('Media', 'stop', {}).catch(console.error);
}

window.desktop?.onMediaAction?.((name) => window.onMediaAction(name));
// Fn+F6/F7/F8 на ПК (простые F6–F8 можно выключить в настройках)
const fKeys = () => localStorage.fKeys !== '0';
window.desktop?.hotkeys?.(fKeys());

// Продолжить с паузы. После звонка или чужого видео система могла выгрузить файл из плеера
// или приостановить звук: тогда открываем трек заново с того же места.
async function resumePlayback() {
  if (notLoaded()) return continueSession();
  if (!current) return;
  // не ждём: после звонка в фоне resume() у Web Audio может не ответить вообще, и до play() дело не доходило
  graph?.context.resume().catch(() => {});
  const at = audio.currentTime || 0;
  try {
    await Promise.race([audio.play(), new Promise((_, fail) => setTimeout(() => fail(new Error('play() не отвечает')), 2000))]);
  } catch (e) {
    console.warn('Плеер не продолжил, открываю трек заново', e);
    await play(current, null, true, { at });
  }
  const id = current;
  setTimeout(async () => {
    if (graph && graph.context.state !== 'running' && !audio.paused) graph.context.resume().catch(() => {});
    // «играет», а время стоит: система отобрала звук насовсем, открываем трек заново с того же места
    if (current === id && !audio.paused && !audio.ended && (audio.currentTime || 0) === at) {
      await play(current, null, true, { at }).catch(console.error);
    }
    updateMedia(true); // уведомление показывает, играет ли на самом деле
  }, 800);
}

// вызывается из Android и с панели задач Windows
window.onMediaAction = (name, value) => {
  if (name === 'play') resumePlayback();
  if (name === 'pause') audio.pause();
  if (name === 'toggle') { if (notLoaded() || audio.paused) resumePlayback(); else audio.pause(); }
  if (name === 'next') step(1);
  if (name === 'prev') step(-1);
  if (name === 'seek') audio.currentTime = value / 1000;
};
