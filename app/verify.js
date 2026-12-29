'use strict';
// Проверка треков: сверяем длину файла с оригиналом в каталоге Apple Music (по исполнителю и названию).
// Если такой трек есть, а длина не совпадает ни с одной его версией, в файле, скорее всего, чужая песня.
// Наружу уходят только исполнитель и название, сами файлы никуда не отправляются.

const VER = { running: false, stop: false, done: 0, total: 0, note: '' };
const VER_TOL = 8; // секунд разницы, допустимых между версиями одного трека
const VER_REV = 2; // версия проверки: после обновления старые результаты перепроверяются (теперь ищем ещё и цензурные версии)
const VER_TIGHT = 2.5; // секунд: так близко длина совпадает только у той же версии трека (чистая и explicit отличаются)
const verBad = () => tracks.filter((t) => t.chk?.v === 'bad' || t.chk?.v === 'cens');
const CENSOR_MARK = /\b(clean|censored|radio\s*edit|radio\s*version|tv\s*edit|edited)\b|цензур/i;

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
  const diff = (r) => Math.abs(r.dur / 1000 - t.duration);
  const closest = matches.slice().sort((a, b) => diff(a) - diff(b))[0];
  const explicit = matches.filter((r) => r.explicit).sort((a, b) => diff(a) - diff(b));
  // есть версия без цензуры (explicit)
  if (explicit.length) {
    const marked = CENSOR_MARK.test(`${t.title} ${t.fileName || ''}`);
    const same = explicit.some((r) => diff(r) <= VER_TIGHT);
    const cleanOnly = matches.some((r) => !r.explicit && diff(r) <= VER_TIGHT);
    // в названии пометка «clean/radio edit», либо длина совпала только с чистой версией, а не с explicit
    if ((marked && !same) || (cleanOnly && !same)) {
      const pick = explicit[0];
      return { v: 'cens', d: Math.round(pick.dur / 1000), pick, ver: VER_REV };
    }
    if (same) return { v: 'ok', ex: 1, ver: VER_REV, pick: closest };
  }
  if (matches.some((r) => diff(r) <= VER_TOL)) return { v: 'ok', ver: VER_REV, pick: closest };
  // подходящая версия не нашлась: предлагаем ближайшую, предпочитая explicit
  const pool = explicit.length ? explicit : matches.slice().sort((a, b) => diff(a) - diff(b));
  const best = pool[0];
  return { v: 'bad', d: Math.round(best.dur / 1000), pick: best, ver: VER_REV };
}

async function verifyAll(again = false) {
  if (VER.running) return;
  const list = tracks.filter((t) => onDevice.has(t.id) && t.duration && (again || !t.chk || t.chk.v === 'err' || (t.chk.v !== 'keep' && (t.chk.ver || 1) < VER_REV)));
  if (!list.length) return toast('Все треки уже проверены. Кнопка «Перепроверить заново» проверит их ещё раз');
  Object.assign(VER, { running: true, stop: false, done: 0, total: list.length, note: '' });
  let fixed = 0;
  verPaint();
  for (const t of list) {
    if (VER.stop) break;
    try {
      const keep = t.chk?.v === 'keep';
      const r = await verCheck(t);
      if (byId(t.id) !== t) continue; // пока шла проверка, трек удалили
      if (!keep) {
        t.chk = { ...r, at: Date.now() };
        // заодно чиним: пустой или явно не тот исполнитель — берём из каталога; название чистим от приписок сайтов
        if (r.pick && (unknownArtist(t) || wordLike(sound(t.artist), sound(r.pick.artist)) < 0.5)) { t.artist = cleanName(r.pick.artist); fixed++; }
        const next = cleanedTrack(t);
        if (next) Object.assign(t, next);
        await done(store('tracks', 'readwrite').put(t)); // без отметки «изменён»
      }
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
  toast(VER.stop ? `Проверка остановлена (${VER.done} из ${VER.total})` : (n || fixed) ? `Проверка закончена: подозрительных ${n}${fixed ? `, поправлен исполнитель/название у ${fixed}` : ''}` : 'Проверка закончена: всё сходится');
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
      !VER.running && checked > 0 && pill('Перепроверить заново', () => verifyAll(true)),
      bad > 0 && pill(`Показать подозрительные (${bad})`, () => go({ name: 'verify' }))),
    el('div', { id: 'ver-status', className: 'sub' }),
    el('div', { className: 'sub', textContent: `Сверяет каждый трек с оригиналом в каталоге. Подозрительным считается трек, у которого длина не подходит ни к одной версии (может быть чужая песня), а также трек с цензурой: в каталоге есть версия без цензуры (explicit), а у вашего файла длина как у чистой или в названии «clean / radio edit». «Заменить» скачивает оригинал без цензуры. Если у версий одинаковая длина, на слух отличить файл по длине нельзя, такие треки не помечаются. Проверено: ${checked} из ${tracks.length}. Проверка идёт долго (примерно 3 секунды на трек), можно закрыть этот экран. Треков, которых нет в каталоге, она не оценивает.` }));
}

