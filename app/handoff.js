'use strict';
// «Продолжить с другого устройства»: каждое устройство пишет на Диск, что и с какого места играет,
// а остальные предлагают продолжить. Всё лежит в одном маленьком файле на твоём Диске.

const deviceId = localStorage.deviceId || (localStorage.deviceId = crypto.randomUUID());
const deviceName = () => (isAndroidApp() ? 'телефоне' : IOS ? 'iPhone' : window.desktop ? 'ПК' : 'компьютере');

let nowFile = null;
async function findNowFile() {
  const params = new URLSearchParams({
    q: "trashed = false and appProperties has { key='kind' and value='now' }", orderBy: 'createdTime', fields: 'files(id)',
  });
  nowFile = (await (await call(`${API}?${params}`)).json()).files[0]?.id || null;
  return nowFile;
}

const handoffStore = {
  ready: () => canAutoSync(),
  async read() {
    await signIn(true);
    const id = nowFile || await findNowFile();
    return id ? JSON.parse(await (await drive.download(id)).text()) : null;
  },
  async write(data) {
    await signIn(true);
    const id = nowFile || await findNowFile();
    const saved = await drive.upload(new Blob([JSON.stringify(data)], { type: 'application/json' }), 'now.json', { kind: 'now' }, id);
    nowFile = saved.id;
  },
};

// ---------- отправляем, что играет здесь ----------
let publishTimer = null;
function nowState() {
  if (!current || !audio.getAttribute('src') || audio.src.startsWith('data:')) return null;
  return {
    device: deviceId, name: deviceName(), trackId: current, time: Math.round(audio.currentTime || 0),
    playing: !audio.paused, context, queue: userQueue, at: Date.now(),
  };
}

async function publishNow() {
  clearTimeout(publishTimer);
  publishTimer = null;
  const state = nowState();
  if (!state || !handoffStore.ready()) return;
  try { await handoffStore.write(state); } catch (e) { nowFile = null; console.warn('Не отправилось, где играет:', e.message); }
}

function playedHere() {
  if (!nowState()) return;
  localStorage.playedAt = Date.now();
  clearTimeout(publishTimer);
  publishTimer = setTimeout(publishNow, 2000);
}
for (const name of ['play', 'pause', 'seeked']) audio.addEventListener(name, playedHere);
audio.addEventListener('play', () => hideHandoff());
setInterval(() => { if (!audio.paused) { localStorage.playedAt = Date.now(); publishNow(); } }, 20000);

// ---------- предлагаем продолжить то, что играло на другом ----------
let checking = false;
const hideHandoff = () => { const node = $('#handoff'); if (node) node.hidden = true; };

async function checkHandoff() {
  if (checking || document.hidden || !audio.paused || !handoffStore.ready()) return;
  checking = true;
  try {
    const data = await handoffStore.read();
    const age = data ? Date.now() - data.at : 0;
    if (!data || data.device === deviceId || data.at <= Number(localStorage.playedAt || 0)
      || data.at === Number(localStorage.handoffSkipped) || age > 7 * 86400e3) return hideHandoff();
    if (!(data.playing && age < 45000) && Number(data.time) < 15) return hideHandoff(); // на другом устройстве только открыли трек (меньше 15 с), продолжать там нечего
    if (!byId(data.trackId)) await syncQuietly(); // трек добавили там, а сюда он ещё не пришёл
    if (!byId(data.trackId) || !audio.paused) return hideHandoff();
    showHandoff(data);
  } catch (e) {
    nowFile = null;
    console.warn('Не удалось узнать, где играло:', e.message);
  } finally {
    checking = false;
  }
}

// где сейчас место в треке: если там ещё играет (отметка свежая), прибавляем прошедшее время
function handoffPosition(data) {
  const live = data.playing && Date.now() - data.at < 45000;
  const length = byId(data.trackId)?.duration || Infinity;
  const at = data.time + (live ? (Date.now() - data.at) / 1000 : 0);
  return { live, at: at > length - 3 ? 0 : at };
}

function showHandoff(data) {
  let node = $('#handoff');
  if (!node) { node = el('div', { id: 'handoff' }); document.body.append(node); }
  const t = byId(data.trackId);
  const { live, at } = handoffPosition(data);
  node.replaceChildren(
    coverEl(coverUrl(t)),
    el('div', { className: 'meta' },
      el('div', { className: 'sub', textContent: `${live ? 'Сейчас играет' : 'Остановлено'} на ${data.name} · ${fmt(at)}` }),
      el('div', { className: 'title', textContent: `${t.title} · ${t.artist}` })),
    el('button', { className: 'primary', textContent: 'Продолжить', onclick: () => continueFrom(data) }),
    iconButton('close', 'Не надо', () => { localStorage.handoffSkipped = data.at; hideHandoff(); }));
  node.hidden = false;
}

async function continueFrom(data) {
  hideHandoff();
  const list = (data.context || []).filter(byId);
  userQueue = (data.queue || []).filter(byId);
  await play(data.trackId, list.includes(data.trackId) ? list : [data.trackId], false, { at: handoffPosition(data).at });
}

setTimeout(checkHandoff, 3000);
setInterval(checkHandoff, 20000);
addEventListener('focus', () => setTimeout(checkHandoff, 800));
window.addEventListener('online', () => setTimeout(checkHandoff, 3000));
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) return void setTimeout(checkHandoff, 1500);
  // уходим из приложения: если есть что отправить, отправляем сразу; старое не переписываем
  if (publishTimer || !audio.paused) publishNow();
});

// ---------- памятка по клавишам (ПК), свёрнута ----------
function keysHelp() {
  const rows = [
    ['Пробел', 'пауза и продолжить'],
    ['← →', 'перемотка на 5 секунд'],
    ['Ctrl + ← →', 'прошлый и следующий трек'],
    ['↑ ↓', 'громкость'],
    ['Ctrl + F', 'поиск'],
    ['Esc', 'закрыть меню или выбор треков'],
    ['Alt + ← или боковая кнопка мыши', 'назад'],
    ...(window.desktop?.media ? [['Fn + F6 / F7 / F8', 'прошлый / пауза / следующий, даже из другой программы']] : []),
  ];
  return el('details', { className: 'keys' },
    el('summary', { textContent: 'Горячие клавиши' }),
    el('dl', {}, ...rows.flatMap(([key, what]) => [el('dt', { textContent: key }), el('dd', { textContent: what })])));
}
