'use strict';
// Дубликаты и резервная копия всей библиотеки.

// ---------- дубликаты ----------
const plainName = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');

function duplicateGroups() {
  const groups = new Map();
  for (const t of tracks) {
    const key = plainName(t.artist) + '|' + plainName(t.title);
    if (key === '|') continue;
    const list = groups.get(key) || [];
    list.push(t);
    groups.set(key, list);
  }
  const result = [];
  for (const list of groups.values()) {
    // разные версии (ремикс, длинная) отличаются длиной сильно — их не трогаем,
    // а мелкую разницу в пару секунд (разная перекачка одного трека) считаем тем же треком
    const sorted = [...list].sort((a, b) => (a.duration || 0) - (b.duration || 0));
    let group = [];
    for (const t of sorted) {
      if (group.length && (t.duration || 0) - (group[group.length - 1].duration || 0) > 8) {
        if (group.length > 1) result.push(group);
        group = [];
      }
      group.push(t);
    }
    if (group.length > 1) result.push(group);
  }
  return result;
}

// какой оставить: с обложкой, чаще слушали, раньше добавлен
const keeperOf = (group) => [...group].sort((a, b) => (!!b.cover - !!a.cover) || ((b.plays || 0) - (a.plays || 0)) || ((a.added || 0) - (b.added || 0)))[0];

async function findDuplicates() {
  const groups = duplicateGroups();
  if (!groups.length) return toast('Дубликатов нет — всё чисто');
  const extra = groups.reduce((s, g) => s + g.length - 1, 0);
  const dialog = el('dialog', { className: 'where' });
  const list = el('div', { className: 'dupes' }, ...groups.map((g) => {
    const keep = keeperOf(g);
    return el('div', { className: 'dupe' }, el('div', { className: 'title', textContent: `${keep.artist} — ${keep.title}` }),
      el('div', { className: 'sub', textContent: `${g.length} копии · оставлю одну${keep.cover ? ' (с обложкой)' : ''}` }));
  }));
  const go = el('button', { className: 'option primary', textContent: `Удалить лишние: ${extra}` });
  go.onclick = async () => {
    dialog.close();
    let removed = 0;
    for (const g of groups) {
      const keep = keeperOf(g);
      for (const t of g) {
        if (t === keep || !byId(t.id)) continue;
        // плейлисты, лайк и счётчик переходят к оставшемуся
        for (const p of playlists.filter((x) => x.tracks.includes(t.id))) {
          p.tracks = p.tracks.map((x) => (x === t.id ? keep.id : x)).filter((x, i, all) => all.indexOf(x) === i);
          await savePlaylist(p);
        }
        keep.liked = keep.liked || t.liked;
        keep.plays = (keep.plays || 0) + (t.plays || 0) || undefined;
        keep.lastPlayed = Math.max(keep.lastPlayed || 0, t.lastPlayed || 0) || undefined;
        if (!keep.cover && t.cover) keep.cover = t.cover;
        if (current === t.id) audio.pause();
        await removeTrack(t.id);
        removed++;
      }
      await saveTrack(keep);
    }
    render();
    toast(`Удалено дубликатов: ${removed}`);
  };
  dialog.append(el('p', { textContent: `Нашёл повторы: ${groups.length}` }), list,
    el('div', { className: 'sub', textContent: 'Плейлисты и лайки перейдут к оставшемуся треку. После синхронизации лишние удалятся и с Диска.' }),
    el('div', { className: 'options' }, go, el('button', { className: 'option', textContent: 'Отмена', onclick: () => dialog.close() })));
  dialog.onclose = () => setTimeout(() => dialog.remove(), 300);
  document.body.append(dialog);
  dialog.showModal();
}

// ---------- резервная копия ----------
// Вся музыка, плейлисты, лайки и счётчики — в файлах .zip до 1,9 ГБ (столько пропускает Telegram и любой диск).
const BACKUP_PART = 1.9 * 1024 ** 3;

