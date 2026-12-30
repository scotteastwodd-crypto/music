'use strict';
// Что играет дальше: порядок (по списку, в обратном, вперемешку), повтор, очередь и таймер сна.

const ORDERS = [['list', 'По списку'], ['reverse', 'В обратном порядке'], ['shuffle', 'Вперемешку без повторов'], ['smart', 'Умное перемешивание']];
const mixing = () => order === 'shuffle' || order === 'smart';
const REPEATS = [['off', 'Повтор выключен'], ['all', 'Повтор всего списка'], ['one', 'Повтор одного трека']];
const pick = (list, value) => (list.some(([id]) => id === value) ? value : list[0][0]);
let order = pick(ORDERS, localStorage.order);
let repeatMode = pick(REPEATS, localStorage.repeat);

let context = [];   // список, из которого включили музыку (в обычном порядке)
let plan = [];      // тот же список в порядке проигрывания
let position = -1;  // где мы в plan
let userQueue = []; // добавленное вручную: играет раньше списка
let played = [];    // для кнопки «назад»
// Порядок и повтор запоминаем отдельно для каждого плейлиста и «Любимых»
let modeKey = '';
let playSource = null; // откуда включили: {kind, name, view}
const modeKeyNow = () => (view.name === 'playlist' ? 'p:' + view.id : view.name === 'liked' ? 'liked' : '');
const savedModes = () => { try { return JSON.parse(localStorage.listModes || '{}'); } catch { return {}; } };
function rememberModes() {
  if (!modeKey) return;
  localStorage.listModes = JSON.stringify({ ...savedModes(), [modeKey]: { order, repeat: repeatMode } });
}
function applyModes(key) {
  const mode = key && savedModes()[key];
  if (!mode) return;
  order = pick(ORDERS, mode.order);
  repeatMode = pick(REPEATS, mode.repeat);
  localStorage.order = order;
  localStorage.repeat = repeatMode;
}
let loops = false;  // свой список (плейлист, любимые): кончился — начинается заново, а не дописывается из медиатеки

