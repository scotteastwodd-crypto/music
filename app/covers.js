'use strict';
// Обложки из открытого каталога Deezer: ищем по исполнителю и названию трека.
// Наружу уходят только эти два слова — сами файлы никуда не отправляются.

const SEARCH = 'https://api.deezer.com/search?limit=15&q=';
const unknownArtist = (t) => !t.artist || t.artist === 'Неизвестный исполнитель' || /^\s*[a-d]?\d{1,3}\s*$/i.test(t.artist);
// номер трека из альбома в начале: «03. Пачка сигарет», «1 - …», «A2 …»
// («50 Cent», «21 Savage», «99 Problems» не трогаем: номер — только с точкой, чёрточкой или нулём впереди)
const noTrackNumber = (s) => String(s || '').replace(/^\s*(?:cd\s*\d+\s*[-.]\s*)?(?:[a-d]?\d{1,3}\s*[-–—._)]\s*|0\d\s+)/i, '');
// ---------- очистка карявых названий ----------
// Мусор, который дописывают сайты и каналы. Всё по смыслу (feat., remix, slowed) не трогаем.
const JUNK = 'official\\s*(?:music\\s*|lyrics?\\s*)?(?:video|audio|clip)|(?:music|lyrics?)\\s*video|официальн(?:ый|ое|ая)\\s*(?:клип|видео|аудио)|премьера[^)\\]]*|audio|lyrics|клип|hd|hq|(?:mp3\\s*)?\\d{2,3}\\s*k(?:bps|b\\/s)|mp3';
const JUNK_BRACKETS = new RegExp('[(\\[{]\\s*(?:' + JUNK + ')\\s*[)\\]}]', 'gi');
const JUNK_TAIL = /(?:\s|^)(?:official\s*(?:music\s*)?(?:video|audio)|официальный\s*клип|\d{2,3}\s*kbps)\s*$/i;
const SITE = /[(\[{]?\s*(?:https?:\/\/)?(?:www\.)?(?<![\p{L}\d])[\p{L}\d-]+(?:\.[\p{L}\d-]+)*\.(?:com|net|ru|org|me|cc|pro|fm|info|su|biz|ua|kz|by|uz|ws|pw|tv|top|xyz|club|site|online|life|net\.ua|рф)(?![\p{L}\d])\/?\s*[)\]}]?/giu;
const CHANNEL = /[(\[{]?\s*(?<![\p{L}\d])@[A-Za-z][\w]{3,}\s*[)\]}]?/gu;

// пустая строка — весь текст был мусором (например, вместо исполнителя записан сайт)
function stripName(text) {
  let s = String(text || '').replace(/\.(?:mp3|m4a|flac|wav|ogg|opus|aac)\s*$/i, '');
  s = s.replace(SITE, ' ').replace(CHANNEL, ' ').replace(/_+/g, ' ');
  s = s.replace(JUNK_BRACKETS, ' ').replace(JUNK_TAIL, ' ').replace(/[(\[{]\s*[)\]}]/g, ' ');
  s = s.replace(/\s+/g, ' ').replace(/^[\s\-–—|•.,:]+|[\s\-–—|•,:]+$/g, '').trim();
  return s;
}
// название пустым оставить нельзя: тогда не трогаем
const cleanName = (text) => stripName(text) || String(text || '').trim();

// «Исполнитель - Название», «Исполнитель — Название», «Исполнитель -Название».
// Дефис без пробелов не делит: «Jay-Z», «Т-Фест».
const SPLIT = /\s+[-–—]+\s*|\s*[-–—]+\s+|\s*[–—]+\s*/;
const realArtist = (s) => {
  const name = stripName(s);
  return /^(?:<unknown>|unknown(?: artist)?|неизвестн(?:ый|ен)(?: исполнитель)?)$/i.test(name) ? '' : name;
};
function splitName(title, artist) {
  const cut = SPLIT.exec(title);
  if (cut && cut.index > 0) {
    const first = title.slice(0, cut.index).trim();
    const rest = title.slice(cut.index + cut[0].length).trim();
    // исполнитель неизвестен или записан ещё и в названии
    if (first && rest && !/^\d+$/.test(first) && (!artist || artist.toLowerCase() === first.toLowerCase())) return { title: rest, artist: first };
  }
  return { title, artist };
}

// Что стало бы с треком после очистки. null — и так чисто.
function cleanedTrack(t) {
  const known = unknownArtist(t) ? '' : realArtist(t.artist);
  const next = splitName(cleanName(t.title), known);
  next.artist ||= 'Неизвестный исполнитель';
  return next.title === t.title && next.artist === t.artist ? null : next;
}

