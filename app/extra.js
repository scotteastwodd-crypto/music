'use strict';
// Правка названия, свайпы на телефоне, автовоспроизведение, умный поиск,
// действия с выбранными треками, отмена удаления и клавиши на ПК.

// ---------- изменить название и исполнителя ----------
function editTrack(id, unnamed = false) {
  const t = byId(id);
  if (!t) return;
  const dialog = el('dialog', { className: 'where edit' });
  const field = (label, value) => {
    const input = el('input', { type: 'text', value, maxLength: 200, autocomplete: 'off' });
    input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); save(); } };
    return [el('label', {}, el('span', { textContent: label }), input), input];
  };
  const [titleRow, title] = field('Название', unnamed ? '' : t.title);
  const [artistRow, artist] = field('Исполнитель', t.artist === 'Неизвестный исполнитель' ? '' : t.artist);
  // Что не нужно играть: тишина или болтовня в начале и конце
  const [startRow, trimStart] = field('Пропустить в начале, сек', t.trimStart || '');
  const [endRow, trimEnd] = field('Пропустить в конце, сек', t.trimEnd || '');
  const seconds = (input) => Math.max(0, parseFloat(String(input.value).replace(',', '.')) || 0);
  const findQuiet = el('button', {
    className: 'option', textContent: 'Найти тишину в начале и конце',
    onclick: async () => {
      toast('Ищу тишину…');
      const found = await findSilence(id).catch((e) => { console.error(e); return null; });
      if (!found) return toast('Не получилось проверить этот трек');
      trimStart.value = found.start || '';
      trimEnd.value = found.end || '';
      toast(found.start || found.end ? `Нашёл: в начале ${found.start} с, в конце ${found.end} с. Нажми «Сохранить»` : 'Тишины в начале и конце нет');
    },
  });
  const trimBox = el('div', { className: 'trim-box' }, startRow, endRow, findQuiet);
  async function save() {
    if (!unnamed) {
      const a = seconds(trimStart);
      const b = seconds(trimEnd);
      if (a + b > (t.duration || Infinity) - 5) return toast('Слишком много обрезано: от трека почти ничего не останется');
      if (a > 0) t.trimStart = Math.round(a * 10) / 10; else delete t.trimStart;
      if (b > 0) t.trimEnd = Math.round(b * 10) / 10; else delete t.trimEnd;
    }
    t.title = title.value.trim() || t.title;
    t.artist = artist.value.trim() || 'Неизвестный исполнитель';
    dialog.close();
    await saveTrack(t);
    if (id === current) {
      if ('mediaSession' in navigator) {
        const art = coverUrl(t);
        navigator.mediaSession.metadata = new MediaMetadata({ title: t.title, artist: t.artist, artwork: art ? [{ src: art, sizes: '512x512', type: t.cover?.type || 'image/jpeg' }] : [] });
      }
      updateMedia(true);
    }
    render();
    toast('Сохранено');
  }
  // «Исполнитель - Название» часто попадает в название целиком или поля перепутаны
  const swap = el('button', { className: 'option', textContent: '⇅ Поменять местами', onclick: () => { [title.value, artist.value] = [artist.value, title.value]; } });
  dialog.append(el('p', { textContent: unnamed ? 'В файле нет названия. Как назвать трек?' : 'Изменить трек' }), titleRow, artistRow, ...(unnamed ? [] : [trimBox]),
    el('div', { className: 'options' },
      el('button', { className: 'option primary', textContent: 'Сохранить', onclick: save }), swap,
      el('button', { className: 'option', textContent: 'Отмена', onclick: () => dialog.close() })));
  const closed = new Promise((ok) => { dialog.onclose = () => { setTimeout(() => dialog.remove(), 300); ok(); }; });
  document.body.append(dialog);
  dialog.showModal();
  return closed;
}

// ---------- «⋯» в плеере на весь экран ----------
$('#now-more').append(icon('more'));
$('#now-more').onclick = (e) => { e.stopPropagation(); if (current) trackMenu(current, e.currentTarget); };

// ---------- свайп по треку вправо — в очередь ----------
let swipedRow = null;
const rowUnder = (target) => (view.name !== 'queue' && !selecting ? target.closest?.('#main .row[data-id]') : null);
const dropRow = () => {
  const row = swipedRow;
  swipedRow = null;
  if (!row) return;
  row.style.transition = 'transform .25s var(--ease)';
  row.style.transform = '';
  setTimeout(() => { row.style.transition = ''; row.classList.remove('swiping', 'ready'); }, 260);
};
swipeable(document.querySelector('#main'), {
  allow: (target) => { swipedRow = isPhone() ? rowUnder(target) : null; return !!swipedRow && !target.closest('button'); },
  move: ({ axis, dx }) => {
    if (axis !== 'x' || dragging || dx <= 0 || !swipedRow) return;
    swipedRow.classList.add('swiping');
    swipedRow.classList.toggle('ready', dx > 80);
    swipedRow.style.transform = `translateX(${Math.min(dx, 130)}px)`;
  },
  end: ({ axis, dx }, cancelled) => {
    const row = swipedRow;
    dropRow();
    if (row && !cancelled && !dragging && axis === 'x' && dx > 80) addToQueue(row.dataset.id);
  },
});

// ---------- свайп по мини-плееру или обложке — следующий и прошлый ----------
function swipeTrack(dir) {
  if (dir < 0 && audio.currentTime > 3) audio.currentTime = 0; // свайп назад сразу даёт прошлый трек, а не начало этого
  step(dir);
}
const nowBox = document.querySelector('#player .now');
swipeable(document.querySelector('#player'), {
  allow: (target) => isPhone() && !!current && nowBox.contains(target) && !target.closest('button'),
  move: ({ axis, dx }) => {
    if (axis !== 'x') return;
    nowBox.style.transform = `translateX(${dx * 0.6}px)`;
    nowBox.style.opacity = String(1 - Math.min(Math.abs(dx) / 400, 0.6));
  },
  end: ({ axis, dx }, cancelled) => {
    if (axis !== 'x') return;
    if (!cancelled && Math.abs(dx) > 60) {
      nowBox.style.transform = nowBox.style.opacity = '';
      swipeTrack(dx < 0 ? 1 : -1);
    } else {
      slideBack(nowBox);
    }
  },
});

// ---------- автовоспроизведение ----------
const autoplayOn = () => localStorage.autoplay !== 'off';
let autoAdded = new Set();

