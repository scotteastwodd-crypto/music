'use strict';
// Перенос музыки из Telegram: пересылаешь треки своему боту, приложение забирает их оттуда.
// Бот только «почтовый ящик» у Telegram: сервер не нужен, токен хранится только на этом устройстве.

const TG_API = 'https://api.telegram.org';
const tgToken = () => (localStorage.tgToken || '').trim();
const TG_AUDIO = /\.(mp3|m4a|flac|ogg|opus|wav|aac)$/i;
let tgBusy = false;
let tgBusySince = 0, tgFailUntil = 0;
// запрос с ограничением по времени: иначе при плохой сети «забираю из Telegram» зависает навсегда
const tgFetch = (url, opts = {}, ms = 20000) => { const c = new AbortController(); const timer = setTimeout(() => c.abort(), ms); return fetch(url, { ...opts, signal: c.signal }).finally(() => clearTimeout(timer)); };

async function tgCall(method, params = {}) {
  const res = await fetch(`${TG_API}/bot${tgToken()}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) throw new Error(json.description || `код ${res.status}`);
  return json.result;
}

// Что в сообщении можно добавить как музыку: { fileId, name, size } или null
function tgAudioOf(message) {
  const a = message.audio;
  if (a) {
    const ext = (a.file_name || '').match(/\.\w+$/)?.[0] || (a.mime_type === 'audio/mp4' ? '.m4a' : '.mp3');
    const named = a.performer && a.title ? `${a.performer} - ${a.title}${ext}` : '';
    return { fileId: a.file_id, name: a.file_name || named || `${a.title || 'track'}${ext}`, size: a.file_size || 0 };
  }
  const d = message.document;
  if (d && (String(d.mime_type || '').startsWith('audio/') || TG_AUDIO.test(d.file_name || ''))) {
    return { fileId: d.file_id, name: d.file_name || 'track.mp3', size: d.file_size || 0 };
  }
  return null;
}

// ---------- общий бот (на бесплатном сервере): человеку нужно только нажать «Старт» в Telegram ----------
const tgShared = () => !!(CONFIG.tgApi && CONFIG.tgBot);
function tgCode() {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(localStorage.tgPair || '')) {
    const a = crypto.getRandomValues(new Uint8Array(24));
    localStorage.tgPair = [...a].map((n) => 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'[n % 56]).join('');
  }
  return localStorage.tgPair;
}
const tgDevice = () => localStorage.tgDev || (localStorage.tgDev = Math.random().toString(36).slice(2, 12));
const tgSharedUrl = (path, extra = '') => `${CONFIG.tgApi.replace(/\/$/, '')}/${path}?s=${tgCode()}&d=${tgDevice()}${extra}`;

// iPhone/iPad: сайт открыт во вкладке Safari, а не с экрана «Домой»
function iosHomeHint() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) && !navigator.standalone && !matchMedia('(display-mode: standalone)').matches;
}
if (iosHomeHint() && !localStorage.iosHint) setTimeout(() => { localStorage.iosHint = '1'; toast('Чтобы музыка не стёрлась: «Поделиться» → «На экран «Домой»», и открывай плеер оттуда'); }, 6000);

// Куда класть пришедшую из Telegram музыку: спросить, только в общий список или сразу в выбранный плейлист
async function tgAddFiles(files) {
  const dest = localStorage.tgDest || 'ask';
  if (dest === 'ask') return addFiles(files);
  const ids = await addFiles(files, { quiet: true });
  const unique = [...new Set(ids || [])];
  if (dest !== 'none') {
    const playlist = playlists.find((p) => p.id === dest);
    if (playlist && canAdd(playlist)) {
      const fresh = unique.filter((x) => !playlist.tracks.includes(x));
      playlist.tracks.push(...fresh);
      await savePlaylist(playlist);
      toast(addedMessage(playlist, fresh.length, unique.length));
    } else if (unique.length) askDestination(unique); // плейлист удалили: спросим как обычно
  } else if (unique.length) toast(`Telegram: добавлено в общий список: ${unique.length}`);
  render();
}

async function tgSharedPull(silent) {
  const info = await (await tgFetch(tgSharedUrl('pull'))).json();
  if (!info.paired) { if (!silent) toast('Сначала нажми «Подключить Telegram» и «Старт» в Telegram'); return; }
  if (!info.items.length) { if (!silent) toast('Новой музыки нет: перешли треки боту'); return; }
  const files = [], okIds = [];
  let failed = 0;
  for (const item of info.items) {
    toast(`Telegram: скачиваю ${files.length + 1} из ${info.items.length}…`);
    try {
      const res = await tgFetch(tgSharedUrl('file', `&m=${item.id}`), {}, 90000);
      if (!res.ok) throw new Error('код ' + res.status);
      const total = Number(item.size) || 0;
      let blob;
      if (res.body?.getReader && total) {
        const reader = res.body.getReader(), parts = [];
        let got = 0, shown = 0;
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          parts.push(value); got += value.length;
          const pct = Math.min(99, Math.round(got / total * 100));
          if (pct >= shown + 4) { shown = pct; toast(`Telegram: скачиваю ${files.length + 1} из ${info.items.length}: ${pct}%`); }
        }
        blob = new Blob(parts, { type: res.headers.get('content-type') || 'audio/mpeg' });
      } else blob = await res.blob();
      const name = decodeURIComponent(res.headers.get('x-file-name') || '') || item.name;
      const file = new File([blob], name, { type: blob.type || 'audio/mpeg' });
      if (item.thumb) {
        try { const cr = await tgFetch(tgSharedUrl('file', `&m=${item.id}&t=1`)); if (cr.ok) file.meta = { cover: await cr.blob() }; } catch { /* без обложки */ }
      }
      files.push(file);
      okIds.push(item.id);
    } catch (e) { failed++; console.error(e); }
  }
  if (files.length) {
    try { await tgAddFiles(files); } catch (e) { tgFailUntil = Date.now() + 5 * 60000; throw e; } // не удалось добавить: не крутим по кругу, повторим через 5 минут
  }
  if (okIds.length) await tgFetch(tgSharedUrl('ack'), { method: 'POST', body: JSON.stringify({ ids: okIds }) }).catch(() => {});
  toast(`Telegram: добавлено ${files.length}` + (failed ? `, не скачалось: ${failed}` : ''));
}

async function tgFetchTracks(silent = false) {
  if (silent !== true) silent = false;
  if (tgBusy && Date.now() - tgBusySince > 3 * 60000) tgBusy = false; // прошлый забор завис
  if (tgBusy) return silent || toast('Уже забираю из Telegram');
  if (silent && Date.now() < tgFailUntil) return;
  if (tgShared() && !tgToken()) {
    tgBusy = true; tgBusySince = Date.now();
    try { await tgSharedPull(silent); } catch (e) { if (!silent) toast('Telegram: ' + e.message); else console.warn(e); } finally { tgBusy = false; }
    return;
  }
  if (!tgToken()) return silent || toast('Сначала вставь токен бота');
  tgBusy = true;
  try {
    if (!silent) await tgCall('getMe').catch((e) => { throw new Error('токен не подошёл: ' + e.message); });
    let added = 0, tooBig = 0, failed = 0, offset = 0, seen = 0;
    const files = [];
    for (let round = 0; round < 30; round++) { // до 3000 сообщений за раз
      const updates = await tgCall('getUpdates', { offset, limit: 100, timeout: 0, allowed_updates: ['message'] });
      if (!updates.length) break;
      for (const u of updates) {
        offset = u.update_id + 1;
        const audio = u.message && tgAudioOf(u.message);
        if (!audio) continue;
        seen++;
        toast(`Telegram: скачиваю ${files.length + 1}…`); // если что-то пришло, показываем даже при автозаборе
        try {
          const info = await tgCall('getFile', { file_id: audio.fileId });
          const res = await fetch(`${TG_API}/file/bot${tgToken()}/${info.file_path}`);
          if (!res.ok) throw new Error('код ' + res.status);
          const blob = await res.blob();
          files.push(new File([blob], audio.name, { type: blob.type || 'audio/mpeg' }));
        } catch (e) {
          if (/too big/i.test(e.message)) tooBig++; else { failed++; console.error(e); }
        }
      }
    }
    if (files.length) {
      const before = tracks.length;
      await tgAddFiles(files);
      added = Math.max(0, tracks.length - before);
    }
    // забранное подтверждаем, чтобы оно не пришло второй раз (offset уйдёт со следующим запросом)
    if (offset) await tgCall('getUpdates', { offset, limit: 1, timeout: 0 }).catch(() => {});
    if (!seen) return silent || toast('В Telegram нет новой музыки: перешли треки своему боту');
    toast(`Telegram: добавлено ${added || files.length}` + (tooBig ? `, слишком больших (>20 МБ): ${tooBig}` : '') + (failed ? `, не скачалось: ${failed}` : ''));
  } catch (e) {
    if (/Conflict/i.test(e.message) && tgShared()) {
      // в старое поле вставили токен нашего общего бота: он уже подключён к серверу, поле не нужно
      delete localStorage.tgToken;
      toast('Токен не нужен: бот уже подключён. Открой «Музыка из Telegram» и нажми «Подключить Telegram»');
    } else if (!silent) toast('Telegram: ' + e.message);
    else console.warn('Telegram:', e.message);
  } finally {
    tgBusy = false;
  }
}

// Отдельный экран «Музыка из Telegram» с пошаговой инструкцией (для устройств без загрузчика)
function telegramScreen() {
  const section = (title, ...children) => el('section', { className: 'dl-card' }, title && el('h3', { textContent: title }), ...children.filter(Boolean));
  const pc = el('input', { type: 'checkbox', checked: localStorage.hasPc === '1' });
  pc.onchange = () => { localStorage.hasPc = pc.checked ? '1' : '0'; };
  const status = el('div', { className: 'sub', id: 'tg-status' });
  const destSelect = el('select', { className: 'pill dl-select' },
    el('option', { value: 'ask', textContent: 'Спрашивать каждый раз' }),
    el('option', { value: 'none', textContent: 'Только в общий список' }),
    ...playlists.filter((p) => !isReader(p)).map((p) => el('option', { value: p.id, textContent: `В плейлист «${p.name}»` })));
  destSelect.value = [...destSelect.options].some((o) => o.value === localStorage.tgDest) ? localStorage.tgDest : 'ask';
  destSelect.onchange = () => { localStorage.tgDest = destSelect.value; toast('Сохранено'); };
  const step = (n, text) => el('li', { textContent: text });
  const shared = tgShared() && !tgToken();
  if (shared) {
    fetch(tgSharedUrl('status')).then((r) => r.json()).then((j) => {
      status.textContent = j.paired ? (j.pending ? `Telegram подключён. Ждут в боте: ${j.pending}. Открой этот экран ещё раз или перезапусти приложение, и они добавятся.` : 'Telegram подключён. Просто пересылай музыку боту.') : 'Пока не подключено: нажми кнопку выше.';
    }).catch(() => { status.textContent = 'Нет связи с ботом: проверь интернет.'; });
  }
  if (shared) {
    clearInterval(window.tgTimer);
    let ticks = 0; // не дольше 5 минут: у бесплатного сервера есть суточный лимит обращений
    window.tgTimer = setInterval(() => {
      if (view.name !== 'telegram' || ++ticks > 15) return clearInterval(window.tgTimer);
      tgFetchTracks(true);
      fetch(tgSharedUrl('status')).then((r) => r.json()).then((j) => { const box = document.getElementById('tg-status'); if (box) box.textContent = j.paired ? (j.pending ? `Telegram подключён. Ждут в боте: ${j.pending}, забираю…` : 'Telegram подключён. Просто пересылай музыку боту.') : 'Пока не подключено: нажми кнопку выше.'; }).catch(() => {});
    }, 20000);
  }
  const sharedBlock = section('Как перенести музыку из Telegram (2 минуты, один раз)',
    el('ol', { className: 'tg-steps' },
      step('1.', 'Нажми большую кнопку ниже «Подключить Telegram». Откроется Telegram и наш бот.'),
      step('2.', 'В Telegram внизу нажми синюю кнопку «Старт» (или «Запустить»). Бот ответит «Готово».'),
      step('3.', 'Зайди в любой чат, где есть музыка. Нажми пальцем на трек и подержи, потом выбери остальные треки.'),
      step('4.', 'Внизу нажми «Переслать» (стрелка), найди в списке нашего бота и выбери его. Треки уйдут боту.'),
      step('5.', 'Вернись в это приложение. Музыка добавится сама (если нет, закрой и открой приложение).')),
    el('a', { className: 'primary dl-go tg-connect', href: `https://t.me/${CONFIG.tgBot}?start=${tgCode()}`, target: '_blank', rel: 'noopener', textContent: 'Подключить Telegram',
      onclick: (e) => { if (window.desktop) { e.preventDefault(); window.open(`https://t.me/${CONFIG.tgBot}?start=${tgCode()}`, '_blank'); } } }),
    el('details', { className: 'dl-keys' }, el('summary', { textContent: 'Telegram не открылся? Подключи вручную' }),
      el('div', { className: 'sub', textContent: `Открой Telegram, найди бота @${CONFIG.tgBot}, нажми «Старт» и отправь ему это сообщение целиком:` }),
      el('div', { className: 'bar' }, el('code', { className: 'tg-cmd', textContent: `/start ${tgCode()}` }),
        pill('Скопировать', async () => { try { await navigator.clipboard.writeText(`/start ${tgCode()}`); toast('Скопировано, вставь в чат с ботом'); } catch { toast('Выдели и скопируй текст вручную'); } }))),
    iosHomeHint() && el('div', { className: 'sub', style: 'color:#f4a;margin:8px 0', textContent: 'Ты открыл плеер в Safari. Нажми «Поделиться» → «На экран «Домой»» и открывай оттуда: иначе Safari может стереть твою музыку, если сайт долго не открывать.' }),
    el('label', { className: 'dl-pick-dest' }, el('span', { textContent: 'Куда класть пришедшую музыку:' }), destSelect),
    status,
    el('div', { className: 'sub', textContent: 'Музыка добавляется сама, пока открыт этот экран (проверяю раз в 20 секунд, 5 минут). Кнопка ниже нужна, только если хочешь проверить прямо сейчас.' }),
    el('div', { className: 'bar' }, pill('Проверить, пришла ли музыка', () => tgFetchTracks())),
    el('div', { className: 'sub', textContent: 'Бот берёт файлы до 20 МБ. Чужие чаты бот не читает, он видит только то, что ты ему переслал.' }));
  const ownSteps = ['В Telegram найди @BotFather и отправь ему /newbot.', 'Придумай боту любое имя. BotFather пришлёт длинный токен: скопируй его.', 'Вставь токен ниже (один раз).',
    'В чате с музыкой выдели много треков, нажми «Переслать» и выбери своего бота.', 'Вернись сюда и открой приложение заново или нажми «Забрать из Telegram».']
    .map((t) => el('li', { textContent: t }));
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'home' })), el('h1', { textContent: 'Музыка из Telegram' })),
    shared && section('Новые треки любимых артистов', el('div', { className: 'sub', textContent: 'Бот напишет в Telegram, когда у артистов из твоей библиотеки (до 10) выйдет новый трек.' }), el('div', { className: 'bar' }, pill('Подписать на моих артистов', followLibraryArtists))),
    shared ? sharedBlock : section('Как перенести', el('ol', { className: 'tg-steps' }, ...ownSteps)),
    shared ? false : telegramSection(section),
    isIOSDevice() && section('Чтобы музыка не пропала', el('div', { className: 'sub', textContent: 'На айфоне открой сайт в Safari, нажми «Поделиться» → «На экран «Домой»» и пользуйся приложением оттуда. И включи синхронизацию с Google Диском в настройках: Safari может стереть данные сайта, если его долго не открывать, а с Диска всё вернётся.' })),
    shared ? false : section('', el('label', { className: 'switch' }, pc, el('span', { textContent: 'У меня есть ПК с этим плеером (покажет «Скачать через ПК» на главной)' }))),
  ];
}