function verifyScreen() {
  const list = verBad();
  const row = (t) => el('div', { className: 'dl-hit ver-row' },
    coverEl(coverUrl(t), '♪', 'small'),
    el('span', { className: 'dl-hit-text' },
      el('b', { textContent: t.title }),
      el('span', { textContent: t.chk.v === 'cens'
        ? `${t.artist} · похоже на версию с цензурой (${fmt(t.duration)}), есть оригинал без цензуры (${fmt(t.chk.d)})`
        : `${t.artist} · в файле ${fmt(t.duration)}, у оригинала ${fmt(t.chk.d)}` })),
    el('span', { className: 'ver-actions' },
      pill('Слушать', () => play(t.id, list.map((x) => x.id))),
      window.desktop?.dl || DLX ? pill('Заменить', () => verReplace(t)) : null,
      pill('Оставить', async () => { t.chk = { v: 'keep' }; await done(store('tracks', 'readwrite').put(t)); render(); }),
      pill('Удалить', () => deleteTrack(t.id))));
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'settings' })), el('h1', { textContent: 'Подозрительные треки' })),
    el('div', { className: 'hint', textContent: 'Здесь треки, у которых длина не подходит ни к одной версии из каталога, и треки, похожие на версию с цензурой. «Заменить» скачивает оригинал (для цензуры ищется версия без цензуры, длина проверяется), ставит его на место старого и удаляет старый. «Оставить» убирает трек из списка.' }),
    ...(list.length ? list.map(row) : [el('div', { className: 'sub', textContent: 'Подозрительных треков нет.' })]),
  ];
}

// Скачиваем верную версию, переносим в плейлисты и любимые вместо старой и удаляем старую
async function verReplace(old) {
  if (!DLX) return toast('Заменять можно на ПК или в APK');
  if (DL.running) return toast('Подожди: идёт другая загрузка');
  const pick = old.chk?.pick;
  if (!pick) return toast('Нет данных об оригинале: запусти проверку заново');
  if (!await ask(`Заменить «${old.title}» на оригинал${pick.explicit ? ' без цензуры' : ''} (${fmt(pick.dur / 1000)})? Старый файл будет удалён.`, '', false)) return;
  DL.dest = 'none';
  DL.unc = true; // оригинал без цензуры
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
  next.chk = { v: 'ok', ver: VER_REV };
  await saveTrack(next);
  await removeTrack(old.id);
  render();
  toast('Заменено на верную версию');
}

// ---------- клипы и вырезки из фильмов ----------
// Не трек, а звук из ролика: в названии «из фильма», «нарезка», «трейлер», очень длинный или очень короткий файл, или звук достали из видеофайла.
const CLIP_WORDS = /\b(movie|film|scenes?|cutscene|clip|trailer|teaser|amv|fan\s*edit|gameplay|footage|episode|full\s*(?:movie|film|episode)|reaction|compilation|vine|tiktok|shorts?)\b|фильм|кино(?:\b|шн)|из\s+(?:сериала|мультфильма)|сериал|серия\b|эпизод|нарезк|вырезк|клип|трейлер|тизер|отрывок|фрагмент|реакци|приколы|мемы/i;
function clipReason(t) {
  if (!t || t.clipOk) return '';
  if (t.video) return 'звук достали из видеофайла';
  const text = `${t.title} ${t.artist} ${t.fileName || ''}`;
  if (CLIP_WORDS.test(text)) return 'в названии: клип, фильм или нарезка';
  if (t.duration > 600) return `слишком длинный (${fmt(t.duration)}), похоже на ролик`;
  if (t.duration > 0 && t.duration < 45) return `слишком короткий (${fmt(t.duration)}), похоже на вырезку`;
  return '';
}
const clipSuspects = () => tracks.filter((t) => clipReason(t));

