'use strict';
// Синхронизация через Google Диск. Доступ drive.file: приложение видит только свои файлы.
// На Диске лежат: library.json (описания и плейлисты), аудиофайлы и обложки.

const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
let token = null;
let tokenUntil = 0;
let syncing = false;

// ---------- вход ----------
const loadScript = (src) => new Promise((ok, fail) => {
  const script = Object.assign(document.createElement('script'), { src, onload: ok });
  script.onerror = () => { script.remove(); fail(new Error('Нет связи с Google')); };
  document.head.append(script);
});

const signedIn = () => token && Date.now() < tokenUntil;
let autoRun = false; // идёт тихая автосинхронизация (без вопросов человеку)
let pickAccount = false; // в веб-версии: показать окно выбора аккаунта, а не входить в запомненный

// На сайте пропуск Google живёт час: держим его, чтобы не входить заново после каждого перезапуска.
const keepToken = () => { localStorage.googleToken = JSON.stringify({ token, tokenUntil }); rememberEmail(); };
try { ({ token, tokenUntil } = JSON.parse(localStorage.googleToken || '{}')); } catch { /* пропуска нет */ }

// Почта аккаунта нужна, чтобы потом продлевать вход без вопросов «какой аккаунт?». Хранится только на этом устройстве.
async function rememberEmail() {
  if (window.desktop || localStorage.googleEmail) return;
  try {
    const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) localStorage.googleEmail = (await res.json()).user?.emailAddress || '';
  } catch { /* не страшно */ }
}

// Сайт на экране «Домой» iPhone плохо открывает всплывающие окна, поэтому там вход — переходом на страницу Google и обратно.
const loginByRedirect = () => IOS && navigator.standalone === true;
const back = new URLSearchParams(location.hash.slice(1));
const silentReturn = sessionStorage.silentLogin === '1' && back.get('state') === sessionStorage.loginState;
sessionStorage.silentLogin = '';
if (back.get('error') && silentReturn) console.info('Тихое продление входа не прошло — войдёшь кнопкой «Синхронизировать»');
if (back.get('access_token') && back.get('state') === sessionStorage.loginState) {
  token = back.get('access_token');
  tokenUntil = Date.now() + (Number(back.get('expires_in') || 3600) - 60) * 1000;
  keepToken();
  history.replaceState(null, '', location.pathname);
}
if (back.has('access_token') || back.has('error')) history.replaceState(null, '', location.pathname);