async function cleanAllNames() {
  const list = tracks.map((t) => [t, cleanedTrack(t)]).filter(([, next]) => next);
  if (!list.length) return toast('Все названия уже чистые');
  const examples = list.slice(0, 3).map(([t, next]) => '«' + t.title + '» → «' + next.title + '»').join(', ');
  if (!await ask('Поправить названия у ' + list.length + ' тр.? Например: ' + examples, '', false)) return;
  for (const [t, next] of list) {
    if (!byId(t.id)) continue;
    Object.assign(t, next);
    await saveTrack(t);
  }
  render();
  toast('Названия поправлены: ' + list.length);
}

// в каталоге к названию бывает дописано: «(Original Motion Picture Soundtrack)», «- Remastered 2011», «(feat. …)»
const bareTitle = (s) => String(s || '').replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/\s[-–—]\s.*$/, ' ').trim();

// Названия у треков бывают свои: по-русски («токсис»), с приписками, с ошибками.
// Поэтому сравниваем не буквы, а «звучание»: русское переводим в латиницу и упрощаем похожие сочетания.
const LAT = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya' };
const latin = (s) => String(s || '').toLowerCase().replace(/\$/g, 's').replace(/[а-яё]/g, (c) => LAT[c]);
function sound(word) {
  return latin(word).replace(/[^a-z0-9]/g, '')
    .replace(/ks/g, 'x').replace(/ck/g, 'k').replace(/c(?!h)/g, 'k').replace(/q/g, 'k').replace(/ph/g, 'f')
    .replace(/w/g, 'v').replace(/[yj]/g, 'i').replace(/kh/g, 'h').replace(/(.)\1+/g, '$1');
}
// мусор, который не помогает найти трек
const NOISE = new Set(['feat', 'ft', 'prod', 'official', 'video', 'audio', 'lyrics', 'remix', 'remastered', 'remaster', 'version', 'mp3', 'klip', 'clip', 'music', 'hd', 'speed', 'sped', 'up', 'slowed', 'reverb', 'tiktok', 'new', 'trek', 'pesnya', 'the', 'i', 'a', 'x']);
const soundWords = (s) => latin(s).split(/[^a-z0-9]+/).map(sound).filter((w) => w && !NOISE.has(w));

// Похожесть двух слов от 0 до 1 (по парам соседних букв): прощает опечатки и разное написание.
function wordLike(a, b) {
  if (a === b) return 1;
  if (a.length < 3 || b.length < 3) return 0;
  const pairs = (w) => Array.from({ length: w.length - 1 }, (_, i) => w.slice(i, i + 2));
  const x = pairs(a), y = pairs(b);
  let same = 0;
  const left = [...y];
  for (const p of x) { const i = left.indexOf(p); if (i >= 0) { same++; left.splice(i, 1); } }
  return (2 * same) / (x.length + y.length);
}
// Какая доля слов из найденного есть у нас (у нас могут быть лишние приписки — это не страшно).
function covered(theirs, ours) {
  if (!theirs.length) return 0;
  const hit = theirs.reduce((sum, w) => sum + Math.max(0, ...ours.map((o) => wordLike(w, o))), 0);
  return hit / theirs.length;
}

// Насколько найденное похоже на наш трек: artist и title от 0 до 1.
function coverMatch(track, found) {
  const all = soundWords(`${unknownArtist(track) ? '' : noTrackNumber(track.artist)} ${noTrackNumber(track.title)} ${noTrackNumber((track.fileName || '').replace(/\.\w+$/, ''))}`);
  const short = bareTitle(found.title);
  const title = Math.max(covered(soundWords(found.title), all), short ? covered(soundWords(short), all) : 0);
  const artist = covered(soundWords(found.artist), all);
  return { titleMatch: title, artistMatch: artist, score: title * 2 + artist * 2 };
}

// Варианты запроса: как написано у меня, без приписок в скобках, латиницей и только название.
function coverQueries(track) {
  const clean = (s) => String(s || '').replace(/\(.*?\)|\[.*?\]|\{.*?\}/g, ' ').replace(/\b(feat|ft|prod)\b.*$/i, ' ').replace(/[_|]+/g, ' ').replace(/\s+/g, ' ').trim();
  const artist = unknownArtist(track) ? '' : clean(noTrackNumber(track.artist));
  const title = clean(noTrackNumber(track.title));
  // приписки без скобок мешают поиску: пробуем и только начало названия, и одного исполнителя
  const start = title.split(' ').slice(0, 2).join(' ');
  const list = [`${artist} ${title}`, `${latin(artist)} ${title}`, `${latin(artist)} ${latin(title)}`, `${artist} ${start}`, `${latin(artist)} ${start}`, title, artist, latin(artist)];
  if (!artist) list.push(clean(noTrackNumber((track.fileName || '').replace(/\.\w+$/, ''))));
  return [...new Set(list.map((q) => q.trim()).filter((q) => q.length > 1))];
}