async function saveBackup() {
  if (!tracks.length) return toast('Библиотека пустая');
  const missing = tracks.filter((t) => !onDevice.has(t.id)).length;
  if (missing && !await ask(`${missing} трек(ов) есть только на Диске — они скачаются. Продолжить?`, '', false)) return;
  const stamp = new Date().toISOString().slice(0, 10);
  const lists = playlists.map((p) => ({ id: p.id, name: p.name, tracks: p.tracks, created: p.created, pinned: p.pinned, image: p.image }));
  const parts = [];
  let entries = [], items = [], size = 0;
  const flush = () => { if (items.length) parts.push({ entries, items }); entries = []; items = []; size = 0; };
  for (const [i, t] of tracks.entries()) {
    toast(`Собираю копию: ${i + 1} из ${tracks.length}`);
    const file = await trackFile(t.id);
    if (!file) continue;
    if (size + file.size > BACKUP_PART) flush();
    const item = {
      id: t.id, title: t.title, artist: t.artist, duration: t.duration, fileName: t.fileName, size: t.size, compressed: t.compressed,
      level: t.level, video: t.video, liked: t.liked, plays: t.plays, lastPlayed: t.lastPlayed, added: t.added, type: file.type,
      file: `tracks/${i}.${extOf(file)}`,
    };
    entries.push({ name: item.file, blob: file });
    if (t.cover) { item.cover = `covers/${i}.jpg`; item.coverType = t.cover.type; entries.push({ name: item.cover, blob: t.cover }); }
    items.push(item);
    size += file.size;
  }
  flush();
  for (const [n, part] of parts.entries()) {
    const meta = { app: 'MyMusic', kind: 'backup', version: 1, part: n + 1, parts: parts.length, tracks: part.items, playlists: lists };
    const zip = await makeZip([{ name: 'playlist.json', blob: new Blob([JSON.stringify(meta)], { type: 'application/json' }) }, ...part.entries]);
    const name = `MyMusic копия ${stamp}` + (parts.length > 1 ? ` (часть ${n + 1} из ${parts.length})` : '') + '.zip';
    await deliverFile(zip, name, n === parts.length - 1);
  }
  toast(parts.length > 1 ? `Копия готова: ${parts.length} файла. Вернуть — «Добавить» и выбрать их` : 'Копия готова. Вернуть — «Добавить» и выбрать этот файл');
}

// Отдать готовый файл: телефон — окно «Поделиться», ПК — «Сохранить как».
async function deliverFile(blob, name, last = true) {
  if (isAndroidApp()) {
    const path = await nativeTemp(blob, name);
    await nativeTools('share', { path, mime: 'application/zip', title: name });
    return;
  }
  const file = new File([blob], name, { type: 'application/zip' });
  if (!window.desktop && navigator.canShare?.({ files: [file] })) {
    // окно «Поделиться» открывается только сразу после нажатия — показываем кнопку
    await new Promise((ok) => { shareDialog({ title: name }, file); const d = document.querySelector('dialog[open]:last-of-type'); d?.addEventListener('close', ok, { once: true }); if (!d) ok(); });
    return;
  }
  const url = URL.createObjectURL(blob);
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 300000);
}

// Возвращаем из копии: треки (без повторов), плейлисты, лайки и счётчики.
async function importBackup(zip, meta) {
  let added = 0, had = 0;
  for (const [i, item] of meta.tracks.entries()) {
    toast(`Возвращаю из копии: ${i + 1} из ${meta.tracks.length}`);
    const existing = byId(item.id);
    if (existing) {
      had++;
      if (item.liked && !existing.liked) { existing.liked = true; await saveTrack(existing); }
      continue;
    }
    const blob = zip.get(item.file);
    if (!blob) continue;
    const stored = new Blob([blob], { type: item.type || '' });
    const coverBlob = item.cover && zip.get(item.cover);
    const track = {
      id: item.id, title: item.title || 'Без названия', artist: item.artist || 'Неизвестный исполнитель',
      duration: item.duration || 0, fileName: item.fileName || item.file, size: item.size || stored.size,
      compressed: !!item.compressed, storedSize: stored.size, liked: !!item.liked, added: item.added || Date.now() + i,
      cover: coverBlob ? new Blob([coverBlob], { type: item.coverType || 'image/jpeg' }) : null,
      ...(item.level && { level: item.level }), ...(item.video && { video: true }),
      ...(item.plays && { plays: item.plays }), ...(item.lastPlayed && { lastPlayed: item.lastPlayed }),
    };
    await done(store('files', 'readwrite').put(stored, track.id));
    await saveTrack(track);
    tracks.push(track);
    onDevice.add(track.id);
    added++;
  }
  for (const saved of meta.playlists || []) {
    let p = playlists.find((x) => x.id === saved.id);
    if (p) {
      const fresh = saved.tracks.filter((id) => byId(id) && !p.tracks.includes(id));
      if (!fresh.length) continue;
      p.tracks.push(...fresh);
    } else {
      p = { id: saved.id, name: saved.name, tracks: saved.tracks.filter(byId), created: saved.created || Date.now(), ...(saved.pinned && { pinned: true }), ...(saved.image && { image: saved.image }) };
      // треки из других частей копии появятся, когда выберешь и их
      p.tracks = saved.tracks;
      playlists.push(p);
    }
    await savePlaylist(p);
  }
  navigator.storage?.persist?.();
  render();
  toast(`Из копии${meta.parts > 1 ? ` (часть ${meta.part} из ${meta.parts})` : ''}: новых треков ${added}` + (had ? `, уже были ${had}` : ''));
}