// silent — продлить вход без единого нажатия: Google сразу вернёт обратно, если аккаунт уже разрешал доступ.
function redirectToGoogle(silent = false) {
  saveSession(); // место в треке запомнится, после входа можно продолжить
  if (silent) sessionStorage.silentLogin = '1';
  else sessionStorage.syncAfterLogin = '1';
  const state = crypto.randomUUID();
  sessionStorage.loginState = state;
  const params = new URLSearchParams({
    client_id: CONFIG.clientId, response_type: 'token', state, include_granted_scopes: 'true',
    scope: 'https://www.googleapis.com/auth/drive.file', redirect_uri: location.origin + location.pathname,
    ...(localStorage.googleEmail && !pickAccount && { login_hint: localStorage.googleEmail }),
    ...(silent && { prompt: 'none' }),
    ...(pickAccount && { prompt: 'select_account' }),
  });
  location.href = `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
  return new Promise(() => {}); // страница сейчас уйдёт на Google
}

async function signIn(quiet = false) {
  if (signedIn()) return;
  if (window.desktop) { // в программе вход запоминается, браузер нужен только в первый раз
    const r = account
      ? await window.desktop.googleToken(account, quiet).catch((e) => { throw cleanError(e); })
      : await addAccount();
    token = r.access_token;
    tokenUntil = Date.now() + (r.expires_in - 60) * 1000;
    return;
  }
  if (quiet) throw new Error('Нужен вход в Google'); // сама синхронизация окон не открывает
  if (loginByRedirect()) return redirectToGoogle();
  if (!window.google?.accounts) await loadScript('https://accounts.google.com/gsi/client');
  await new Promise((ok, fail) => {
    google.accounts.oauth2.initTokenClient({
      client_id: CONFIG.clientId,
      scope: 'https://www.googleapis.com/auth/drive.file',
      callback: (r) => {
        if (r.error) return fail(new Error('Вход не выполнен'));
        token = r.access_token;
        tokenUntil = Date.now() + (r.expires_in - 60) * 1000;
        keepToken();
        ok();
      },
      error_callback: () => fail(new Error('Окно входа закрыто или заблокировано')),
    }).requestAccessToken(pickAccount ? { prompt: 'select_account' } : {});
  });
}

// Веб-версия: явные «Войти» (с выбором аккаунта) и «Выйти»
async function webLogin() {
  token = null; tokenUntil = 0; checkedToken = null;
  delete localStorage.googleToken; delete localStorage.googleEmail; delete localStorage.driveUser; delete localStorage.webAccount;
  pickAccount = true;
  try { await signIn(); } finally { pickAccount = false; }
  try { await checkDriveOwner(); } catch (e) { toast(e.message); }
  if (localStorage.driveUser) localStorage.webAccount = localStorage.driveUser; // сайт запоминает, под каким аккаунтом ты вошёл сам
  toast(`Вход выполнен: ${localStorage.driveUser || localStorage.googleEmail || 'аккаунт Google'}`);
  if (typeof render === 'function') render();
}
function webLogout() {
  try { if (token && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(token); } catch { /* не страшно */ }
  token = null; tokenUntil = 0; checkedToken = null;
  delete localStorage.googleToken; delete localStorage.googleEmail; delete localStorage.driveUser; delete localStorage.webAccount;
  toast('Вышел из Google на этом устройстве');
  if (typeof render === 'function') render();
}

// ---------- запросы к Диску ----------
// Чей это Диск: проверяем один раз на каждый пропуск. Если он не того аккаунта, что выбран в плеере, на него ничего не отправляется.
let checkedToken = null;
async function checkDriveOwner() {
  if (!token || checkedToken === token) return;
  let email = '';
  try {
    const res = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)', { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) email = String((await res.json()).user?.emailAddress || '').toLowerCase();
  } catch { return; } // нет сети — не мешаем, дальше упрётся в обычную ошибку
  if (!email) { checkedToken = token; return; }
  localStorage.driveUser = email;
  const want = String((typeof account === 'string' && account) || (!window.desktop && localStorage.webAccount) || '').toLowerCase();
  if (want && email !== want) {
    token = null;
    throw new Error(`Этот Диск принадлежит ${email}, а в плеере выбран ${want}. Загрузка остановлена: на чужой Диск ничего не отправляется. Выйди из аккаунта и войди заново под ${want}.`);
  }
  checkedToken = token;
}

async function call(url, options = {}) {
  await checkDriveOwner();
  const res = await fetch(url, { ...options, headers: { Authorization: `Bearer ${token}`, ...options.headers } });
  if (res.status === 401) token = null;
  if (!res.ok) throw new Error(res.status === 403 ? 'Google отказал: проверь свободное место и настройку API' : `Ошибка Google Диска ${res.status}`);
  return res;
}

const drive = {
  async list() {
    const files = [];
    let page = '';
    do {
      const params = new URLSearchParams({
        q: 'trashed = false', pageSize: '1000', orderBy: 'createdTime',
        fields: 'nextPageToken, files(id, name, size, appProperties, parents)',
      });
      if (page) params.set('pageToken', page);
      const data = await (await call(`${API}?${params}`)).json();
      files.push(...data.files);
      page = data.nextPageToken;
    } while (page);
    return files;
  },
  // Новый файл, если id не задан, иначе замена содержимого.
  async upload(blob, name, appProperties, id, parent) {
    const start = await call(`${UPLOAD}${id ? `/${id}` : ''}?uploadType=resumable`, {
      method: id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': blob.type || 'application/octet-stream' },
      body: JSON.stringify(id ? { appProperties } : { name, appProperties, ...(parent && { parents: [parent] }) }),
    });
    return (await call(start.headers.get('Location'), { method: 'PUT', body: blob })).json();
  },
  async download(id) {
    return (await call(`${API}/${id}?alt=media`)).blob();
  },
  // Папка на Диске (key — наш внутренний ключ, по нему находим её снова).
  async folder(name, parent, key) {
    const res = await call(API, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', appProperties: { kind: 'folder', key }, ...(parent && { parents: [parent] }) }) });
    return res.json();
  },
  async rename(id, name) {
    await call(`${API}/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
  },
  async move(id, to, from) {
    await call(`${API}/${id}?addParents=${to}${from ? `&removeParents=${from}` : ''}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  },
  async mark(id, appProperties) {
    await call(`${API}/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ appProperties }) });
  },
  async trash(id) {
    await call(`${API}/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{"trashed":true}' });
  },
  // насовсем: файлы в корзине Диска всё равно занимают место
  async remove(id) {
    await call(`${API}/${id}`, { method: 'DELETE' });
  },
};

// ---------- удалённые записи ----------
const deletions = () => JSON.parse(localStorage[deletedKey] || '{}');
function markDeleted(id) {
  localStorage[deletedKey] = JSON.stringify({ ...deletions(), [id]: Date.now() });
  scheduleSync(1500);
}

// Объединение двух списков: побеждает более свежая запись, удалённое не возвращается.
function merge(local, remote, deleted) {
  const result = new Map(remote.map((x) => [x.id, x]));
  for (const item of local) {
    const other = result.get(item.id);
    if (!other || (item.updated || 0) >= (other.updated || 0)) result.set(item.id, item);
  }
  return [...result.values()].filter((x) => !deleted[x.id]);
}

// Плейлисты объединяем по трекам: если на телефоне и на ПК добавили разное, останется и то и другое.
// base — состав плейлиста после прошлой синхронизации на этом устройстве, по нему видно, что убрали.
function mergePlaylists(local, remote, deleted, base) {
  return merge(local, remote, deleted).map((winner) => {
    const mine = local.find((p) => p.id === winner.id);
    const theirs = remote.find((p) => p.id === winner.id);
    const old = base[winner.id];
    if (!mine || !theirs || !old) return winner;
    const other = winner === mine ? theirs : mine;
    const tracks = [...new Set([...winner.tracks, ...other.tracks])]
      .filter((id) => !deleted[id] && (!old.includes(id) || (mine.tracks.includes(id) && theirs.tracks.includes(id))));
    return { ...winner, tracks };
  });
}
const baseKey = () => `${deletedKey}:base`;

// ---------- синхронизация ----------
async function sync(remote = drive, progress = () => {}) {
  progress('Синхронизация…');
  const files = await remote.list();
  const find = (kind, trackId) => files.find((f) => f.appProperties?.kind === kind && f.appProperties?.trackId === trackId);
  const index = files.find((f) => f.appProperties?.kind === 'library');
  // если library.json не читается, здесь будет ошибка и мы ничего не перезапишем
  const cloud = index ? JSON.parse(await (await remote.download(index.id)).text()) : { tracks: [], playlists: [], deleted: {} };

  // пустые или битые записи (null) в облаке и на устройстве пропускаем: одна такая раньше ломала всю синхронизацию
  const valid = (list) => (Array.isArray(list) ? list : []).filter((x) => x && x.id);
  cloud.tracks = valid(cloud.tracks);
  cloud.playlists = valid(cloud.playlists).map((p) => (Array.isArray(p.tracks) ? p : { ...p, tracks: [] }));
  const deleted = { ...cloud.deleted, ...deletions() };
  const localTracks = valid(await done(store('tracks').getAll()));
  const localPlaylists = valid(await done(store('playlists').getAll())).map((p) => (Array.isArray(p.tracks) ? p : { ...p, tracks: [] }));
  const mergedTracks = merge(localTracks, cloud.tracks, deleted);
  const base = JSON.parse(localStorage[baseKey()] || '{}');
  const mergedPlaylists = mergePlaylists(localPlaylists, cloud.playlists, deleted, base);
  let changed = false; // изменилось ли что-то на этом устройстве

  // убрать удалённое на другом устройстве
  for (const id of Object.keys(deleted)) {
    if (localTracks.some((t) => t.id === id) || localPlaylists.some((p) => p.id === id)) changed = true;
    await done(store('tracks', 'readwrite').delete(id));
    await done(store('files', 'readwrite').delete(id));
    await done(store('playlists', 'readwrite').delete(id));
    for (const kind of ['audio', 'cover']) {
      const file = find(kind, id);
      if (file) { try { await (remote.remove || remote.trash).call(remote, file.id); } catch { await remote.trash(file.id); } }
    }
  }

  // Первая большая загрузка на Диск, где музыки плеера ещё нет, молча не делается: сначала человек подтверждает, на какой аккаунт и сколько.
  const driveEmail = String(localStorage.driveUser || '').toLowerCase();
  const trusted = () => (localStorage.driveTrusted || '').split(',').includes(driveEmail);
  if (index || files.some((f) => f.appProperties?.kind === 'audio')) { // на этом Диске библиотека уже есть: это обычная работа
    if (driveEmail && !trusted()) localStorage.driveTrusted = [...new Set([...(localStorage.driveTrusted || '').split(',').filter(Boolean), driveEmail])].join(',');
  } else {
    const fresh = mergedTracks.filter((t) => !t.remote && onDevice.has(t.id) && !find('audio', t.id));
    if (!mergedTracks.length && !mergedPlaylists.length && driveEmail && !trusted()) return false; // пустой плеер на пустом чужом Диске: ничего не создаём, даже папки
    if ((fresh.length || mergedTracks.length) && driveEmail && !trusted()) {
      if (autoRun) throw new Error(`На Диске ${driveEmail} ещё нет музыки плеера. Автоматически выкладывать музыку (${mergedTracks.length} треков в плеере) не буду: нажми «Синхронизировать» и подтверди`);
      const gb = fresh.reduce((sum, t) => sum + storedSize(t), 0);
      if (!await ask(`Выложить музыку (${fresh.length} новых треков, ${mb(gb)}) на Google Диск ${driveEmail}? Если это не тот аккаунт, нажми «Отмена» и войди под нужным.`, '', false)) throw new Error('Загрузка на Диск отменена');
      localStorage.driveTrusted = [...new Set([...(localStorage.driveTrusted || '').split(',').filter(Boolean), driveEmail])].join(',');
    }
  }

  // Раскладка по папкам: «Моя музыка» → папка на каждый плейлист (+ «Без плейлиста», «Обложки»). Трек лежит в папке первого плейлиста, где он есть.
  let parentFor = () => undefined;
  let goneFolders = []; // папки удалённых плейлистов
  if (remote.folder) {
    try {
      const folders = new Map(files.filter((f) => f.appProperties?.kind === 'folder').map((f) => [f.appProperties.key, f]));
      const ensure = async (key, name, parent) => {
        let f = folders.get(key);
        if (!f) { f = await remote.folder(name, parent, key); folders.set(key, { ...f, name, parents: parent ? [parent] : [] }); }
        else if (f.name !== name) { await remote.rename(f.id, name); f.name = name; }
        return f.id;
      };
      const root = await ensure('root', 'Моя музыка');
      const none = await ensure('none', 'Без плейлиста', root);
      const covers = await ensure('covers', 'Обложки', root);
      const ofTrack = new Map();
      for (const p of mergedPlaylists) {
        if (!p.tracks?.some((id) => !ofTrack.has(id))) continue;
        const dir = await ensure('pl:' + p.id, String(p.name || 'Плейлист').replace(/[\\/]/g, '-').slice(0, 100), root);
        for (const id of p.tracks) if (!ofTrack.has(id)) ofTrack.set(id, dir);
      }
      goneFolders = [...folders.entries()].filter(([key]) => key.startsWith('pl:') && !mergedPlaylists.some((p) => 'pl:' + p.id === key)).map(([, f]) => f);
      parentFor = (kind, trackId) => (kind === 'audio' ? ofTrack.get(trackId) || none : kind === 'cover' ? covers : root);
    } catch (e) { console.warn('Папки на Диске не создались:', e); }
  }

  for (const [i, track] of mergedTracks.entries()) {
    const local = localTracks.find((t) => t.id === track.id);
    const { cover: ignored, coverHave: mine, ...info } = track;
    const file = await done(store('files').get(track.id));
    const audio = find('audio', track.id);
    // загружаем новое и то, что сжали уже после загрузки
    if (file && !track.remote && (!audio || (track.compressed && file.size === track.storedSize && Number(audio.size) !== file.size))) {
      progress(`Загружаю на Диск ${i + 1} из ${mergedTracks.length}: ${track.title}`);
      await remote.upload(file, track.title, { kind: 'audio', trackId: track.id }, audio?.id, parentFor('audio', track.id));
    }
    // какая версия обложки нужна, какая лежит здесь и какая на Диске (у старых треков версии нет — это «0»)
    let cover = local?.cover || null;
    const wanted = String(track.coverVersion || 0);
    let have = cover ? String(local.coverHave ?? local.coverVersion ?? 0) : '';
    const remoteCover = find('cover', track.id);
    const remoteVersion = remoteCover ? String(remoteCover.appProperties?.version || 0) : '';
    const bigOnDrive = remoteCover && remoteVersion === wanted && remoteCover.appProperties?.small !== '1' && Number(remoteCover.size) > 150000;
    if (cover && !track.remote && have === wanted && (remoteVersion !== wanted || bigOnDrive)) {
      const ready = await driveCover(cover);
      if (ready) await remote.upload(ready, `обложка ${track.title}`, { kind: 'cover', trackId: track.id, version: wanted, small: '1' }, remoteCover?.id, parentFor('cover'));
      else { cover = null; have = ''; } // испорченную обложку на устройстве сбрасываем: она вернётся с Диска или из другого устройства
    } else if (remoteCover && remoteVersion === wanted && have !== wanted) {
      const got = await remote.download(remoteCover.id);
      let fine = false;
      try { const bmp = await createImageBitmap(got); fine = bmp.width > 0; bmp.close?.(); } catch { /* не картинка */ }
      if (fine) { cover = got; have = wanted; }
      else if (remote.mark) { cover = null; have = ''; await remote.mark(remoteCover.id, { kind: 'cover', trackId: track.id, version: 'bad' }); } // на Диске испорчена: другое устройство с целой обложкой загрузит её заново
    }
    // пока шла загрузка, трек могли изменить или удалить: свежее не затираем
    const now = await done(store('tracks').get(track.id));
    if (deletions()[track.id] || (now && (now.updated || 0) > (track.updated || 0))) continue;
    if (!local || local.updated !== track.updated) changed = true;
    // записываем только то, что изменилось: раньше каждая синхронизация переписывала все обложки заново (сотни файлов за секунду), и сбой в этот момент портил их
    if (!local || local.updated !== track.updated || local.cover !== cover || (local.coverHave ?? '') !== have) {
      await done(store('tracks', 'readwrite').put({ ...info, cover, coverHave: have }));
    }
  }
  const editedMeanwhile = new Set();
  for (const playlist of mergedPlaylists) {
    const before = localPlaylists.find((p) => p.id === playlist.id);
    const now = await done(store('playlists').get(playlist.id));
    if (deletions()[playlist.id] || (now && (now.updated || 0) > (before?.updated || 0))) {
      editedMeanwhile.add(playlist.id); // доделаем при следующей синхронизации
      continue;
    }
    if (!before || JSON.stringify(before) !== JSON.stringify(playlist)) changed = true;
    await done(store('playlists', 'readwrite').put(playlist));
  }

  const library = {
    tracks: mergedTracks.map(({ cover, coverHave, ...info }) => info),
    playlists: mergedPlaylists,
    deleted,
  };
  if (!index || JSON.stringify(library) !== JSON.stringify(cloud)) {
    await remote.upload(new Blob([JSON.stringify(library)], { type: 'application/json' }), 'library.json', { kind: 'library' }, index?.id, parentFor('library'));
  }
  // старые файлы, что лежат россыпью или не в своей папке, переносим
  if (remote.move) {
    const queue = files.filter((f) => ['audio', 'cover', 'library'].includes(f.appProperties?.kind))
      .map((f) => [f, parentFor(f.appProperties.kind, f.appProperties.trackId)])
      .filter(([f, want]) => want && f.parents?.[0] !== want);
    let n = 0;
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let item; (item = queue.shift());) {
        const [f, want] = item;
        try { await remote.move(f.id, want, f.parents?.[0]); } catch (e) { console.warn('Не перенёсся файл', e); }
        if (++n % 20 === 0) progress(`Раскладываю по папкам: ${n}`);
      }
    }));
    // плейлист удалили — его папка уходит с Диска (треки из неё уже переехали, если остались в библиотеке)
    for (const f of goneFolders) await remote.trash(f.id).catch((e) => console.warn(e));
  }
  localStorage[deletedKey] = JSON.stringify({ ...deleted, ...deletions() });
  localStorage[baseKey()] = JSON.stringify(Object.fromEntries(mergedPlaylists
    .map((p) => [p.id, editedMeanwhile.has(p.id) ? base[p.id] : p.tracks])));
  return changed;
}

// Скачать аудио одного трека и оставить на устройстве.
async function fetchAudio(id, remote = drive, files) {
  const own = byId(id);
  if (own?.remote) return fetchRemoteAudio(own); // трек из общего плейлиста лежит на Диске друга
  const found = (files || await remote.list()).find((f) => f.appProperties?.kind === 'audio' && f.appProperties?.trackId === id);
  if (!found) return null;
  const blob = await remote.download(found.id);
  await done(store('files', 'readwrite').put(blob, id));
  onDevice.add(id);
  setOffloaded(id, false);
  return blob;
}

// ---------- то, что вызывается из интерфейса ----------
async function withDrive(work) {
  if (!CONFIG.clientId && !window.desktop) return toast('Google Диск ещё не настроен: см. файл НАСТРОЙКА.md');
  if (syncing && !autoRun) return toast('Подожди, предыдущая операция ещё идёт');
  if (syncing) { // идёт тихая фоновая синхронизация: дожидаемся её, а не отказываем
    toast('Фоновая синхронизация ещё идёт, твоё действие начнётся сразу после неё');
    while (syncing) await new Promise((ok) => setTimeout(ok, 700));
  }
  syncing = true;
  try {
    await signIn();
    localStorage.driveUsed = '1'; // вход уже был: объяснение про Google можно не раскрывать
    await work();
  } catch (e) {
    console.error(e);
    toast(e.message);
  } finally {
    syncing = false;
  }
}

// Обложки в файлах бывают по несколько МБ. На Диск кладём уменьшенную (до 600 px, JPEG): на экране различия нет, а весит в десятки раз меньше.
async function driveCover(blob) {
  let bmp;
  try { bmp = await createImageBitmap(blob); } catch { return null; } // не картинка (файл в базе испорчен): на Диск не отправляем, чтобы не затереть хорошую обложку
  try {
    if (blob.size < 120000) return blob;
    const k = Math.min(1, 600 / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bmp.width * k));
    canvas.height = Math.max(1, Math.round(bmp.height * k));
    canvas.getContext('2d').drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const out = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
    return out && out.size < blob.size ? out : blob;
  } catch { return blob; }
}

// ---------- уборка на Диске ----------
const ownFiles = async () => (await drive.list()).filter((f) => ['audio', 'cover', 'library', 'folder'].includes(f.appProperties?.kind));

// Диск хранит прошлые версии файла после каждой перезаписи: файл в 2,7 МБ занимает 5,4 МБ. Оставляем только последнюю.
async function cleanOldRevisions(progress = () => {}) {
  const files = await ownFiles();
  let removed = 0, freed = 0, failed = 0, n = 0;
  const queue = [...files];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let f; (f = queue.shift());) {
      try {
        const res = await call(`${API}/${f.id}/revisions?fields=revisions(id,size,modifiedTime)&pageSize=200`);
        const list = ((await res.json()).revisions || []).sort((a, b) => (a.modifiedTime < b.modifiedTime ? -1 : 1));
        for (const r of list.slice(0, -1)) { // последнюю (текущую) не трогаем
          await call(`${API}/${f.id}/revisions/${r.id}`, { method: 'DELETE' });
          removed++;
          freed += Number(r.size || 0);
        }
      } catch (e) { failed++; console.warn(e); }
      if (++n % 10 === 0) progress(`Убираю старые версии: ${n} из ${files.length}`);
    }
  }));
  return { files: files.length, removed, freed, failed };
}

// Отправляет в корзину Диска все файлы плеера (музыка, обложки, библиотека). Корзину Диск хранит 30 дней.
async function trashPlayerFiles(files, progress = () => {}) {
  let done = 0, failed = 0;
  const queue = [...files];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let f; (f = queue.shift());) {
      try { await drive.trash(f.id); } catch (e) { failed++; console.warn(e); }
      if (++done % 10 === 0) progress(`В корзину: ${done} из ${files.length}`);
    }
  }));
  return { done: done - failed, failed };
}

function driveTools() {
  const owner = () => localStorage.driveUser || 'этого аккаунта';
  const revisions = async () => {
    if (!await ask('Убрать с Диска прошлые версии файлов плеера? Диск хранит предыдущую версию после каждой перезаписи, поэтому файлы занимают вдвое больше. Останутся только текущие версии, музыка не пострадает. Прошлые версии вернуть нельзя.', '', false)) return;
    await withDrive(async () => {
      toast('Проверяю файлы на Диске…');
      const r = await cleanOldRevisions(toast);
      toast(`Диск ${owner()}: убрано старых версий ${r.removed}, освободилось ${mb(r.freed)}` + (r.failed ? `, не удалось у файлов: ${r.failed}` : ''));
    });
  };
  const wipe = async () => {
    await withDrive(async () => {
      toast('Считаю файлы плеера на Диске…');
      const files = await ownFiles();
      if (!files.length) return toast(`На Диске ${owner()} нет файлов плеера`);
      const size = files.reduce((sum, f) => sum + Number(f.size || 0), 0);
      const mine = window.desktop && localStorage.account && owner() === String(localStorage.account).toLowerCase();
      const text = `На Диске ${owner()} найдено файлов плеера: ${files.length} (${mb(size)}). Отправить их в корзину Диска? Свои файлы и документы я не трогаю, корзину Диск хранит 30 дней.`
        + (mine ? ' Это тот же Диск, с которым синхронизируется этот плеер: музыка в плеере останется, но на Диске её не будет, пока не синхронизируешь заново.' : '');
      if (!await ask(text, '', false)) return;
      const r = await trashPlayerFiles(files, toast);
      toast(`В корзину отправлено: ${r.done}` + (r.failed ? `, не удалось: ${r.failed}` : ''));
    });
  };
  return el('section', {}, el('h3', { textContent: 'Диск Google' }),
    el('div', { className: 'sub', textContent: localStorage.driveUser ? `Синхронизация идёт на: ${localStorage.driveUser}` : 'Здесь можно убрать лишнее с Диска, на который вошёл плеер.' }),
    el('div', { className: 'bar' }, pill('Убрать старые версии файлов', revisions), pill('Очистить Диск от файлов плеера', wipe)));
}

// Скачивает всё недостающее из списка, по три файла одновременно.
async function downloadMissing(ids) {
  const missing = ids.filter((id) => !onDevice.has(id));
  if (!missing.length) return { total: 0, count: 0 };
  navigator.storage?.persist?.(); // просим не удалять скачанное при нехватке места
  const files = await drive.list();
  const queue = [...missing];
  let count = 0, finished = 0, failure = null;
  const worker = async () => {
    while (queue.length && !failure) {
      const id = queue.shift();
      try {
        if (await fetchAudio(id, drive, files)) count++;
        toast(`Скачано ${++finished} из ${missing.length}`);
      } catch (e) {
        failure = e; // нет сети или места: остальные не начинаем
      }
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  render();
  if (failure) throw failure;
  return { total: missing.length, count };
}

const syncNow = () => storageMode() === 'local'
  ? toast('Выбран режим «Только на этом устройстве»: на Диск ничего не отправляется. Сменить можно в настройках')
  : withDrive(async () => {
  await sync(drive, toast);
  await shareSync().catch((e) => console.warn(e));
  localStorage[`${deletedKey}:synced`] = Date.now();
  await load();
  await downloadShared();
  if (view.name === 'playlist' && !playlists.some((p) => p.id === view.id)) view = { name: 'home' };
  render();
  const { total, count } = autoDownload() ? await downloadMissing(wanted()) : { total: 0, count: 0 };
  toast('Синхронизировано' + (total ? `, скачано треков: ${count} из ${total}` : ''));
});

const downloadForOffline = (ids) => withDrive(async () => {
  const { total, count } = await downloadMissing(ids);
  toast(total ? `Скачано для офлайна: ${count} из ${total}` : 'Всё уже скачано');
});

// iPhone: вход живёт час. Когда он истёк, а музыка не играет, на секунду заходим к Google и сразу возвращаемся —
// без нажатий и пароля. Если Google попросит подтверждения, ничего не делаем: войдёшь кнопкой «Синхронизировать».
function renewLoginQuietly() {
  if (window.desktop || !localStorage.googleEmail || !navigator.onLine) return; // сайт (любой браузер): вход продлевается тихо, переходом на Google и обратно
  if (signedIn() && tokenUntil - Date.now() > 20 * 60000) return; // ещё больше 20 минут — рано
  if (storageMode() === 'local' || !autoSync() || !audio.paused || document.hidden) return;
  if (Date.now() - Number(localStorage.silentLoginAt || 0) < 10 * 60000) return; // не чаще раза в 10 минут
  localStorage.silentLoginAt = Date.now();
  redirectToGoogle(true);
}
// поставили музыку на паузу и не включают 20 секунд — удобный момент продлить вход заранее
let pausedTimer = 0;
addEventListener('DOMContentLoaded', () => { // плеер объявлен в app.js, он грузится позже
  audio.addEventListener('pause', () => { clearTimeout(pausedTimer); pausedTimer = setTimeout(renewLoginQuietly, 20000); });
  audio.addEventListener('play', () => clearTimeout(pausedTimer));
});
let hiddenAt = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) hiddenAt = Date.now();
  else if (Date.now() - hiddenAt > 5 * 60000) setTimeout(renewLoginQuietly, 1500); // вернулись в приложение после перерыва
});
