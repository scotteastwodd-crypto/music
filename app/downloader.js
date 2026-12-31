'use strict';
// Загрузчик музыки по ссылке (YouTube и Spotify). Работает только в программе для Windows:
// скачивает программа (desktop/downloader.js), а готовые треки отсюда попадают в медиатеку и в нужный плейлист.

// На компьютере скачивает программа (desktop.dl), на телефоне плагин Downloader с yt-dlp внутри приложения.
// Страница работает с обоими одинаково: DLX и SIMX имеют одни и те же методы.
const DL_PHONE = window.Capacitor?.getPlatform?.() === 'android';
const nativeDl = (method, data = {}) => window.Capacitor.nativePromise('Downloader', method, data);
const b64ToBytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const DLX = window.desktop?.dl || (DL_PHONE ? {
  metas: {},
  available: async () => !!(await nativeDl('available')).ok,
  start: (url, o = {}) => nativeDl('start', { url, uncensored: o.uncensored !== false }),
  poll: async function () { const r = await nativeDl('poll'); Object.assign(this.metas, r.meta || {}); return r; },
  cancel: () => nativeDl('cancel'),
  read: async (path) => b64ToBytes((await nativeDl('read', { path })).data),
  remove: (path) => nativeDl('remove', { path }),
} : null);
const SIMX = window.desktop?.similar || (DL_PHONE ? {
  available: async () => !!(await nativeDl('available')).ok,
  radio: (artist, title, count) => nativeDl('radio', { artist, title, count }),
  radioById: (seed, count) => nativeDl('radioById', { seed, count }),
  releaseLink: () => nativeDl('releaseLink'),
  album: (artist, title) => nativeDl('album', { artist, title }),
  find: (artist, title, web) => nativeDl('find', { artist, title, web: !!web }),
  search: (q) => nativeDl('search', { q }),
  dates: (ids) => nativeDl('dates', { ids }),
} : null);

const DL = {
  url: '', mode: 0, unc: true,
  dest: 'auto',        // 'auto' — плейлист с названием плейлиста/альбома, 'none' — только медиатека, иначе id плейлиста
  running: false, polling: false, cancelling: false,
  pct: -1, status: '', root: '',
  added: [], done: 0, failed: 0, lastRender: 0,
  queue: Promise.resolve(), destAtStart: 'auto',
};

const dlError = (e) => String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
const dlSleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function dlNewPlaylist(name) {
  const p = { id: crypto.randomUUID(), name, tracks: [], created: Date.now() };
  await savePlaylist(p);
  playlists.push(p);
  return p;
}

// Куда класть только что скачанное: выбор человека или плейлист с названием списка.
async function dlPutInPlaylist(ids, folder) {
  let p = null;
  if (DL.destAtStart === 'auto') {
    if (!folder) return;
    p = playlists.find((x) => x.name === folder && !isReader(x)) || await dlNewPlaylist(folder);
  } else if (DL.destAtStart !== 'none') {
    p = playlists.find((x) => x.id === DL.destAtStart);
  }
  if (!p || isReader(p)) return;
  const fresh = ids.filter((id) => !p.tracks.includes(id));
  if (!fresh.length) return;
  p.tracks.push(...fresh);
  await savePlaylist(p);
}

