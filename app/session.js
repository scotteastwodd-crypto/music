'use strict';
// Где остановились: трек, место в нём и что играет дальше. После перезапуска продолжаем оттуда же.
// Включил другой плейлист или другой трек — запоминается уже он.

const SESSION_KEY = 'session';
let resumeAt = null; // место в треке, который ещё не загружен в плеер

function saveSession() {
  if (!db || audio.src.startsWith('data:')) return; // это короткая тишина, которой iPhone «будит» плеер
  if (!current) return localStorage.removeItem(SESSION_KEY);
  const time = audio.getAttribute('src') ? audio.currentTime || 0 : resumeAt || 0;
  localStorage.sessionTime = JSON.stringify({ id: current, t: time });
  localStorage[SESSION_KEY] = JSON.stringify({
    current,
    time,
    context, plan, position, userQueue, loops, modeKey, played: played.slice(-50),
  });
}

function restoreSession() {
  let saved;
  try { saved = JSON.parse(localStorage[SESSION_KEY] || 'null'); } catch { return; }
  if (!saved || !byId(saved.current)) return;
  const anchor = saved.plan?.[saved.position];
  context = (saved.context || []).filter(byId);
  plan = (saved.plan || []).filter(byId);
  position = plan.indexOf(anchor);
  loops = saved.loops ?? context.length > 1;
  modeKey = saved.modeKey || '';
  userQueue = (saved.userQueue || []).filter(byId);
  played = (saved.played || []).filter(byId);
  current = saved.current;
  const track = byId(current);
  // трек дослушан почти до конца — начинаем его заново
  let at = saved.time || 0;
  try { const st = JSON.parse(localStorage.sessionTime || 'null'); if (st && st.id === saved.current && st.t > 0) at = st.t; } catch { /* старая запись */ }
  resumeAt = at > (track.duration || Infinity) - 3 ? 0 : at;
  $('#time').textContent = fmt(resumeAt);
  $('#duration').textContent = fmt(track.duration);
  const part = track.duration ? resumeAt / track.duration : 0;
  $('#seek').value = part * 1000;
  $('#mini-line').style.width = `${part * 100}%`;
}

// Трек выбран, но в плеер ещё не загружен (после перезапуска): загружаем и играем с того же места.
const notLoaded = () => current && (!audio.getAttribute('src') || audio.src.startsWith('data:'));
const continueSession = () => play(current, null, true, { at: resumeAt || 0 });

// ---------- закладка в длинных треках (подкасты, сеты, аудиокниги) ----------
const BOOKMARK_FROM = 15 * 60;
const bookmarks = () => { try { return JSON.parse(localStorage.bookmarks || '{}'); } catch { return {}; } };
function bookmarkOf(id) {
  const t = byId(id);
  const at = bookmarks()[id];
  return t && t.duration >= BOOKMARK_FROM && at > 10 && at < t.duration - 30 ? at : 0;
}
function saveBookmark() {
  const t = byId(current);
  if (!t || t.duration < BOOKMARK_FROM || !audio.getAttribute('src') || audio.src.startsWith('data:')) return;
  const all = bookmarks();
  if (audio.currentTime > 10 && audio.currentTime < t.duration - 30) all[current] = Math.floor(audio.currentTime);
  else delete all[current];
  localStorage.bookmarks = JSON.stringify(all);
}

let savedAt = 0;
audio.addEventListener('timeupdate', () => {
  if (Date.now() - savedAt < 4000) return;
  savedAt = Date.now();
  saveSession();
  saveBookmark();
});
audio.addEventListener('pause', () => { saveSession(); saveBookmark(); });
audio.addEventListener('play', saveSession);
// раз в 5 секунд пишем только место в треке (маленькая запись), а не весь список очереди
setInterval(() => {
  if (audio.paused || document.hidden && !current) return;
  if (current && audio.getAttribute('src') && !audio.src.startsWith('data:')) localStorage.sessionTime = JSON.stringify({ id: current, t: audio.currentTime || 0 });
}, 5000);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveSession(); });
addEventListener('pagehide', () => { saveSession(); saveBookmark(); });

// ---------- кнопка «назад» на телефоне ----------
// Сначала закрываем открытое окно, плеер на весь экран или выбор треков, потом возвращаемся по экранам.
// Возвращает false, когда отступать некуда: тогда приложение просто сворачивается.
let viewHistory = [];

function rememberView(next) {
  const tabs = ['home', 'search', 'library'];
  if (tabs.includes(next.name)) {
    viewHistory = next.name === 'home' ? [] : [{ name: 'home' }];
  } else if (view.name !== next.name || view.id !== next.id) {
    viewHistory = [...viewHistory, view].slice(-30);
  }
}

window.handleBack = () => {
  const dialog = document.querySelector('dialog[open]');
  if (dialog) { dialog.close(); return true; }
  if (!$('#menu').hidden) { $('#menu').hidden = true; closePlaylistPopup(); return true; }
  if (document.body.classList.contains('full-player')) { closePlayer(); return true; }
  if (selecting) { stopSelecting(); return true; }
  while (viewHistory.length) {
    const previous = viewHistory.pop();
    if (previous.name === 'playlist' && !playlists.some((p) => p.id === previous.id)) continue;
    go(previous, true);
    return true;
  }
  if (view.name !== 'home') { go({ name: 'home' }, true); return true; }
  return false;
};

// ---------- «Продолжить слушать» на главной ----------
// Карточка с тем, что играло последним: нажал — и музыка продолжается с того же места.
function continueCard() {
  const t = byId(current);
  if (!t || !audio.paused) return null; // пока играет, есть плеер внизу
  const at = audio.getAttribute('src') && !audio.src.startsWith('data:') ? audio.currentTime || 0 : resumeAt || 0;
  const part = t.duration ? Math.min(1, at / t.duration) : 0;
  const line = el('div', { className: 'continue-line' });
  line.style.width = `${part * 100}%`;
  return el('button', { className: 'continue', onclick: () => { toggle(); setTimeout(render, 500); } },
    coverEl(coverUrl(t)),
    el('div', { className: 'meta' },
      el('div', { className: 'sub', textContent: 'Продолжить слушать' }),
      el('div', { className: 'title', textContent: t.title }),
      el('div', { className: 'sub', textContent: `${t.artist} · ${fmt(at)} из ${fmt(t.duration)}` })),
    el('span', { className: 'continue-play' }, icon('play')),
    line);
}