// Список кончается — дописываем продолжение: сначала тот же исполнитель, потом остальное из медиатеки.
function continuePlaying() {
  if (loops || !autoplayOn() || repeatMode !== 'off' || userQueue.some(byId) || plan.slice(position + 1).some(playable)) return false;
  const now = current || plan[position];
  const planned = new Set(plan);
  let pool = tracks.map((t) => t.id).filter((id) => !planned.has(id) && playable(id));
  const fresh = !pool.length; // играла вся медиатека — начинаем новый круг
  if (fresh) {
    const lately = new Set(played.slice(-Math.min(15, Math.floor(tracks.length / 2))));
    pool = tracks.map((t) => t.id).filter((id) => id !== now && playable(id) && !lately.has(id));
  }
  if (!pool.length) return false;
  const artist = (byId(now)?.artist || '').toLowerCase();
  const same = shuffled(pool.filter((id) => artist && artist !== 'неизвестный исполнитель' && byId(id).artist.toLowerCase() === artist)).slice(0, 5);
  const picks = [...same, ...smartShuffled(pool.filter((id) => !same.includes(id)))].slice(0, 30);
  if (fresh || position < 0) {
    plan = byId(now) ? [now] : [];
    context = [...plan];
    position = plan.length - 1;
  } else {
    plan = plan.slice(0, position + 1);
  }
  plan.push(...picks);
  context.push(...picks.filter((id) => !context.includes(id)));
  for (const id of picks) autoAdded.add(id);
  return true;
}

// включили повтор — дописанное убираем, чтобы повторялся только свой список
function dropAutoplay() {
  const ahead = new Set(plan.slice(position + 1).filter((id) => autoAdded.has(id)));
  plan = plan.filter((id, i) => i <= position || !ahead.has(id));
  context = context.filter((id) => !ahead.has(id));
}

function autoplaySwitch() {
  const box = el('input', { type: 'checkbox', checked: autoplayOn() });
  box.onchange = () => {
    localStorage.autoplay = box.checked ? 'on' : 'off';
    if (!box.checked) dropAutoplay(); else continuePlaying();
    renderQueuePanel();
  };
  return el('label', { className: 'switch' }, box, el('span', { textContent: 'Автовоспроизведение: после поиска или одного трека играть дальше из медиатеки' }));
}

// ---------- умный поиск ----------
const plain = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
// не та раскладка: «цууклтв» → «weeknd», «rjh;» → «корж»
const EN_KEYS = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
const RU_KEYS = 'йцукенгшщзхъфывапролджэячсмитьбюе';
const swapLayout = (s) => [...s].map((c) => {
  const en = EN_KEYS.indexOf(c);
  if (en >= 0) return RU_KEYS[en];
  const ru = RU_KEYS.indexOf(c);
  return ru >= 0 ? EN_KEYS[ru] : c;
}).join('');

// «Костяк» слова для сравнения русского с английским: «викенд» и «weeknd» → «vknd»
const bones = (word) => {
  const s = sound(word.replace(/igh/g, 'ai').replace(/ee/g, 'i'));
  return s && s.replace(/^[aeiou]+/, '*').replace(/(?!^)[aeiou]/g, '').replace(/(.)\1+/g, '$1');
};
const cyrillic = (s) => /[а-я]/.test(s);

const wordCache = new Map();
function words(text) {
  let list = wordCache.get(text);
  if (!list) {
    list = plain(text).split(/[^\p{L}\p{N}$]+/u).filter(Boolean).map((w) => ({ w, s: sound(w), b: bones(w), ru: cyrillic(w) }));
    wordCache.set(text, list);
  }
  return list;
}

// Насколько текст подходит под запрос: 3 — как написано, 2 — раскладка или «на слух», 1 — с опечаткой, 0 — нет.
function matchScore(text, query) {
  const q = plain(query);
  if (!q) return 3;
  const hay = plain(text);
  if (hay.includes(q)) return 3;
  const swapped = swapLayout(q);
  if (swapped !== q && hay.includes(swapped)) return 2;
  const have = words(text);
  let score = 2;
  for (const part of words(q)) {
    if (hay.includes(part.w)) continue;
    const bySound = part.s.length >= 2 && have.some((h) => h.s.startsWith(part.s)
      || (part.ru !== h.ru && part.w.length >= 4 && part.b.length >= 3 && h.b.startsWith(part.b)));
    if (bySound) continue;
    if (part.s.length >= 4 && have.some((h) => wordLike(h.s, part.s) >= 0.66)) { score = 1; continue; }
    return 0;
  }
  return score;
}

// Лучшие совпадения сверху. Похожее «с опечаткой» показываем, только если точного нет.
function best(items, text, query) {
  const scored = items.map((item, i) => ({ item, i, score: matchScore(text(item), query) })).filter((x) => x.score);
  const sure = scored.filter((x) => x.score > 1);
  return (sure.length ? sure : scored).sort((a, b) => b.score - a.score || a.i - b.i).map((x) => x.item);
}
const smartFind = (query) => best(tracks, (t) => `${t.title} ${t.artist}`, query).map((t) => t.id);

const recentSearches = () => { try { return JSON.parse(localStorage.searches || '[]'); } catch { return []; } };
function keepSearch() {
  const q = query.trim();
  if (q.length < 2) return;
  localStorage.searches = JSON.stringify([q, ...recentSearches().filter((x) => plain(x) !== plain(q))].slice(0, 8));
}
// запрос запоминаем, когда по нему что-то открыли или включили
document.querySelector('#main').addEventListener('click', (e) => {
  if (view.name === 'libsearch' && e.target.closest('.row[data-id], .found')) keepSearch();
}, true);