function shuffled(ids) {
  const result = [...ids];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// Умное перемешивание: любимые попадаются чаще, недавно игравшие — реже,
// и один исполнитель не идёт два раза подряд, если есть из чего выбрать.
function smartShuffled(ids) {
  const now = Date.now();
  const weight = (id) => {
    const t = byId(id);
    if (!t) return 1;
    let w = 1;
    if (t.liked) w *= 2.2;
    if (t.plays) w *= 1 + Math.min(t.plays, 30) / 30; // часто слушаемые — немного чаще
    const ago = now - (t.lastPlayed || 0);
    if (ago < 3 * 3600e3) w *= 0.15; // играл последние 3 часа — пусть отдохнёт
    else if (ago < 24 * 3600e3) w *= 0.5;
    return w;
  };
  // случайный порядок с учётом веса: тяжёлые чаще оказываются ближе к началу
  const list = ids.map((id) => ({ id, key: Math.random() ** (1 / weight(id)) })).sort((a, b) => b.key - a.key).map((x) => x.id);
  const artist = (id) => (byId(id)?.artist || '').toLowerCase();
  for (let i = 1; i < list.length; i++) {
    if (artist(list[i]) !== artist(list[i - 1]) || !artist(list[i])) continue;
    const j = list.findIndex((id, k) => k > i && artist(id) !== artist(list[i - 1]));
    if (j > 0) list.splice(i, 0, ...list.splice(j, 1));
  }
  return list;
}

// Составляет порядок так, что anchor — текущее место в нём.
function arrange(anchor) {
  if (mixing()) {
    const known = context.includes(anchor);
    const rest = context.filter((id) => id !== anchor);
    plan = [...(known ? [anchor] : []), ...(order === 'smart' ? smartShuffled(rest) : shuffled(rest))];
    position = known ? 0 : -1;
  } else {
    plan = order === 'reverse' ? [...context].reverse() : [...context];
    position = plan.indexOf(anchor);
  }
}

function setContext(id, list) {
  context = [...list];
  playSource = sourceNow();
  modeKey = modeKeyNow();
  applyModes(modeKey);
  // найденное поиском и одиночный трек продолжаются автовоспроизведением
  loops = view.name !== 'libsearch' && (list.length > 1 || view.name === 'playlist' || view.name === 'liked');
  autoAdded = new Set();
  userQueue = userQueue.filter((x) => x !== id);
  arrange(id);
}

// Плейлист пересортировали: если играет он, дальше идём уже по новому порядку.
function followOrder(ids) {
  if (context.length !== ids.length || !ids.every((id) => context.includes(id))) return;
  context = [...ids];
  arrange(current);
}

// Кнопка «Играть» у списка: с чего начать при выбранном порядке.
function startList(ids) {
  if (!ids.length) return;
  applyModes(modeKeyNow());
  const first = order === 'reverse' ? ids[ids.length - 1] : order === 'smart' ? smartShuffled(ids)[0] : order === 'shuffle' ? shuffled(ids)[0] : ids[0];
  play(first, ids);
}

const playable = (id) => !!byId(id) && (navigator.onLine || onDevice.has(id));

// Берёт трек из очереди; из остатка списка убираем, чтобы он не прозвучал второй раз.
function takeQueued(id) {
  userQueue = userQueue.filter((x) => x !== id);
  plan = plan.filter((x, i) => i <= position || x !== id);
  return id;
}

// Следующий трек или null, если играть больше нечего. auto — трек закончился сам.
function nextTrack(auto) {
  if (!auto && typeof noteSkip === 'function') noteSkip();
  userQueue = userQueue.filter(byId);
  if (userQueue.length) return takeQueued(userQueue[0]);
  while (position + 1 < plan.length) {
    position += 1;
    if (playable(plan[position])) return plan[position];
  }
  if (auto && repeatMode === 'off' && !loops) { // напрямую после перезапуска список мог ещё не продлиться
    if (!continuePlaying()) return null;
    position += 1;
    return plan[position];
  }
  if (!context.some(playable)) return null;
  const last = plan[position];
  context = context.filter(byId);
  arrange(null);
  if (!navigator.onLine) plan = plan.filter(playable);
  if (mixing() && plan.length > 1 && plan[0] === last) plan.push(plan.shift());
  position = 0;
  return plan[0];
}

function step(dir, auto = false) {
  if (auto && repeatMode === 'one' && current) { audio.currentTime = 0; return audio.play(); }
  if (dir > 0) {
    const id = nextTrack(auto);
    if (id) play(id);
    return;
  }
  if (audio.currentTime > 3 || !played.some(byId)) { audio.currentTime = 0; return; }
  let id;
  do { id = played.pop(); } while (!byId(id));
  const at = plan.indexOf(id);
  if (at >= 0) position = at;
  play(id, null, true);
}

// play() сообщает сюда, какой трек сменяется
function remember(id, back) {
  if (!back && current && current !== id) played = [...played, current].slice(-200);
}

function forgetTrack(id) {
  const anchor = plan[position];
  context = context.filter((x) => x !== id);
  userQueue = userQueue.filter((x) => x !== id);
  played = played.filter((x) => x !== id);
  const before = plan.slice(0, position + 1).filter((x) => x === id).length;
  plan = plan.filter((x) => x !== id);
  position = anchor === id ? position - before : plan.indexOf(anchor);
}

// ---------- кнопки ----------
function setOrder(value) {
  order = pick(ORDERS, value);
  localStorage.order = order;
  rememberModes();
  if (context.length) arrange(plan[position] ?? current);
  render();
}

function setRepeat(value) {
  repeatMode = pick(REPEATS, value);
  localStorage.repeat = repeatMode;
  rememberModes();
  if (repeatMode === 'off') { if (current) continuePlaying(); } else dropAutoplay();
  render();
}

// маленький список с галочкой на выбранном
const choices = (list, chosen, apply, anchor) => openMenu(list.map(([id, name]) => [`${id === chosen ? '✓' : '\u2003'}  ${name}`, () => apply(id)]), anchor);
const chooseOrder = (anchor) => choices(ORDERS, order, setOrder, anchor);
const chooseRepeat = (anchor) => choices(REPEATS, repeatMode, setRepeat, anchor);

function addToQueue(id, first = false) {
  if (!current) return play(id, [id]);
  userQueue = userQueue.filter((x) => x !== id);
  userQueue[first ? 'unshift' : 'push'](id);
  toast(first ? 'Сыграет следующим' : `Добавлено в очередь (всего: ${userQueue.length})`);
  refreshQueue();
}

// ---------- очередь: на ПК панель справа, на телефоне отдельный экран ----------
const wideScreen = () => matchMedia('(min-width: 1000px) and (pointer: fine)').matches;
let queuePanelOpen = localStorage.queuePanel === '1';
const QUEUE_SHOWN = 50;

// откуда играет музыка: «Далее из …»
function contextName() {
  if (autoAdded.has(current)) return 'автовоспроизведения';
  const own = context.filter((id) => !autoAdded.has(id));
  const same = (ids) => ids.length === own.length && own.every((id) => ids.includes(id));
  const playlist = playlists.find((p) => same(p.tracks.filter(byId)));
  if (playlist) return playlist.name;
  if (same(tracks.filter((t) => t.liked).map((t) => t.id))) return 'Любимые треки';
  return 'медиатеки';
}

const upNext = () => plan.slice(position + 1).filter((id) => byId(id) && !userQueue.includes(id));

// главный список не перерисовываем (он прыгал вверх), обновляем только очередь
function refreshQueue() {
  if (view.name === 'queue') render(); else { renderQueuePanel(); renderPlayer(); }
}
function queueChanged() {
  saveSession();
  refreshQueue();
}

function removeQueued(id) {
  const at = userQueue.indexOf(id);
  userQueue = userQueue.filter((x) => x !== id);
  queueChanged();
  toastAction('Убрано из очереди', 'Отменить', () => {
    if (userQueue.includes(id)) return;
    userQueue.splice(Math.min(at, userQueue.length), 0, id);
    queueChanged();
  });
}

// убрать из «Далее»: только из текущего проигрывания, плейлист не меняется
function removeUpNext(id) {
  const at = plan.indexOf(id, position + 1);
  plan = plan.filter((x, i) => i <= position || x !== id);
  queueChanged();
  toastAction('Убрано из «Далее»', 'Отменить', () => {
    if (at <= position || plan.includes(id)) return;
    plan.splice(Math.min(at, plan.length), 0, id);
    queueChanged();
  });
}

function clearQueue() {
  const old = userQueue.filter(byId);
  userQueue = [];
  queueChanged();
  toastAction('Очередь очищена', 'Отменить', () => {
    userQueue = [...old, ...userQueue.filter((x) => !old.includes(x))];
    queueChanged();
  });
}

// перетаскивание за «≡»: строки меняются местами под пальцем или мышью
function dragHandle(list, apply) {
  const handle = el('button', { className: 'icon drag', title: 'Перетащить' });
  handle.innerHTML = '<span class="ico"><svg viewBox="0 0 24 24"><path d="M5 9h14M5 15h14"/></svg></span>';
  handle.onclick = (e) => e.stopPropagation();
  handle.onpointerdown = (e) => {
    e.preventDefault();
    e.stopPropagation();
    const row = handle.closest('.row');
    const box = row.parentElement;
    row.classList.add('moving');
    handle.setPointerCapture(e.pointerId);
    handle.onpointermove = (move) => {
      const over = [...box.children].find((other) => {
        const r = other.getBoundingClientRect();
        return other !== row && move.clientY > r.top && move.clientY < r.bottom;
      });
      if (!over) return;
      const after = move.clientY > over.getBoundingClientRect().top + over.offsetHeight / 2;
      box.insertBefore(row, after ? over.nextSibling : over);
    };
    handle.onpointerup = handle.onpointercancel = () => {
      handle.onpointermove = handle.onpointerup = handle.onpointercancel = null;
      row.classList.remove('moving');
      apply([...box.children].map((r) => r.dataset.id));
    };
  };
  return handle;
}

let queueFilter = ''; // что набрано в поиске по очереди

function queueParts() {
  const row = (id, onclick, controls = [], extras = []) => {
    const t = byId(id);
    const node = el('div', { className: 'row queued' + (id === current ? ' playing' : ''), onclick },
      coverEl(coverUrl(t)),
      el('div', { className: 'meta' },
        el('div', { className: 'title', textContent: t.title }),
        el('div', { className: 'sub', textContent: t.artist })),
      ...controls);
    node.dataset.id = id;
    // правая кнопка — то же меню, что у обычного трека, плюс «убрать» из этого списка
    node.oncontextmenu = (e) => {
      if (touchPhone()) return;
      e.preventDefault();
      trackMenu(id, atMouse(e), extras);
    };
    return node;
  };
  const remove = (run) => iconButton('close', 'Убрать из очереди', (e) => { e.stopPropagation(); run(); });
  const heading = (text, button) => el('div', { className: 'queue-head' }, el('h2', { textContent: text }), button);
  if (!byId(current)) return [empty('Ничего не играет. Включи трек, и здесь появится очередь.')];

  const lists = el('div', { className: 'queue-lists' });
  // пока что-то набрано, показываем всё найденное и не даём перетаскивать: виден не весь список
  const fill = () => {
    const q = queueFilter.trim().toLowerCase();
    const hit = (id) => !q || matches(id, q);
    const qf = q;
    const mine = userQueue.filter(byId).filter(hit);
    const rest = upNext();
    const shown = q ? rest.filter(hit) : rest.slice(0, QUEUE_SHOWN);
    const reorderMine = (ids) => { userQueue = ids; queueChanged(); };
    const reorderRest = (ids) => { plan = [...plan.slice(0, position + 1), ...ids, ...rest.slice(shown.length)]; queueChanged(); };
    const handle = (apply) => (q ? [] : [dragHandle(null, apply)]);
    lists.replaceChildren(...[
      mine.length > 0 && heading('В очереди', pill('Очистить очередь', clearQueue)),
      mine.length > 0 && el('div', { className: 'tracks' }, ...mine.map((id) => row(id, () => play(takeQueued(id)),
        [remove(() => removeQueued(id)), ...handle(reorderMine)], [['Убрать из очереди', () => removeQueued(id)]]))),
      heading(`Далее из: ${contextName()}`,
        pill(`${ORDERS.find(([id]) => id === order)[1]} ▾`, (e) => { e.stopPropagation(); chooseOrder(e.currentTarget); })),
      !qf && (mine.length + rest.length) > 0 && el('div', { className: 'sub', textContent: `Осталось: ${mine.length + rest.length} · ${durText([...mine, ...rest].reduce((sum, id) => sum + (byId(id)?.duration || 0), 0))}` }),
      shown.length
        ? el('div', { className: 'tracks' }, ...shown.map((id) => row(id, () => { position = plan.indexOf(id); play(id); },
          [remove(() => removeUpNext(id)), ...handle(reorderRest)], [['Убрать из «Далее»', () => removeUpNext(id)]])))
        : empty(q ? 'В очереди такого нет' : repeatMode === 'off' && !loops ? 'Больше ничего нет' : 'Дальше список начнётся сначала'),
    ].filter(Boolean));
  };
  const search = (userQueue.length + upNext().length > 6 || queueFilter.trim()) && el('input', {
    className: 'search small', type: 'search', placeholder: 'Поиск в очереди', value: queueFilter,
    oninput: (e) => { queueFilter = e.target.value; fill(); },
  });
  fill();
  return [
    heading('Сейчас играет', pill('Показать в списке', revealCurrent)),
    el('div', { className: 'tracks' }, row(current, toggle)),
    search,
    lists,
  ].filter(Boolean);
}

function queueScreen() {
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'home' })), el('h1', { textContent: 'Очередь' })),
    ...queueParts(),
  ];
}