// Обложка с YouTube прямоугольная (у «песен» квадрат лежит по центру на чёрном фоне): берём квадрат по центру
async function squareCover(blob) {
  try {
    const bmp = await createImageBitmap(blob);
    const { width: w, height: h } = bmp;
    if (Math.abs(w - h) < 4) { bmp.close(); return blob; }
    const s = Math.min(w, h), size = Math.min(s, 640);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    canvas.getContext('2d').drawImage(bmp, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
    bmp.close();
    return await new Promise((ok) => canvas.toBlob((b) => ok(b || blob), 'image/jpeg', 0.9));
  } catch { return blob; }
}

async function dlImport(path) {
  try {
    const bytes = await DLX.read(path);
    const name = path.split(/[\\/]/).pop();
    const rel = DL.root && path.startsWith(DL.root) ? path.slice(DL.root.length).split(/[\\/]/).filter(Boolean) : [];
    const folder = rel.length > 1 ? rel[0] : null; // файл лежит в папке плейлиста или альбома
    const ext = (name.match(/\.(\w+)$/) || [])[1]?.toLowerCase();
    const file = new File([bytes], name, { type: { m4a: 'audio/mp4', webm: 'audio/webm', opus: 'audio/ogg', ogg: 'audio/ogg', aac: 'audio/aac' }[ext] || 'audio/mpeg' });
    // телефон: название, исполнитель и обложка приходят отдельно (в файле тегов нет)
    const meta = DLX.metas?.[path];
    if (meta) {
      file.meta = { title: meta.title, artist: meta.artist };
      if (meta.cover) {
        try {
          const type = { webp: 'image/webp', png: 'image/png' }[(meta.cover.match(/\.(\w+)$/) || [])[1]?.toLowerCase()] || 'image/jpeg';
          file.meta.cover = new Blob([await DLX.read(meta.cover)], { type });
          await DLX.remove(meta.cover);
        } catch { /* без обложки */ }
      }
      delete DLX.metas[path];
    }
    // скачанное сжимаем всегда: даже при «Без сжатия» в настройках берём 128, иначе сотни треков займут слишком много места
    const userQuality = quality;
    if (!quality) quality = 128;
    let ids;
    try { ids = await addFiles([file], { quiet: true }); } finally { quality = userQuality; }
    if (ids?.length) {
      for (const id of ids) {
        const t = byId(id);
        if (!t?.cover) continue;
        const square = await squareCover(t.cover);
        if (square !== t.cover) { t.cover = square; await saveTrack(t); }
      }
      await dlPutInPlaylist(ids, folder);
      DL.added.push(...ids.filter((id) => !DL.added.includes(id)));
      DL.done++;
      await DLX.remove(path);
    } else {
      DL.failed++;
    }
  } catch (e) {
    console.error(e);
    DL.failed++;
  }
  // пока идёт большой плейлист, список в медиатеке обновляем не чаще раза в несколько секунд
  if (Date.now() - DL.lastRender > 4000) { DL.lastRender = Date.now(); render(); } else dlPaint();
}

// Обновляет только полосу и надписи, чтобы экран не мигал
function dlPaint() {
  const fill = $('#dl-fill');
  if (fill) {
    fill.classList.toggle('busy', DL.running && DL.pct < 0);
    fill.style.width = DL.running && DL.pct < 0 ? '' : `${Math.max(0, Math.min(100, DL.running ? DL.pct : DL.done || DL.failed ? 100 : 0))}%`;
  }
  const status = $('#dl-status');
  if (status) status.textContent = dlStatusText();
  const mini = document.querySelector('.dl-mini-status');
  if (mini) mini.textContent = dlStatusText();
  document.querySelector('#nav-downloader')?.classList.toggle('dl-running', DL.running);
}

function dlStatusText() {
  if (!DL.running && !DL.status) return 'Готов к загрузке';
  const parts = [DL.status.replace('Файлы в выбранной папке', 'Треки в медиатеке')];
  if (DL.done) parts.push(`в медиатеке: ${DL.done}`);
  if (DL.failed) parts.push(`не добавилось: ${DL.failed}`);
  if (dlWaiting.length) parts.push(`в очереди: ${dlWaiting.length}`);
  return parts.filter(Boolean).join('  ·  ');
}

// ---------- Очередь на диске: если свет выключили или приложение закрыли, при запуске предложим продолжить ----------
const DLJOB = 'dlJob';
const dlJobGet = () => { try { return JSON.parse(localStorage[DLJOB] || 'null'); } catch { return null; } };
const dlJobSave = (job) => { try { localStorage[DLJOB] = JSON.stringify(job); } catch { /* память переполнена */ } };
const dlJobClear = () => { delete localStorage[DLJOB]; };
// сколько ссылок уже обработано, берём из надписи загрузчика («Ссылок обработано: 2 из 5»)
function dlJobProgress(status) {
  const job = dlJobGet();
  const m = /(?:Ссылок обработано|ссылка)\D*(\d+)\D+(\d+)/i.exec(status || '');
  if (!job || !m) return;
  const done = Math.min(Number(m[1]) - (/ссылка/i.test(status) && !/обработано/i.test(status) ? 1 : 0), job.urls.length);
  if (done > (job.done || 0)) { job.done = done; dlJobSave(job); }
}

async function dlResumeOffer() {
  const job = dlJobGet();
  if (!job || DL.running || !Array.isArray(job.urls)) return;
  const rest = job.urls.slice(job.done || 0);
  if (!rest.length || Date.now() - (job.at || 0) > 7 * 86400000) return dlJobClear();
  const yes = await ask(`Прошлая загрузка не закончилась (осталось ссылок: ${rest.length}). Продолжить с того места, где остановились?`, '', false);
  if (!yes) return dlJobClear();
  DL.dest = job.dest || 'none'; DL.mode = job.mode === 1 ? 1 : 0; DL.unc = job.unc !== false;
  await dlStart(rest.join(' '));
}

async function dlLoop() {
  if (DL.polling) return;
  DL.polling = true;
  try {
    while (DL.running) {
      const r = await DLX.poll();
      DL.root = r.root || DL.root;
      for (const file of r.files || []) DL.queue = DL.queue.then(() => dlImport(file));
      DL.pct = r.pct;
      DL.status = r.status || DL.status;
      dlJobProgress(DL.status);
      dlPaint();
      if (!r.running) { DL.finishedOk = true; break; }
      await dlSleep(700);
    }
    await DL.queue;
    if (DL.finishedOk || DL.cancelling) dlJobClear();
    DL.finishedOk = false;
  } catch (e) {
    console.error(e);
    DL.status = `Ошибка: ${dlError(e)}`;
  } finally {
    DL.polling = false;
    DL.running = false;
    DL.cancelling = false;
    render();
    dlPaint();
    if (DL.done || DL.failed) toast(`Загрузчик: в медиатеке ${DL.done}` + (DL.failed ? `, не добавилось ${DL.failed}` : ''));
    const next = dlWaiting.shift();
    if (next) dlStart(next.url, next.dest);
  }
}

async function dlStart(override, dest) {
  if (DL.running || DL.starting) return;
  if (override && DL.dest === 'auto') DL.dest = 'none'; // отдельные треки из поиска: без плейлиста, если не выбран
  const link = override || DL.url;
  if (!link.trim()) return toast('Сначала вставь ссылку');
  DL.starting = true;
  try {
    await DLX.start(link, { mode: DL.mode, uncensored: DL.unc, spId: localStorage.spId || '', spSecret: localStorage.spSecret || '' });
  } catch (e) {
    return toast(dlError(e));
  } finally {
    DL.starting = false;
  }
  Object.assign(DL, { running: true, pct: -1, status: 'Запускаю…', done: 0, failed: 0, added: [], destAtStart: dest ?? DL.dest, lastRender: Date.now() });
  dlJobSave({ urls: link.split(/[\s,]+/).filter((u) => /^(https?:|mymusic-track:)/i.test(u)), done: 0, dest: DL.destAtStart, mode: DL.mode, unc: DL.unc, at: Date.now() });
  render();
  dlLoop();
}

async function dlStop() {
  DL.cancelling = true;
  dlWaiting.length = 0;
  DL.status = 'Останавливаю…';
  dlPaint();
  await DLX.cancel().catch(() => {});
}

async function dlDestChanged(select) {
  if (select.value !== 'new') { DL.dest = select.value; return; }
  const name = await ask('Новый плейлист', `Мой плейлист №${playlists.length + 1}`);
  if (name) DL.dest = (await dlNewPlaylist(name)).id;
  render();
}

function dlDestination(forSearch = false) {
  const select = el('select', { className: 'pill dl-select' },
    !forSearch && el('option', { value: 'auto', textContent: 'Автоматически: плейлист с названием списка' }),
    el('option', { value: 'none', textContent: 'Только в медиатеку, без плейлиста' }),
    ...playlists.filter((p) => !isReader(p)).map((p) => el('option', { value: p.id, textContent: `В плейлист «${p.name}»` })),
    el('option', { value: 'new', textContent: '＋ Новый плейлист…' }));
  if (forSearch && DL.dest === 'auto') DL.dest = 'none'; // для отдельных треков «автоматически» — это просто медиатека
  if (DL.dest !== 'auto' && DL.dest !== 'none' && !playlists.some((p) => p.id === DL.dest)) DL.dest = 'auto'; // плейлист удалили
  select.value = DL.dest;
  select.onchange = () => dlDestChanged(select);
  return select;
}

function dlAddedList() {
  const ids = DL.added.filter(byId).slice(-8).reverse();
  if (!ids.length) return null;
  return el('div', { className: 'dl-added' }, ...ids.map((id) => {
    const t = byId(id);
    return el('button', { className: 'dl-track', onclick: () => play(id, DL.added.filter(byId)) },
      coverEl(coverUrl(t), '♪', 'small'),
      el('div', { className: 'meta' }, el('div', { className: 'title', textContent: t.title }), el('div', { className: 'sub', textContent: t.artist })));
  }));
}

function downloaderScreen() {
  const section = (title, ...children) => el('section', { className: 'dl-card' }, title && el('h3', { textContent: title }), ...children.filter(Boolean));
  const input = el('textarea', { className: 'dl-input', rows: 3, value: DL.url, disabled: DL.running,
    placeholder: 'Вставь ссылку на трек, альбом или плейлист с YouTube или Spotify. Можно несколько, через пробел.' });
  input.oninput = () => { DL.url = input.value; };
  const seg = el('div', { className: 'dl-seg' }, ...[[0, 'MP3'], [1, 'M4A']].map(([value, text]) =>
    el('button', { className: DL.mode === value ? 'on' : '', textContent: text, disabled: DL.running, onclick: () => { DL.mode = value; render(); } })));
  const unc = el('input', { type: 'checkbox', checked: DL.unc, disabled: DL.running });
  unc.onchange = () => { DL.unc = unc.checked; };
  const goButton = el('button', { id: 'dl-go', className: 'primary dl-go' + (DL.running ? ' stop' : ''), textContent: DL.running ? 'Отмена' : 'Скачать',
    onclick: () => (DL.running ? dlStop() : dlStart()) });
  const keyField = (label, name, secret) => {
    const field = el('input', { className: 'dl-key', type: secret ? 'password' : 'text', value: localStorage[name] || '', placeholder: label, autocomplete: 'off' });
    field.oninput = () => { localStorage[name] = field.value.trim(); };
    return field;
  };
  const keys = el('details', { className: 'dl-keys' },
    el('summary', { textContent: 'Плейлисты Spotify длиннее 100 треков' }),
    el('div', { className: 'hint', textContent: 'Spotify сам отдаёт только первые ~100 треков. Для полного плейлиста (хоть 500 треков) нужен свой бесплатный ключ: developer.spotify.com/dashboard → Create app (Redirect URI: http://127.0.0.1:8888/callback, галочка Web API) → Settings → скопируй Client ID и Client secret сюда. Работает для открытых плейлистов.' }),
    keyField('Client ID', 'spId', false), keyField('Client secret', 'spSecret', true));
  const paste = pill('Вставить из буфера', async () => {
    try { DL.url = `${DL.url} ${await navigator.clipboard.readText()}`.trim(); render(); } catch { toast('Не получилось прочитать буфер обмена'); }
  });
  const screen = [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go2home()), el('h1', { textContent: 'Загрузчик' })),
    section('Ссылка', input, el('div', { className: 'bar dl-bar' }, paste, seg)),
    section('Куда добавить', dlDestination(),
      el('div', { className: 'hint', textContent: 'Скачанные треки сразу появляются в медиатеке. Для плейлиста или альбома по умолчанию создаётся плейлист с тем же названием. Длинный плейлист Spotify можно разбить на части по 100 треков: вставь все ссылки сразу, выбери один плейлист (или «Новый плейлист…») и всё соберётся в него. Позже можно докачать ещё части: уже скачанные треки пропускаются.' }),
      el('label', { className: 'switch' }, unc, el('span', { textContent: 'Искать версию без цензуры (русские и «explicit» треки Spotify, поиск дольше)' }))),
    section('', goButton,
      el('div', { className: 'dl-progress' }, el('div', { id: 'dl-fill', className: 'dl-fill' })),
      el('div', { id: 'dl-status', className: 'sub dl-status' })),
    dlAddedList() && section('Добавлено сейчас', dlAddedList()),
    section('', keys,
      el('div', { className: 'hint', textContent: 'Треки Spotify ищутся на YouTube Music: длина должна совпасть со Spotify, теги и квадратная обложка берутся оттуда же. Файлы хранятся только в медиатеке, лишних копий на диске не остаётся.' })),
    dlSearchSection(),
  ];
  setTimeout(dlPaint);
  return screen;
}
const go2home = () => go({ name: 'home' });