// что показать под строкой поиска: исполнители, плейлисты, треки
function searchResults(input, fill) {
  const q = query.trim();
  if (!q) {
    const recent = recentSearches();
    const ids = visibleIds();
    return [
      recent.length > 0 && el('div', { className: 'bar recent' },
        ...recent.map((text) => pill(text, () => { query = input.value = text; fill(); })),
        el('button', { className: 'pill clear', textContent: '✕ Очистить', onclick: () => { delete localStorage.searches; fill(); } })),
      ids.length ? trackList(ids) : empty('Ничего не найдено'),
    ];
  }
  const ids = visibleIds();
  const artists = [...new Set(tracks.map((t) => t.artist).filter((a) => a && a !== 'Неизвестный исполнитель'))];
  const who = best(artists, (a) => a, q).slice(0, 5);
  const lists = best(playlists, (p) => p.name, q).slice(0, 5);
  const found = (name, sub, cover, open) => el('button', { className: 'pl big found', onclick: open },
    cover, el('div', { className: 'meta' }, el('div', { className: 'title', textContent: name }), el('div', { className: 'sub', textContent: sub })));
  return [
    ...who.map((name) => {
      const own = tracks.filter((t) => t.artist === name);
      const pick = own.find((t) => t.cover);
      return found(name, `Исполнитель · треков: ${own.length}`, coverEl(pick ? coverUrl(pick) : null, '☺', 'round-cover'),
        () => { query = input.value = name; keepSearch(); fill(); });
    }),
    ...lists.map((p) => found(p.name, `Плейлист · ${p.tracks.length}`, playlistCover(p, ''), () => go({ name: 'playlist', id: p.id }))),
    ids.length ? trackList(ids) : (!who.length && !lists.length && empty('Ничего не найдено')),
  ];
}

// ---------- отмена удаления ----------
function toastAction(text, label, run, ms = 7000) {
  toast(text);
  $('#toast').append(el('button', { textContent: label, onclick: (e) => { e.stopPropagation(); $('#toast').hidden = true; run(); } }));
  $('#toast').style.setProperty('--ms', ms + 'ms');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, ms);
}

// Удаляем не сразу: с экрана пропадает тут же, а из памяти устройства — когда вышло время на «Отменить».
let pendingDelete = null;
function flushDelete() {
  const pending = pendingDelete;
  pendingDelete = null;
  if (!pending) return;
  clearTimeout(pending.timer);
  pending.commit().catch((e) => { console.error(e); toast('Не получилось удалить'); });
}
function deferDelete(message, hide, commit) {
  flushDelete();
  hide();
  const pending = pendingDelete = { commit, timer: setTimeout(flushDelete, 7000) };
  toastAction(message, 'Отменить', async () => {
    if (pendingDelete !== pending) return;
    clearTimeout(pending.timer);
    pendingDelete = null;
    await load(); // в памяти устройства всё на месте — просто читаем заново
    render();
    toast('Вернул');
  });
}
// свернули или закрыли приложение — ждать отмены уже некому
document.addEventListener('visibilitychange', () => { if (document.hidden) flushDelete(); });

function removeWithUndo(ids) {
  const gone = new Set(ids);
  const one = ids.length === 1 && byId(ids[0]);
  deferDelete(one ? `«${one.title}» удалён` : `Удалено треков: ${ids.length}`, () => {
    if (gone.has(current)) { audio.pause(); audio.removeAttribute('src'); current = null; stopMedia(); document.body.classList.remove('full-player'); }
    tracks = tracks.filter((t) => !gone.has(t.id));
    render();
  }, async () => {
    for (const id of ids) await removeTrack(id);
  });
}

async function removeFromPlaylist(playlistId, id) {
  const playlist = playlists.find((p) => p.id === playlistId);
  const at = playlist.tracks.indexOf(id);
  playlist.tracks = playlist.tracks.filter((x) => x !== id);
  await savePlaylist(playlist);
  render();
  toastAction('Убрано из плейлиста', 'Отменить', async () => {
    const now = playlists.find((p) => p.id === playlistId);
    if (!now || now.tracks.includes(id)) return;
    now.tracks.splice(at, 0, id);
    await savePlaylist(now);
    render();
  });
}

// ---------- действия с выбранными треками ----------
function queueMany(ids) {
  const list = ids.filter(playable);
  if (!list.length) return toast('Нечего добавить: треки не скачаны, а интернета нет');
  if (!current) return play(list[0], list);
  const fresh = list.filter((id) => id !== current);
  userQueue = [...userQueue.filter((id) => !fresh.includes(id)), ...fresh];
  queueChanged();
  toast(`Добавлено в очередь: ${fresh.length}`);
}

function chosenActions() {
  const chosen = () => [...selecting.ids].filter(byId);
  const allLiked = selecting.ids.size > 0 && chosen().every((id) => byId(id).liked);
  const act = (text, run, extra = '') => pill(text, (e) => {
    e.stopPropagation();
    const ids = chosen();
    if (!ids.length) return toast('Сначала отметь треки');
    run(ids);
  }, null, extra);
  return [
    act('В очередь', (ids) => { selecting = null; render(); queueMany(ids); }),
    act(allLiked ? 'Из любимых' : '♥ В любимые', async (ids) => {
      for (const id of ids) { const t = byId(id); t.liked = !allLiked; await saveTrack(t); }
      selecting = null;
      render();
      toast(allLiked ? `Убрано из любимых: ${ids.length}` : `В любимых: ${ids.length}`);
    }),
    act('Удалить', async (ids) => {
      if (!await ask(`Удалить выбранные треки (${ids.length}) везде? После синхронизации они удалятся с Диска и с других устройств.`, '', false)) return;
      selecting = null;
      removeWithUndo(ids);
    }, 'danger'),
  ];
}

// ---------- сортировка «Любимых» ----------
const LIKED_SORTS = [['old', 'Сначала старые'], ['new', 'Сначала новые'], ['title', 'По названию'], ['artist', 'По исполнителю'], ['short', 'Сначала короткие'], ['long', 'Сначала длинные']];
function likedIds() {
  const list = [...liked()];
  const by = (...fields) => (a, b) => fields.reduce((diff, f) => diff || String(a[f] || '').localeCompare(String(b[f] || ''), 'ru', { numeric: true, sensitivity: 'base' }), 0);
  const mode = localStorage.likedSort || 'old';
  if (mode === 'new') list.reverse();
  if (mode === 'title') list.sort(by('title', 'artist'));
  if (mode === 'artist') list.sort(by('artist', 'title'));
  if (mode === 'short') list.sort((a, b) => (a.duration || 0) - (b.duration || 0));
  if (mode === 'long') list.sort((a, b) => (b.duration || 0) - (a.duration || 0));
  return list.map((t) => t.id);
}
function sortLiked(anchor) {
  choices(LIKED_SORTS, localStorage.likedSort || 'old', (mode) => {
    localStorage.likedSort = mode;
    followOrder(likedIds());
    render();
  }, anchor);
}

