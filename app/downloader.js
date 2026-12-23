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
  find: (artist, title, web) => nativeDl('find', { artist, title, web: !!web }),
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
  document.querySelector('#nav-downloader')?.classList.toggle('dl-running', DL.running);
}

function dlStatusText() {
  if (!DL.running && !DL.status) return 'Готов к загрузке';
  const parts = [DL.status.replace('Файлы в выбранной папке', 'Треки в медиатеке')];
  if (DL.done) parts.push(`в медиатеке: ${DL.done}`);
  if (DL.failed) parts.push(`не добавилось: ${DL.failed}`);
  return parts.filter(Boolean).join('  ·  ');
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
      dlPaint();
      if (!r.running) break;
      await dlSleep(700);
    }
    await DL.queue;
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
  }
}

async function dlStart() {
  if (DL.running) return;
  if (!DL.url.trim()) return toast('Сначала вставь ссылку');
  try {
    await DLX.start(DL.url, { mode: DL.mode, uncensored: DL.unc, spId: localStorage.spId || '', spSecret: localStorage.spSecret || '' });
  } catch (e) {
    return toast(dlError(e));
  }
  Object.assign(DL, { running: true, pct: -1, status: 'Запускаю…', done: 0, failed: 0, added: [], destAtStart: DL.dest, lastRender: Date.now() });
  render();
  dlLoop();
}

async function dlStop() {
  DL.cancelling = true;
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

function dlDestination() {
  const select = el('select', { className: 'pill dl-select' },
    el('option', { value: 'auto', textContent: 'Автоматически: плейлист с названием списка' }),
    el('option', { value: 'none', textContent: 'Только в медиатеку, без плейлиста' }),
    ...playlists.filter((p) => !isReader(p)).map((p) => el('option', { value: p.id, textContent: `В плейлист «${p.name}»` })),
    el('option', { value: 'new', textContent: '＋ Новый плейлист…' }));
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
  ];
  setTimeout(dlPaint);
  return screen;
}
const go2home = () => go({ name: 'home' });

// На телефоне кнопок в нижней панели и так много: вход в загрузчик и подборки лежит на главной
let DL_READY = false;
function dlHomeLinks() {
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
  } catch { /* первая проверка не важна */ }
})();
