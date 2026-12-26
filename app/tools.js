'use strict';
// Связь с телефоном и компьютером: отправить трек файлом, поставить на звонок, запрос в интернет мимо ограничений браузера.

const nativeTools = (method, data = {}) => window.Capacitor.nativePromise('Tools', method, data);

function blobToBase64(blob) {
  return new Promise((ok, fail) => {
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result).split(',')[1] || '');
    reader.onerror = () => fail(reader.error);
    reader.readAsDataURL(blob);
  });
}

// Файл трека: с устройства, а если его здесь нет — с Диска.
async function trackFile(id) {
  let file = await done(store('files').get(id));
  if (!file) await withDrive(async () => { toast('Скачиваю с Диска…'); file = await fetchAudio(id); });
  return file || null;
}

// «Исполнитель - Название.ogg»: расширение по тому, что лежит внутри
function fileNameFor(t, file) {
  const type = file.type || '';
  const original = (t.fileName || '').match(/\.(\w+)$/)?.[1]?.toLowerCase();
  const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : original && !['mp4', 'm4v', 'mov', 'webm'].includes(original) ? original : 'mp3';
  const base = `${t.artist} - ${t.title}`.replace(/[\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return `${base || 'Трек'}.${ext}`;
}

const mimeFor = (name, file) => file.type || (name.endsWith('.mp3') ? 'audio/mpeg' : name.endsWith('.ogg') ? 'audio/ogg' : 'audio/*');

// Кладём файл во временную папку приложения на телефоне — частями, чтобы большие файлы не застревали.
async function nativeTemp(file, name) {
  const { path } = await nativeTools('tempStart', { name });
  const step = 3 * 1024 * 1024;
  for (let at = 0; at < file.size; at += step) {
    await nativeTools('tempAppend', { path, data: await blobToBase64(file.slice(at, at + step)) });
  }
  return path;
}

async function shareTrack(id) {
  const t = byId(id);
  const file = t && await trackFile(id);
  if (!file) return toast('Файла трека нет ни здесь, ни на Диске');
  let name = fileNameFor(t, file);
  try {
    // Сжатые треки — .ogg (opus). Telegram и WhatsApp считают такой файл голосовым сообщением,
    // а на iPhone он может не открыться. Поэтому отправляем как обычную музыку m4a;
    // если телефон не умеет её делать — отправляем файлом, а не голосовым.
    let shared = new File([file], name, { type: mimeFor(name, file) });
    let mime = shared.type;
    if ((name.endsWith('.ogg') || (name.endsWith('.m4a') && isAndroidApp())) && !window.desktop) {
      const m4a = await toM4aForShare(shared, t);
      if (m4a) { shared = m4a; name = m4a.name; mime = m4a.type; } else mime = 'application/octet-stream';
    }
    if (isAndroidApp()) {
      toast('Готовлю файл…');
      const path = await nativeTemp(shared, name);
      await nativeTools('share', { path, mime, title: t.title });
      return;
    }
    // iPhone и Android в браузере: системное окно «Поделиться» (Telegram, AirDrop, «Сохранить в Файлы»…)
    if (mime !== shared.type) shared = new File([shared], name, { type: mime });
    if (!window.desktop && navigator.canShare?.({ files: [shared] })) return shareDialog(t, shared);
    // на компьютере — обычное окно «Сохранить как»
    const url = URL.createObjectURL(file);
    el('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) {
    console.error(e);
    toast(`Не получилось отправить файл: ${e.message || e}`);
  }
}

// ---------- звонок, будильник, уведомления (только Android) ----------
const SOUND_TYPES = [['ringtone', 'На звонок'], ['alarm', 'На будильник'], ['notification', 'На уведомления']];

function ringtoneMenu(id, anchor) {
  openMenu(SOUND_TYPES.map(([type, text]) => [text, () => setAsSound(id, type)]), anchor);
}

async function setAsSound(id, type) {
  const t = byId(id);
  const file = t && await trackFile(id);
  if (!file) return toast('Файла трека нет ни здесь, ни на Диске');
  const name = fileNameFor(t, file);
  try {
    toast('Сохраняю звук…');
    const path = await nativeTemp(file, name);
    const result = await nativeTools('setSound', { path, mime: mimeFor(name, file), type, title: `${t.artist} — ${t.title}` });
    const what = { ringtone: 'звонок', alarm: 'будильник', notification: 'уведомления' }[type];
    if (result.set) {
      toast(`«${t.title}» стоит на ${what}` + (type === 'alarm' ? '. Если у будильника выбран свой звук, выбери этот трек в приложении «Часы».' : ''));
    } else {
      toast(`Трек сохранён в звуки телефона. Разреши приложению «Изменение системных настроек» и выбери «на ${what}» ещё раз — или выбери его сам в настройках звука.`);
    }
  } catch (e) {
    console.error(e);
    toast(`Не получилось: ${e.message || e}`);
  }
}

// ---------- запрос в интернет (для обложек) ----------
// Обычный запрос из страницы сайт с обложками не пропускает, поэтому идём через программу или телефон.
async function webGet(url, binary = false) {
  if (window.desktop?.web) {
    const data = await window.desktop.web(url, binary);
    return binary ? new Blob([data], { type: 'image/jpeg' }) : JSON.parse(data);
  }
  if (isAndroidApp()) {
    const result = await nativeTools('get', { url, binary });
    if (!binary) return JSON.parse(result.text);
    const bytes = Uint8Array.from(atob(result.data), (c) => c.charCodeAt(0));
    return new Blob([bytes], { type: 'image/jpeg' });
  }
  if (!binary && url.startsWith('https://api.deezer.com/')) return jsonp(url); // сайт в браузере, в том числе на iPhone
  const res = await fetch(url);
  if (!res.ok) throw new Error(`код ${res.status}`);
  return binary ? res.blob() : res.json();
}

// Окно «Поделиться» браузер открывает только сразу после нажатия, а файл готовится дольше.
// Поэтому сначала готовим файл, а потом показываем кнопку, которая открывает окно мгновенно.
function shareDialog(t, file) {
  const dialog = el('dialog', { className: 'where' });
  const go = el('button', { className: 'option primary', textContent: 'Отправить' });
  go.onclick = () => {
    dialog.close();
    navigator.share({ files: [file], title: t.title }).catch((e) => { if (e.name !== 'AbortError') toast('Не получилось отправить файл'); });
  };
  dialog.append(el('p', { textContent: `«${t.title}» готов к отправке` }),
    el('div', { className: 'sub', textContent: `${file.name} · ${mb(file.size)}` }),
    el('div', { className: 'options' }, go, el('button', { className: 'option', textContent: 'Отмена', onclick: () => dialog.close() })));
  dialog.onclose = () => setTimeout(() => dialog.remove(), 300);
  document.body.append(dialog);
  dialog.showModal();
}
const canShareFiles = () => !window.desktop && !!navigator.canShare?.({ files: [new File(['x'], 'x.ogg', { type: 'audio/ogg' })] });

async function toM4aForShare(file, track) {
  try {
    toast('Готовлю файл…');
    const pcm = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await (await playableFile(file)).arrayBuffer());
    const cover = track?.cover instanceof Blob ? new Uint8Array(await track.cover.arrayBuffer()) : null;
    const tags = track && { title: track.title, artist: unknownArtist(track) ? '' : track.artist, album: track.album, cover, coverPng: track?.cover?.type === 'image/png' };
    // на Android Telegram считает m4a/ogg голосовым сообщением, поэтому там сразу mp3
    const mp3first = isAndroidApp() ? await toMp3(pcm, tags).catch(() => null) : null;
    if (mp3first) return new File([mp3first], file.name.replace(/\.(ogg|m4a)$/, '.mp3'), { type: 'audio/mpeg' });
    const m4a = await toAac(pcm, 160, null, tags).catch(() => null);
    if (m4a) return new File([m4a], file.name.replace(/\.(ogg|m4a)$/, '.m4a'), { type: 'audio/mp4' });
    // телефон не умеет делать m4a (так бывает на Android) — делаем mp3, он получается везде
    const mp3 = await toMp3(pcm, tags);
    return mp3 && new File([mp3], file.name.replace(/.ogg$/, '.mp3'), { type: 'audio/mpeg' });
  } catch (e) {
    console.warn('Не перегнали в m4a, отправляю как есть', e);
    return null;
  }
}

// ---------- рингтон на iPhone ----------
// Сайтам и обычным приложениям iPhone ставить звонок не даёт. Работает только путь через GarageBand от Apple:
// готовим кусок 30 секунд (больше iPhone не принимает) и показываем, что нажимать.
async function iosRingtone(id) {
  const t = byId(id);
  const file = t && await trackFile(id);
  if (!file) return toast('Файла трека нет ни здесь, ни на Диске');
  const from = current === id && audio.currentTime > 1 ? Math.floor(audio.currentTime) : 0;
  const dialog = el('dialog', { className: 'where' });
  const pick = (start) => async () => {
    try {
      ready.replaceChildren(el('div', { className: 'sub', textContent: 'Готовлю кусок 30 секунд…' })); // подсказки внизу экрана под окном не видно
      const pcm = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await (await playableFile(file)).arrayBuffer());
      const begin = Math.min(start * 48000, Math.max(0, pcm.length - 30 * 48000));
      const length = Math.min(30 * 48000, pcm.length - begin);
      // плавно заглушаем последние полсекунды, чтобы звонок не обрывался щелчком
      const piece = new AudioBuffer({ numberOfChannels: pcm.numberOfChannels, length, sampleRate: 48000 });
      for (let c = 0; c < pcm.numberOfChannels; c++) {
        const data = pcm.getChannelData(c).slice(begin, begin + length);
        for (let i = 0; i < 24000 && i < length; i++) data[length - 1 - i] *= i / 24000;
        piece.copyToChannel(data, c);
      }
      const name = fileNameFor(t, { type: 'audio/wav' }).replace(/\.\w+$/, ' (рингтон).wav');
      ready.replaceChildren(el('button', { className: 'option primary', textContent: 'Сохранить кусок', onclick: () => {
        navigator.share({ files: [new File([toWav(piece)], name, { type: 'audio/wav' })] }).catch(() => {});
      } }));
    } catch (e) {
      console.error(e);
      ready.replaceChildren(el('div', { className: 'sub', textContent: 'Не получилось подготовить кусок. Попробуй ещё раз.' }));
    }
  };
  const ready = el('div', { className: 'options' },
    el('button', { className: 'option', textContent: 'С начала трека', onclick: pick(0) }),
    from > 0 && el('button', { className: 'option', textContent: `С текущего места (${fmt(from)})`, onclick: pick(from) }));
  const step = (bold, rest) => el('li', {}, el('b', { textContent: bold }), rest);
  dialog.append(
    el('p', { textContent: `Рингтон из «${t.title}»` }),
    el('div', { className: 'sub', textContent: 'iPhone разрешает ставить звонок только через бесплатное приложение GarageBand от Apple. Это один раз и минуты две:' }),
    el('ol', { className: 'ringtone-steps' },
      step('Выбери, откуда начать', ', затем нажми «Сохранить кусок» → «Сохранить в Файлы».'),
      step('Открой GarageBand', ' (бесплатно в App Store) → «+» → «Аудиорекордер» → «Голос».'),
      step('Нажми значок дорожек', ' (третий слева вверху), потом значок петли справа вверху → «Файлы» → найди сохранённый кусок и перетащи его на дорожку.'),
      step('Нажми ▼ слева вверху', ' → «Мои песни».'),
      step('Зажми проект пальцем', ' → «Поделиться» → «Рингтон» → «Экспортировать» → «Использовать звук как» → «Стандартный рингтон».')),
    ready,
    el('div', { className: 'options' }, el('button', { className: 'option', textContent: 'Закрыть', onclick: () => dialog.close() })));
  dialog.onclose = () => setTimeout(() => dialog.remove(), 300);
  document.body.append(dialog);
  dialog.showModal();
}

// ---------- поделиться плейлистом ----------
// Весь плейлист — один файл .zip: треки (уже сжатые), обложки, фото и порядок. Получатель выбирает его в «Добавить».
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();
function crc32(bytes, crc = 0) {
  crc = ~crc >>> 0;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
}

// Простой zip без сжатия (музыка и так сжата): открывается и в приложении, и обычным архиватором.
async function makeZip(entries) {
  const parts = [], central = [];
  let offset = 0;
  const utf8 = new TextEncoder();
  for (const { name, blob } of entries) {
    const nameBytes = utf8.encode(name);
    let crc = 0;
    for (let at = 0; at < blob.size; at += 8 << 20) crc = crc32(new Uint8Array(await blob.slice(at, at + (8 << 20)).arrayBuffer()), crc);
    const head = new DataView(new ArrayBuffer(30));
    head.setUint32(0, 0x04034b50, true); head.setUint16(4, 20, true); head.setUint16(6, 0x0800, true);
    head.setUint32(14, crc, true); head.setUint32(18, blob.size, true); head.setUint32(22, blob.size, true);
    head.setUint16(26, nameBytes.length, true);
    parts.push(head.buffer, nameBytes, blob);
    const dir = new DataView(new ArrayBuffer(46));
    dir.setUint32(0, 0x02014b50, true); dir.setUint16(4, 20, true); dir.setUint16(6, 20, true); dir.setUint16(8, 0x0800, true);
    dir.setUint32(16, crc, true); dir.setUint32(20, blob.size, true); dir.setUint32(24, blob.size, true);
    dir.setUint16(28, nameBytes.length, true); dir.setUint32(42, offset, true);
    central.push(dir.buffer, nameBytes);
    offset += 30 + nameBytes.length + blob.size;
  }
  const dirSize = central.reduce((s, p) => s + p.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, dirSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}

// Содержимое zip: имя → кусок файла (без копирования в память).
async function readZip(file) {
  const tail = new DataView(await file.slice(Math.max(0, file.size - 65558)).arrayBuffer());
  let end = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('это не архив');
  const count = tail.getUint16(end + 10, true), dirSize = tail.getUint32(end + 12, true), dirAt = tail.getUint32(end + 16, true);
  const dir = new DataView(await file.slice(dirAt, dirAt + dirSize).arrayBuffer());
  const utf8 = new TextDecoder();
  const out = new Map();
  for (let i = 0, at = 0; i < count; i++) {
    const method = dir.getUint16(at + 10, true), size = dir.getUint32(at + 20, true);
    const nameLength = dir.getUint16(at + 28, true), extra = dir.getUint16(at + 30, true), comment = dir.getUint16(at + 32, true);
    const local = dir.getUint32(at + 42, true);
    const name = utf8.decode(new Uint8Array(dir.buffer, at + 46, nameLength));
    if (method === 0) out.set(name, { local, size });
    at += 46 + nameLength + extra + comment;
  }
  for (const [name, entry] of out) {
    const head = new DataView(await file.slice(entry.local, entry.local + 30).arrayBuffer());
    const start = entry.local + 30 + head.getUint16(26, true) + head.getUint16(28, true);
    out.set(name, file.slice(start, start + entry.size));
  }
  return out;
}

const extOf = (blob) => (blob.type.includes('ogg') ? 'ogg' : blob.type.includes('mp4') ? 'm4a' : blob.type.includes('png') ? 'png' : 'bin');

async function sharePlaylist(p, ids) {
  ids = ids.filter(byId);
  if (!ids.length) return toast('В плейлисте нет треков');
  const name = p ? p.name : 'Любимые';
  try {
    const entries = [], list = [];
    for (const [i, id] of ids.entries()) {
      toast(`Собираю плейлист: ${i + 1} из ${ids.length}`);
      const t = byId(id);
      const file = await trackFile(id);
      if (!file) continue;
      const item = {
        id: t.id, title: t.title, artist: t.artist, duration: t.duration, fileName: t.fileName, size: t.size,
        compressed: t.compressed, level: t.level, video: t.video, type: file.type, file: `tracks/${i}.${extOf(file)}`,
      };
      entries.push({ name: item.file, blob: file });
      if (t.cover) { item.cover = `covers/${i}.jpg`; item.coverType = t.cover.type; entries.push({ name: item.cover, blob: t.cover }); }
      list.push(item);
    }
    if (!list.length) return toast('Файлов треков нет ни здесь, ни на Диске');
    const meta = { app: 'MyMusic', kind: 'playlist', version: 1, id: p?.id || 'liked-' + crypto.randomUUID(), name, tracks: list };
    if (typeof p?.image === 'string') meta.imageData = p.image; // своё фото плейлиста (картинка внутри ссылки)
    entries.unshift({ name: 'playlist.json', blob: new Blob([JSON.stringify(meta)], { type: 'application/json' }) });
    const zip = await makeZip(entries);
    if (zip.size > 1.9 * 1024 ** 3) return toast('Плейлист больше 2 ГБ — столько не пропустит Telegram. Раздели его на два.');
    const fileName = `${name.replace(/[\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 80) || 'Плейлист'} (плейлист MyMusic).zip`;
    if (isAndroidApp()) {
      toast('Готовлю файл…');
      const path = await nativeTemp(zip, fileName);
      await nativeTools('share', { path, mime: 'application/zip', title: name });
      return;
    }
    const shared = new File([zip], fileName, { type: 'application/zip' });
    if (!window.desktop && navigator.canShare?.({ files: [shared] })) return shareDialog({ title: `Плейлист «${name}»` }, shared);
    const url = URL.createObjectURL(zip);
    el('a', { href: url, download: fileName }).click();
    setTimeout(() => URL.revokeObjectURL(url), 120000);
    toast(`Сохрани файл и отправь его. Получатель выбирает его в «Добавить»`);
  } catch (e) {
    console.error(e);
    toast(`Не получилось собрать плейлист: ${e.message || e}`);
  }
}

const isPlaylistFile = (f) => /\.zip$/i.test(f.name) || f.type === 'application/zip' || f.type === 'application/x-zip-compressed';

// Открываем присланный плейлист: треки, которые уже есть, второй раз не добавляем.
async function importPlaylist(file) {
  let zip, meta;
  try {
    zip = await readZip(file);
    meta = JSON.parse(await zip.get('playlist.json')?.text());
  } catch {
    return toast(`«${file.name}» — не плейлист из MyMusic`);
  }
  if (meta?.app !== 'MyMusic' || !Array.isArray(meta.tracks)) return toast(`«${file.name}» — не плейлист из MyMusic`);
  if (meta.kind === 'backup') return importBackup(zip, meta);
  const same = (a, b) => a.title?.toLowerCase() === b.title?.toLowerCase() && a.artist?.toLowerCase() === b.artist?.toLowerCase() && Math.abs((a.duration || 0) - (b.duration || 0)) < 2;
  const ids = [];
  let added = 0, had = 0;
  for (const [i, item] of meta.tracks.entries()) {
    toast(`Добавляю «${meta.name}»: ${i + 1} из ${meta.tracks.length}`);
    const existing = byId(item.id) || tracks.find((t) => same(t, item));
    if (existing) { ids.push(existing.id); had++; continue; }
    const blob = zip.get(item.file);
    if (!blob) continue;
    const stored = new Blob([blob], { type: item.type || '' });
    const coverBlob = item.cover && zip.get(item.cover);
    const track = {
      id: item.id || crypto.randomUUID(), title: item.title || 'Без названия', artist: item.artist || 'Неизвестный исполнитель',
      duration: item.duration || 0, fileName: item.fileName || item.file, size: item.size || stored.size,
      compressed: !!item.compressed, storedSize: stored.size, liked: false, added: Date.now() + i,
      cover: coverBlob ? new Blob([coverBlob], { type: item.coverType || 'image/jpeg' }) : null,
      ...(item.level && { level: item.level }), ...(item.video && { video: true }),
    };
    await done(store('files', 'readwrite').put(stored, track.id));
    await saveTrack(track);
    tracks.push(track);
    onDevice.add(track.id);
    ids.push(track.id);
    added++;
  }
  let p = playlists.find((x) => x.id === meta.id);
  if (p) {
    p.tracks.push(...ids.filter((id) => !p.tracks.includes(id)));
  } else {
    p = { id: meta.id || crypto.randomUUID(), name: meta.name || 'Плейлист', tracks: [...new Set(ids)], created: Date.now() };
    if (typeof meta.imageData === 'string' && meta.imageData.startsWith('data:image/')) p.image = meta.imageData;
    playlists.push(p);
  }
  await savePlaylist(p);
  navigator.storage?.persist?.();
  go({ name: 'playlist', id: p.id });
  toast(`Плейлист «${p.name}»: новых треков ${added}` + (had ? `, уже были ${had}` : ''));
}

// ---------- присланное из Telegram и других приложений (Android: «Поделиться» → «Моя музыка») ----------
let takingShared = false;
window.takeSharedFiles = async () => {
  if (!isAndroidApp() || takingShared) return;
  takingShared = true;
  try {
    const { files = [] } = await nativeTools('takeShared');
    if (!files.length) return;
    toast(files.length > 1 ? `Получено файлов: ${files.length}, добавляю…` : `Добавляю «${files[0].title || files[0].name}»…`);
    const list = [];
    for (const f of files) {
      const blob = await fetch(window.Capacitor.convertFileSrc(f.path)).then((r) => r.blob());
      const file = new File([blob], f.name, { type: f.mime || blob.type || '' });
      file.meta = { title: f.title?.trim(), artist: f.artist?.trim() };
      list.push(file);
    }
    await addFiles(list);
  } catch (e) {
    console.error(e);
    toast('Не получилось добавить присланный файл');
  } finally {
    takingShared = false;
  }
};

// ---------- mp3 для отправки (кодировщик lamejs подгружается только когда нужен) ----------
async function toMp3(pcm, tags) {
  if (!window.lamejs) await loadScript('lame.min.js');
  const channels = Math.min(2, pcm.numberOfChannels);
  const encoder = new lamejs.Mp3Encoder(channels, pcm.sampleRate, 192);
  const left = pcm.getChannelData(0);
  const right = channels > 1 ? pcm.getChannelData(1) : left;
  const toInt = (src, from, n) => {
    const out = new Int16Array(n);
    for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, src[from + i])); out[i] = v < 0 ? v * 0x8000 : v * 0x7fff; }
    return out;
  };
  const parts = [id3(tags)];
  const step = 1152;
  for (let i = 0, k = 0; i < left.length; i += step, k++) {
    const n = Math.min(step, left.length - i);
    const chunk = channels > 1 ? encoder.encodeBuffer(toInt(left, i, n), toInt(right, i, n)) : encoder.encodeBuffer(toInt(left, i, n));
    if (chunk.length) parts.push(new Uint8Array(chunk));
    if (k % 400 === 399) await new Promise((ok) => setTimeout(ok)); // не замораживаем экран
  }
  const end = encoder.flush();
  if (end.length) parts.push(new Uint8Array(end));
  return new Blob(parts, { type: 'audio/mpeg' });
}