// ---------- показать играющий трек ----------
function revealCurrent() {
  if (!current || !byId(current)) return;
  listQuery = '';
  selecting = null;
  if (view.name === 'queue' || view.name === 'settings' || !visibleIds().includes(current)) {
    // сначала список, из которого включили, потом все треки на главной
    const own = context.filter((id) => !autoAdded.has(id));
    const same = (ids) => ids.length === own.length && own.every((id) => ids.includes(id));
    const playlist = playlists.find((p) => p.tracks.includes(current) && same(p.tracks.filter(byId)));
    go(playlist ? { name: 'playlist', id: playlist.id }
      : byId(current).liked && same(likedIds()) ? { name: 'liked' } : { name: 'home' });
  } else {
    document.body.classList.remove('full-player');
  }
  // список рисуется порциями — дорисовываем до нужного трека
  listShown = { key: listKey(), count: visibleIds().indexOf(current) + 60 };
  render();
  const row = document.querySelector(`#main .row[data-id="${CSS.escape(current)}"]`);
  if (!row) return;
  row.scrollIntoView({ block: 'center' });
  row.animate([{ background: 'var(--accent)' }, { background: 'transparent' }], { duration: 1100, easing: 'ease-in' });
}
for (const node of [$('#now-title'), $('#now-cover')]) {
  node.addEventListener('click', () => { if (!isPhone()) revealCurrent(); });
}

// ---------- клавиши и боковая кнопка мыши на ПК ----------
function nudgeVolume(by) {
  const slider = $('#volume');
  slider.value = Math.max(0, Math.min(100, Number(slider.value) + by));
  slider.dispatchEvent(new Event('input'));
  showVolume(Number(slider.value));
}
const seekBy = (seconds) => { if (audio.duration) audio.currentTime = Math.max(0, Math.min(audio.duration - 0.5, audio.currentTime + seconds)); };

document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyF') {
    e.preventDefault();
    if (view.name !== 'libsearch') go({ name: 'libsearch' });
    return $('#main input.search')?.select();
  }
  if ((e.ctrlKey || e.metaKey) && e.code === 'KeyA' && !e.target.closest('input, textarea, select') && !isPhone()) {
    const ids = visibleIds();
    if (ids.length && ['home', 'liked', 'top', 'recent', 'fresh', 'forgotten', 'playlist', 'libsearch'].includes(view.name)) {
      e.preventDefault();
      if (!selecting) selecting = { target: null, ids: new Set() };
      for (const id of ids) selecting.ids.add(id);
      render();
      return toast('Выбрано треков: ' + selecting.ids.size);
    }
  }
  if (e.key === 'Escape') {
    if (!$('#menu').hidden || document.body.classList.contains('full-player') || selecting) window.handleBack();
    else if (e.target.matches('input.search')) e.target.blur();
    return;
  }
  if (e.altKey && e.key === 'ArrowLeft') { e.preventDefault(); return void window.handleBack(); }
  // в полях ввода и на ползунках стрелки работают как обычно
  if (e.altKey || e.target.closest('input, textarea, select')) return;
  const run = {
    ArrowLeft: () => (e.ctrlKey ? step(-1) : seekBy(-5)),
    ArrowRight: () => (e.ctrlKey ? step(1) : seekBy(5)),
    ArrowUp: () => nudgeVolume(5),
    ArrowDown: () => nudgeVolume(-5),
  }[e.key];
  if (!run) return;
  e.preventDefault();
  run();
});
document.addEventListener('mouseup', (e) => { if (e.button === 3) { e.preventDefault(); window.handleBack(); } });

// ---------- скорость воспроизведения ----------
const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
let playSpeed = SPEEDS.includes(+localStorage.speed) ? +localStorage.speed : 1;

function applySpeed() {
  audio.defaultPlaybackRate = audio.playbackRate = playSpeed;
  const label = `${String(playSpeed).replace('.', ',')}×`;
  $('#speed').textContent = label;
  $('#speed').classList.toggle('on', playSpeed !== 1);
  $('#speed').title = `Скорость: ${label}`;
}
audio.addEventListener('loadedmetadata', () => { audio.playbackRate = playSpeed; });
$('#speed').onclick = (e) => {
  e.stopPropagation();
  choices(SPEEDS.map((s) => [s, s === 1 ? 'Обычная (1×)' : `${String(s).replace('.', ',')}×`]), playSpeed,
    (s) => { playSpeed = s; localStorage.speed = s; applySpeed(); }, e.currentTarget);
};
applySpeed();

// ---------- пропуск начала и конца трека ----------
// Тишину ищем в самом файле: берём самые тихие места с краёв, где громкость почти нулевая.
async function findSilence(id, QUIET = 0.005) {
  const t = byId(id);
  const file = await done(store('files').get(id));
  if (!file) { toast('Сначала скачай трек на это устройство'); return null; }
  if ((t?.duration || 0) > 30 * 60) { toast('Трек слишком длинный для поиска: укажи время вручную'); return null; }
  const pcm = await new OfflineAudioContext(2, 1, 22050).decodeAudioData(await (await playableFile(file)).arrayBuffer());
  const window = Math.floor(pcm.sampleRate * 0.05);
  const count = Math.floor(pcm.length / window);
  const loud = new Float32Array(count);
  for (let c = 0; c < pcm.numberOfChannels; c++) {
    const data = pcm.getChannelData(c);
    for (let w = 0; w < count; w++) {
      let peak = 0;
      for (let i = w * window, end = i + window; i < end; i += 4) peak = Math.max(peak, Math.abs(data[i]));
      loud[w] = Math.max(loud[w], peak);
    }
  }
  // QUIET: 0,005 (примерно −46 дБ) считаем тишиной; порог мягкий, чтобы не задеть тихие вступления и затухания
  const first = loud.findIndex((v) => v > QUIET);
  if (first < 0) return { start: 0, end: 0 };
  let last = count - 1;
  while (last > 0 && loud[last] <= QUIET) last--;
  const round = (x) => Math.round(x * 10) / 10;
  const start = round(Math.max(0, first * 0.05 - 0.15));
  const end = round(Math.max(0, pcm.duration - (last + 1) * 0.05 - 0.15));
  return { start: start >= 0.4 ? start : 0, end: end >= 0.6 ? end : 0 };
}

