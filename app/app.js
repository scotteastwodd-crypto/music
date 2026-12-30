'use strict';

const $ = (s) => document.querySelector(s);
const audio = new Audio();

// ---------- хранилище (IndexedDB) ----------
let db;
const done = (req) => new Promise((ok, fail) => {
  req.onsuccess = () => ok(req.result);
  req.onerror = () => fail(req.error);
});
const store = (name, mode = 'readonly') => db.transaction(name, mode).objectStore(name);

async function openDb() {
  const req = indexedDB.open(dbName, 1);
  req.onupgradeneeded = () => {
    req.result.createObjectStore('tracks', { keyPath: 'id' });
    req.result.createObjectStore('files'); // сами аудиофайлы, отдельно от описаний
    req.result.createObjectStore('playlists', { keyPath: 'id' });
  };
  db = await done(req);
}

// ---------- состояние ----------
let tracks = [];
let onDevice = new Set(); // id треков, чьи файлы лежат на этом устройстве
let playlists = [];
let view = { name: 'home' };
let current = null;
let query = '';
let selecting = null; // выбор нескольких треков: { target: id плейлиста или null, ids: Set }
const isPhone = () => matchMedia('(max-width: 760px)').matches;
const covers = new Map();

let byIdFor = null, byIdLen = -1, byIdMap = new Map();
const byId = (id) => {
  if (byIdFor !== tracks || byIdLen !== tracks.length) {
    byIdMap = new Map(tracks.map((t) => [t.id, t]));
    byIdFor = tracks;
    byIdLen = tracks.length;
  }
  const t = byIdMap.get(id);
  if (t && t.id === id) return t;
  // запасной путь: трек заменили на месте
  const found = tracks.find((x) => x.id === id);
  if (found) byIdMap.set(id, found);
  return found;
};
const liked = () => tracks.filter((t) => t.liked);

function coverUrl(t) {
  if (!t || !t.cover) return null;
  if (!covers.has(t.id)) covers.set(t.id, URL.createObjectURL(t.cover));
  return covers.get(t.id);
}

async function load() {
  onDevice = new Set(await done(store('files').getAllKeys()));
  // в хранилище мог попасть пустой или битый элемент (при синхронизации): один такой не должен ломать весь плеер
  tracks = (await done(store('tracks').getAll())).filter((t) => t && t.id).sort((a, b) => a.added - b.added);
  playlists = (await done(store('playlists').getAll())).filter((p) => p && p.id).map((p) => (Array.isArray(p.tracks) ? p : { ...p, tracks: [] })).sort(playlistOrder);
}

// отметка времени нужна синхронизации: побеждает более свежее изменение
const saveTrack = (t) => { t.updated = Date.now(); scheduleSync(); return done(store('tracks', 'readwrite').put(t)); };
// сначала закреплённые, дальше как человек расставил, новые — в конце
const playlistOrder = (a, b) => !!b.pinned - !!a.pinned
  || (a.position ?? Infinity) - (b.position ?? Infinity) || a.created - b.created;
const savePlaylist = (p) => { p.updated = Date.now(); scheduleSync(); return done(store('playlists', 'readwrite').put(p)); };

// ---------- чтение тегов MP3 (ID3v2.3 / 2.4) ----------
async function readTags(file) {
  const tags = {};
  const head = new Uint8Array(await file.slice(0, 10).arrayBuffer());
  if (String.fromCharCode(...head.slice(0, 3)) !== 'ID3' || head[3] < 3) return tags;
  const safe = (b, i) => (b[i] << 21) | (b[i + 1] << 14) | (b[i + 2] << 7) | b[i + 3];
  const plain = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  const body = new Uint8Array(await file.slice(10, 10 + safe(head, 6)).arrayBuffer());
  const encodings = ['windows-1251', 'utf-16', 'utf-16be', 'utf-8'];

  for (let i = 0; i + 10 <= body.length;) {
    const id = String.fromCharCode(...body.slice(i, i + 4));
    const size = head[3] === 4 ? safe(body, i + 4) : plain(body, i + 4);
    if (!/^[A-Z0-9]{4}$/.test(id) || size <= 0) break;
    const data = body.slice(i + 10, i + 10 + size);
    const enc = encodings[data[0]] || 'utf-8';
    if (id === 'TIT2' || id === 'TPE1') {
      const text = new TextDecoder(enc).decode(data.slice(1)).split('\0').filter(Boolean).join(', ');
      tags[id === 'TIT2' ? 'title' : 'artist'] = text.trim();
    } else if (id === 'APIC') {
      let p = data.indexOf(0, 1);
      const mime = new TextDecoder().decode(data.slice(1, p));
      p += 2; // конец строки и тип картинки
      if (data[0] === 1 || data[0] === 2) {
        while (p + 1 < data.length && (data[p] || data[p + 1])) p += 2;
        p += 2;
      } else {
        p = data.indexOf(0, p) + 1;
      }
      tags.cover = new Blob([data.slice(p)], { type: mime || 'image/jpeg' });
    }
    i += 10 + size;
  }
  return tags;
}

const readDuration = (file) => new Promise((ok) => {
  const probe = new Audio();
  const url = URL.createObjectURL(file);
  const finish = (value) => { URL.revokeObjectURL(url); ok(value); };
  probe.preload = 'metadata';
  probe.onloadedmetadata = () => finish(probe.duration);
  probe.onerror = () => finish(null);
  probe.src = url;
});

// ---------- видео ----------
const isVideo = (f) => f.type.startsWith('video/') || /\.(mp4|m4v|mov|webm)$/i.test(f.name);

// Из видео берём только звук и сразу сжимаем его, как обычный трек. Само видео не сохраняем.
async function videoToAudio(file) {
  try {
    return await toOpus(file, quality || 128);
  } catch (e) {
    console.error(e);
    return null;
  }
}

// ---------- сжатие ----------
let quality = Number(localStorage.quality ?? 128); // кбит/с, 0 = не сжимать
let compressing = false;

// Lossless сжимаем всегда, а MP3 и подобные — только если выигрыш заметный:
// повторное сжатие файла с низким битрейтом портит звук и почти не экономит место.
function worthCompressing(file, duration, coverSize = 0) {
  if (!quality || !duration) return false;
  const kbps = (file.size - coverSize) * 8 / duration / 1000;
  return kbps > quality * 1.4;
}

// Возвращает то, что надо сохранить: сжатую копию или исходный файл.
async function shrink(file, duration, coverSize) {
  if (!worthCompressing(file, duration, coverSize)) return file;
  try {
    const opus = await toOpus(file, quality);
    return opus && opus.size < file.size ? opus : file;
  } catch (e) {
    console.error(e);
    return file;
  }
}

const mb = (bytes) => `${(bytes / 1048576).toFixed(1)} МБ`;
const storedSize = (t) => t.storedSize ?? t.size;

async function compressExisting() {
  if (compressing) return toast('Сжатие уже идёт');
  const list = tracks.filter((t) => !t.compressed);
  if (!quality) return toast('Сначала выбери качество сжатия');
  if (!await ask('Сжать уже добавленные треки? Копии в приложении заменятся сжатыми, файлы на диске не изменятся.', '', false)) return;
  compressing = true;
  let count = 0, saved = 0;
  try {
    for (const [i, t] of list.entries()) {
      toast(`Сжимаю ${i + 1} из ${list.length}: ${t.title}`);
      const file = await done(store('files').get(t.id));
      if (!file) continue;
      const result = await shrink(file, t.duration, t.cover?.size);
      if (result === file || !byId(t.id)) continue; // не нужно или трек уже удалили
      await done(store('files', 'readwrite').put(result, t.id));
      saved += file.size - result.size;
      t.compressed = true;
      t.storedSize = result.size;
      await saveTrack(t);
      count++;
    }
  } finally {
    compressing = false;
  }
  render();
  toast(count ? `Сжато треков: ${count}, освободилось ${mb(saved)}` : 'Сжимать нечего');
}

function qualityControls() {
  const select = el('select', { className: 'pill', title: 'Качество новых треков' },
    ...[[128, 'Opus 128 (советую)'], [96, 'Opus 96 (меньше)'], [192, 'Opus 192 (максимум)'], [0, 'Без сжатия']]
      .map(([value, text]) => el('option', { value, textContent: text })));
  select.value = quality;
  select.onchange = () => { quality = Number(select.value); localStorage.quality = quality; };
  return [select, el('button', { className: 'pill', textContent: 'Сжать добавленные', onclick: compressExisting })];
}

// ---------- добавление файлов ----------
// «3423254325123412.mp3», «-60891_45.m4a» — так называют файлы мессенджеры
const isCodeName = (name) => /^(?:file[_ ]?)?[-\d_ .()]{6,}$/i.test(name.replace(/\.[^.]+$/, ''));

// quiet — тихий режим для загрузчика: без вопросов и сообщений, возвращает id добавленных (и уже бывших) треков
async function addFiles(fileList, { quiet = false } = {}) {
  const lists = quiet ? [] : [...fileList].filter(isPlaylistFile); // присланные плейлисты
  for (const file of lists) await importPlaylist(file);
  if (lists.length && lists.length === fileList.length) return;
  const files = [...fileList].filter((f) => f.type.startsWith('audio/') || isVideo(f) || /\.(mp3|flac|wav|ogg|opus|m4a|aac)$/i.test(f.name));
  if (!files.length) return quiet ? [] : toast('Среди файлов нет музыки');
  const target = !quiet && view.name === 'playlist' ? playlists.find((p) => p.id === view.id) : null;
  let added = 0, skipped = 0, failed = 0;
  const chosen = []; // всё, что человек сейчас выбрал: потом спросим, куда положить
  const unnamed = []; // без названия: имя файла из одних цифр и тегов нет

  for (const file of files) {
    try {
      let track = tracks.find((t) => t.fileName === file.name && t.size === file.size);
      if (track) {
        skipped++;
      } else {
        const duration = await readDuration(file);
        if (duration === null) { failed++; continue; }
        const tags = await readTags(file).catch(() => ({}));
        const base = cleanName(file.name.replace(/\.[^.]+$/, ''));
        const name = noTrackNumber(base) || base;
        const video = isVideo(file);
        if (!quiet && (video || worthCompressing(file, duration, tags.cover?.size))) toast(`${video ? 'Достаю звук из видео' : 'Сжимаю'}: ${file.name}`);
        const stored = video ? await videoToAudio(file) : await shrink(file, duration, tags.cover?.size);
        if (!stored) { failed++; continue; }
        const own = realArtist(tags.artist) || realArtist(file.meta?.artist);
        const fromFile = splitName(name, own);
        const tagTitle = stripName(tags.title) || stripName(file.meta?.title);
        const named = tagTitle ? splitName(tagTitle, own) : fromFile;
        named.artist ||= fromFile.artist || 'Неизвестный исполнитель';
        track = {
          compressed: stored !== file, storedSize: stored.size,
          id: crypto.randomUUID(),
          title: named.title,
          artist: named.artist,
          cover: tags.cover || file.meta?.cover || null,
          duration, fileName: file.name, size: file.size, liked: false, ...(video && { video: true }), added: Date.now() + added,
          ...(stored.level && { level: stored.level }),
        };
        await done(store('files', 'readwrite').put(stored, track.id));
        await saveTrack(track);
        tracks.push(track);
        onDevice.add(track.id);
        added++;
        if (!tags.title && !file.meta?.title && isCodeName(file.name)) unnamed.push(track.id);
      }
      chosen.push(track.id);
    } catch (e) {
      console.error(e);
      failed++;
    }
  }
  navigator.storage?.persist?.(); // просим браузер не удалять файлы при нехватке места
  if (quiet) return [...new Set(chosen)]; // перерисует и спросит про плейлист вызвавший
  render();
  if (added && view.name === 'home') scrollToNewest(); // новые треки внизу списка
  toast(`Добавлено: ${added}` + (skipped ? `, уже были: ${skipped}` : '') + (failed ? `, не открылись: ${failed}` : ''));
  if (unnamed.length <= 5) for (const id of unnamed) await editTrack(id, true);
  if (chosen.length) await askDestination([...new Set(chosen)], target?.id);
}