// ---------- Поиск по названию и исполнителю (каталог Apple Music: варианты и оригинальные обложки синглов) ----------
const DLS = { q: '', res: [], yt: [], busy: false, pick: new Map(), timer: 0, ticket: 0, previewing: null };
// Прослушать отрывок перед скачиванием: 30-секундный превью-файл от Apple, стримится и не сохраняется —
// памяти ест копейки (один небольшой аудиопоток вместо целого трека)
const DL_PREVIEW_AUDIO = new Audio();
DL_PREVIEW_AUDIO.preload = 'none'; // ничего не грузит, пока не нажали ▶
const dlPreviewStop = () => { DL_PREVIEW_AUDIO.pause(); DL_PREVIEW_AUDIO.removeAttribute('src'); DL_PREVIEW_AUDIO.load(); DLS.previewing = null; };
DL_PREVIEW_AUDIO.addEventListener('ended', () => { dlPreviewStop(); dlPaintRes(); });
// Играть одновременно с основным плеером нельзя — на некоторых телефонах это подвешивает звук/страницу
audio.addEventListener('play', () => { if (DLS.previewing) { dlPreviewStop(); dlPaintRes(); } });
let dlPreviewBusy = false;
function dlPreviewToggle(t) {
  if (dlPreviewBusy) return; // защита от дребезга при быстрых повторных нажатиях
  dlPreviewBusy = true; setTimeout(() => { dlPreviewBusy = false; }, 250);
  const was = DLS.previewing;
  dlPreviewStop(); // всегда выгружаем прошлый отрывок, играет только один, и то недолго
  if (was !== t.id) { if (!audio.paused) audio.pause(); DL_PREVIEW_AUDIO.src = t.preview; DL_PREVIEW_AUDIO.play().catch(() => {}); DLS.previewing = t.id; }
  dlPaintRes();
}