async function findCovers(track, { quick = false } = {}) {
  const seen = new Map();
  for (const query of coverQueries(track)) {
    const data = await webGet(SEARCH + encodeURIComponent(query));
    for (const x of data.data || []) {
      if (!x.album?.cover_big || seen.has(x.album.cover_big)) continue;
      const found = { artist: x.artist?.name || '', title: x.title, album: x.album.title, url: x.album.cover_big, thumb: x.album.cover_medium || x.album.cover_big };
      seen.set(found.url, { ...found, ...coverMatch(track, found) });
    }
    const best = Math.max(0, ...[...seen.values()].map((x) => x.score));
    if (best >= 3.4) break; // уже нашли уверенно — лишние запросы не нужны
    if (!quick) continue;
    await new Promise((ok) => setTimeout(ok, 150));
  }
  return [...seen.values()].sort((a, b) => b.score - a.score);
}

// уверенное совпадение для автоматического поиска
const sureCover = (x) => x && x.titleMatch >= 0.75 && x.artistMatch >= 0.6;

async function setCover(track, blob) {
  track.cover = blob;
  // новая версия обложки, чтобы она заменилась и на Диске, и на других устройствах
  track.coverVersion = Date.now();
  track.coverHave = track.coverVersion;
  if (covers.has(track.id)) URL.revokeObjectURL(covers.get(track.id));
  covers.delete(track.id);
  await saveTrack(track);
}

// Все треки без обложек: берём только уверенные совпадения, остальное можно выбрать вручную.
let coverHunt = false;
async function fillMissingCovers() {
  if (coverHunt) return toast('Поиск обложек уже идёт');
  const list = tracks.filter((t) => !t.cover);
  if (!list.length) return toast('У всех треков уже есть обложки');
  coverHunt = true;
  let found = 0, failed = 0;
  try {
    for (const [i, t] of list.entries()) {
      toast(`Ищу обложки: ${i + 1} из ${list.length}`);
      try {
        const best = (await findCovers(t, { quick: true }))[0];
        if (sureCover(best) && byId(t.id) && !t.cover) {
          await setCover(t, await webGet(best.url, true));
          found++;
        }
      } catch (e) {
        console.warn('Обложка не нашлась', t.title, e);
        if (++failed >= 5 && !found) throw e; // похоже, нет интернета
      }
      await new Promise((ok) => setTimeout(ok, 200)); // каталог просит не частить
    }
    toast(`Обложки найдены: ${found} из ${list.length}.` + (found < list.length ? ' Остальным можно выбрать вручную: «Найти обложку…» в меню трека.' : ''));
  } catch (e) {
    toast('Не удалось искать обложки: проверь интернет');
  } finally {
    coverHunt = false;
    render();
  }
}

// Отпечаток картинки 9×8: две обложки одного изображения (в любом размере) дают почти одинаковый отпечаток.
async function pictureHash(blob) {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = 9; canvas.height = 8;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bitmap, 0, 0, 9, 8);
  bitmap.close?.();
  const d = ctx.getImageData(0, 0, 9, 8).data;
  const g = (i) => d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;
  const bits = [];
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits.push(g(y * 9 + x) > g(y * 9 + x + 1) ? 1 : 0);
  return { bits, px: Array.from(d) }; // форма по яркости и сами цвета: две картинки с одинаковым рисунком, но другими красками, считаются разными
}
// Одна и та же обложка: рисунок совпал и цвета близки (пережатие и другой размер допускаются).
function samePicture(a, b) {
  const shape = a.bits.filter((bit, i) => bit !== b.bits[i]).length;
  let colour = 0;
  for (let i = 0; i < a.px.length; i++) if (i % 4 !== 3) colour += Math.abs(a.px[i] - b.px[i]);
  return shape <= 8 && colour / (a.px.length * 0.75) <= 30;
}