// Куда положить только что добавленное. Закрыть окно = оставить в общем списке.
function askDestination(ids, openId) {
  const dialog = el('dialog', { className: 'where' });
  const option = (text, run, className = '') => el('button', {
    className: `option ${className}`, textContent: text,
    onclick: async () => { dialog.close(); await run?.(); },
  });
  const addTo = (id) => async () => {
    const playlist = playlists.find((p) => p.id === id); // список мог обновиться, пока выбирали
    if (!playlist || !canAdd(playlist)) return;
    const fresh = ids.filter((x) => !playlist.tracks.includes(x));
    playlist.tracks.push(...fresh);
    await savePlaylist(playlist);
    render();
    toast(addedMessage(playlist, fresh.length, ids.length));
  };
  const open = playlists.find((p) => p.id === openId);
  dialog.append(
    el('p', { textContent: ids.length === 1 ? `Куда положить «${byId(ids[0]).title}»?` : `Куда положить треки (${ids.length})?` }),
    el('div', { className: 'options' }, ...[
      open && !isReader(open) && option(`В «${open.name}»`, addTo(open.id), 'accent'),
      option('Только в общий список', null, open ? '' : 'accent'),
      option('＋ Новый плейлист', () => createPlaylist(...ids)),
      ...playlists.filter((p) => p.id !== openId && !isReader(p)).map((p) => option(`В «${p.name}»`, addTo(p.id))),
    ].filter(Boolean)));
  dialog.onclose = () => setTimeout(() => dialog.remove(), 300);
  document.body.append(dialog);
  dialog.showModal();
}

// ---------- плеер ----------
// at — с какой секунды начать (продолжение после перезапуска)
async function play(id, list, back = false, { at = 0 } = {}) {
  const track = byId(id);
  if (!track) return;
  if (list) setContext(id, list);
  let file = await done(store('files').get(id));
  if (!file) {
    await withDrive(async () => { toast('Скачиваю с Диска…'); file = await fetchAudio(id); });
    if (!file) return;
  }
  if (audio.src) URL.revokeObjectURL(audio.src);
  remember(id, back);
  current = id;
  resumeAt = null;
  if (typeof flushForget === 'function') flushForget();
  audio.src = URL.createObjectURL(await sourceFor(id, file));
  // длинный трек продолжаем с места, где остановились; тишину в начале пропускаем
  let resumed = 0;
  if (!at && !back) resumed = at = bookmarkOf(id);
  if (!at && track.trimStart) at = track.trimStart;
  if (at) audio.currentTime = at;
  applyVolume();
  if (!isAndroidApp()) measureTrack(id, file);
  audio.play().catch((e) => { if (e?.name === 'AbortError' || e?.name === 'NotAllowedError' || !audio.error) return; toast('Не получилось воспроизвести файл'); }); // AbortError — трек сменили на лету, это не ошибка
  if (resumed) toastAction(`Продолжаю с ${fmt(resumed)}`, 'С начала', () => { audio.currentTime = track.trimStart || 0; });
  continuePlaying(); // последний в списке — сразу готовим продолжение
  saveSession();
  if ('mediaSession' in navigator) {
    const art = coverUrl(track);
    const show = (src) => { navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.artist, artwork: src ? [{ src, sizes: '512x512', type: track.cover?.type || 'image/jpeg' }] : [] }); };
    show(art);
    // экран блокировки iPhone не всегда видит картинки из памяти страницы — даём её «внутри ссылки»
    if (IOS && track.cover) blobToBase64(track.cover).then((data) => { if (current === track.id) show(`data:${track.cover.type || 'image/jpeg'};base64,${data}`); }).catch(() => {});
  }
  refreshPlaying();
}

// Сменился трек: меняем подсветку у строк и плеер, а не строим весь список заново (так легче и не лагает).
// Пока экран погашен, ничего не рисуем: обновим, когда вернёмся.
let needFullRender = false;
function refreshPlaying() {
  if (document.hidden) { needFullRender = true; return renderPlayer(); }
  if (selecting || ['top', 'recent', 'forgotten', 'queue', 'settings'].includes(view.name)) return render();
  document.querySelectorAll('#main .row.playing').forEach((r) => r.classList.remove('playing'));
  if (current) document.querySelector('#main .row[data-id="' + CSS.escape(current) + '"]')?.classList.add('playing');
  renderPlayer();
  renderQueuePanel();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && needFullRender) { needFullRender = false; render(); } });

function toggle() {
  if (notLoaded()) return continueSession();
  if (current) return audio.paused ? resumePlayback() : (typeof softPause === 'function' ? softPause() : audio.pause());
  const list = visibleIds();
  startList(list);
}