function clipsScreen() {
  const list = clipSuspects();
  const keep = async (t) => { t.clipOk = true; await done(store('tracks', 'readwrite').put(t)); render(); };
  const row = (t) => el('div', { className: 'dl-hit ver-row' },
    coverEl(coverUrl(t), '♪', 'small'),
    el('span', { className: 'dl-hit-text' }, el('b', { textContent: t.title }), el('span', { textContent: `${t.artist} · ${clipReason(t)}` })),
    el('span', { className: 'ver-actions' },
      pill('Слушать', () => play(t.id, list.map((x) => x.id))),
      pill('Оставить', () => keep(t)),
      pill('Удалить', () => deleteTrack(t.id))));
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'settings' })), el('h1', { textContent: 'Клипы и вырезки' })),
    el('div', { className: 'hint', textContent: 'Здесь треки, которые похожи не на песню, а на звук из клипа или фильма. Послушай и реши: «Оставить» (больше не покажу) или «Удалить».' }),
    list.length > 1 && el('div', { className: 'bar' },
      pill(`Удалить все (${list.length})`, async () => { if (await ask(`Удалить все ${list.length} треков из списка? Это нельзя отменить.`, '', false)) removeWithUndo(list.map((t) => t.id)); }, null, 'danger'),
      pill('Оставить все', async () => { for (const t of list) { t.clipOk = true; await done(store('tracks', 'readwrite').put(t)); } render(); })),
    ...(list.length ? list.map(row) : [el('div', { className: 'sub', textContent: 'Клипов и вырезок не найдено.' })]),
  ].filter(Boolean);
}

// Один раз сообщаем о новых подозрительных треках (после добавления, загрузки или синхронизации)
function clipNotice() {
  if (typeof db === 'undefined' || !db || !tracks.length) return;
  let seen;
  try { seen = new Set(JSON.parse(localStorage.clipSeen || '[]')); } catch { seen = new Set(); }
  const fresh = clipSuspects().filter((t) => !seen.has(t.id));
  if (!fresh.length) return;
  for (const t of fresh) seen.add(t.id);
  try { localStorage.clipSeen = JSON.stringify([...seen]); } catch { /* не влезло */ }
  toastAction(`Похоже на клипы или вырезки из фильмов: ${fresh.length}`, 'Проверить', () => go({ name: 'clips' }), 12000);
}
setTimeout(clipNotice, 12000);
setInterval(() => { if (!document.hidden) clipNotice(); }, 60000);

// Одно место для всех проверок медиатеки
function libraryCheckSection(section) {
  const bad = verBad().length, checked = tracks.filter((t) => t.chk).length;
  const missing = tracks.filter((t) => !t.cover).length;
  const clips = clipSuspects().length;
  setTimeout(verPaint);
  const label = (text) => el('div', { className: 'sub', textContent: text, style: 'font-weight:600;margin-top:10px' });
  return section('Проверка медиатеки',
    label('Треки'),
    el('div', { className: 'bar' },
      pill(VER.running ? 'Остановить' : 'Проверить все треки', () => { if (VER.running) VER.stop = true; else verifyAll(); }),
      !VER.running && checked > 0 && pill('Перепроверить заново', () => verifyAll(true)),
      bad > 0 && pill(`Подозрительные (${bad})`, () => go({ name: 'verify' })),
      pill(clips ? `Клипы и вырезки (${clips})` : 'Клипы и вырезки', () => go({ name: 'clips' }))),
    el('div', { id: 'ver-status', className: 'sub' }),
    el('div', { className: 'sub', textContent: `Сверка с оригиналом: длина файла против каталога, чужая песня или версия с цензурой. Проверено ${checked} из ${tracks.length}, примерно 3 секунды на трек. «Клипы и вырезки» — звук из роликов и фильмов.` }),
    label('Обложки'),
    el('div', { className: 'bar' },
      missing > 0 && pill(`Найти недостающие (${missing})`, fillMissingCovers, 'search'),
      pill(coverHunt ? 'Остановить проверку' : 'Сверить все обложки', recheckCovers, 'search')),
    el('div', { className: 'sub', textContent: missing ? `Без обложки: ${missing} из ${tracks.length}. Сверка ставит оригинал, если нашлась та же песня; выбранные вручную не трогает. Неподходящую можно сменить в меню трека.` : 'У всех треков есть обложки. Сверка ставит оригинал, если нашлась та же песня; выбранные вручную не трогает.' }),
    label('Порядок'),
    el('div', { className: 'bar' }, pill('Найти дубликаты', findDuplicates), pill('Почистить названия', cleanAllNames)),
    el('div', { className: 'sub', textContent: 'Дубликаты — один трек, добавленный дважды. Чистка убирает из названий сайты, «official video» и подчёркивания.' }));
}