// ---------- автоматическая обрезка тишины ----------
// Файлы не меняются: у трека запоминаются секунды тишины в начале и в конце, и плеер их пропускает.
// Проверяем по одному треку, пока играет музыка — только следующий, на паузе — понемногу всё остальное.
const autoTrimOn = () => localStorage.autoTrim !== 'off';
let trimming = false;
const needsTrimCheck = (t) => !t.quietChecked && onDevice.has(t.id) && (t.duration || 0) <= 30 * 60;
async function trimCheck(id) {
  const t = byId(id);
  if (!t || !needsTrimCheck(t)) return false;
  try {
    const found = await findSilence(id);
    if (byId(id) !== t) return false; // пока считали, трек удалили
    if (found) {
      // что пользователь задал сам, не трогаем
      if (!t.trimStart && found.start) t.trimStart = found.start;
      if (!t.trimEnd && found.end) t.trimEnd = found.end;
      if ((t.trimStart || 0) + (t.trimEnd || 0) > (t.duration || Infinity) - 5) { delete t.trimStart; delete t.trimEnd; }
    }
    t.quietChecked = 1;
    await done(store('tracks', 'readwrite').put(t)); // без отметки «изменён»: это не правка пользователя
    return true;
  } catch (err) {
    console.error(err);
    t.quietChecked = 1; // файл не читается: второй раз не пробуем
    return false;
  }
}
async function trimAhead() {
  if (trimming || !autoTrimOn() || !db) return;
  if (typeof quietFor === 'function' && !quietFor(audio.paused ? 30000 : 4000)) return;
  const next = plan[position + 1];
  const id = audio.paused ? tracks.find(needsTrimCheck)?.id : next && byId(next) && needsTrimCheck(byId(next)) ? next : null;
  if (!id) return;
  trimming = true;
  try { await trimCheck(id); } finally { trimming = false; }
}
setInterval(() => { if (!document.hidden || !audio.paused) trimAhead(); }, 3000);

// «Обрезать тишину у всех треков» разом, с отчётом
async function trimAll() {
  const list = tracks.filter(needsTrimCheck);
  if (!list.length) return toast('Все треки уже проверены');
  let n = 0, cut = 0;
  while (trimming) await idle();
  trimming = true;
  try {
    for (const t of list) {
      n++;
      toast(`Проверяю тишину: ${n} из ${list.length}`);
      const before = (t.trimStart || 0) + (t.trimEnd || 0);
      if (await trimCheck(t.id) && (t.trimStart || 0) + (t.trimEnd || 0) > before) cut++;
      await idle();
    }
  } finally { trimming = false; }
  render();
  toast(`Готово: тишина убрана у ${cut} из ${list.length} треков`);
}
// сбросить: вернуть начало и конец всех треков, как в файле (то, что задано вручную, тоже)
async function trimReset() {
  if (!await ask('Вернуть начало и конец всех треков как в файле? Заданное вручную тоже сбросится.', '', false)) return;
  for (const t of tracks) {
    if (!t.trimStart && !t.trimEnd && !t.quietChecked) continue;
    delete t.trimStart; delete t.trimEnd; t.quietChecked = 1; // проверен: само больше не обрезается
    await done(store('tracks', 'readwrite').put(t));
  }
  render();
  toast('Начало и конец треков возвращены');
}
function trimSwitch() {
  const box = el('input', { type: 'checkbox', checked: autoTrimOn() });
  box.onchange = () => { localStorage.autoTrim = box.checked ? 'on' : 'off'; if (box.checked) toast('Буду убирать тишину в начале и конце треков (сами файлы не меняются)'); };
  return el('div', { className: 'trim-settings' },
    el('label', { className: 'switch' }, box, ' Убирать тишину в начале и конце треков (само)'),
    el('div', { className: 'bar' }, pill('Проверить все треки сейчас', trimAll), pill('Вернуть как в файлах', trimReset)));
}

// дошли до обрезанного конца — как будто трек закончился
let trimmedSrc = '';
audio.addEventListener('timeupdate', () => {
  const t = byId(current);
  if (!t?.trimEnd || fading) return;
  const end = (audio.duration || t.duration || 0) - t.trimEnd;
  if (!(end > 5)) return;
  if (audio.currentTime < end - 1) trimmedSrc = '';
  if (audio.currentTime < end || trimmedSrc === audio.src) return;
  trimmedSrc = audio.src;
  trackEnded();
});

// ---------- свайп в полном плеере: обложка едет за пальцем, влево — дальше, вправо — назад ----------
(() => {
  const player = document.querySelector('#player'), cover = document.querySelector('#now-cover');
  let x0 = null, y0 = 0, moved = false;
  const full = () => document.body.classList.contains('full-player');
  player.addEventListener('touchstart', (ev) => {
    x0 = null;
    if (!full() || ev.touches.length !== 1 || ev.target.closest('input, button, select, .progress, .controls, .extra')) return;
    x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; moved = false;
  }, { passive: true });
  player.addEventListener('touchmove', (ev) => {
    if (x0 === null) return;
    const dx = ev.touches[0].clientX - x0, dy = ev.touches[0].clientY - y0;
    if (!moved) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 12) return; // ждём, пока палец сдвинется, и только тогда решаем: это свайп вбок или нет
      if (Math.abs(dy) > Math.abs(dx)) { x0 = null; return; }
    }
    moved = true;
    cover.style.transition = 'none';
    cover.style.transform = 'translateX(' + Math.max(-120, Math.min(120, dx * 0.5)) + 'px)';
  }, { passive: true });
  const finish = (ev) => {
    if (x0 === null) return;
    const dx = (ev.changedTouches?.[0]?.clientX ?? x0) - x0;
    x0 = null;
    cover.style.transition = 'transform .2s ease';
    cover.style.transform = '';
    if (moved && Math.abs(dx) > 50) { step(dx < 0 ? 1 : -1); navigator.vibrate?.(8); }
  };
  player.addEventListener('touchend', finish);
  player.addEventListener('touchcancel', finish);
})();

// ---------- мелкие удобства ----------
// Название трека в заголовке окна (на ПК: видно в панели задач и при наведении)
if (window.desktop) {
  const title = () => { const t = byId(current); document.title = t ? t.artist + ' — ' + t.title : 'Моя музыка'; };
  for (const name of ['loadstart', 'play', 'pause', 'emptied']) audio.addEventListener(name, title);
}

// Быстрые клавиши (любая раскладка): L — в любимые, M — без звука, Q — очередь
document.addEventListener('keydown', async (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || document.querySelector('dialog[open]') || e.target.closest('input, textarea, select')) return;
  if (e.code === 'KeyL' && current) { e.preventDefault(); await toggleLike(current); toast(byId(current)?.liked ? 'В любимых' : 'Убрано из любимых'); }
  else if (e.code === 'KeyM') { e.preventDefault(); audio.muted = !audio.muted; toast(audio.muted ? 'Звук выключен' : 'Звук включён'); }
  else if (e.code === 'KeyQ') { e.preventDefault(); toggleQueue(); }
});