const durText = (s) => { const m = Math.round((s || 0) / 60); return m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`; };
const fmt = (s) => Number.isFinite(s) ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00';

// ---------- интерфейс ----------
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.filter(Boolean));
  return node;
}

function coverEl(url, fallback = '♪', extra = 'small') {
  const node = el('div', { className: `cover ${extra}`, textContent: url ? '' : fallback });
  if (url) node.style.backgroundImage = `url("${url}")`;
  return node;
}

function visibleIds() {
  // при добавлении «из загруженных» показываем всё, чего в плейлисте ещё нет
  if (selecting?.target) {
    const inside = playlists.find((p) => p.id === selecting.target)?.tracks || [];
    return tracks.filter((t) => !inside.includes(t.id)).map((t) => t.id);
  }
  if (view.name === 'liked') return likedIds();
  if (view.name === 'top') return topTracks().map((t) => t.id);
  if (view.name === 'recent') return recentTracks().map((t) => t.id);
  if (view.name === 'fresh') return freshTracks().map((t) => t.id);
  if (view.name === 'forgotten') return forgottenTracks().map((t) => t.id);
  if (view.name === 'playlist') {
    return (playlists.find((p) => p.id === view.id)?.tracks || []).filter(byId);
  }
  if (view.name === 'libsearch') {
    return smartFind(query);
  }
  return tracks.map((t) => t.id);
}

// ---------- значки ----------
const ICONS = {
  play: '<path d="M7 4.5v15l13-7.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M7 4h3.6v16H7zm6.4 0H17v16h-3.6z" fill="currentColor" stroke="none"/>',
  heart: '<path d="M12 20s-8-4.9-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6.100-8 11-8 11z"/>',
  heartFull: '<path d="M12 20s-8-4.9-8-11a4.500 4.500 0 0 1 8-2.8A4.500 4.500 0 0 1 20 9c0 6.100-8 11-8 11z" fill="currentColor"/>',
  more: '<path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="3.200"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  sync: '<path d="M20 11a8 8 0 0 0-14-4.500L4 9m0-5v5h5M4 13a8 8 0 0 0 14 4.500l2-2.500m0 5v-5h-5"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M16.500 16.500L21 21"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  share: '<circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="M8.3 10.7l7.4-4.4M8.3 13.3l7.4 4.4"/>',
  pin: '<path d="M9 4h6l-1 7 3 3H7l3-3zM12 14v6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  inOrder: '<path d="M4 6h10M4 12h10M4 18h7M19 5v13m0 0l-3-3m3 3l3-3"/>',
  reverse: '<path d="M4 6h7M4 12h10M4 18h10M19 19V6m0 0l-3 3m3-3l3 3"/>',
  shuffle: '<path d="M3 7h4l10 10h4M3 17h4l3-3M14 10l3-3h4M18 4l3 3-3 3M18 14l3 3-3 3"/>',
  repeat: '<path d="M4 12V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 12v3a3 3 0 0 1-3 3H4M7 21l-3-3 3-3"/>',
  repeatOne: '<path d="M4 12V9a3 3 0 0 1 3-3h13M17 3l3 3-3 3M20 12v3a3 3 0 0 1-3 3H4M7 21l-3-3 3-3M10.500 10.500l2-1.500v6"/>',
  queue: '<path d="M4 6h16M4 12h10M4 18h10M17 12.500v6l5-3z"/>',
  moon: '<path d="M20 14.500A8 8 0 0 1 9.500 4 8 8 0 1 0 20 14.500z"/>',
};

// меняет значок только когда он другой, чтобы кнопки не мигали
function setIcon(button, name) {
  if (button.dataset.icon === name) return;
  button.dataset.icon = name;
  button.replaceChildren(icon(name));
}

function icon(name) {
  const holder = document.createElement('span');
  holder.className = 'ico';
  holder.innerHTML = `<svg viewBox="0 0 24 24">${ICONS[name]}</svg>`; // только свои постоянные строки
  return holder;
}

const iconButton = (name, title, onclick, extra = '') => el('button', { className: `icon ${extra}`, title, onclick }, icon(name));
const pill = (text, onclick, name, extra = '') => el('button', { className: `pill ${extra}`, onclick }, name && icon(name), text);

// ---------- списки ----------
const addedAt = (t) => {
  const when = new Date(t.added);
  const thisYear = when.getFullYear() === new Date().getFullYear();
  return when.toLocaleString('ru', { day: 'numeric', month: 'short', ...(thisYear ? {} : { year: 'numeric' }), hour: '2-digit', minute: '2-digit' });
};
const datesInPlaylists = () => localStorage.datesInPlaylists === 'on';

// context — список, из которого играть (при поиске внутри плейлиста — весь плейлист)
let listShown = { key: '', count: 0 };
const LIST_STEP = 120;
const listKey = () => `${view.name}|${view.id || ''}|${typeof query === 'string' ? query : ''}`;
function showWholeList() { listShown = { key: listKey(), count: Infinity }; }

function trackList(ids, options = {}) {
  const key = listKey();
  if (listShown.key !== key) listShown = { key, count: 0 };
  const first = Math.min(ids.length, Math.max(listShown.count, LIST_STEP));
  listShown.count = first;
  const box = el('div', { className: 'tracks' }, ...ids.slice(0, first).map((id, i) => trackRow(id, i, ids, options)));
  if (first < ids.length) {
    let shown = first;
    const more = el('div', { className: 'list-more' });
    box.append(more);
    const watcher = new IntersectionObserver((entries) => {
      if (!entries.some((e) => e.isIntersecting)) return;
      const next = ids.slice(shown, shown + LIST_STEP);
      more.before(...next.map((id, k) => trackRow(id, shown + k, ids, options)));
      shown += next.length;
      if (listShown.key === key) listShown.count = shown;
      if (shown >= ids.length) { watcher.disconnect(); more.remove(); }
    }, { rootMargin: '1500px' });
    watcher.observe(more);
  }
  return box;
}

// в поиске найденные буквы выделяем
function hl(text) {
  const q = view.name === 'libsearch' ? String(query || '').trim() : '';
  if (!q || !text) return [text];
  const words = [...new Set(q.toLowerCase().split(/\s+/).filter((w) => w.length > 0))].map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return [text];
  const parts = String(text).split(new RegExp('(' + words.join('|') + ')', 'ig'));
  return parts.map((s, k) => (k % 2 === 1 ? el('mark', { textContent: s }) : s)).filter((s) => s !== '');
}

function trackRow(id, i, ids, { context = ids, dates = false, plays = false } = {}) {
  {
    const t = byId(id);
    const chosen = selecting?.ids.has(id);
    const like = iconButton(t.liked ? 'heartFull' : 'heart', 'В любимые', (e) => { e.stopPropagation(); toggleLike(id); }, t.liked ? 'on' : '');
    const more = iconButton('more', 'Ещё', (e) => { e.stopPropagation(); trackMenu(id, more); });
    const row = el('div', { className: 'row' + (id === current ? ' playing' : '') + (chosen ? ' chosen' : '') },
      el('span', { className: 'num', textContent: i + 1 }),
      coverEl(coverUrl(t)),
      el('div', { className: 'meta' },
        el('div', { className: 'title' }, ...hl(t.title)),
        el('div', { className: 'sub' },
          onDevice.has(id) && el('span', { className: 'saved', textContent: '⬇ ', title: 'Скачан на это устройство' }),
          ...hl(t.artist),
          dates && t.added && el('span', { className: 'when', textContent: ` · ${addedAt(t)}` }),
          whoAdded(id) && el('span', { className: 'when', textContent: ` · от ${whoAdded(id)}` }),
          plays && t.plays && el('span', { className: 'when', textContent: ` · ${t.plays} ${t.plays % 10 === 1 && t.plays % 100 !== 11 ? 'раз' : [2, 3, 4].includes(t.plays % 10) && ![12, 13, 14].includes(t.plays % 100) ? 'раза' : 'раз'}` }))),
      !selecting && like,
      !selecting && el('span', { className: 'len', textContent: fmt(t.duration) }),
      !selecting && more,
      selecting && el('span', { className: 'check' }, chosen && icon('check')));
    row.dataset.id = id;
    if (!touchPhone() && !selecting && view.name !== 'playlist') {
      row.draggable = true;
      row.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('application/x-mymusic-track', JSON.stringify([id]));
        e.dataTransfer.setData('text/plain', t.artist + ' — ' + t.title);
        e.dataTransfer.effectAllowed = 'copy';
        document.body.classList.add('drag-track');
      });
      row.addEventListener('dragend', () => document.body.classList.remove('drag-track'));
    }
    row.oncontextmenu = (e) => {
      if (selecting || touchPhone()) return;
      e.preventDefault();
      trackMenu(id, atMouse(e));
    };
    // долгое нажатие на телефоне открывает то же меню, что и «⋯» (в плейлистах оно занято перетаскиванием)
    if (touchPhone() && view.name !== 'playlist') {
      let timer = 0, sx = 0, sy = 0;
      const cancel = () => { clearTimeout(timer); timer = 0; };
      row.addEventListener('touchstart', (e) => {
        if (selecting || e.touches.length !== 1) return;
        sx = e.touches[0].clientX; sy = e.touches[0].clientY;
        timer = setTimeout(() => { timer = 0; row.dataset.held = '1'; navigator.vibrate?.(15); trackMenu(id, more); }, 550);
      }, { passive: true });
      row.addEventListener('touchmove', (e) => { if (timer && Math.hypot(e.touches[0].clientX - sx, e.touches[0].clientY - sy) > 10) cancel(); }, { passive: true });
      row.addEventListener('touchend', cancel); row.addEventListener('touchcancel', cancel);
    }
    row.onclick = () => {
      if (row.dataset.held) { delete row.dataset.held; return; }
      if (!selecting) return play(id, context);
      selecting.ids[chosen ? 'delete' : 'add'](id);
      render();
    };
    return row;
  }
}

const addButton = (extra = '') => pill('Добавить', () => $('#file-input').click(), 'plus', extra);
const syncButton = () => pill('Синхронизировать', syncNow, 'sync');

// круглая кнопка «скачать всё на устройство»; когда всё скачано — галочка
function downloadRound(ids) {
  const missing = ids.filter((id) => !onDevice.has(id)).length;
  return iconButton(missing ? 'down' : 'check', missing ? `Скачать на устройство (${missing})` : 'Всё скачано на это устройство',
    () => (missing ? downloadForOffline(ids) : toast('Все треки уже на этом устройстве')), `round${missing ? '' : ' done'}`);
}

function offlineButton(ids) {
  const missing = ids.filter((id) => !onDevice.has(id)).length;
  const text = missing ? `Скачать всё (${missing})` : ids.length ? 'Всё скачано' : 'Скачать всё';
  return pill(text, () => downloadForOffline(ids), !missing && ids.length ? 'check' : null);
}

// ---------- выбор нескольких треков ----------
function select(target = null) {
  selecting = { target, ids: new Set() };
  render();
}

const stopSelecting = () => { selecting = null; render(); };

// ---------- общие плейлисты: кто добавил и кому можно добавлять ----------
function whoAdded(id) {
  const p = view.name === 'playlist' ? playlists.find((x) => x.id === view.id) : null;
  if (!p?.share) return '';
  const t = byId(id);
  return t?.remote ? t.remote.by || 'друга' : 'тебя';
}

// владелец разрешил этому участнику только слушать
const isReader = (p) => p?.share?.role === 'member' && (p.share.readers || []).includes(p.share.manifest);

function canAdd(p) {
  if (!isReader(p)) return true;
  toast(`В «${p.name}» владелец разрешил только слушать`);
  return false;
}

// ---------- папки плейлистов ----------
const foldersClosed = () => { try { return JSON.parse(localStorage.foldersClosed || '[]'); } catch { return []; } };
const folderNames = () => [...new Set(playlists.map((p) => p.folder).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ru'));

function toggleFolder(name) {
  const closed = new Set(foldersClosed());
  if (closed.has(name)) closed.delete(name); else closed.add(name);
  localStorage.foldersClosed = JSON.stringify([...closed]);
  render();
}

async function setFolder(p, name) {
  p.folder = name || undefined;
  await savePlaylist(p);
  render();
  toast(name ? `«${p.name}» — в папке «${name}»` : `«${p.name}» вынесен из папки`);
}

function folderMenu(p, anchor) {
  openMenu([
    ...folderNames().map((name) => [`${p.folder === name ? '✓' : '\u2003'}  ${name}`, () => setFolder(p, name)]),
    ['＋  Новая папка…', async () => {
      const name = ((await ask('Название папки', '')) || '').trim();
      if (name) setFolder(p, name);
    }],
    p.folder && ['Вынести из папки', () => setFolder(p, '')],
  ], anchor);
}

function folderOptions(name, anchor) {
  const inside = () => playlists.filter((p) => p.folder === name);
  openMenu([
    ['Переименовать папку', async () => {
      const next = ((await ask('Название папки', name)) || '').trim();
      if (!next || next === name) return;
      for (const p of inside()) { p.folder = next; await savePlaylist(p); }
      if (foldersClosed().includes(name)) localStorage.foldersClosed = JSON.stringify(foldersClosed().map((x) => (x === name ? next : x)));
      render();
    }],
    ['Убрать папку (плейлисты останутся)', async () => {
      for (const p of inside()) { p.folder = undefined; await savePlaylist(p); }
      render();
    }],
  ], anchor);
}

function folderHead(name, count, open) {
  return el('div', { className: 'folder-head' },
    el('button', { className: 'folder-toggle', onclick: () => toggleFolder(name) },
      el('span', { className: 'arrow', textContent: open ? '▾' : '▸' }),
      el('span', { className: 'name', textContent: `📁 ${name}` }),
      el('span', { className: 'count', textContent: count })),
    iconButton('more', 'Папка', (e) => { e.stopPropagation(); folderOptions(name, e.currentTarget); }));
}

// Плейлисты по порядку; плейлисты одной папки собираются под одним заголовком — там, где стоит первый из них.
function withFolders(makeItem) {
  const out = [];
  const seen = new Set();
  for (const p of playlists) {
    if (!p.folder) { out.push(makeItem(p)); continue; }
    if (seen.has(p.folder)) continue;
    seen.add(p.folder);
    const inside = playlists.filter((x) => x.folder === p.folder);
    const open = !foldersClosed().includes(p.folder);
    out.push(folderHead(p.folder, inside.length, open));
    if (open) out.push(el('div', { className: 'folder-body' }, ...inside.map(makeItem)));
  }
  return out;
}

// Что сказать после добавления: треки, которые уже есть в плейлисте, второй раз не кладём
function addedMessage(playlist, fresh, total) {
  if (!fresh) return total > 1 ? `Все эти треки уже в «${playlist.name}»` : `Этот трек уже в «${playlist.name}»`;
  return `Добавлено в «${playlist.name}»` + (total > 1 ? `: ${fresh}` : '') + (total > fresh ? `, уже были: ${total - fresh}` : '');
}

async function addChosen(playlist) {
  if (!canAdd(playlist)) return;
  const added = [...selecting.ids].filter((id) => !playlist.tracks.includes(id));
  const total = selecting.ids.size;
  playlist.tracks.push(...added);
  await savePlaylist(playlist);
  selecting = null;
  go({ name: 'playlist', id: playlist.id });
  toast(addedMessage(playlist, added.length, total));
}

function selectionBar() {
  const target = playlists.find((p) => p.id === selecting.target);
  const confirm = el('button', { className: 'primary', textContent: target ? 'Добавить' : 'В плейлист…' });
  confirm.onclick = (e) => {
    e.stopPropagation();
    if (!selecting.ids.size) return toast('Сначала отметь треки');
    if (target) return addChosen(target);
    // то же окно, что «Добавить в плейлист» у трека: поиск, «Создать», список
    playlistSheet([...selecting.ids], () => { selecting = null; render(); });
  };
  return el('div', { className: 'selection' },
    pill('Отмена', stopSelecting),
    el('span', { textContent: `Выбрано: ${selecting.ids.size}` }),
    confirm,
    ...(target ? [] : chosenActions()));
}

function openMenu(items, anchor) {
  const menu = $('#menu');
  // '-' — черта между группами; лишние черты (в начале, в конце, подряд) убираем
  const list = items.filter(Boolean).filter((x, i, all) => x !== '-' || (i > 0 && i < all.length - 1 && all[i - 1] !== '-'));
  menu.replaceChildren(...list.map((item) => item === '-' ? el('hr')
    : el('button', { textContent: item[0], className: item[2] || '', onclick: () => { menu.hidden = true; item[1](); } })));
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(r.bottom, innerHeight - menu.offsetHeight - 8))}px`;
}

// ---------- экраны ----------
// своё фото плейлиста, а если его нет — обложка первого трека
const playlistImage = (p) => p.image || coverUrl(byId(p.tracks[0]));
const playlistCover = (p, extra = 'small') => coverEl(playlistImage(p), '♪', extra);

// Фото уменьшаем и кладём прямо в плейлист: так оно синхронизируется вместе с ним.
async function squarePhoto(file, size = 480) {
  const picture = await createImageBitmap(file);
  const side = Math.min(picture.width, picture.height);
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size });
  canvas.getContext('2d').drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, size, size);
  picture.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}

function pickPhoto(playlist) {
  const input = el('input', { type: 'file', accept: 'image/*' });
  input.onchange = async () => {
    try {
      const image = await squarePhoto(input.files[0]);
      const p = playlists.find((x) => x.id === playlist.id); // список мог обновиться, пока выбирали
      if (!p) return;
      p.image = image;
      await savePlaylist(p);
      render();
    } catch (e) {
      console.error(e);
      toast('Не получилось открыть эту картинку');
    }
  };
  input.click();
}

async function removePhoto(p) {
  p.image = null;
  await savePlaylist(p);
  render();
}
// ---------- порядок треков внутри плейлиста ----------
// Меняется сам плейлист (и синхронизируется). Прежний порядок помним на этом устройстве, чтобы вернуть.
const orderKey = (p) => `before:${p.id}`;

