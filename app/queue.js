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
  userQueue = userQueue.filter(byId);
  if (userQueue.length) return takeQueued(userQueue[0]);
  while (position + 1 < plan.length) {
    position += 1;
    if (playable(plan[position])) return plan[position];
  }
  if (!context.some(playable) || (auto && repeatMode === 'off')) return null;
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
  if (context.length) arrange(plan[position] ?? current);
  render();
}

function setRepeat(value) {
  repeatMode = pick(REPEATS, value);
  localStorage.repeat = repeatMode;
  renderPlayer();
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
  render();
}

// ---------- экран очереди ----------
function queueScreen() {
  const row = (id, onclick, remove) => {
    const t = byId(id);
    return el('div', { className: 'row queued' + (id === current ? ' playing' : ''), onclick },
      coverEl(coverUrl(t)),
      el('div', { className: 'meta' },
        el('div', { className: 'title', textContent: t.title }),
        el('div', { className: 'sub', textContent: t.artist })),
      remove ? iconButton('close', 'Убрать из очереди', (e) => { e.stopPropagation(); remove(); }) : el('span'));
  };
  const mine = userQueue.filter(byId);
  const rest = plan.slice(position + 1).filter((id) => byId(id) && !mine.includes(id));
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'home' })), el('h1', { textContent: 'Очередь' })),
    byId(current) && el('h2', { textContent: 'Сейчас играет' }),
    byId(current) && el('div', { className: 'tracks' }, row(current, toggle)),
    mine.length > 0 && el('h2', { textContent: 'В очереди' }),
    mine.length > 0 && el('div', { className: 'tracks' }, ...mine.map((id) => row(id,
      () => play(takeQueued(id)),
      () => { userQueue = userQueue.filter((x) => x !== id); render(); }))),
    mine.length > 0 && el('div', { className: 'bar' }, pill('Очистить очередь', () => { userQueue = []; render(); })),
    el('h2', { textContent: 'Дальше из списка' }),
    el('div', { className: 'bar' }, pill(`${ORDERS.find(([id]) => id === order)[1]} ▾`, (e) => { e.stopPropagation(); chooseOrder(e.currentTarget); })),
    rest.length
      ? el('div', { className: 'tracks' }, ...rest.slice(0, 100).map((id) => row(id, () => { position = plan.indexOf(id); play(id); })))
      : empty(repeatMode === 'off' ? 'Больше ничего нет' : 'Дальше список начнётся сначала'),
  ];
}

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