// Двойной тап по обложке в полном плеере — в любимые
(() => {
  const cover = document.querySelector('#now-cover');
  let last = 0, x = 0, y = 0;
  cover.addEventListener('touchend', (ev) => {
    if (!document.body.classList.contains('full-player') || !current) return;
    const t = ev.changedTouches[0];
    if (Math.hypot(t.clientX - x, t.clientY - y) > 12 && x) { x = 0; return; }
    const now = Date.now();
    if (now - last < 320) {
      last = 0;
      const track = byId(current);
      if (track && !track.liked) { toggleLike(current); toast('Добавлено в любимые'); } else toast('Уже в любимых');
      navigator.vibrate?.(15);
    } else last = now;
  });
  cover.addEventListener('touchstart', (ev) => { x = ev.touches[0].clientX; y = ev.touches[0].clientY; }, { passive: true });
})();

// Свайп по мини-плееру: влево — следующий трек, вправо — прошлый
(() => {
  const now = document.querySelector('#player .now');
  let x0 = null, y0 = 0;
  now.addEventListener('touchstart', (e) => { x0 = !document.body.classList.contains('full-player') && e.touches.length === 1 ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
  now.addEventListener('touchend', (e) => {
    if (x0 === null || !current) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) { step(dx < 0 ? 1 : -1); navigator.vibrate?.(10); }
  });
})();

// ---------- быстрый басс рядом с громкостью и громкость колесом мыши (ПК) ----------
function syncQuickBass() { const q = $('#bass-quick'); if (q) q.value = bass; }
(() => {
  const q = $('#bass-quick');
  if (!q) return;
  q.replaceChildren(...BASSES.map(([value, text]) => el('option', { value, textContent: '🎚 Басс: ' + (value ? '+' + value : 'выкл') })));
  syncQuickBass();
  q.onchange = () => { bass = Number(q.value); localStorage.bass = bass; applyVolume(); toast('Басс: ' + (bass ? '+' + bass + ' дБ' : 'выключен')); };
  $('#player').addEventListener('wheel', (e) => {
    if (isPhone() || e.target.closest('#queue-panel, select')) return;
    e.preventDefault();
    if (e.target.closest('.progress')) return seekBy(e.deltaY < 0 ? 5 : -5); // над полосой перемотки колесо листает трек
    nudgeVolume(e.deltaY < 0 ? 5 : -5);
  }, { passive: false });
})();


// ---------- плавная пауза и старт ----------
let needFadeIn = false, fadeTimer = 0;
function rampVolume(from, to, ms, done) {
  clearInterval(fadeTimer);
  const t0 = performance.now();
  fadeTimer = setInterval(() => {
    const k = Math.min(1, (performance.now() - t0) / ms);
    audio.volume = Math.max(0, Math.min(1, from + (to - from) * k));
    if (k >= 1) { clearInterval(fadeTimer); done?.(); }
  }, 20);
}
function softPause() {
  if (audio.paused) return;
  needFadeIn = true;
  if (graph) {
    const { context, gain } = graph;
    gain.gain.cancelScheduledValues(context.currentTime);
    gain.gain.setTargetAtTime(0, context.currentTime, 0.05);
    setTimeout(() => { audio.pause(); applyVolume(); }, 220);
  } else {
    const from = audio.volume;
    rampVolume(from, 0, 200, () => { audio.pause(); applyVolume(); });
  }
}
audio.addEventListener('play', () => {
  if (!needFadeIn) return;
  needFadeIn = false;
  if (graph) {
    const { context, gain } = graph;
    gain.gain.cancelScheduledValues(context.currentTime);
    gain.gain.setValueAtTime(0, context.currentTime);
    applyVolume();
  } else {
    applyVolume();
    const to = audio.volume;
    audio.volume = 0;
    rampVolume(0, to, 250);
  }
});

// ---------- значок звука: выключить и включить, двойной клик по обложке — в любимые (ПК) ----------
(() => {
  const mute = $('#mute');
  const icon = () => { mute.textContent = audio.muted || audio.volume === 0 && !graph ? '🔇' : '🔊'; };
  mute.onclick = () => { audio.muted = !audio.muted; icon(); toast(audio.muted ? 'Звук выключен' : 'Звук включён'); };
  audio.addEventListener('volumechange', icon);
  $('#now-cover').addEventListener('dblclick', async () => {
    if (isPhone() || !current) return;
    await toggleLike(current);
    toast(byId(current)?.liked ? 'В любимых' : 'Убрано из любимых');
  });
})();

// ---------- громкость запоминается отдельно для наушников и колонок (ПК, если система сообщает об устройствах) ----------
(async () => {
  if (!navigator.mediaDevices?.enumerateDevices || window.Capacitor) return;
  const outKey = async () => {
    try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput').map((d) => d.deviceId + d.label).sort().join('|'); } catch { return ''; }
  };
  const load = () => { try { return JSON.parse(localStorage.volByOut || '{}'); } catch { return {}; } };
  let key = await outKey();
  if (!key) return;
  const slider = $('#volume');
  slider.addEventListener('input', () => { const m = load(); m[key] = slider.value; localStorage.volByOut = JSON.stringify(m); });
  navigator.mediaDevices.addEventListener('devicechange', async () => {
    const next = await outKey();
    if (!next || next === key) return;
    key = next;
    const saved = load()[key];
    if (saved !== undefined && saved !== slider.value) { slider.value = saved; slider.dispatchEvent(new Event('input')); toast('Громкость для этого выхода: ' + saved + '%'); }
  });
})();


// ---------- время под курсором на полосе перемотки (ПК) ----------
(() => {
  const seek = $('#seek');
  const tip = el('div', { id: 'seek-tip', hidden: true });
  document.body.append(tip);
  seek.addEventListener('mousemove', (ev) => {
    const dur = audio.duration || byId(current)?.duration;
    if (isPhone() || !dur) return void (tip.hidden = true);
    const r = seek.getBoundingClientRect();
    const k = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
    tip.textContent = fmt(k * dur);
    tip.hidden = false;
    tip.style.left = Math.max(8, Math.min(innerWidth - 60, ev.clientX - 20)) + 'px';
    tip.style.top = (r.top - 34) + 'px';
  });
  seek.addEventListener('mouseleave', () => { tip.hidden = true; });
})();

// ---------- экран не гаснет в большом плеере, пока играет музыка и приложение открыто ----------
(() => {
  if (!navigator.wakeLock) return;
  let lock = null;
  const wanted = () => document.body.classList.contains('full-player') && !audio.paused && !document.hidden;
  const sync = async () => {
    try {
      if (wanted() && !lock) {
        lock = await navigator.wakeLock.request('screen');
        lock.addEventListener('release', () => { lock = null; });
      } else if (!wanted() && lock) { await lock.release(); lock = null; }
    } catch { lock = null; }
  };
  for (const name of ['play', 'pause', 'ended', 'emptied']) audio.addEventListener(name, sync);
  document.addEventListener('visibilitychange', sync);
  new MutationObserver(sync).observe(document.body, { attributes: true, attributeFilter: ['class'] });
})();


// ---------- перетащил трек на плейлист слева — он там (ПК) ----------
(() => {
  const list = $('#playlist-list');
  const TYPE = 'application/x-mymusic-track';
  const target = (ev) => (ev.dataTransfer?.types.includes(TYPE) ? ev.target.closest('.pl') : null);
  const clear = () => list.querySelectorAll('.drop-target').forEach((n) => n.classList.remove('drop-target'));
  list.addEventListener('dragover', (ev) => {
    const pl = target(ev);
    if (!pl) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = 'copy';
    if (!pl.classList.contains('drop-target')) { clear(); pl.classList.add('drop-target'); }
  });
  list.addEventListener('dragleave', (ev) => { if (!list.contains(ev.relatedTarget)) clear(); });
  list.addEventListener('drop', async (ev) => {
    const pl = target(ev);
    if (!pl) return;
    ev.preventDefault();
    clear();
    let ids = [];
    try { ids = JSON.parse(ev.dataTransfer.getData(TYPE)).filter(byId); } catch { return; }
    if (!ids.length) return;
    if (pl.dataset.playlist) {
      const playlist = playlists.find((p) => p.id === pl.dataset.playlist);
      if (!playlist || !canAdd(playlist)) return;
      const fresh = ids.filter((x) => !playlist.tracks.includes(x));
      playlist.tracks.push(...fresh);
      await savePlaylist(playlist);
      toast(addedMessage(playlist, fresh.length, ids.length));
    } else {
      const todo = ids.filter((x) => !byId(x).liked);
      for (const x of todo) await toggleLike(x);
      toast(todo.length ? 'Добавлено в любимые' : 'Уже в любимых');
    }
    render();
  });
  document.addEventListener('dragend', clear);
})();

// ---------- фоновые анимации замирают, когда музыка стоит и вы давно не трогали приложение ----------
setInterval(() => {
  document.body.classList.toggle('idle-anim', typeof quietFor === 'function' && audio.paused && quietFor(60000));
}, 5000);


// ---------- красивая шкала громкости вместо надписи «Громкость N%» (стиль зависит от темы) ----------
let volHudTimer = 0;
function showVolume(v) {
  return; // плашка громкости убрана по просьбе: громкость меняется без всплывающих надписей
  let hud = $('#vol-hud');
  if (!hud) {
    hud = el('div', { id: 'vol-hud', hidden: true }, el('span', { className: 'vh-icon' }), el('div', { className: 'vh-track' }, el('i', { className: 'vh-fill' })));
    document.body.append(hud);
  }
  hud.querySelector('.vh-icon').textContent = v === 0 ? '🔇' : v < 35 ? '🔈' : v < 70 ? '🔉' : '🔊';
  hud.style.setProperty('--v', v + '%');
  hud.hidden = false;
  hud.classList.remove('pop'); void hud.offsetWidth; hud.classList.add('pop');
  clearTimeout(volHudTimer);
  volHudTimer = setTimeout(() => { hud.hidden = true; }, 1300);
}

// ---------- ПК: своя верхняя панель и рамка окна, оформление берётся из темы ----------
// в приложении для Android тоже есть свой «мост» window.desktop (вход в Google), но рамки и верхней панели там быть не должно
if (window.desktop && !document.documentElement.classList.contains('android')) {
  document.documentElement.classList.add('has-titlebar');
  const bar = el('div', { id: 'titlebar' },
    el('img', { className: 'tb-logo', src: 'icon-192.png', alt: '' }),
    el('span', { id: 'tb-title', textContent: 'Моя музыка' }));
  const frame = el('div', { id: 'win-frame' });
  document.body.prepend(bar, frame);
  const sync = () => { $('#tb-title').textContent = document.title || 'Моя музыка'; };
  new MutationObserver(sync).observe(document.querySelector('title'), { childList: true, characterData: true, subtree: true });
  const paint = () => {
    const css = getComputedStyle(document.documentElement);
    const ok = (c) => /^#[0-9a-f]{6}$/i.test(c);
    const sym = css.getPropertyValue('--accent').trim();
    window.desktop.titlebar?.('#0b0b10', ok(sym) ? sym : '#ffffff');
  };
  new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
  paint(); sync();
  const playing = () => document.body.classList.toggle('tb-playing', !audio.paused);
  for (const ev of ['play', 'pause', 'ended', 'emptied']) audio.addEventListener(ev, playing);
}


// ---------- настройки: сворачиваемые разделы и поиск по ним ----------
(() => {
  const main = $('#main');
  const state = () => { try { return JSON.parse(localStorage.setOpen || '{}'); } catch { return {}; } };
  const DEFAULT_OPEN = ['Аккаунт Google', 'Музыка', 'Тема', 'Вид', 'Проверка медиатеки'];
  const isOpen = (title) => { const s = state(); return title in s ? s[title] : DEFAULT_OPEN.includes(title); };
  const enhance = () => {
    if (view.name !== 'settings' || main.querySelector('.set-search')) return;
    const head = main.querySelector('header.top');
    if (!head) return;
    // раздел «Вид»: плотность списка (ПК) и размер интерфейса
    const sections = [...main.querySelectorAll(':scope > section')].filter((s) => s.querySelector(':scope > h3'));
    const themeSec = sections.find((s) => s.querySelector('h3').textContent === 'Тема');
    const view2 = el('section', {}, el('h3', { textContent: 'Вид' }));
    const sel = (opts, cur, on) => { const s = el('select', { className: 'pill' }, ...opts.map(([v, t]) => el('option', { value: v, textContent: t }))); s.value = String(cur); s.onchange = () => on(s.value); return s; };
    if (!isPhone()) view2.append(sel([['off', 'Список: обычный'], ['on', 'Список: компактный']], localStorage.compact === 'on' ? 'on' : 'off', (v) => { localStorage.compact = v; applyLook(); }));
    view2.append(sel([['0.9', 'Размер интерфейса: мелко'], ['1', 'Размер интерфейса: обычный'], ['1.1', 'Размер интерфейса: крупно'], ['1.25', 'Размер интерфейса: очень крупно']], uiScale(), (v) => { localStorage.uiScale = v; applyLook(); }));
    if (themeSec) themeSec.after(view2); else head.after(view2);
    const all = [...main.querySelectorAll(':scope > section')].filter((s) => s.querySelector(':scope > h3'));
    for (const s of all) {
      const h = s.querySelector(':scope > h3'), title = h.textContent;
      s.classList.add('fold'); s.classList.toggle('closed', !isOpen(title));
      h.tabIndex = 0; h.setAttribute('role', 'button');
      const toggle = () => { s.classList.toggle('closed'); const st = state(); st[title] = !s.classList.contains('closed'); localStorage.setOpen = JSON.stringify(st); };
      h.onclick = toggle; h.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } };
    }
    const box = el('input', { className: 'search small set-search', type: 'search', placeholder: 'Поиск по настройкам' });
    box.oninput = () => {
      const q = box.value.trim().toLowerCase();
      for (const s of all) { const hit = !q || s.textContent.toLowerCase().includes(q); s.style.display = hit ? '' : 'none'; s.classList.toggle('force', !!q && hit); }
    };
    head.after(box);
  };
  new MutationObserver(enhance).observe(main, { childList: true });
  enhance();
})();