async function reorderPlaylist(p, tracksInOrder, message, undo = true) {
  const old = [...p.tracks];
  p.tracks = tracksInOrder;
  await savePlaylist(p);
  followOrder(p.tracks);
  render();
  if (!undo) return toast(message);
  toastAction(message, 'Отменить', () => {
    if (localStorage[orderKey(p)] === JSON.stringify(old)) delete localStorage[orderKey(p)];
    // то, что успели добавить за это время, остаётся в конце
    return reorderPlaylist(p, [...old.filter((id) => p.tracks.includes(id)), ...p.tracks.filter((id) => !old.includes(id))], 'Порядок вернул', false);
  });
}

function sortPlaylist(p, anchor) {
  const change = (tracksInOrder, message) => {
    localStorage[orderKey(p)] ||= JSON.stringify(p.tracks);
    return reorderPlaylist(p, tracksInOrder, message);
  };
  const by = (...fields) => [...p.tracks].sort((a, b) => {
    const x = byId(a);
    const y = byId(b);
    if (!x || !y) return !x - !y; // ещё не пришедшие с Диска остаются в конце
    for (const field of fields) {
      const diff = String(x[field] || '').localeCompare(String(y[field] || ''), 'ru', { numeric: true, sensitivity: 'base' });
      if (diff) return diff;
    }
    return 0;
  });
  const byNumber = (field, dir) => [...p.tracks].sort((a, b) => {
    const x = byId(a);
    const y = byId(b);
    if (!x || !y) return !x - !y;
    return ((x[field] || 0) - (y[field] || 0)) * dir;
  });
  const restore = () => {
    const before = JSON.parse(localStorage[orderKey(p)]).filter((id) => p.tracks.includes(id));
    delete localStorage[orderKey(p)];
    return reorderPlaylist(p, [...before, ...p.tracks.filter((id) => !before.includes(id))], 'Вернул прежний порядок', false);
  };
  openMenu([
    ['Перемешать', () => change(shuffled(p.tracks), 'Плейлист перемешан')],
    ['По названию', () => change(by('title', 'artist'), 'Отсортировано по названию')],
    ['По исполнителю', () => change(by('artist', 'title'), 'Отсортировано по исполнителю')],
    ['Сначала новые (по дате добавления)', () => change(byNumber('added', -1), 'Сначала новые')],
    ['Сначала старые', () => change(byNumber('added', 1), 'Сначала старые')],
    ['Сначала короткие', () => change(byNumber('duration', 1), 'Сначала короткие')],
    ['Сначала длинные', () => change(byNumber('duration', -1), 'Сначала длинные')],
    ['Чаще слушаю — выше', () => change(byNumber('plays', -1), 'Сначала самые слушаемые')],
    ['Перевернуть список', () => change([...p.tracks].reverse(), 'Список перевёрнут')],
    ...(localStorage[orderKey(p)] ? [['Вернуть прежний порядок', restore]] : []),
  ], anchor);
}

// Пустые места: значок, текст и, где есть что предложить, кнопка действия
const empty = (text) => {
  const icon = /очеред|играет/i.test(text) ? '🎧' : /не найдено|такого нет/i.test(text) ? '🔍' : /скачано/i.test(text) ? '⬇️' : '🎵';
  const add = /^Пока пусто/.test(text);
  return el('div', { className: 'empty' }, el('div', { className: 'empty-ico', textContent: icon }), el('div', { className: 'empty-text', textContent: text.replace(/\s*Нажми «Добавить», чтобы загрузить свою музыку\./, '') || text }),
    add && el('button', { className: 'pill accent', textContent: '＋ Добавить музыку', onclick: () => $('#file-input').click() }),
    add && el('div', { className: 'sub', textContent: 'Или перешли треки боту в Telegram: они появятся здесь сами.' }));
};

function avatar() {
  return el('button', { className: 'avatar', title: 'Аккаунт и настройки', textContent: account ? account[0].toUpperCase() : '☺', onclick: () => go({ name: 'settings' }) });
}

const greeting = () => {
  const h = new Date().getHours();
  return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
};

function homeScreen(ids) {
  const tile = (name, cover, open) => el('button', { className: 'card', onclick: open }, cover, el('span', { textContent: name }));
  const update = updateButton();
  return [
    el('header', { className: 'top' }, avatar(), el('h1', { textContent: greeting() })),
    iosInstallHint(),
    update,
    typeof friBanner === 'function' && friBanner(),
    typeof dlHomeLinks === 'function' && dlHomeLinks(),
    window.desktop && !account && el('button', { className: 'google-login', textContent: 'Войти через Google', onclick: (e) => { e.stopPropagation(); openAccount(e.currentTarget); } }),
    continueCard(),
    el('div', { className: 'cards' },
      tile('Любимые треки', coverEl(null, '♥', 'small liked'), () => go({ name: 'liked' })),
      tracks.some((t) => t.plays) && tile('Часто слушаю', coverEl(null, '★', 'small top'), () => go({ name: 'top' })),
      tracks.some((t) => t.lastPlayed) && tile('Недавно играли', coverEl(null, '↺', 'small recent'), () => go({ name: 'recent' })),
      freshTracks().length > 0 && tile('Недавно добавленные', coverEl(null, '✦', 'small recent'), () => go({ name: 'fresh' })),
      forgottenTracks().length > 0 && tile('Давно не слушал', coverEl(null, '⌛', 'small top'), () => go({ name: 'forgotten' })),
      ...playlists.map((p) => Object.assign(tile(p.name, playlistCover(p), () => go({ name: 'playlist', id: p.id })), { oncontextmenu: (e) => playlistMenu(p, e) }))),
    el('h2', { textContent: 'Все треки' }),
    ids.length > 0 && el('div', { className: 'sub', textContent: `Треков: ${ids.length} · ${durText(ids.reduce((sum, id) => sum + (byId(id)?.duration || 0), 0))}` }),
    el('div', { className: 'bar' }, addButton('accent'), syncButton(), tracks.length > 0 && pill('Выбрать', () => select(), 'check'),
      tracks.length > 8 && pill('К последним', scrollToNewest, 'down')),
    ids.length ? trackList(ids, { dates: true }) : empty('Пока пусто. Нажми «Добавить», чтобы загрузить свою музыку.'),
    ids.length > 0 && el('div', { className: 'sub hint', textContent: 'Сверху — самые первые треки, внизу — последние добавленные.' }),
  ];
}

function scrollToNewest() {
  if (listShown.count !== Infinity) { showWholeList(); render(); }
  const main = $('#main');
  main.scrollTo({ top: main.scrollHeight, behavior: 'smooth' });
}

// ---------- закрепление и порядок плейлистов ----------
async function togglePin(p) {
  p.pinned = !p.pinned;
  await savePlaylist(p);
  playlists.sort(playlistOrder);
  render();
  toast(p.pinned ? `«${p.name}» закреплён наверху` : `«${p.name}» откреплён`);
}

// ids — плейлисты в новом порядке (только закреплённые или только обычные); остальные остаются на местах.
async function placePlaylists(ids) {
  const queue = ids.map((id) => playlists.find((p) => p.id === id)).filter(Boolean);
  const before = [...playlists];
  playlists = playlists.map((p) => (ids.includes(p.id) ? queue.shift() : p));
  const moved = playlists.filter((p, place) => p.position !== place);
  playlists.forEach((p, place) => { p.position = place; });
  render();
  for (const p of moved) await savePlaylist(p);
  toastAction('Порядок плейлистов изменён', 'Отменить', async () => {
    playlists = before.filter((p) => playlists.includes(p));
    const again = playlists.filter((p, place) => p.position !== place);
    playlists.forEach((p, place) => { p.position = place; });
    render();
    for (const p of again) await savePlaylist(p);
  });
}

// Правая кнопка мыши (на ПК): то же, что кнопки плейлиста.
const atMouse = (e) => ({ mouse: true, getBoundingClientRect: () => ({ left: e.clientX, right: e.clientX, bottom: e.clientY }) });

function playlistMenu(p, e) {
  e.preventDefault();
  if (touchPhone()) return; // на телефоне долгое нажатие занято перетаскиванием
  const ids = p.tracks.filter(byId);
  playlistMore(p, ids, atMouse(e), [
    ids.length && ['Играть', () => startList(ids)],
    ['Открыть', () => go({ name: 'playlist', id: p.id })],
    '-',
  ]);
}

// Всё редкое про плейлист — в одном меню «⋯». p = null — «Любимые треки».
function playlistMore(p, ids, anchor, first = []) {
  openMenu([
    ...first,
    p && ['Переименовать', () => renamePlaylist(p)],
    p && [p.image ? 'Сменить фото' : 'Поставить своё фото', () => pickPhoto(p)],
    p?.image && ['Убрать фото', () => removePhoto(p)],
    p && [p.pinned ? 'Открепить' : 'Закрепить наверху', () => togglePin(p)],
    // подменю открываем после этого нажатия, иначе оно тут же закроется
    p && ['Папка…', () => setTimeout(() => folderMenu(p, anchor))],
    ids.length > 1 && ['Сортировать…', () => setTimeout(() => (p ? sortPlaylist(p, anchor) : sortLiked(anchor)))],
    ids.length > 0 && ['Добавить в очередь', () => queueMany(ids)],
    '-',
    p && CONFIG.apiKey && [p.share ? 'Совместный доступ…' : 'Сделать совместным…', () => (p.share ? shareDialog2(p) : startSharing(p))],
    ids.length > 0 && ['Поделиться плейлистом (файлом)', () => sharePlaylist(p, ids)],
    ids.some((id) => !onDevice.has(id)) && ['Скачать на устройство', () => downloadForOffline(ids)],
    '-',
    p && !p.share && ['Удалить плейлист', () => deletePlaylist(p), 'danger'],
    p && !p.share && ids.length > 0 && ['Удалить плейлист вместе с треками', () => deletePlaylistWithTracks(p), 'danger'],
    p?.share && [p.share.role === 'owner' ? 'Перестать делиться' : 'Выйти из плейлиста', () => dropShare(p), 'danger'],
  ], anchor);
}

// Перемешать и играть: включает перемешивание (умное остаётся умным)
function shufflePlay(ids) {
  if (order !== 'smart' && order !== 'shuffle') { order = 'shuffle'; localStorage.order = order; }
  modeKey = modeKeyNow();
  rememberModes();
  startList(ids);
}

// плейлисты: закреплённые и обычные между собой не смешиваются
function movablePlaylist(node, p) {
  node.dataset.playlist = p.id;
  node.oncontextmenu = (e) => playlistMenu(p, e);
  return draggable(node, p.id, (p.pinned ? 'pinned' : 'usual') + (p.folder ? `:${p.folder}` : ''), placePlaylists);
}

// треки внутри плейлиста
function movableTracks(list, playlist) {
  [...list.children].forEach((row, i) => {
    const id = playlist.tracks.filter(byId)[i];
    const menu = row.oncontextmenu;
    // на телефоне долгое нажатие не должно открывать меню системы
    row.oncontextmenu = (e) => { e.preventDefault(); menu?.(e); };
    draggable(row, id, 'tracks', (ids) => placeTracks(playlist.id, ids));
  });
  return list;
}

async function placeTracks(playlistId, ids) {
  const p = playlists.find((x) => x.id === playlistId);
  if (!p) return;
  const queue = [...ids];
  const old = [...p.tracks];
  // ещё не пришедшие с Диска треки остаются на своих местах
  p.tracks = p.tracks.map((id) => (ids.includes(id) ? queue.shift() : id));
  followOrder(p.tracks);
  render();
  await savePlaylist(p);
  toastAction('Порядок треков изменён', 'Отменить', () => reorderPlaylist(p, [...old.filter((id) => p.tracks.includes(id)), ...p.tracks.filter((id) => !old.includes(id))], 'Порядок вернул', false));
}

// Зажал и перетащил выше или ниже: пальцем или мышью.
let dragging = false;