// Нестрогое сравнение: кириллица переводится в латиницу, а похоже звучащие буквы сливаются (ж/zh/j, х/kh/h, й/y/i и т. д.)
const DL_RU = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya', і: 'i', ї: 'yi', є: 'ye', ґ: 'g' };
const dlTranslit = (str) => String(str).toLowerCase().replace(/[а-яёіїєґ]/g, (c) => DL_RU[c] ?? c);
function dlSkel(str) {
  return dlTranslit(str).replace(/[^a-z0-9\s]/g, ' ')
    .replace(/shch/g, 'sc').replace(/zh/g, 'j').replace(/kh/g, 'h').replace(/ts/g, 'c').replace(/ch/g, 'c').replace(/sh/g, 's')
    .replace(/yu|iu/g, 'u').replace(/ya|ia/g, 'a').replace(/ye|ie/g, 'e').replace(/y/g, 'i').replace(/w/g, 'v').replace(/ph/g, 'f')
    .replace(/ck/g, 'k').replace(/x/g, 'ks').replace(/q/g, 'k').replace(/(.)\1+/g, '$1').replace(/\s+/g, ' ').trim();
}
function dlSim(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let left = i, diag = i - 1;
    for (let j = 1; j <= b.length; j++) {
      const cur = Math.min(prev[j] + 1, left + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = prev[j]; prev[j] = left = cur;
    }
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}
// Насколько результат похож на запрос (0..1): каждое слово запроса ищем среди слов исполнителя, названия и альбома
function dlScore(query, r) {
  const q = dlSkel(query).split(' ').filter(Boolean);
  if (!q.length) return 0;
  const main = dlSkel(r.artist + ' ' + r.title);
  const words = [...new Set([...main.split(' '), ...dlSkel(r.album).split(' ')].filter(Boolean))];
  const whole = dlSkel(query).replace(/ /g, '');
  if (whole.length >= 3 && main.replace(/ /g, '').includes(whole)) return 1;
  let sum = 0;
  for (const w of q) {
    let best = 0;
    for (const c of words) {
      let v = dlSim(w, c);
      if (w.length >= 3 && c.startsWith(w)) v = Math.max(v, 0.9);
      if (v > best) best = v;
    }
    sum += best;
  }
  return sum / q.length;
}

async function dlSearch(q) {
  q = q.trim();
  const ticket = ++DLS.ticket;
  if (q.length < 2) { DLS.res = []; DLS.yt = []; DLS.busy = false; return dlPaintRes(); }
  DLS.busy = true;
  dlPaintRes();
  try {
    const get = async (country, term) => {
      const r = await fetch(`https://itunes.apple.com/search?entity=song&limit=25&country=${country}&term=${encodeURIComponent(term)}`);
      return (await r.json()).results || [];
    };
    // русские буквы пробуем и латиницей (многие исполнители записаны в каталоге по-английски: «жанулька» → zhanulka)
    const terms = [q];
    if (/[а-яё]/i.test(q)) terms.push(dlTranslit(q));
    // из нескольких слов: ещё и по каждому слову отдельно (исполнитель часто находится по одному имени), ранжирует потом весь запрос
    const words = q.split(/\s+/).filter((w) => w.length >= 3);
    if (words.length > 1) for (const w of words.slice(0, 3)) { terms.push(w); if (/[а-яё]/i.test(w)) terms.push(dlTranslit(w)); }
    const lists = await Promise.allSettled([...new Set(terms)].flatMap((term) => [get('RU', term), get('US', term)]));
    const yt = SIMX?.search ? SIMX.search(q).catch(() => ({ items: [] })) : Promise.resolve({ items: [] });
    const seen = new Set(), out = [];
    for (const l of lists) for (const r of l.status === 'fulfilled' ? l.value : []) {
      if (!r.trackName || !r.artistName) continue;
      const key = (r.artistName + '|' + r.trackName).toLowerCase().replace(/[^\p{L}\p{N}|]/gu, '');
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        id: String(r.trackId), title: r.trackName, artist: r.artistName, album: r.collectionName || '',
        year: (r.releaseDate || '').slice(0, 4), dur: r.trackTimeMillis || 0, explicit: r.trackExplicitness === 'explicit',
        small: String(r.artworkUrl100 || '').replace('100x100bb', '200x200bb'),
        cover: String(r.artworkUrl100 || '').replace('100x100bb', '1200x1200bb'),
        preview: r.previewUrl || '', // 30-секундный отрывок от Apple — только для прослушать, не скачивается
      });
    }
    if (ticket !== DLS.ticket) return;
    // сначала самые похожие на то, что написано; явно посторонние убираем
    for (const r of out) r.score = dlScore(q, r);
    out.sort((a, b) => b.score - a.score);
    // оставляем близкое к лучшему совпадению: если нашёлся точный исполнитель, случайные «почти такие же» слова отсекаются
    const floor = Math.max(0.6, (out[0]?.score || 0) - 0.25);
    const good = out.filter((r) => r.score >= floor);
    DLS.weak = !good.length && out.length > 0;
    DLS.res = (good.length ? good : out.slice(0, 5)).slice(0, 30);
    // то, чего нет в каталоге (мелкие исполнители, свежее): песни из YouTube Music, обложка — кадр ролика
    const have = new Set(out.map((r) => dlSkel(r.title)));
    DLS.yt = ((await yt).items || []).filter((x) => x.id && x.title && !have.has(dlSkel(x.title)))
      .map((x) => ({ id: 'yt' + x.id, yid: x.id, title: x.title, artist: '', album: 'YouTube Music', year: '', dur: 0, explicit: false,
        small: `https://i.ytimg.com/vi/${x.id}/mqdefault.jpg`, cover: '', ytOnly: true }));
  } catch {
    if (ticket !== DLS.ticket) return;
    DLS.res = []; DLS.yt = [];
    toast('Поиск не сработал: проверь интернет');
  }
  DLS.busy = false;
  dlPaintRes();
}