function renderQueuePanel() {
  const panel = $('#queue-panel');
  const open = queuePanelOpen && wideScreen() && view.name !== 'queue';
  $('#app').classList.toggle('queue-open', open);
  $('#queue-button').classList.toggle('on', open || view.name === 'queue');
  panel.hidden = !open;
  if (!open) return panel.replaceChildren();
  const scroll = panel.scrollTop;
  const typing = panel.contains(document.activeElement) && document.activeElement.matches('input');
  panel.replaceChildren(
    el('div', { className: 'queue-head top-head' }, el('h1', { textContent: 'Очередь' }), iconButton('close', 'Закрыть', toggleQueue)),
    ...queueParts());
  panel.scrollTop = scroll;
  if (typing) {
    const input = panel.querySelector('input.search');
    input?.focus();
    input?.setSelectionRange(input.value.length, input.value.length);
  }
}

function toggleQueue() {
  if (!wideScreen()) return view.name === 'queue' ? window.handleBack() : go({ name: 'queue' });
  if (view.name === 'queue') { queuePanelOpen = false; go({ name: 'home' }); }
  queuePanelOpen = !queuePanelOpen;
  localStorage.queuePanel = queuePanelOpen ? '1' : '0';
  renderQueuePanel();
}
addEventListener('resize', () => { if (queuePanelOpen) renderQueuePanel(); });