// ---------- вид: плотность списка (ПК) и размер интерфейса ----------
const uiScale = () => { const v = Number(localStorage.uiScale); return [0.9, 1, 1.1, 1.25].includes(v) ? v : 1; };
function applyLook() {
  const root = document.documentElement;
  root.classList.toggle('compact', localStorage.compact === 'on' && !isPhone());
  const z = uiScale();
  if (window.desktop?.zoom) { window.desktop.zoom(z); root.style.removeProperty('--ui-zoom'); } // на ПК масштабирует сама программа
  else if (z === 1) root.style.removeProperty('--ui-zoom');
  else root.style.setProperty('--ui-zoom', String(z));
  root.classList.toggle('scaled', !window.desktop?.zoom && z !== 1);
  root.style.setProperty('--tbh', (36 / z) + 'px'); root.style.setProperty('--tbr', (150 / z) + 'px'); // верхняя панель ПК: кнопки окна не масштабируются
}
applyLook();
addEventListener('resize', () => { const c = localStorage.compact === 'on' && !isPhone(); if (document.documentElement.classList.contains('compact') !== c) applyLook(); });

// ---------- бегущая строка для длинного названия трека ----------
(() => {
  const title = $('#now-title');
  if (!title) return;
  const player = $('#player');
  const measure = () => {
    title.classList.remove('marq');
    title.style.removeProperty('--mq'); title.style.removeProperty('--mqt');
    const over = title.scrollWidth - title.clientWidth;
    if (over > 6) {
      title.style.setProperty('--mq', '-' + (over + 12) + 'px');
      title.style.setProperty('--mqt', Math.max(6, over / 40 + 4).toFixed(1) + 's');
      title.classList.add('marq');
    }
  };
  let t = 0;
  const later = () => { clearTimeout(t); t = setTimeout(measure, 120); };
  new MutationObserver(later).observe(title, { childList: true, characterData: true, subtree: true });
  new MutationObserver(later).observe(document.body, { attributes: true, attributeFilter: ['class'] });
  addEventListener('resize', later);
  const run = () => player.classList.toggle('marq-on', !audio.paused && !document.hidden);
  for (const ev of ['play', 'pause', 'emptied']) audio.addEventListener(ev, run);
  document.addEventListener('visibilitychange', run);
})();