function dlPickUrl(t) {
  const p = new URLSearchParams({ artist: t.artist, title: t.title, album: t.album, year: t.year, dur: String(t.dur), cover: t.cover, ex: t.explicit ? '1' : '0' });
  return 'mymusic-track://x?' + p.toString().replace(/\+/g, '%20');
}

// Быстрое добавление, как в Spotify: «+» → плейлист, и трек качается в фоне; следующие встают в очередь
const dlWaiting = [];
function dlQuickAdd(t, dest) {
  const url = t.ytOnly ? `https://www.youtube.com/watch?v=${t.yid}` : dlPickUrl(t);
  if (!DLX) return remoteSend(url, dest);
  if (DL.running || DL.starting) {
    dlWaiting.push({ url, dest });
    toast(`«${t.title}» в очереди на скачивание`);
  } else {
    toast(`Добавляю «${t.title}»…`);
    dlStart(url, dest);
  }
  dlPaintPickBar();
}

function dlQuickMenu(t, anchor) {
  openMenu([
    ['Только в медиатеку', () => dlQuickAdd(t, 'none')],
    ...playlists.filter((p) => !isReader(p)).map((p) => [`В плейлист «${p.name}»`, () => dlQuickAdd(t, p.id)]),
    ['＋ Новый плейлист…', async () => {
      const name = await ask('Новый плейлист', `Мой плейлист №${playlists.length + 1}`);
      if (name) dlQuickAdd(t, (await dlNewPlaylist(name)).id);
    }],
  ], anchor);
}