// тег ID3v2.3: название, исполнитель, альбом и обложка — их показывают Telegram и плееры
function id3(tags) {
  if (!tags) return new Uint8Array(0);
  const frames = [];
  const u32 = (n) => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255];
  const frame = (id, body) => frames.push(new Uint8Array([...new TextEncoder().encode(id), ...u32(body.length), 0, 0]), body);
  const text = (id, value) => {
    if (!value) return;
    // UTF-16 с меткой порядка байт: кириллица читается везде
    const str = String(value);
    const body = new Uint8Array(3 + str.length * 2);
    body[0] = 1; body[1] = 0xff; body[2] = 0xfe;
    for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); body[3 + i * 2] = c & 255; body[4 + i * 2] = c >> 8; }
    frame(id, body);
  };
  text('TIT2', tags.title);
  text('TPE1', tags.artist);
  text('TALB', tags.album);
  if (tags.cover?.length) {
    const mime = new TextEncoder().encode(tags.coverPng ? 'image/png' : 'image/jpeg');
    frame('APIC', new Uint8Array([0, ...mime, 0, 3, 0, ...tags.cover]));
  }
  const size = frames.reduce((s, f) => s + f.length, 0);
  const syncsafe = [size >> 21 & 127, size >> 14 & 127, size >> 7 & 127, size & 127];
  return new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, ...syncsafe, ...frames.flatMap((f) => [...f])]);
}