function draggable(node, key, group, dropped) {
  node.dataset.key = key;
  node.dataset.group = group;
  node.classList.add('movable');
  node.ondragstart = (e) => e.preventDefault();
  // пока тащим, список под пальцем не прокручивается
  node.addEventListener('touchmove', (e) => { if (node.classList.contains('dragging')) e.preventDefault(); }, { passive: false });
  node.addEventListener('click', (e) => {
    if (!node.dataset.moved) return;
    delete node.dataset.moved; // это отпустили после перетаскивания, а не нажали
    e.stopImmediatePropagation();
    e.preventDefault();
  }, true);

  node.addEventListener('pointerdown', (down) => {
    const inner = down.target.closest('button'); // сердечко и «ещё» внутри строки трека
    if (down.button !== 0 || dragging || (inner && inner !== node)) return;
    delete node.dataset.moved;
    let y = down.clientY;
    let grabbed = 0; // за какое место строки взялись
    let shift = 0;
    let active = false;
    let scrolling;
    const timer = setTimeout(begin, 350);

    function begin() {
      if (!node.isConnected) return stop();
      clearTimeout(timer);
      active = dragging = true;
      grabbed = y - node.getBoundingClientRect().top;
      node.classList.add('dragging');
      navigator.vibrate?.(30);
      scrolling = setInterval(edgeScroll, 20);
    }

    // у верхнего и нижнего края список сам прокручивается, пока держишь
    function edgeScroll() {
      const box = node.closest('#main, #sidebar .box');
      if (!box || !node.isConnected) return;
      const { top, bottom } = box.getBoundingClientRect();
      const speed = y < top + 70 ? -9 : y > Math.min(bottom, innerHeight) - 70 ? 9 : 0;
      if (!speed) return;
      box.scrollTop += speed;
      follow();
    }

    // соседи расступаются: переставляем их, а саму строку двигаем за пальцем
    function follow() {
      const same = (other) => other?.dataset.group === node.dataset.group;
      let other;
      while (same(other = node.previousElementSibling) && y < other.getBoundingClientRect().top + other.offsetHeight / 2) node.after(other);
      while (same(other = node.nextElementSibling) && y > other.getBoundingClientRect().top + other.offsetHeight / 2) node.before(other);
      shift = y - grabbed - (node.getBoundingClientRect().top - shift);
      node.style.transform = `translateY(${shift}px)`;
    }

    function move(e) {
      if (e.pointerId !== down.pointerId) return;
      const far = Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 8;
      y = e.clientY;
      if (!active) {
        if (!far) return;
        if (e.pointerType !== 'mouse') return stop(); // палец повёл сразу: это прокрутка
        begin();
      }
      follow();
    }

    function stop(e) {
      if (e && e.pointerId !== down.pointerId) return;
      clearTimeout(timer);
      clearInterval(scrolling);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('pointercancel', stop);
      if (!active) return;
      active = dragging = false;
      node.classList.remove('dragging');
      node.style.transform = '';
      node.dataset.moved = '1';
      if (!node.isConnected) return; // экран успели перерисовать
      if (e.type === 'pointercancel') return render();
      dropped([...node.parentElement.children]
        .filter((x) => x.dataset.key && x.dataset.group === node.dataset.group)
        .map((x) => x.dataset.key));
    }

    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('pointercancel', stop);
  });
  return node;
}

const LIB_FILTERS = [['all', 'Всё'], ['playlists', 'Плейлисты'], ['artists', 'Исполнители'], ['downloaded', 'Скачанное']];
const LIB_SORTS = [['mine', 'Мой порядок'], ['name', 'По алфавиту'], ['new', 'Сначала новые']];
const libChoice = (key, list) => (list.some(([id]) => id === localStorage[key]) ? localStorage[key] : list[0][0]);

function artistList(sort) {
  const by = new Map();
  for (const t of tracks) {
    const name = t.artist || 'Неизвестный исполнитель';
    const a = by.get(name) || { name, count: 0, cover: null, last: 0 };
    a.count++;
    a.cover ||= t.cover ? t : null;
    a.last = Math.max(a.last, t.added || 0);
    by.set(name, a);
  }
  const list = [...by.values()];
  return sort === 'new' ? list.sort((a, b) => b.last - a.last) : list.sort((a, b) => a.name.localeCompare(b.name, 'ru'));
}

function libraryScreen() {
  const filter = libChoice('libFilter', LIB_FILTERS);
  const sort = libChoice('libSort', LIB_SORTS);
  const item = (name, sub, cover, open) => el('button', { className: 'pl big', onclick: open },
    cover,
    el('div', { className: 'meta' },
      el('div', { className: 'title', textContent: name }),
      el('div', { className: 'sub', textContent: sub })));
  const playlistItem = (p) => item(p.name, `${p.pinned ? '📌 ' : ''}Плейлист · ${p.tracks.length}`, playlistCover(p, ''), () => go({ name: 'playlist', id: p.id }));
  const likedItem = item('Любимые треки', `Плейлист · ${liked().length}`, coverEl(null, '♥', 'liked'), () => go({ name: 'liked' }));
  const smart = [
    item('Часто слушаю', `Топ · ${topTracks().length}`, coverEl(null, '★', 'top'), () => go({ name: 'top' })),
    item('Недавно играли', `История · ${recentTracks().length}`, coverEl(null, '↺', 'recent'), () => go({ name: 'recent' })),
    freshTracks().length > 0 && item('Недавно добавленные', `Новое · ${freshTracks().length}`, coverEl(null, '✦', 'recent'), () => go({ name: 'fresh' })),
    forgottenTracks().length > 0 && item('Давно не слушал', `Забытое · ${forgottenTracks().length}`, coverEl(null, '⌛', 'top'), () => go({ name: 'forgotten' })),
  ];
  const chips = el('div', { className: 'chips' },
    ...LIB_FILTERS.map(([id, name]) => el('button', { className: 'chip' + (id === filter ? ' on' : ''), textContent: name, onclick: () => { localStorage.libFilter = id; render(); } })));
  const sorter = filter !== 'downloaded' && el('div', { className: 'bar' },
    pill(`${LIB_SORTS.find(([id]) => id === sort)[1]} ▾`, (e) => { e.stopPropagation(); choices(LIB_SORTS, sort, (value) => { localStorage.libSort = value; render(); }, e.currentTarget); }));
  const flat = sort !== 'mine'; // по алфавиту и по дате перетаскивать нельзя
  const ordered = [...playlists].sort(sort === 'name' ? (a, b) => a.name.localeCompare(b.name, 'ru') : (a, b) => (b.created || 0) - (a.created || 0));
  let body;
  if (filter === 'artists') {
    const list = artistList(sort);
    body = list.length ? list.map((a) => item(a.name, `Треков: ${a.count}`, coverEl(a.cover ? coverUrl(a.cover) : null, '☺', 'round-cover'), () => { query = a.name; go({ name: 'libsearch' }); }))
      : [empty('Пока нет треков')];
  } else if (filter === 'downloaded') {
    const ids = tracks.filter((t) => onDevice.has(t.id)).map((t) => t.id);
    body = [el('div', { className: 'sub hint', textContent: `На этом устройстве: ${ids.length} из ${tracks.length}` }),
      ids.length ? trackList(ids) : empty('Пока ничего не скачано на это устройство')];
  } else {
    body = [likedItem, ...(filter === 'all' ? smart : []),
      ...(flat ? ordered.map(playlistItem) : withFolders((p) => movablePlaylist(playlistItem(p), p))),
      !flat && playlists.length > 1 && el('div', { className: 'sub hint', textContent: 'Зажми плейлист и перетащи выше или ниже. Закрепить можно внутри плейлиста.' })];
  }
  return [
    el('header', { className: 'top' }, avatar(), el('h1', { textContent: 'Моя медиатека' }),
      iconButton('plus', 'Создать плейлист', (e) => newPlaylistMenu(e.currentTarget))),
    chips, sorter, ...body,
  ];
}

function themePicker() {
  return el('div', { className: 'themes' }, ...THEMES.map(([id, name]) => {
    const button = el('button', {
      className: `theme ${id}` + (theme() === id ? ' active' : ''),
      onclick: () => { localStorage.theme = id; applyTheme(); render(); },
    }, el('span', { textContent: name }));
    // живые темы показываем кадром из самой сцены
    if (SCENES[id]) scenePreviewLater(id, (url) => { button.style.background = `center / cover url("${url}")`; });
    return button;
  }));
}

const size = (bytes) => (bytes >= 1073741824 ? `${(bytes / 1073741824).toFixed(2)} ГБ` : mb(bytes));
const hours = (seconds) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h ? `${h} ч ${m} мин` : `${m} мин`;
};

function musicSize() {
  const all = tracks.reduce((sum, t) => sum + storedSize(t), 0);
  const here = tracks.filter((t) => onDevice.has(t.id));
  const local = here.reduce((sum, t) => sum + storedSize(t), 0);
  const length = tracks.reduce((sum, t) => sum + (t.duration || 0), 0);
  const line = (label, value) => el('div', { className: 'stat' }, el('span', { textContent: label }), el('b', { textContent: value }));
  return el('div', { className: 'stats' },
    line('Всего треков', String(tracks.length)),
    line('Вся музыка', size(all)),
    line('Скачано на это устройство', `${size(local)} · ${here.length} шт.`),
    line('Если слушать подряд', hours(length)));
}

function datesSwitch() {
  const box = el('input', { type: 'checkbox', checked: datesInPlaylists() });
  box.onchange = () => { localStorage.datesInPlaylists = box.checked ? 'on' : 'off'; };
  return el('label', { className: 'switch' }, box, ' Показывать дату добавления и в плейлистах');
}

// Windows: плашка в углу экрана при смене трека и паузе
function overlayControls() {
  const select = el('select', { className: 'pill' }, ...[['top-left', 'Слева сверху'], ['top-right', 'Справа сверху'], ['bottom-left', 'Слева снизу'], ['bottom-right', 'Справа снизу'], ['off', 'Не показывать']]
    .map(([value, text]) => el('option', { value, textContent: `Миниплеер: ${text}` })));
  select.value = overlayCorner();
  select.onchange = () => { localStorage.overlay = select.value; mediaKey = ''; updateMedia(true); };
  const time = el('select', { className: 'pill' }, ...[[3, '3 секунды'], [6, '6 секунд'], [10, '10 секунд']]
    .map(([value, text]) => el('option', { value, textContent: `Показывать: ${text}` })));
  time.value = String(overlaySeconds());
  time.onchange = () => { localStorage.overlayTime = time.value; mediaKey = ''; updateMedia(true); };
  const games = el('select', { className: 'pill' }, ...[['auto', 'В играх: само (рекомендуется)'], ['show', 'В играх: всегда показывать'], ['hide', 'В играх: никогда не показывать']]
    .map(([value, text]) => el('option', { value, textContent: text })));
  games.value = ['show', 'hide'].includes(localStorage.overlayGames) ? localStorage.overlayGames : 'auto';
  games.onchange = () => { localStorage.overlayGames = games.value; mediaKey = ''; updateMedia(true); };
  const keys = el('label', { className: 'switch' }, Object.assign(el('input', { type: 'checkbox' }), {
    checked: fKeys(), onchange: (e) => { localStorage.fKeys = e.target.checked ? '1' : '0'; window.desktop?.hotkeys?.(e.target.checked); },
  }), el('span', { textContent: 'Fn+F7 — пауза, Fn+F8 — следующий, Fn+F6 — прошлый (работают везде, даже в игре)' }));
  return el('div', { className: 'cover-tools' }, el('div', { className: 'bar row-pills' }, select, time, games), keys, el('div', { className: 'sub', textContent: 'Когда окно программы свёрнуто или за другими окнами, при смене трека и паузе в углу экрана появляется плашка с кнопками — поверх всех окон и игр в оконном или «безрамочном» режиме. В настоящем полноэкранном режиме игры («Exclusive fullscreen») Windows сворачивает игру от любого окна поверх неё, поэтому там плашка не показывается: поставь в игре «оконный без рамки». Наведи мышь — не исчезнет.' }));
}