// ---------- таймер сна ----------
let sleepAt = 0;
let sleepAfterTrack = false;

function sleepMenu(anchor) {
  const set = (minutes, afterTrack = false) => {
    sleepAt = minutes ? Date.now() + minutes * 60000 : 0;
    sleepAfterTrack = afterTrack;
    toast(minutes ? `Музыка выключится через ${minutes} мин` : afterTrack ? 'Выключится после этого трека' : 'Таймер сна выключен');
    renderPlayer();
  };
  openMenu([
    ...[15, 30, 45, 60].map((m) => [`Выключить через ${m} мин`, () => set(m)]),
    ['После этого трека', () => set(0, true)],
    ...(sleepAt || sleepAfterTrack ? [['Выключить таймер', () => set(0)]] : []),
  ], anchor);
}

// проверяем по ходу проигрывания: так таймер работает и с погашенным экраном
audio.addEventListener('timeupdate', () => {
  if (!sleepAt || Date.now() < sleepAt) return;
  sleepAt = 0;
  audio.pause();
  renderPlayer();
});

function trackEnded() {
  if (sleepAfterTrack) {
    sleepAfterTrack = false;
    return renderPlayer();
  }
  step(1, true);
}

// Откуда играет музыка (для шапки полноэкранного плеера)
function sourceNow() {
  const p = view.name === 'playlist' ? playlists.find((x) => x.id === view.id) : null;
  if (p) return { kind: 'Из плейлиста', name: p.name, view: { name: 'playlist', id: p.id } };
  const names = { liked: 'Любимые', top: 'Часто слушаю', recent: 'Недавно', fresh: 'Новые', forgotten: 'Забытые', libsearch: 'Поиск' };
  return { kind: 'Играет из', name: names[view.name] || 'Моя музыка', view: names[view.name] ? { name: view.name } : { name: 'home' } };
}