function dlPaintRes() {
  const box = document.getElementById('dl-res');
  if (!box) return;
  box.replaceChildren();
  if (DLS.busy) box.append(el('div', { className: 'sub', textContent: 'Ищу…' }));
  else if (DLS.weak) box.append(el('div', { className: 'sub', textContent: 'Точного совпадения нет. Вот самое похожее:' }));
  if (!DLS.busy && !DLS.res.length && !(DLS.yt || []).length && DLS.q.trim().length >= 2) box.append(el('div', { className: 'sub', textContent: 'Ничего не нашлось. Попробуй другое написание или только название.' }));
  const shown = [...DLS.res, ...(DLS.yt || [])];
  for (const t of shown) {
    if (t.ytOnly && t === DLS.yt[0]) box.append(el('div', { className: 'sub', textContent: 'Ещё на YouTube Music:' }));
    const on = DLS.pick.has(t.id);
    const playing = DLS.previewing === t.id;
    const preview = t.preview && el('button', { className: 'dl-hit-preview' + (playing ? ' playing' : ''), title: playing ? 'Остановить' : 'Прослушать 30 секунд' },
      el('span', { textContent: playing ? '⏸' : '▶' }));
    if (preview) preview.onclick = (e) => { e.stopPropagation(); dlPreviewToggle(t); };
    const row = el('button', { className: 'dl-hit' + (on ? ' on' : ''), title: 'Нажми, чтобы выбрать' },
      el('img', { className: 'dl-hit-cover' + (t.ytOnly ? ' wide' : ''), src: t.small, loading: 'lazy', alt: '' }),
      el('span', { className: 'dl-hit-text' },
        el('b', { textContent: t.title + (t.explicit ? ' 🅴' : '') }),
        el('span', { textContent: [t.artist, t.album, t.year].filter(Boolean).join(' · ') })),
      preview,
      el('span', { className: 'dl-hit-dur', textContent: t.dur ? `${Math.floor(t.dur / 60000)}:${String(Math.floor(t.dur / 1000) % 60).padStart(2, '0')}` : '' }),
      el('span', { className: 'dl-hit-mark', textContent: on ? '✓' : '+' }),
      el('button', { className: 'dl-hit-preview dl-hit-quick', title: 'Скачать сразу в плейлист', textContent: '⤓' }));
    row.lastChild.onclick = (e) => { e.stopPropagation(); dlQuickMenu(t, e.currentTarget); };
    row.onclick = () => { if (DLS.pick.has(t.id)) DLS.pick.delete(t.id); else DLS.pick.set(t.id, t); dlPaintRes(); };
    box.append(row);
  }
  dlPaintPickBar();
}