// Сбрасывает служебный кэш страницы (Cache Storage + service worker) и перезагружает;
// музыку, плейлисты и настройки (localStorage/IndexedDB) не трогает
async function clearAppCache() {
  if (!confirm('Очистить кэш страницы и перезапустить приложение? Музыка и настройки не пострадают.')) return;
  try {
    if (typeof dlPreviewStop === 'function') dlPreviewStop();
    if (typeof DLS !== 'undefined') Object.assign(DLS, { q: '', res: [], yt: [], busy: false, pick: new Map(), previewing: null });
    if (typeof caches !== 'undefined') for (const k of await caches.keys()) await caches.delete(k);
    for (const r of await navigator.serviceWorker?.getRegistrations?.() || []) await r.unregister();
    if (window.desktop?.clearHttpCache) await window.desktop.clearHttpCache();
  } catch { /* не критично */ }
  location.reload();
}

function settingsScreen() {
  const now = tracks.reduce((sum, t) => sum + storedSize(t), 0);
  const before = tracks.reduce((sum, t) => sum + (t.video ? storedSize(t) : t.size), 0); // у видео считаем только звук
  const section = (title, ...children) => el('section', {}, el('h3', { textContent: title }), ...children.filter(Boolean));
  const accountButton = pill(account ? 'Сменить или выйти' : 'Войти через Google', (e) => { e.stopPropagation(); openAccount(e.currentTarget); });
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'home' })), el('h1', { textContent: 'Настройки' })),
    window.desktop && section('Аккаунт Google',
      el('div', { className: 'sub', textContent: account || 'Вход не выполнен' }), accountButton),
    !window.desktop && section('Аккаунт Google',
      el('div', { className: 'sub', textContent: signedIn() ? `Вошёл: ${localStorage.googleEmail || localStorage.driveUser || 'аккаунт Google'}` : 'Вход не выполнен' }),
      el('div', { className: 'bar' }, pill(signedIn() ? 'Войти другим аккаунтом' : 'Войти в Google', () => webLogin().catch((e) => toast(e.message))), signedIn() && pill('Выйти', webLogout))),
    section('Музыка', musicSize(), datesSwitch()),
    section('Тема', themePicker()),
    storageSection(),
    driveTools(),
    section('Воспроизведение', autoplaySwitch()),
    !touchPhone() && section('Управление', keysHelp()),
    section('Звук', normalizeSwitch(), trimSwitch(), bassSelect(), !IOS && subSelect(), !IOS && crossfadeSelect(), eqControls(),
      el('div', { className: 'sub', textContent: 'Басс поднимает низкие частоты у всех треков. Усиление громкости выбирается в плеере.'
        + (IOS ? ' На iPhone звук готовится перед включением трека, поэтому смена режима слышна через секунду.' : '') })),
    window.desktop?.media && section('Миниплеер', overlayControls()),
    libraryCheckSection(section),
    section('Резервная копия', el('div', { className: 'bar' }, pill('Сохранить резервную копию', saveBackup), pill('Только настройки и плейлисты', saveSettingsBackup), pill('Вернуть настройки из файла', restoreSettingsBackup), pill('Что нового', () => showWhatsNew(true))),
      el('div', { className: 'sub', textContent: 'Резервная копия — вся музыка, плейлисты и лайки в файлах .zip: их можно хранить где угодно, а вернуть через «Добавить».' })),
    (tgShared() && !tgToken()) ? section('Музыка из Telegram', el('div', { className: 'bar' }, pill('Подключить Telegram', () => go({ name: 'telegram' }))), el('div', { className: 'sub', textContent: 'Пересылаешь музыку нашему боту в Telegram, и она сама появляется здесь. Нажми и следуй шагам.' })) : telegramSection(section),
    section('Если что-то не работает', el('div', { className: 'bar' }, pill('Диагностика', () => go({ name: 'diag' })), pill('Очистить кэш', clearAppCache)), el('div', { className: 'sub', textContent: 'Проверит интернет, бота, вход в Google и память, скажет, что сломалось, и подскажет, как исправить. «Очистить кэш» сбрасывает только служебные файлы страницы (не музыку и не настройки) и перезагружает приложение — помогает, если что-то выглядит или работает не так после обновления.' })),
    section('Сжатие новых треков', ...qualityControls(),
      el('div', { className: 'sub', textContent: before > now ? `Сжатие сэкономило ${size(before - now)}` : 'Новые треки сжимаются при добавлении' })),
    (isAndroidApp() || isDesktopApp()) && section('Приложение', updateButton(), pill(`Проверить обновление (сейчас ${APP_VERSION})`, () => checkUpdate(true))),
  ];
}

// Поиск по своей уже скачанной медиатеке (из списка исполнителей и т. п., не из нижней/боковой кнопки «Поиск»)
function libSearchScreen() {
  const input = el('input', { className: 'search', placeholder: 'Что хочешь послушать?', value: query });
  const results = el('div');
  const fill = () => results.replaceChildren(...searchResults(input, fill).filter(Boolean));
  input.oninput = () => { query = input.value; fill(); };
  fill();
  return [el('header', { className: 'top' }, el('h1', { textContent: 'Поиск по медиатеке' })), input, results, typeof webSearchBlock === 'function' && webSearchBlock(() => input.value)];
}

// Строка поиска новых треков для скачивания — пилюля по центру сверху, как в Spotify.
// Показывается на каждом экране (и на ПК, и на телефоне), а не только на отдельной вкладке «Поиск»
function searchTopBar() {
  const input = el('input', { className: 'search-top-input', type: 'search', value: DLS.q, placeholder: 'Что хочешь послушать?', autocomplete: 'off' });
  const open = () => { if (view.name !== 'search') go({ name: 'search' }); };
  input.onfocus = open;
  input.oninput = () => { open(); DLS.q = input.value; clearTimeout(DLS.timer); DLS.timer = setTimeout(() => dlSearch(DLS.q), 450); };
  input.onkeydown = (e) => { if (e.key === 'Enter') { open(); clearTimeout(DLS.timer); dlSearch(DLS.q); } };
  return el('header', { className: 'top search-top-header' }, el('div', { className: 'search-top' }, icon('search'), input));
}

// Экран «Поиск»: ищет не по уже скачанным трекам, а новые треки для скачивания (как в Загрузчике)
function searchScreen() {
  setTimeout(dlPaintRes);
  return [
    el('div', { id: 'dl-res', className: 'dl-res' }),
    el('div', { id: 'dl-pickbar', className: 'dl-pickbar', hidden: true }),
    el('div', { className: 'hint', textContent: 'Выбери один или несколько вариантов: обложка берётся оригинальная (как у сингла), звук ищется на YouTube Music с проверкой длины.' }),
  ];
}

function playlistScreen(ids) {
  const playlist = playlists.find((p) => p.id === view.id);
  const isLiked = view.name === 'liked';
  const name = isLiked ? 'Любимые треки' : playlist.name;
  const total = ids.reduce((sum, id) => sum + (byId(id).duration || 0), 0);
  const photo = coverEl(isLiked ? null : playlistImage(playlist), isLiked ? '♥' : '♪', isLiked ? 'liked' : 'editable');
  if (!isLiked) { photo.title = 'Поставить своё фото'; photo.onclick = () => pickPhoto(playlist); }
  const hero = el('div', { className: 'hero' },
    photo,
    el('div', {},
      el('h1', { textContent: name }),
      el('div', { className: 'sub', textContent: `${playlist?.share ? `Общий · ${1 + Object.keys(playlist.share.people || {}).length} уч. · ` : ''}Треков: ${ids.length} · ${durText(total)}` })));
  hero.style.setProperty('--hue', isLiked ? 255 : [...name].reduce((h, c) => (h + c.charCodeAt(0) * 7) % 360, 0));
  return [
    hero,
    el('div', { className: 'bar playlist-bar' },
      el('button', { className: 'big-play', title: 'Играть', onclick: () => startList(ids) }, icon('play')),
      ids.length > 1 && iconButton('shuffle', 'Перемешать и играть', () => shufflePlay(ids), 'round'),
      !isLiked && !isReader(playlist) && iconButton('plus', 'Добавить треки', (e) => {
        e.stopPropagation();
        openMenu([['Добавить с устройства', () => $('#file-input').click()], ['Выбрать из уже загруженных', () => select(playlist.id)]], e.currentTarget);
      }, 'round'),
      ids.length > 0 && downloadRound(ids),
      iconButton('more', 'Ещё', (e) => { e.stopPropagation(); playlistMore(isLiked ? null : playlist, ids, e.currentTarget); }, 'round')),
    ids.length > 1 && playlistSearch(),
    playlistTracks(ids, playlist),
  ];
}

// Поиск внутри плейлиста: пока что-то введено, перетаскивать нельзя — видна только часть списка.
let listQuery = '';
const matches = (id, q) => {
  const t = byId(id);
  return matchScore(`${t.title} ${t.artist}`, q) > 1;
};

function playlistTracks(ids, playlist) {
  const holder = el('div', { className: 'playlist-tracks' });
  const q = listQuery.trim().toLowerCase();
  const found = q ? ids.filter((id) => matches(id, q)) : ids;
  const list = trackList(found, { context: ids, dates: datesInPlaylists() });
  holder.append(!ids.length ? empty('Здесь пока нет треков. Нажми «Из загруженных» или «Добавить».')
    : !found.length ? empty('В этом плейлисте такого нет')
    : playlist && !q ? movableTracks(list, playlist) : list);
  return holder;
}

function playlistSearch() {
  const input = el('input', { className: 'search small', type: 'search', placeholder: 'Поиск в плейлисте', value: listQuery });
  input.oninput = () => {
    listQuery = input.value;
    const ids = visibleIds();
    const playlist = view.name === 'playlist' ? playlists.find((p) => p.id === view.id) : null;
    $('#main .playlist-tracks').replaceWith(playlistTracks(ids, playlist));
  };
  return input;
}

function render() {
  const main = $('#main');
  const scroll = main.scrollTop;
  const ids = visibleIds();
  let parts;
  if (selecting) {
    parts = [el('header', { className: 'top' }, el('h1', { textContent: 'Отметь треки' })),
      ids.length ? trackList(ids) : empty('Все загруженные треки уже в этом плейлисте'), selectionBar()];
  } else {
    const screens = { queue: queueScreen, home: homeScreen, library: libraryScreen, settings: settingsScreen, downloader: downloaderScreen, remote: remoteScreen, telegram: telegramScreen, diag: diagScreen, verify: verifyScreen, clips: clipsScreen, similar: similarScreen, search: searchScreen, libsearch: libSearchScreen, top: statsScreen, recent: statsScreen, fresh: statsScreen, forgotten: statsScreen };
    parts = (screens[view.name] || playlistScreen)(ids);
    // пилюля поиска новых треков — как в Spotify, видна поверх любого экрана, не только вкладки «Поиск»
    parts = [searchTopBar(), ...parts];
  }
  const typing = document.activeElement?.matches?.('#main input.search, #main input.search-top-input') ? document.activeElement : null;
  main.replaceChildren(...parts.filter(Boolean));
  main.scrollTop = scroll;
  if (typing) {
    const input = main.querySelector('input.search, input.search-top-input');
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }
  renderSidebar();
  renderPlayer();
  renderQueuePanel();
}