function telegramSection(section) {
  const input = el('input', { className: 'dl-key', type: 'password', value: localStorage.tgToken || '', placeholder: 'Токен бота (от @BotFather)', autocomplete: 'off' });
  input.oninput = () => { localStorage.tgToken = input.value.trim(); };
  return section('Музыка из Telegram', input,
    el('div', { className: 'bar' }, pill('Забрать из Telegram', tgFetchTracks)),
    el('div', { className: 'sub', textContent: 'Один раз: в Telegram открой @BotFather, отправь /newbot, придумай имя и вставь сюда выданный токен. Дальше: в чате с музыкой выдели много треков, нажми «Переслать» и выбери своего бота, потом здесь «Забрать из Telegram». Бот берёт файлы до 20 МБ, пересланное хранится у Telegram около суток. Токен лежит только на этом устройстве.' }));
}

const isIOSDevice = () => document.documentElement.classList.contains('ios') || /iPhone|iPad|iPod/.test(navigator.userAgent);

// Поиск в интернете прямо из плеера: ищет бот, выбранная песня приходит в плеер сама
function webSearchBlock(getQuery) {
  const box = el('div', { className: 'dl-card web-search' });
  const out = el('div');
  const status = el('div', { className: 'sub', textContent: 'Нет в твоей библиотеке? Найду в интернете (SoundCloud и другие открытые источники) и добавлю.' });
  const run = async () => {
    const q = getQuery().trim();
    if (q.length < 2) return toast('Сначала введи, что искать');
    if (!tgShared() || !localStorage.tgPair) { toast('Сначала подключи Telegram (Настройки → Музыка из Telegram)'); return; }
    status.textContent = 'Ищу…'; out.replaceChildren();
    try {
      const r = await (await fetch(tgSharedUrl('search', '&q=' + encodeURIComponent(q)))).json();
      if (r.error) throw new Error(r.error);
      if (!r.paired) { status.textContent = 'Telegram не подключён: Настройки → Музыка из Telegram.'; return; }
      if (!r.items.length) { status.textContent = 'Ничего не нашёл. Попробуй написать иначе или проверь написание.'; return; }
      status.textContent = 'Нажми «Добавить»: песня придёт в плеер за несколько секунд.';
      out.replaceChildren(...r.items.map((x) => el('div', { className: 'diag-row web-row' },
        el('b', { textContent: x.artist + ' — ' + x.title }),
        el('div', { className: 'sub', textContent: Math.floor(x.dur / 60) + ':' + String(x.dur % 60).padStart(2, '0') }),
        el('div', { className: 'bar' }, pill('Добавить', async (e) => {
          e.currentTarget.textContent = 'Скачиваю…';
          if (await webSend(x)) { toast('Скачиваю: ' + x.title); e.currentTarget.textContent = 'Скачивается'; } else { toast('Нет связи: добавил в очередь, скачаю, когда появится'); e.currentTarget.textContent = 'В очереди'; }
        })))));
    } catch (e) { status.textContent = 'Не получилось найти: ' + e.message; }
  };
  box.append(el('h3', { textContent: 'Найти в интернете' }), status, el('div', { className: 'bar' }, pill('Искать', run)), out);
  return box;
}