// Панель под списком (всегда на виду): куда добавить, кнопка «Скачать» и ход загрузки
function dlPaintPickBar() {
  const bar = document.getElementById('dl-pickbar');
  if (!bar) return;
  bar.replaceChildren();
  bar.hidden = !DLS.pick.size && !DL.running;
  if (DLS.pick.size) {
    const go = el('button', { className: 'primary dl-go', textContent: DLX ? `Скачать выбранные (${DLS.pick.size})` : `Отправить на ПК (${DLS.pick.size})`, disabled: DL.running });
    go.onclick = () => {
      const urls = [...DLS.pick.values()].map((t) => (t.ytOnly ? `https://www.youtube.com/watch?v=${t.yid}` : dlPickUrl(t))).join(' ');
      DLS.pick.clear();
      if (!DLX) { remoteSend(urls, DL.dest); dlPaintRes(); return; }
      dlStart(urls);
    };
    bar.append(el('label', { className: 'dl-pick-dest' }, el('span', { textContent: 'Куда добавить:' }), dlDestination(true)), go,
      el('button', { className: 'pill', textContent: 'Снять выбор', onclick: () => { DLS.pick.clear(); dlPaintRes(); } }));
  }
  if (DL.running || DL.status) bar.append(el('div', { className: 'sub dl-mini-status', textContent: dlStatusText() }));
}