function renderSidebar() {
  const item = (name, sub, cover, active, open) => el('button', { className: 'pl' + (active ? ' active' : ''), onclick: open },
    cover,
    el('div', { className: 'meta' },
      el('div', { className: 'title', textContent: name }),
      el('div', { className: 'sub', textContent: sub })));
  $('#playlist-list').replaceChildren(
    item('Любимые треки', `Треков: ${liked().length}`, coverEl(null, '♥', 'small liked'), view.name === 'liked', () => go({ name: 'liked' })),
    ...withFolders((p) => movablePlaylist(item(p.name, `${p.pinned ? '📌 ' : ''}Плейлист · ${p.tracks.length}`, playlistCover(p),
      view.id === p.id, () => go({ name: 'playlist', id: p.id })), p)));
  document.querySelectorAll('[data-nav]').forEach((b) => b.classList.toggle('active', b.dataset.nav === view.name));
}

let shownIcon = '';
function renderPlayer() {
  const t = byId(current);
  $('#player').classList.toggle('idle', !t);
  // новый трек: обложка и название появляются плавно
  const now = $('#player .now');
  if (now.dataset.track !== (t?.id || '')) {
    now.dataset.track = t?.id || '';
    for (const node of [$('#now-cover'), $('#player .meta')]) node.animate([{ opacity: 0, transform: 'scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  $('#now-title').textContent = t ? t.title : 'Ничего не играет';
  $('#now-artist').textContent = t ? t.artist : '';
  const url = coverUrl(t);
  $('#now-cover').style.backgroundImage = url ? `url("${url}")` : '';
  $('#now-cover').textContent = url ? '' : '♪';
  setIcon($('#now-add'), 'plus');
  setIcon($('#now-like'), t?.liked ? 'heartFull' : 'heart');
  $('#now-like').classList.toggle('on', !!t?.liked);
  setIcon($('#order'), { list: 'inOrder', reverse: 'reverse', shuffle: 'shuffle', smart: 'shuffle' }[order]);
  $('#order').classList.toggle('smart', order === 'smart');
  $('#order').classList.toggle('on', order !== 'list');
  $('#order').title = ORDERS.find(([id]) => id === order)[1];
  setIcon($('#repeat'), repeatMode === 'one' ? 'repeatOne' : 'repeat');
  $('#repeat').classList.toggle('on', repeatMode !== 'off');
  $('#repeat').title = REPEATS.find(([id]) => id === repeatMode)[1];
  setIcon($('#queue-button'), 'queue');
  setIcon($('#now-share'), 'share');
  const src = playSource || { kind: 'Играет из', name: 'Моя музыка', view: { name: 'home' } };
  $('#from-kind').textContent = src.kind;
  $('#from-name').textContent = src.name;
  setIcon($('#sleep-button'), 'moon');
  $('#sleep-button').classList.toggle('on', !!(sleepAt || sleepAfterTrack));
  const name = audio.paused ? 'play' : 'pause';
  if (name !== shownIcon) {
    shownIcon = name;
    $('#play').replaceChildren(icon(name));
  }
  updateMedia();
  themeCover(t);
}

let enterTimer;
function go(next, back = false) {
  if (next.name !== 'search' && typeof dlPreviewStop === 'function' && DLS.previewing) dlPreviewStop();
  if (!back) rememberView(next);
  listQuery = '';
  const tabs = ['home', 'search', 'library'];
  const from = tabs.indexOf(view.name), to = tabs.indexOf(next.name);
  const side = from < 0 || to < 0 || from === to ? '' : to > from ? 'from-right' : 'from-left';
  view = next;
  selecting = null;
  document.body.classList.remove('full-player');
  render();
  const main = $('#main');
  main.scrollTop = 0;
  // перезапускаем анимацию появления экрана
  main.classList.remove('enter', 'from-right', 'from-left');
  void main.offsetWidth;
  main.classList.add('enter', ...(side ? [side] : []));
  // убираем после показа, иначе экран будет «прыгать» при каждом обновлении
  clearTimeout(enterTimer);
  enterTimer = setTimeout(() => main.classList.remove('enter', 'from-right', 'from-left'), 450);
}

// ---------- действия ----------
async function toggleLike(id) {
  const t = byId(id);
  if (!t) return;
  t.liked = !t.liked;
  await saveTrack(t);
  render();
}

function ask(title, value = '', withInput = true) {
  const dialog = $('#dialog');
  const input = $('#dialog-input');
  $('#dialog-title').textContent = title;
  input.hidden = !withInput;
  input.value = value;
  dialog.returnValue = '';
  dialog.showModal();
  if (withInput) input.select();
  return new Promise((ok) => {
    dialog.onclose = () => ok(dialog.returnValue !== 'ok' ? null : withInput ? input.value.trim() : true);
  });
}
// Enter в поле ввода означает «ОК», а не первую кнопку формы («Отмена»)
$('#dialog-input').onkeydown = (e) => {
  if (e.key === 'Enter') { e.preventDefault(); $('#dialog').close('ok'); }
};

async function createPlaylist(...firstTracks) {
  const name = await ask('Новый плейлист', `Мой плейлист №${playlists.length + 1}`);
  if (!name) return;
  const p = { id: crypto.randomUUID(), name, tracks: firstTracks, created: Date.now() };
  await savePlaylist(p);
  playlists.push(p);
  go({ name: 'playlist', id: p.id });
}

async function renamePlaylist(p) {
  const name = await ask('Название плейлиста', p.name);
  if (!name) return;
  p.name = name;
  await savePlaylist(p);
  render();
}

async function deletePlaylist(p) {
  if (!await ask(`Удалить плейлист «${p.name}»? Треки останутся.`, '', false)) return;
  deferDelete(`Плейлист «${p.name}» удалён`, () => {
    playlists = playlists.filter((x) => x.id !== p.id);
    go({ name: 'home' });
  }, async () => {
    await done(store('playlists', 'readwrite').delete(p.id));
    markDeleted(p.id);
    playlists = playlists.filter((x) => x.id !== p.id);
    render();
  });
}

// Плейлист вместе с его треками: треки пропадают из библиотеки и из других плейлистов, после синхронизации — с Диска
async function deletePlaylistWithTracks(p) {
  const ids = p.tracks.filter((id) => byId(id));
  if (!await ask(`Удалить плейлист «${p.name}» вместе с треками (${ids.length})? Треки пропадут из библиотеки, из других плейлистов и (после синхронизации) с Диска и других устройств.`, '', false)) return;
  const gone = new Set(ids);
  deferDelete(`Плейлист «${p.name}» и треки (${ids.length}) удалены`, () => {
    if (gone.has(current)) { audio.pause(); audio.removeAttribute('src'); current = null; stopMedia(); document.body.classList.remove('full-player'); }
    tracks = tracks.filter((t) => !gone.has(t.id));
    playlists = playlists.filter((x) => x.id !== p.id);
    go({ name: 'home' });
  }, async () => {
    for (const id of ids) await removeTrack(id);
    await done(store('playlists', 'readwrite').delete(p.id));
    markDeleted(p.id);
    playlists = playlists.filter((x) => x.id !== p.id);
    render();
  });
}

async function deleteTrack(id) {
  if (!await ask(`Удалить «${byId(id).title}» везде? После синхронизации он удалится с Диска и с других устройств.`, '', false)) return;
  removeWithUndo([id]);
}

async function removeTrack(id) {
  await done(store('tracks', 'readwrite').delete(id));
  await done(store('files', 'readwrite').delete(id));
  markDeleted(id);
  for (const p of playlists.filter((x) => x.tracks.includes(id))) {
    p.tracks = p.tracks.filter((x) => x !== id);
    await savePlaylist(p);
  }
  tracks = tracks.filter((t) => t.id !== id);
  onDevice.delete(id);
  forgetTrack(id);
  if (current === id) { try { localStorage.lastReset = new Date().toISOString() + ' removeTrack ' + id + ' ' + String(new Error().stack).split('\n').slice(2,5).join('|'); } catch {} audio.pause(); audio.removeAttribute('src'); current = null; stopMedia(); document.body.classList.remove('full-player'); }
  render();
}

// «Добавить в плейлист ▸»: на ПК список открывается сбоку при наведении, на телефоне — отдельной шторкой
function playlistPickerOption(ids) {
  const button = el('button', { className: 'has-sub' }, icon('plus'), el('span', { textContent: 'Добавить в плейлист' }), el('span', { className: 'arrow', textContent: '›' }));
  button.onclick = (e) => {
    e.stopPropagation();
    if (touchPhone() || innerWidth <= 760) { $('#menu').hidden = true; return playlistSheet(ids); }
    playlistPopup(ids, button);
  };
  if (!touchPhone()) button.onmouseenter = () => { if (innerWidth > 760) playlistPopup(ids, button); };
  return button;
}

// содержимое: поиск, «Создать плейлист» и все плейлисты; где трек уже есть — галочка
function playlistPicker(ids, close) {
  const search = el('input', { className: 'picker-search', placeholder: 'Поиск плейлиста', type: 'search' });
  const list = el('div', { className: 'picker-list' });
  const has = (p) => ids.every((id) => p.tracks.includes(id));
  const fill = () => {
    const q = search.value.trim().toLowerCase();
    const found = playlists.filter((p) => p.name.toLowerCase().includes(q));
    list.replaceChildren(...found.map((p) => el('button', {
      className: 'picker-item' + (has(p) ? ' in' : ''),
      onclick: async () => {
        close();
        if (has(p)) {
          if (ids.length > 1) return toast(addedMessage(p, 0, ids.length));
          if (!await ask(`«${byId(ids[0]).title}» уже в «${p.name}». Убрать его оттуда?`, '', false)) return;
          p.tracks = p.tracks.filter((x) => x !== ids[0]);
          await savePlaylist(p);
          render();
          return toast(`Убрано из «${p.name}»`);
        }
        if (!canAdd(p)) return;
        const fresh = ids.filter((x) => !p.tracks.includes(x));
        p.tracks.push(...fresh);
        await savePlaylist(p);
        render();
        toast(addedMessage(p, fresh.length, ids.length));
      },
    }, playlistCover(p), el('span', { className: 'name', textContent: p.name }), has(p) && el('span', { className: 'check', textContent: '✓' }))),
    found.length ? null : el('div', { className: 'sub', textContent: q ? 'Такого плейлиста нет' : 'Плейлистов пока нет' }));
  };
  search.oninput = fill;
  search.onkeydown = (e) => e.stopPropagation();
  fill();
  return el('div', { className: 'picker' }, search,
    el('button', { className: 'picker-item create', onclick: () => { close(); createPlaylist(...ids); } }, el('span', { className: 'plus', textContent: '＋' }), el('span', { className: 'name', textContent: 'Создать плейлист' })),
    el('hr'), list);
}

function closePlaylistPopup() { document.querySelector('#pl-popup')?.remove(); }

function playlistPopup(ids, item) {
  if (document.querySelector('#pl-popup')?.dataset.ids === ids.join()) return;
  closePlaylistPopup();
  const popup = el('div', { id: 'pl-popup' });
  popup.dataset.ids = ids.join();
  popup.append(playlistPicker(ids, () => { closePlaylistPopup(); $('#menu').hidden = true; }));
  popup.onclick = (e) => e.stopPropagation();
  document.body.append(popup);
  const r = item.getBoundingClientRect();
  const left = r.right + 4 + popup.offsetWidth < innerWidth ? r.right + 4 : r.left - popup.offsetWidth - 4;
  popup.style.left = `${Math.max(8, left)}px`;
  popup.style.top = `${Math.max(8, Math.min(r.top - 8, innerHeight - popup.offsetHeight - 8))}px`;
}

function playlistSheet(ids, after) {
  const dialog = el('dialog', { className: 'where picker-sheet' });
  dialog.append(el('p', { textContent: ids.length > 1 ? `Добавить в плейлист (${ids.length})` : 'Добавить в плейлист' }),
    playlistPicker(ids, () => { dialog.close(); after?.(); }));
  dialog.onclose = () => setTimeout(() => dialog.remove(), 300);
  dialog.onclick = (e) => { if (e.target === dialog) dialog.close(); }; // нажатие мимо — закрыть
  document.body.append(dialog);
  dialog.showModal();
}

function trackMenu(id, anchor, extras = []) {
  const menu = $('#menu');
  const t = byId(id);
  const option = (text, run, extra = '') => el('button', { textContent: text, className: extra, onclick: () => { menu.hidden = true; run(); } });
  const open = view.name === 'playlist' ? playlists.find((p) => p.id === view.id) : null;
  const parts = [
    // шапка: что за трек
    el('div', { className: 'menu-head' }, coverEl(coverUrl(t)),
      el('div', { className: 'meta' }, el('div', { className: 'title', textContent: t.title }), el('div', { className: 'sub', textContent: t.artist }))),
    ...extras.map(([text, run, extra]) => option(text, run, extra)), // как в Spotify: «убрать из очереди» сверху
    playlistPickerOption([id]),
    open?.tracks.includes(id) && option('Убрать из этого плейлиста', async () => {
      if (open.share) return removeFromShared(open, id);
      await removeFromPlaylist(open.id, id);
    }),
    id === current && option('Показать в списке', revealCurrent),
    option(t.liked ? 'Убрать из любимых' : 'Добавить в любимые', () => toggleLike(id)),
    option('Играть следующим', () => addToQueue(id, true)),
    option('Добавить в очередь', () => addToQueue(id)),
    el('hr'),
    option('Все треки исполнителя', () => { query = t.artist; go({ name: 'libsearch' }); }),
    option('Скопировать «Артист — Название»', async () => { const text = `${t.artist} — ${t.title}`; try { await navigator.clipboard.writeText(text); toast('Скопировано: ' + text); } catch { toast('Не удалось скопировать'); } }),
    option('Изменить название…', () => editTrack(id)),
    option(t.cover ? 'Сменить обложку…' : 'Найти обложку…', () => pickCover(id)),
    option(isAndroidApp() || canShareFiles() ? 'Отправить файлом' : 'Сохранить файлом', () => shareTrack(id)),
    isAndroidApp() && option('Поставить на звонок или будильник…', () => setTimeout(() => ringtoneMenu(id, anchor))),
    IOS && option('Сделать рингтон…', () => iosRingtone(id)),
    el('hr'),
    storageMode() !== 'local' && onDevice.has(id) && (!window.desktop || account) && option('Убрать с устройства (на Диске останется)', () => removeFromDevice([id])),
    !onDevice.has(id) && option('Скачать на устройство', () => downloadForOffline([id])),
    option('Удалить везде', () => deleteTrack(id), 'danger'),
  ];
  menu.replaceChildren(...parts.filter(Boolean));
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, anchor.mouse ? Math.min(r.left, innerWidth - menu.offsetWidth - 8) : r.right - menu.offsetWidth)}px`;
  menu.style.top = `${Math.max(8, Math.min(r.bottom, innerHeight - menu.offsetHeight - 8))}px`;
}

let toastTimer;
function toast(text) {
  const box = $('#toast'), ms = Math.max(3000, text.length * 90);
  box.textContent = text;
  box.className = /не удалось|не получилось|ошибк|не работает|нет доступа|не найден/i.test(text) ? 'bad' : /добавлен|готов|сохранён|сохранена|скопирован|в любимых|включён|убрано|удалён|обновлен/i.test(text) ? 'ok' : '';
  box.style.setProperty('--ms', ms + 'ms');
  box.hidden = false;
  void box.offsetWidth; box.classList.add('tick'); // полоска времени начинается заново
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, ms);
}

// ---------- события ----------
document.querySelectorAll('[data-nav]').forEach((b) => {
  b.onclick = (e) => {
    if (b.dataset.nav !== 'create') return go({ name: b.dataset.nav });
    e.stopPropagation();
    openMenu([['♫  Новый плейлист', () => createPlaylist()], ['＋  Добавить треки', () => $('#file-input').click()]], b);
  };
});
$('#new-playlist').onclick = () => createPlaylist();
// на телефоне нажатие на играющий трек открывает плеер на весь экран
$('#player .now').onclick = (e) => {
  if (isPhone() && current && !e.target.closest('button')) document.body.classList.add('full-player');
};
$('#file-input').onchange = async (e) => { await addFiles(e.target.files); e.target.value = ''; };
$('#play').onclick = toggle;
$('#prev').onclick = () => step(-1);
$('#next').onclick = () => step(1);
$('#order').onclick = (e) => { e.stopPropagation(); chooseOrder(e.currentTarget); };
$('#repeat').onclick = (e) => { e.stopPropagation(); chooseRepeat(e.currentTarget); };
$('#queue-button').onclick = () => toggleQueue();
$('#sleep-button').onclick = (e) => { e.stopPropagation(); sleepMenu(e.currentTarget); };
$('#now-like').onclick = () => toggleLike(current);
$('#now-share').onclick = (e) => { e.stopPropagation(); if (current) shareTrack(current); };
$('#from').onclick = () => { const v = (playSource || {}).view; document.body.classList.remove('full-player'); if (v) go(v); };
$('#now-add').onclick = (e) => { e.stopPropagation(); if (current) playlistSheet([current]); };
$('#duration').onclick = () => { showRemain = !showRemain; localStorage.remain = showRemain ? '1' : '0'; $('#duration').textContent = durationText(); };
$('#seek').oninput = (e) => { if (audio.duration) audio.currentTime = e.target.value / 1000 * audio.duration; };
$('#volume').oninput = (e) => { userVolume = e.target.value / 100; localStorage.volume = e.target.value; applyVolume(); };

audio.onplay = audio.onpause = renderPlayer;
audio.onended = () => { if (!longStillCooking()) trackEnded(); };
let showRemain = localStorage.remain === '1'; // справа время до конца (−2:24) вместо длины трека
const durationText = () => (showRemain && audio.duration ? '−' + fmt(audio.duration - audio.currentTime) : fmt(audio.duration));
audio.ontimeupdate = () => {
  if (document.hidden) return; // экран погашен: полосу и время никто не видит
  $('#time').textContent = fmt(audio.currentTime);
  $('#duration').textContent = durationText();
  const part = audio.duration ? audio.currentTime / audio.duration : 0;
  $('#seek').value = part * 1000;
  $('#mini-line').style.width = `${part * 100}%`;
};
audio.onseeked = audio.ondurationchange = () => updateMedia(true);

if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('previoustrack', () => step(-1));
  navigator.mediaSession.setActionHandler('nexttrack', () => step(1));
  // клавиши на клавиатуре и панель Windows: продолжаем так же, как кнопкой в приложении
  navigator.mediaSession.setActionHandler('play', () => resumePlayback());
  navigator.mediaSession.setActionHandler('pause', () => audio.pause());
  // перемотка с экрана блокировки и из шторки
  const handler = (name, run) => { try { navigator.mediaSession.setActionHandler(name, run); } catch { /* браузер не умеет */ } };
  handler('seekto', (e) => { audio.currentTime = e.seekTime; });
  handler('seekbackward', (e) => { audio.currentTime = Math.max(0, audio.currentTime - (e.seekOffset || 10)); });
  handler('seekforward', (e) => { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (e.seekOffset || 10)); });
  let shownAt = 0;
  const position = () => {
    if (!audio.duration || !isFinite(audio.duration)) return;
    try { navigator.mediaSession.setPositionState({ duration: audio.duration, position: Math.min(audio.currentTime, audio.duration), playbackRate: audio.playbackRate || 1 }); } catch { /* пропускаем */ }
  };
  audio.addEventListener('timeupdate', () => { if (Date.now() - shownAt > 5000) { shownAt = Date.now(); position(); } });
  for (const name of ['loadedmetadata', 'seeked', 'play', 'pause']) audio.addEventListener(name, position);
}

document.addEventListener('click', (e) => {
  if (!$('#menu').contains(e.target)) $('#menu').hidden = true;
  if (!e.target.closest?.('#pl-popup, #menu .has-sub')) closePlaylistPopup();
});
$('#menu').addEventListener('mouseover', (e) => { if (!e.target.closest('.has-sub')) closePlaylistPopup(); });
new MutationObserver(() => { if ($('#menu').hidden) closePlaylistPopup(); }).observe($('#menu'), { attributes: true, attributeFilter: ['hidden'] });
// правой кнопкой мимо трека и плейлиста — меню закрывается
document.addEventListener('contextmenu', (e) => {
  if (!e.defaultPrevented) $('#menu').hidden = true;
});
// правой кнопкой по тому, что играет внизу
$('#player').addEventListener('contextmenu', (e) => {
  if (!current || touchPhone() || e.target.closest('input, select')) return;
  e.preventDefault();
  trackMenu(current, atMouse(e));
});
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.target.closest('input, button, dialog')) { e.preventDefault(); toggle(); }
});

const hasFiles = (e) => e.dataTransfer?.types.includes('Files');
document.addEventListener('dragover', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  document.body.classList.add('dragging');
});
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) document.body.classList.remove('dragging');
});
document.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  document.body.classList.remove('dragging');
  addFiles(e.dataTransfer.files);
});

(async () => {
  $('#volume').value = localStorage.volume ?? 80;
  userVolume = $('#volume').value / 100;
  audio.volume = userVolume;
  boostSelect();
  try {
    // хранилище может открыться раньше, чем догрузятся остальные файлы приложения — ждём их
    if (document.readyState === 'loading') await new Promise((ok) => addEventListener('DOMContentLoaded', ok, { once: true }));
    // хранилище бывает занято долю секунды (программа только что перезапустилась после обновления): пробуем несколько раз
    for (let attempt = 1; ; attempt++) {
      try { await openDb(); break; } catch (e) { if (attempt >= 4) throw e; await new Promise((ok) => setTimeout(ok, 600 * attempt)); }
    }
    await load();
    restoreSession();
    render();
    showAccountButton();
    if (isAndroidApp() || isDesktopApp()) checkUpdate();
    if (isAndroidApp()) setTimeout(() => window.takeSharedFiles(), 600); // открыли приложение через «Поделиться»
    if (window.desktop && sessionStorage.syncAfterSwitch) {
      sessionStorage.syncAfterSwitch = '';
      syncNow();
    } else if (!window.desktop && sessionStorage.syncAfterLogin && signedIn()) {
      sessionStorage.syncAfterLogin = ''; // вернулись со страницы входа Google — доделываем синхронизацию
      syncNow();
    } else {
      scheduleSync(1500);
      setTimeout(() => repairCovers().catch((e) => console.warn(e)), 5000);
      setTimeout(renewLoginQuietly, 2500); // iPhone: продлеваем вход, пока музыка не играет
    }
  } catch (e) {
    console.error(e);
    toast('Не удалось запустить плеер: ' + (e?.name || '') + ' ' + String(e?.message || e).slice(0, 120) + '. Закрой все окна плеера и открой заново');
  }
})();

if ('serviceWorker' in navigator && !window.desktop) navigator.serviceWorker.register('sw.js').catch(console.error);

// «＋» в медиатеке: новый плейлист или вход в общий по ссылке из письма
function newPlaylistMenu(anchor) {
  if (!CONFIG.apiKey) return createPlaylist();
  openMenu([['Создать плейлист', () => createPlaylist()], ['Ссылка из письма (общий плейлист)', () => pasteShareLink()]], anchor);
}