// ---------- полный плеер на телефоне: размытая обложка вместо фона ----------
(() => {
  const player = $('#player');
  const bg = el('div', { id: 'fp-bg' });
  player.prepend(bg);
  let shown = null;
  const sync = () => {
    if (!document.body.classList.contains('full-player')) return;
    const url = coverUrl(byId(current)) || '';
    if (url === shown) return;
    shown = url;
    bg.style.backgroundImage = url ? 'url("' + url + '")' : '';
    bg.classList.toggle('on', !!url);
  };
  audio.addEventListener('loadstart', sync);
  // пока плеер разворачивается, тяжёлые вещи (размытие, фон-сцена) ждут: иначе анимация подвисает
  let wasFull = false, openTimer = 0;
  new MutationObserver(() => {
    const full = document.body.classList.contains('full-player');
    if (full && !wasFull) { document.body.classList.add('fp-opening'); clearTimeout(openTimer); openTimer = setTimeout(() => document.body.classList.remove('fp-opening'), 420); }
    // remove() даже без такого класса переписывает class и снова будит этого наблюдателя — приложение зависало намертво
    if (!full && document.body.classList.contains('fp-opening')) document.body.classList.remove('fp-opening');
    wasFull = full;
    sync();
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
})();

// ---------- плавная смена темы (кроссфейд всего окна) ----------
(() => {
  const original = applyTheme;
  let ready = false;
  setTimeout(() => { ready = true; }, 1500);
  applyTheme = function () {
    if (!ready || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) return original();
    document.startViewTransition(() => { original(); });
  };
})();


// ---------- слайдеры: заливка до ползунка (цвет — из темы) ----------
(() => {
  const seek = $('#seek'), vol = $('#volume');
  const fill = (input) => { const max = Number(input.max) || 100, min = Number(input.min) || 0; input.style.setProperty('--p', (((Number(input.value) - min) / ((max - min) || 1)) * 100).toFixed(1) + '%'); };
  for (const input of [seek, vol]) { input.addEventListener('input', () => fill(input)); fill(input); }
  audio.addEventListener('timeupdate', () => { if (!document.hidden) fill(seek); });
  for (const ev of ['loadedmetadata', 'emptied', 'seeked', 'volumechange']) audio.addEventListener(ev, () => { fill(seek); fill(vol); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { fill(seek); fill(vol); } });
  setTimeout(() => { fill(seek); fill(vol); }, 600);
})();