// Очередь «скачать позже»: если нет сети или бот не ответил, трек ждёт и отправляется сам
const webQueue = () => { try { return JSON.parse(localStorage.webQueue || '[]'); } catch { return []; } };
async function webSend(x) {
  try {
    if (!navigator.onLine) throw new Error('offline');
    const r = await fetch(tgSharedUrl('send', '&id=' + x.id), { method: 'POST' });
    if (!r.ok) throw new Error('код ' + r.status);
    setTimeout(() => tgFetchTracks(true), 6000); setTimeout(() => tgFetchTracks(true), 15000);
    return true;
  } catch {
    const q = webQueue().filter((i) => i.id !== x.id); q.push({ id: x.id, title: x.title });
    localStorage.webQueue = JSON.stringify(q.slice(-30));
    return false;
  }
}
let flushing = false;
async function webFlush() {
  const q = webQueue();
  if (!q.length || flushing || !navigator.onLine || !tgShared() || !localStorage.tgPair) return;
  flushing = true;
  try {
    const left = [];
    for (const x of q) {
      try { const r = await fetch(tgSharedUrl('send', '&id=' + x.id), { method: 'POST' }); if (!r.ok) throw new Error(); } catch { left.push(x); }
    }
    localStorage.webQueue = JSON.stringify(left);
    if (left.length < q.length) { toast('Из очереди отправлено на скачивание: ' + (q.length - left.length)); setTimeout(() => tgFetchTracks(true), 8000); }
  } finally { flushing = false; }
}
window.addEventListener('online', () => setTimeout(webFlush, 1500));
setInterval(webFlush, 30000);

