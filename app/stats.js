'use strict';
// «Часто слушаю» и «Недавно играли»: трек засчитывается, когда прослушан хотя бы 30 секунд (или половина, если он короче).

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

const topTracks = () => tracks.filter((t) => t.plays > 0).sort((a, b) => b.plays - a.plays || (b.lastPlayed || 0) - (a.lastPlayed || 0)).slice(0, 50);
const recentTracks = () => tracks.filter((t) => t.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 50);

function statsScreen(ids) {
  const top = view.name === 'top';
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'home' })), el('h1', { textContent: top ? 'Часто слушаю' : 'Недавно играли' })),
    el('div', { className: 'sub hint', textContent: top ? 'Сверху — то, что ты включаешь чаще всего. Трек засчитывается после 30 секунд.' : 'Последние 50 треков, которые ты слушал, сверху — самые свежие.' }),
    ids.length > 0 && el('div', { className: 'bar playlist-bar' },
      el('button', { className: 'big-play', title: 'Играть', onclick: () => startList(ids) }, icon('play')),
      ids.length > 1 && iconButton('shuffle', 'Перемешать и играть', () => shufflePlay(ids), 'round'),
      iconButton('more', 'Ещё', (e) => { e.stopPropagation(); openMenu([['Поделиться плейлистом (файлом)', () => sharePlaylist({ name: top ? 'Часто слушаю' : 'Недавно играли' }, ids)]], e.currentTarget); }, 'round')),
    ids.length ? trackList(ids, top ? { plays: true } : {}) : empty('Пока пусто. Послушай что-нибудь — и здесь появятся треки.'),
  ];
}
