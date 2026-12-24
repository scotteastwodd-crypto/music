'use strict';
// Проверка треков: сверяем длину файла с оригиналом в каталоге Apple Music (по исполнителю и названию).
// Если такой трек есть, а длина не совпадает ни с одной его версией, в файле, скорее всего, чужая песня.
// Наружу уходят только исполнитель и название, сами файлы никуда не отправляются.

const VER = { running: false, stop: false, done: 0, total: 0, note: '' };
const VER_TOL = 8; // секунд разницы, допустимых между версиями одного трека
const verBad = () => tracks.filter((t) => t.chk?.v === 'bad');

async function verCatalog(artist, title) {
  const term = `${artist} ${title}`.replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();
  const lists = await Promise.allSettled(['RU', 'US'].map(async (c) =>
    (await (await fetch(`https://itunes.apple.com/search?entity=song&limit=25&country=${c}&term=${encodeURIComponent(term)}`)).json()).results || []));
  const seen = new Set(), out = [];
  for (const l of lists) for (const r of l.status === 'fulfilled' ? l.value : []) {
    if (!r.trackName || seen.has(r.trackId)) continue;
    seen.add(r.trackId);
    out.push({ id: String(r.trackId), title: r.trackName, artist: r.artistName, album: r.collectionName || '', year: (r.releaseDate || '').slice(0, 4),
      dur: r.trackTimeMillis || 0, explicit: r.trackExplicitness === 'explicit', cover: String(r.artworkUrl100 || '').replace('100x100bb', '1200x1200bb') });
  }
  return { term, out };
}

// 'ok' — длина совпала с какой-то версией; 'bad' — трек в каталоге есть, но длина не сходится; 'unk' — в каталоге не нашли
async function verCheck(t) {
  const artist = unknownArtist(t) ? '' : cleanName(t.artist);
  const title = cleanName(t.title);
  if (!title || !t.duration) return { v: 'unk' };
  const { term, out } = await verCatalog(artist, title);
  const matches = out.filter((r) => r.dur && dlScore(term, r) >= 0.85);
  if (!matches.length) return { v: 'unk' };
  if (matches.some((r) => Math.abs(r.dur / 1000 - t.duration) <= VER_TOL)) return { v: 'ok' };
  const best = matches.slice().sort((a, b) => Math.abs(a.dur / 1000 - t.duration) - Math.abs(b.dur / 1000 - t.duration))[0];
  return { v: 'bad', d: Math.round(best.dur / 1000), pick: best };
}

async function verifyAll(again = false) {
  if (VER.running) return;
  const list = tracks.filter((t) => onDevice.has(t.id) && t.duration && (again || !t.chk || t.chk.v === 'err'));
  if (!list.length) return toast('Все треки уже проверены');
  Object.assign(VER, { running: true, stop: false, done: 0, total: list.length, note: '' });
  verPaint();
  for (const t of list) {
    if (VER.stop) break;
    try {
      const keep = t.chk?.v === 'keep';
      const r = await verCheck(t);
      if (byId(t.id) !== t) continue; // пока шла проверка, трек удалили
      if (!keep) { t.chk = { ...r, at: Date.now() }; await done(store('tracks', 'readwrite').put(t)); } // без отметки «изменён»
    } catch (e) {
      console.warn(e);
      VER.note = 'нет связи с каталогом';
      await dlSleep(5000);
    }
    VER.done++;
    verPaint();
    await dlSleep(3200); // каталог Apple разрешает около 20 запросов в минуту
  }
  VER.running = false;
  verPaint();
  render();
  const n = verBad().length;
  toast(VER.stop ? `Проверка остановлена (${VER.done} из ${VER.total})` : n ? `Проверка закончена: подозрительных треков ${n}` : 'Проверка закончена: всё сходится');
}

function verPaint() {
  const box = document.getElementById('ver-status');
  if (!box) return;
  box.textContent = VER.running ? `Проверяю: ${VER.done} из ${VER.total}${VER.note ? ' · ' + VER.note : ''}` : '';
}