// Перепроверка всех обложек: сверяем с каталогом Deezer. Своё, выбранное вручную, не трогаем.
let coverStop = false;
async function recheckCovers() {
  if (coverHunt) { coverStop = true; return toast('Останавливаю…'); }
  const list = tracks.filter((t) => !t.coverManual);
  if (!list.length) return toast('Нет треков для проверки');
  coverHunt = true; coverStop = false;
  let same = 0, replaced = 0, added = 0, unsure = 0, failed = 0, n = 0;
  try {
    for (const t of list) {
      if (coverStop) break;
      toast(`Сверяю обложки: ${++n} из ${list.length}`);
      try {
        const best = (await findCovers(t, { quick: true }))[0];
        if (!sureCover(best) || !byId(t.id)) { unsure++; continue; }
        const blob = await webGet(best.url, true);
        if (!t.cover) { await setCover(t, blob); added++; continue; }
        const [a, b] = await Promise.all([pictureHash(t.cover), pictureHash(blob)]);
        if (samePicture(a, b)) { same++; continue; } // это та же обложка
        await setCover(t, blob);
        replaced++;
      } catch (e) {
        console.warn('Обложка не проверилась', t.title, e);
        if (++failed >= 5 && !same && !replaced && !added) { toast('Не удалось проверить обложки: проверь интернет'); return; }
      }
      await new Promise((ok) => setTimeout(ok, 250));
    }
    toast(`Обложки: совпали ${same}, заменено на оригинал ${replaced}, добавлено ${added}, не уверен (оставил как есть) ${unsure}${coverStop ? '. Остановлено' : ''}`);
  } finally {
    coverHunt = false; coverStop = false;
    render();
  }
}

function coverControls() {
  const missing = tracks.filter((t) => !t.cover).length;
  return el('div', { className: 'cover-tools' },
    el('div', { className: 'sub', textContent: missing ? `Без обложки: ${missing} из ${tracks.length}. Найду по названию, даже если оно написано по-своему или с припиской.` : 'У всех треков есть обложки.' }),
    missing > 0 && pill('Найти недостающие обложки', fillMissingCovers, 'search'),
    pill(coverHunt ? 'Остановить проверку' : 'Перепроверить все обложки', recheckCovers, 'search'),
    el('div', { className: 'sub', textContent: 'Сверяет каждую обложку с оригиналом в каталоге: если нашлась уверенно та же песня, а картинка другая, ставит оригинальную. Обложки, выбранные вами вручную, не трогает. Если не уверен, оставляет как есть.' }),
    el('div', { className: 'sub', textContent: 'Если подставилась не та, в меню трека есть «Сменить обложку…».' }));
}

// Выбор обложки для одного трека из найденных вариантов.
async function pickCover(id) {
  const track = byId(id);
  if (!track) return;
  toast('Ищу обложки…');
  let found;
  try {
    found = await findCovers(track);
  } catch (e) {
    console.error(e);
    return toast('Не удалось искать обложки: проверь интернет');
  }
  if (!found.length) return toast(`Для «${track.title}» ничего не нашлось`);
  $('#toast').hidden = true;
  const dialog = el('dialog', { className: 'where covers-pick' });
  const choose = (x) => async () => {
    dialog.close();
    try {
      track.coverManual = true; // выбрано вручную: массовая проверка не заменит
      await setCover(track, await webGet(x.url, true));
      render();
      toast('Обложка поставлена');
    } catch (e) {
      console.error(e);
      toast('Не получилось скачать обложку');
    }
  };
  dialog.append(
    el('p', { textContent: `Обложка для «${track.title}»` }),
    el('div', { className: 'cover-grid' }, ...found.slice(0, 9).map((x) => el('button', { className: 'cover-choice', onclick: choose(x) },
      el('img', { src: x.thumb, alt: '', loading: 'lazy' }),
      el('span', { textContent: `${x.artist} — ${x.album}` })))),
    el('div', { className: 'options' }, el('button', { className: 'option', textContent: 'Отмена', onclick: () => dialog.close() })));
  dialog.onclose = () => setTimeout(() => dialog.remove(), 300);
  document.body.append(dialog);
  dialog.showModal();
}

// В базе обложка может числиться, а её файл — не читаться (база пострадала после сбоя): плитка тогда пустая, без «♪».
// Такие обложки сбрасываем: следующая синхронизация скачает их с Диска, остальное найдёт «Найти недостающие обложки».
async function repairCovers() {
  const broken = [];
  const queue = tracks.filter((t) => t.cover);
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let t; (t = queue.shift());) {
      try {
        if (!(t.cover instanceof Blob) || !(t.cover.size > 0)) throw new Error('не файл');
        const bmp = await createImageBitmap(t.cover); // читается и правда картинка
        if (!bmp.width || !bmp.height) throw new Error('пустая картинка');
        bmp.close?.();
      } catch { broken.push(t); }
      await new Promise((r) => setTimeout(r, 0)); // не занимаем экран
    }
  }));
  if (!broken.length) return 0;
  for (const t of broken) {
    covers.delete(t.id);
    t.cover = null;
    t.coverHave = '';
    await saveTrack(t);
  }
  render();
  toast(`Обложки, которые не читались, сброшены: ${broken.length}. Синхронизация скачает их с Диска`);
  return broken.length;
}