function dlSearchSection() {
  const input = el('input', { className: 'dl-input dl-search', type: 'search', value: DLS.q, placeholder: 'Найти трек: название и/или исполнитель, даже неточно', autocomplete: 'off' });
  input.oninput = () => { DLS.q = input.value; clearTimeout(DLS.timer); DLS.timer = setTimeout(() => dlSearch(DLS.q), 450); };
  input.onkeydown = (e) => { if (e.key === 'Enter') { clearTimeout(DLS.timer); dlSearch(DLS.q); } };
  setTimeout(dlPaintRes);
  return el('section', { className: 'dl-card' }, el('h3', { textContent: 'Поиск' }), input,
    el('div', { id: 'dl-res', className: 'dl-res' }),
    el('div', { id: 'dl-pickbar', className: 'dl-pickbar', hidden: true }),
    el('div', { className: 'hint', textContent: 'Выбери один или несколько вариантов: обложка берётся оригинальная (как у сингла), звук ищется на YouTube Music с проверкой длины.' }));
}

// На телефоне кнопок в нижней панели и так много: вход в загрузчик и подборки лежит на главной
let DL_READY = false;
function dlHomeLinks() {
  // там, где загрузчика нет (айфон, сайт): заявка на скачивание ПК через Диск
  if (!DLX && !window.desktop) return el('div', { className: 'bar dl-bar' }, pill('Музыка из Telegram', () => go({ name: 'telegram' })), CONFIG.clientId && localStorage.hasPc === '1' && pill('Скачать через ПК', () => go({ name: 'remote' })));
  if (!DL_PHONE || !DL_READY) return null;
  return el('div', { className: 'bar dl-bar' }, pill('Загрузчик', () => go({ name: 'downloader' })), pill('Подборки и новинки', () => go({ name: 'similar' })));
}

// Кнопка загрузчика появляется только в программе для Windows
(async () => {
  if (!DLX) return;
  try {
    if (!await DLX.available()) return; // нет Загрузчик.exe (например, в копии для друзей): кнопки нет
    if (!DL_PHONE) $('#nav-downloader').hidden = false; // на телефоне кнопки на главной: внизу и так тесно
    DL_READY = true;
    if (DL_PHONE) setTimeout(() => { try { render(); } catch { /* ещё не готово */ } }, 1500);
    const r = await DLX.poll();
    if (r.running) { DL.running = true; DL.root = r.root || ''; dlLoop(); } // страницу перезагрузили, а загрузка идёт
    else setTimeout(() => dlResumeOffer().catch(() => {}), 4000); // прошлая загрузка оборвалась: предложим продолжить
  } catch { /* первая проверка не важна */ }
})();