// Подписать бота на любимых артистов из библиотеки (до 10): он напишет, когда выйдет новый трек
async function followLibraryArtists() {
  if (!tgShared() || !localStorage.tgPair) return toast('Сначала подключи Telegram');
  const count = new Map();
  for (const tr of tracks) { const n = String(tr.artist || '').split(/\s*(?:,|&|feat\.?|ft\.?)\s*/i)[0].trim(); if (n && n.length > 1 && !/неизвест|unknown/i.test(n)) count.set(n, (count.get(n) || 0) + (tr.plays || 0) + 1); }
  const names = [...count.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map((x) => x[0]);
  if (!names.length) return toast('В библиотеке нет артистов');
  toast('Подписываю…');
  try {
    const r = await (await fetch(tgSharedUrl('follow-many'), { method: 'POST', body: JSON.stringify({ names }) })).json();
    if (r.error) throw new Error(r.error);
    toast(r.added.length ? 'Подписал на: ' + r.added.join(', ') : 'Новых артистов для подписки не нашлось (уже подписан или их нет на SoundCloud)');
  } catch (e) { toast('Не получилось: ' + e.message); }
}

// Само: при открытии приложения и когда возвращаешься в него (если токен уже введён)
let tgLast = 0;
function tgAuto() {
  if ((!tgToken() && !(tgShared() && localStorage.tgPair)) || document.hidden || !navigator.onLine || !db || Date.now() - tgLast < 60000) return;
  tgLast = Date.now();
  tgFetchTracks(true);
}
// пока плеер открыт: раз в 10 секунд спрашиваем бота, не прислали ли музыку (одно лёгкое чтение, не нагружает бота)
let tgPolling = false;
async function tgPoll() {
  if (tgPolling || document.hidden || !navigator.onLine || !tgShared() || tgToken() || !localStorage.tgPair || !db) return;
  if (tgBusy && Date.now() - tgBusySince < 3 * 60000) return;
  tgPolling = true;
  try {
    const r = await (await tgFetch(tgSharedUrl('poll'), {}, 8000)).json();
    if (r.n) { tgLast = Date.now(); tgFetchTracks(true); }
  } catch { /* нет сети */ } finally { tgPolling = false; }
}
setInterval(tgPoll, 4000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { setTimeout(tgPoll, 300); setTimeout(tgAuto, 1500); } });
setTimeout(tgAuto, 6000);
