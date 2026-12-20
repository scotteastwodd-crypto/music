'use strict';
// «Часто слушаю», «Недавно играли», «Недавно добавленные» и «Давно не слушал».
// Трек засчитывается, когда прослушан хотя бы 30 секунд (или половина, если он короче).

let countedId = '';
let lastTime = 0;
addEventListener('DOMContentLoaded', () => audio.addEventListener('timeupdate', () => {
  const t = byId(current);
  if (!t) return;
  const at = audio.currentTime || 0;
  if (countedId === current && at < 2 && lastTime > 10) countedId = ''; // начали трек заново (повтор)
  lastTime = at;
  if (countedId === current) return;
  const length = audio.duration || t.duration || 0;
  if (at < Math.min(30, length * 0.5) || !length) return;
  countedId = current;
  t.plays = (t.plays || 0) + 1;
  t.lastPlayed = Date.now();
  saveTrack(t);
}));

const ONE_DAY = 86400e3;
const topTracks = () => tracks.filter((t) => t.plays > 0).sort((a, b) => b.plays - a.plays || (b.lastPlayed || 0) - (a.lastPlayed || 0)).slice(0, 50);
const recentTracks = () => tracks.filter((t) => t.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 50);
// добавлено за последние две недели, новые сверху
const freshTracks = () => tracks.filter((t) => t.added && Date.now() - t.added < 14 * ONE_DAY).sort((a, b) => b.added - a.added).slice(0, 100);
// не включал больше месяца (или не включал вовсе, а лежит давно); сверху те, что лежат дольше всех
const touched = (t) => t.lastPlayed || t.added || 0;
const forgottenTracks = () => tracks.filter((t) => touched(t) && Date.now() - touched(t) > 30 * ONE_DAY).sort((a, b) => touched(a) - touched(b)).slice(0, 100);

const SMART_LISTS = {
  top: ['Часто слушаю', 'Сверху — то, что ты включаешь чаще всего. Трек засчитывается после 30 секунд.', { plays: true }],
  recent: ['Недавно играли', 'Последние 50 треков, которые ты слушал, сверху — самые свежие.', {}],
  fresh: ['Недавно добавленные', 'Всё, что добавлено за последние две недели (до 100 треков), новые сверху.', { dates: true }],
  forgotten: ['Давно не слушал', 'Треки, которые ты не включал больше месяца. Сверху — те, что лежат дольше всех.', { dates: true }],
};

function statsScreen(ids) {
  const [name, hint, options] = SMART_LISTS[view.name] || SMART_LISTS.recent;
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'home' })), el('h1', { textContent: name })),
    el('div', { className: 'sub hint', textContent: hint }),
    ids.length > 0 && el('div', { className: 'bar playlist-bar' },
      el('button', { className: 'big-play', title: 'Играть', onclick: () => startList(ids) }, icon('play')),
      ids.length > 1 && iconButton('shuffle', 'Перемешать и играть', () => shufflePlay(ids), 'round'),
      iconButton('more', 'Ещё', (e) => {
        e.stopPropagation();
        openMenu([
          ['Сделать плейлистом', () => saveAsPlaylist(name, ids)],
          ['Поделиться плейлистом (файлом)', () => sharePlaylist({ name }, ids)],
        ], e.currentTarget);
      }, 'round')),
    ids.length ? trackList(ids, options) : empty('Пока пусто. Послушай что-нибудь — и здесь появятся треки.'),
  ];
}

// Подборку можно оставить себе обычным плейлистом
async function saveAsPlaylist(name, ids) {
  const p = { id: crypto.randomUUID(), name, tracks: [...ids], created: Date.now() };
  await savePlaylist(p);
  playlists.push(p);
  go({ name: 'playlist', id: p.id });
  toast(`Плейлист «${name}» создан`);
}