function verifySection(section) {
  const bad = verBad().length;
  const checked = tracks.filter((t) => t.chk).length;
  setTimeout(verPaint);
  return section('Проверка треков',
    el('div', { className: 'bar' },
      pill(VER.running ? 'Остановить' : 'Проверить все треки', () => { if (VER.running) VER.stop = true; else verifyAll(); }),
      bad > 0 && pill(`Показать подозрительные (${bad})`, () => go({ name: 'verify' }))),
    el('div', { id: 'ver-status', className: 'sub' }),
    el('div', { className: 'sub', textContent: `Сверяет длину каждого трека с оригиналом в каталоге: если название и исполнитель есть в каталоге, а длина не подходит ни к одной версии, трек считается подозрительным (в файле может быть чужая песня). Проверено: ${checked} из ${tracks.length}. Проверка идёт долго (примерно 3 секунды на трек), можно закрыть этот экран. Треков, которых нет в каталоге, она не оценивает.` }));
}

function verifyScreen() {
  const list = verBad();
  const row = (t) => el('div', { className: 'dl-hit ver-row' },
    coverEl(coverUrl(t), '♪', 'small'),
    el('span', { className: 'dl-hit-text' },
      el('b', { textContent: t.title }),
      el('span', { textContent: `${t.artist} · в файле ${fmt(t.duration)}, у оригинала ${fmt(t.chk.d)}` })),
    el('span', { className: 'ver-actions' },
      pill('Слушать', () => play(t.id, list.map((x) => x.id))),
      window.desktop?.dl || DLX ? pill('Заменить', () => verReplace(t)) : null,
      pill('Оставить', async () => { t.chk = { v: 'keep' }; await done(store('tracks', 'readwrite').put(t)); render(); }),
      pill('Удалить', () => deleteTrack(t.id))));
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'settings' })), el('h1', { textContent: 'Подозрительные треки' })),
    el('div', { className: 'hint', textContent: 'Длина этих файлов не подходит ни к одной версии трека из каталога. «Заменить» скачивает оригинал (длина проверяется), ставит его на место старого и удаляет старый. «Оставить» убирает трек из списка.' }),
    ...(list.length ? list.map(row) : [el('div', { className: 'sub', textContent: 'Подозрительных треков нет.' })]),
  ];
}

// Скачиваем верную версию, переносим в плейлисты и любимые вместо старой и удаляем старую
async function verReplace(old) {
  if (!DLX) return toast('Заменять можно на ПК или в APK');
  if (DL.running) return toast('Подожди: идёт другая загрузка');
  const pick = old.chk?.pick;
  if (!pick) return toast('Нет данных об оригинале: запусти проверку заново');
  if (!await ask(`Заменить «${old.title}» на оригинал (${fmt(pick.dur / 1000)})? Старый файл будет удалён.`, '', false)) return;
  DL.dest = 'none';
  const before = new Set(DL.added);
  await dlStart(dlPickUrl(pick));
  for (let i = 0; i < 600 && DL.running; i++) await dlSleep(1000);
  const fresh = DL.added.find((id) => !before.has(id) && byId(id));
  if (!fresh) return toast('Не получилось скачать верную версию: старая осталась');
  const next = byId(fresh);
  if (Math.abs(next.duration - pick.dur / 1000) > VER_TOL + 4) return toast('Скачалось тоже не то: старая осталась. Попробуй найти другой вариант через поиск');
  for (const p of playlists.filter((x) => x.tracks.includes(old.id))) {
    p.tracks = [...new Set(p.tracks.map((x) => (x === old.id ? fresh : x)))];
    await savePlaylist(p);
  }
  if (old.liked) { next.liked = old.liked; }
  next.plays = old.plays || 0;
  next.chk = { v: 'ok' };
  await saveTrack(next);
  await removeTrack(old.id);
  render();
  toast('Заменено на верную версию');
}
