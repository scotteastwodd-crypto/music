'use strict';
// «Подборки»: по твоим любимым и часто играемым трекам программа ищет похожие (радио YouTube Music),
// набирает музыку на нужное число часов, качает её через загрузчик в отдельный плейлист,
// а потом одной кнопкой удаляет всё скачанное, кроме того, что ты отметил сердечком.
// Работает только в программе для Windows: поиск и скачивание делают desktop/similar.js и загрузчик.

const SIM = {
  items: [], time: 0, hours: 4, other: true, // other — только новые исполнители
  loading: false, progress: '', stop: false,
  downloading: false, dlTotal: 0, dlDone: 0, dlFailed: 0,
  lang: 'auto',                              // 'auto' — язык как в основе, 'any' — любой
  source: 'all',                             // на чём строить: 'all', 'liked' или id плейлиста
  batches: [],                               // скачанные подборки: { pid, name, time }
};
// Что плеер знает о твоём вкусе: пропущенные в начале треки (skips), частые прослушивания и сердечки.
// Трек, который ты перелистнул, не послушав и 20 секунд, считается пропущенным; исполнителей, которых ты в основном пропускаешь, подборка обходит.
function noteSkip() {
  try {
    const t = byId(current);
    if (!t || !audio.duration || !audio.currentTime) return;
    if (audio.currentTime < Math.min(20, audio.duration * 0.3)) { t.skips = (t.skips || 0) + 1; saveTrack(t); }
  } catch { /* не важно */ }
}
let simAvoid = {}; // исполнитель → сколько раз подборка не зашла (трек из подборки пропустили и удалили, не послушав)
try { simAvoid = JSON.parse(localStorage.simAvoid || '{}'); } catch { /* пусто */ }
const simScore = (t) => (t.plays || 0) + (t.liked ? 5 : 0) - 2 * (t.skips || 0);
const SIM_AVG = 210; // средняя длина трека, секунд

try {
  const saved = JSON.parse(localStorage.simItems || 'null');
  if (saved?.items) { SIM.items = saved.items; SIM.time = saved.time || 0; }
  SIM.other = localStorage.simOther !== '0';
  SIM.hours = Number(localStorage.simHours) || 4;
  SIM.source = localStorage.simSource || 'all';
  SIM.lang = localStorage.simLang || 'auto';
  SIM.batches = JSON.parse(localStorage.simBatches || '[]');
} catch { /* старые данные не важны */ }

const simSave = () => { try { localStorage.simItems = JSON.stringify({ time: SIM.time, items: SIM.items }); } catch { /* не влезло */ } };
const simSaveBatches = () => { localStorage.simBatches = JSON.stringify(SIM.batches); };
const simName = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^\p{L}\p{N}]+/gu, '');
// Не песни: реакции, обзоры, разборы, подкасты, фристайлы, сборники. Мешают только если этого слова нет в названии искомого трека
const simNotSong = /official\s+(music\s+)?video|music\s+video|\bvideo\b|видео|visuali[sz]er|lyric\s+video|\bmv\b|clip\b|reaction|react\b|\bwtf\b|review|podcast|interview|shorts|full\s+album|nonstop|compilation|обзор|разбор|подкаст|реакци|фристайл|freestyle|интервью|выпуск|стрим|сборник|полный\s+альбом|топ\s*\d+|новинки|лучшие\s+песни|плейлист/i;
const simBadChannel = /reaction|react|review|podcast|news|tv\b|радио|radio\s+record\s+mix|обзор|разбор|подкаст|реакци|новости|шоу|show|стрим|clips?\b|compil/i;
const simJunk = /\b(live|remix|rmx|bootleg|cover|slowed|sped|speed|nightcore|karaoke|instrumental|reverb|8d|mashup|reaction|concert|tour|acoustic|unplugged|sessions?|festival|stadium|arena|performance|performs?|show|teaser|trailer|snippet|preview|interview|movie|film|scenes?|cutscene|amv|gameplay|episode|compilation|backstage|bass\s*boost\w*|lyrics?|tutorial)\b|концерт|ремикс|кавер|клип|минус|караоке|в\s+исполнении|ускорен|замедлен|лайв|живой|живое|живую|живьём|живьем|со\s+сцен|сцен[аыеу]|выступлен|акустик|фестиваль|стадион|олимпийск|арен[аеуы]|шоу|тур\b|тизер|трейлер|отрывок|фрагмент|превью|интервью|бэкстейдж|в\s+эфире|эфир|фильм|из\s+сериала|нарезк|вырезк|эпизод|реакци/i;
const simTime = (s) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const simSleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const simHoursText = (sec) => { const m = Math.round(sec / 60); return m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`; };

// Название без «Artist - », скобок, feat. и пометок вроде Official Video: так одна песня под разными названиями совпадёт
const simNoise = /\b(official|music|video|audio|lyrics?|hd|hq|4k|remastered|remaster|version|explicit|clip|visualizer|ft|feat|featuring)\b/gi;
function simTitle(title) {
  let t = String(title || '').replace(/[(\[].*?[)\]]/g, ' ').replace(simNoise, ' ');
  const parts = t.split(/\s[-–—]\s/);
  if (parts.length > 1) t = parts.slice(1).join(' ');
  return simName(t);
}
const simKey = (it) => simTitle(it.title); // один и тот же заголовок = одна песня, даже если каналы разные

// Показанное раньше не предлагаем снова (и скачанное тоже)
let simSeen = new Set();
try { simSeen = new Set(JSON.parse(localStorage.simSeen || '[]')); } catch { /* пусто */ }
const simRemember = (keys) => { keys.forEach((k) => simSeen.add(k)); try { localStorage.simSeen = JSON.stringify([...simSeen].slice(-4000)); } catch { /* не влезло */ } };

// На чём строить подборки: любимые и часто играемые, у каждого исполнителя не больше одного трека; немного случайности
function simCandidates() {
  if (SIM.source === 'liked') return tracks.filter((t) => t.liked);
  const p = SIM.source !== 'all' && playlists.find((x) => x.id === SIM.source);
  if (p) return p.tracks.map(byId).filter(Boolean);
  return tracks;
}

function simSeeds(n) {
  const base = simCandidates().filter((t) => t.title && t.artist);
  const played = base.filter((t) => (t.liked || t.plays > 0) && simScore(t) > 0)
    .sort((a, b) => simScore(b) - simScore(a));
  const source = played.length >= 3 ? played.slice(0, 40) : base.filter((t) => (t.skips || 0) < 2);
  const mixed = [...source].sort(() => Math.random() - 0.5);
  const seen = new Set();
  const seeds = [];
  for (const t of mixed) {
    const who = simName(t.artist);
    if (seen.has(who)) continue;
    seen.add(who);
    seeds.push(t);
    if (seeds.length >= n) break;
  }
  return seeds;
}

// Есть ли песня уже в медиатеке (по названию и исполнителю)
function simOwned() {
  const byTitle = new Map();
  for (const t of tracks) {
    const title = simTitle(t.title);
    if (title.length < 2) continue;
    (byTitle.get(title) || byTitle.set(title, []).get(title)).push(simName(t.artist));
  }
  return (item) => {
    const title = simTitle(item.title), channel = simName(item.channel), full = simName(item.title);
    const same = (artists) => artists.some((a) => !a || !channel || a.includes(channel) || channel.includes(a) || full.includes(a));
    if (byTitle.has(title) && same(byTitle.get(title))) return true;
    for (const [owned, artists] of byTitle) {
      if (owned.length >= 6 && title.includes(owned) && same(artists)) return true;
    }
    return false;
  };
}

// Исполнители, которые уже есть в медиатеке (каждый из «A, B feat. C» отдельно)
const simSplit = (s) => String(s || '').split(/\s*(?:,|&|;|\/|\+|\bfeat\.?|\bft\.?|\bи\b|\bx\b|\bvs\.?)\s*/i).map(simName).filter((x) => x.length >= 2);
function simKnownArtists() {
  const set = new Set();
  for (const t of tracks) for (const a of simSplit(t.artist)) set.add(a);
  return (item) => {
    const title = simName(item.title);
    for (const c of simSplit(item.channel)) if (set.has(c)) return true;
    for (const a of set) {
      if (a.length >= 3 && title.startsWith(a)) return true;
      if (a.length >= 5 && title.includes(a)) return true;
    }
    return false;
  };
}

// Язык: русская основа даёт русские треки, английская — не русские (если основа смешанная, не фильтруем)
const simCyr = (s) => { const l = String(s || '').match(/\p{L}/gu) || []; return l.length ? l.filter((c) => /[а-яё]/i.test(c)).length / l.length : 0; };
function simLangRule() {
  if (SIM.lang === 'any') return () => true;
  const base = simCandidates();
  if (!base.length) return () => true;
  const share = base.reduce((sum, t) => sum + simCyr(`${t.artist} ${t.title}`), 0) / base.length;
  if (share >= 0.5) return (it) => simCyr(`${it.title} ${it.channel}`) >= 0.3;   // русский: кириллица в названии или канале
  if (share <= 0.1) return (it) => simCyr(it.title) < 0.3;                    // английский: без русских названий
  return () => true;
}

// Исполнители, которых ты в основном пропускаешь (по медиатеке) или отвергал в подборках
function simAvoided() {
  const score = {};
  for (const t of tracks) for (const a of simSplit(t.artist)) score[a] = (score[a] || 0) + simScore(t);
  const bad = new Set(Object.keys(score).filter((a) => score[a] <= -3));
  for (const [a, n] of Object.entries(simAvoid)) if (n >= 2) bad.add(a);
  return (it) => simSplit(it.channel).some((c) => bad.has(c));
}

async function simRefresh() {
  if (SIM.loading || SIM.downloading) return;
  const want = Math.ceil(SIM.hours * 3600 / SIM_AVG);
  const seeds = simSeeds(20);
  if (!seeds.length) return toast(SIM.source === 'all' ? 'В медиатеке пока нет треков, на которые можно опереться' : 'В выбранном списке нет треков, на которые можно опереться');
  SIM.loading = true;
  SIM.stop = false;
  SIM.items = [];
  render();
  const owned = simOwned(), known = simKnownArtists(), langOk = simLangRule(), avoided = simAvoided();
  const pool = new Map();          // название → песня
  const perArtist = {};
  const usedSeeds = new Set();
  let calls = 0;
  const countGood = () => [...pool.values()].filter((it) => !SIM.other || !it.same).length;

  // depth: 0 — из радио от твоего трека, 1 — из радио от найденной песни. Дальше не уходим, иначе подборка уплывает от темы
  const take = (items, depth = 0) => {
    for (const it of items) {
      const key = simKey(it);
      if (pool.has(key)) { const old = pool.get(key); old.votes++; old.depth = Math.min(old.depth, depth); continue; }
      if (simSeen.has(key) || simJunk.test(it.title)) continue;
      if (it.duration && (it.duration < 60 || it.duration > 600)) continue;
      if (owned(it) || !langOk(it) || avoided(it)) continue;
      const who = simName(it.channel) || simName(it.title);
      perArtist[who] = (perArtist[who] || 0) + 1;
      if (perArtist[who] > 3) continue;
      pool.set(key, { id: it.id, key, title: it.title, channel: it.channel, duration: it.duration, on: true, same: known(it), votes: 1, depth });
    }
  };
  const paint = () => { SIM.progress = `Найдено ${countGood()} из ${want} треков… (запросов: ${calls})`; simPaint(); };

  try {
    // 1) радио от твоих любимых, по три запроса сразу
    let next = 0;
    const worker = async () => {
      while (next < seeds.length && !SIM.stop) {
        const seed = seeds[next++];
        calls++;
        try {
          const r = await SIMX.radio(seed.artist, seed.title, 50);
          if (r.seed) usedSeeds.add(r.seed);
          take(r.items || []);
        } catch (e) { console.error(e); }
        paint();
      }
    };
    await Promise.all([worker(), worker(), worker()]);

    // 2) не хватает: берём радио от найденных песен (похожие на похожие), пока не наберём нужное число
    let rounds = 0;
    while (countGood() < want && !SIM.stop && rounds < 8) {
      rounds++;
      const fresh = [...pool.values()].filter((it) => it.depth === 0 && it.votes >= 2 && !usedSeeds.has(it.id) && (!SIM.other || !it.same))
        .sort((a, b) => b.votes - a.votes || Math.random() - 0.5);
      // чтобы не уходить в одну сторону, берём треки у разных исполнителей
      const picked = [], seenWho = new Set();
      for (const it of fresh) {
        const who = simName(it.channel);
        if (seenWho.has(who)) continue;
        seenWho.add(who); picked.push(it);
        if (picked.length >= 3) break;
      }
      if (!picked.length) break;
      const before = pool.size;
      await Promise.all(picked.map(async (it) => {
        usedSeeds.add(it.id);
        calls++;
        try { take((await SIMX.radioById(it.id, 50)).items || [], 1); } catch (e) { console.error(e); }
        paint();
      }));
      if (pool.size === before && rounds > 3) break;
    }

    // порядок: сначала то, что предложили несколько раз (самое «своё»), остальное вперемешку
    let list = [...pool.values()].filter((it) => !SIM.other || !it.same);
    list = list.sort(() => Math.random() - 0.5).sort((a, b) => (Math.min(b.votes, 3) - Math.min(a.votes, 3)) || (a.depth - b.depth));
    SIM.items = list.slice(0, Math.ceil(want * 1.1)).map((it) => ({ ...it }));
    SIM.time = Date.now();
    simRemember(SIM.items.map((it) => it.key));
    simSave();
    if (!SIM.items.length) toast('Новых треков не нашлось: всё подходящее уже есть или уже предлагалось. Проверь интернет или попробуй позже');
  } finally {
    SIM.loading = false;
    SIM.progress = '';
    render();
  }
}

const simShown = () => SIM.items.filter((it) => !SIM.other || !it.same);
const simPicked = () => simShown().filter((it) => it.on);

function simPaint() {
  const box = $('#sim-status');
  if (box) box.textContent = SIM.downloading ? simDownloadText() : SIM.progress;
  const fill = $('#sim-fill');
  if (fill && SIM.downloading) fill.style.width = `${Math.min(100, Math.round(100 * (SIM.dlDone + SIM.dlFailed + (DL.running ? DL.done : 0)) / Math.max(1, SIM.dlTotal)))}%`;
}

function simDownloadText() {
  const done = SIM.dlDone + (DL.running ? DL.done : 0);
  return `Скачано ${done} из ${SIM.dlTotal}${SIM.dlFailed ? ` · не получилось: ${SIM.dlFailed}` : ''}${DL.running && DL.status ? ` · ${DL.status}` : ''}`;
}

// Качаем пачками по 50 треков: загрузчик получает «плейлист» из ссылок и берёт по 4 трека сразу
async function simDownloadAll() {
  const picks = simPicked();
  if (!picks.length) return toast('Отметь хотя бы один трек');
  if (DL.running) return toast('Загрузчик занят: дождись окончания текущей загрузки');
  const day = new Date().toLocaleDateString('ru', { day: 'numeric', month: 'long' });
  const name = `Подборка ${day}`;
  const p = playlists.find((x) => x.name === name && !isReader(x)) || await dlNewPlaylist(name);
  if (!SIM.batches.some((b) => b.pid === p.id)) { SIM.batches.push({ pid: p.id, name, time: Date.now() }); simSaveBatches(); }
  Object.assign(SIM, { downloading: true, stop: false, dlTotal: picks.length, dlDone: 0, dlFailed: 0 });
  const queue = [...picks];
  const finished = new Set();
  render();
  try {
    while (queue.length && !SIM.stop) {
      const chunk = queue.splice(0, 50);
      DL.url = `https://www.youtube.com/watch_videos?video_ids=${chunk.map((it) => it.id).join('%2C')}`;
      DL.dest = p.id;
      await dlStart();
      if (!DL.running) { SIM.dlFailed += chunk.length + queue.length; queue.length = 0; break; }
      while (DL.running || DL.polling) { await simSleep(700); simPaint(); }
      const ok = Math.min(chunk.length, DL.done);
      SIM.dlDone += ok;
      SIM.dlFailed += chunk.length - ok;
      chunk.forEach((it) => finished.add(it.id));
      if (/Остановлено/.test(DL.status)) SIM.stop = true;
    }
    SIM.items = SIM.items.filter((it) => !finished.has(it.id));
    simSave();
    toast(SIM.stop ? `Остановлено: скачано ${SIM.dlDone}` : `Готово: скачано ${SIM.dlDone}${SIM.dlFailed ? `, не получилось ${SIM.dlFailed}` : ''}. Плейлист «${name}»`);
  } finally {
    SIM.downloading = false;
    render();
  }
}

async function simStopDownload() {
  SIM.stop = true;
  await dlStop();
}

// Удалить подборку: все её треки, кроме отмеченных сердечком и тех, что лежат в других плейлистах
function simRemovable(batch) {
  const p = playlists.find((x) => x.id === batch.pid);
  if (!p) return null;
  const others = new Set(playlists.filter((x) => x.id !== p.id).flatMap((x) => x.tracks));
  const ids = p.tracks.filter((id) => { const t = byId(id); return t && !t.liked && !others.has(id); });
  return { p, ids, kept: p.tracks.filter((id) => byId(id)).length - ids.length };
}

async function simDeleteBatch(batch) {
  const r = simRemovable(batch);
  if (!r) { SIM.batches = SIM.batches.filter((b) => b !== batch); simSaveBatches(); return render(); }
  const text = `Удалить подборку «${batch.name}»? Удалится треков: ${r.ids.length}. Останется: ${r.kept} (с сердечком или из других плейлистов). Сам плейлист тоже удалится.`;
  if (!await ask(text, '', false)) return;
  for (const id of r.ids) { // не послушал и пропускал — исполнитель подборке не подошёл
    const t = byId(id);
    if (t && !t.plays && t.skips) for (const a of simSplit(t.artist)) simAvoid[a] = (simAvoid[a] || 0) + 1;
  }
  try { localStorage.simAvoid = JSON.stringify(simAvoid); } catch { /* не влезло */ }
  SIM.batches = SIM.batches.filter((b) => b !== batch);
  simSaveBatches();
  await done(store('playlists', 'readwrite').delete(r.p.id));
  markDeleted(r.p.id);
  playlists = playlists.filter((x) => x.id !== r.p.id);
  if (r.ids.length) removeWithUndo(r.ids); else render();
}

function simBatchCard(batch) {
  const r = simRemovable(batch);
  if (!r) return null;
  const liked = r.p.tracks.filter((id) => byId(id)?.liked).length;
  return el('div', { className: 'sim-batch' },
    el('div', { className: 'meta' }, el('div', { className: 'title', textContent: batch.name }),
      el('div', { className: 'sub', textContent: `Треков: ${r.p.tracks.length} · с сердечком: ${liked} · удалится: ${r.ids.length}` })),
    pill('Открыть', () => go({ name: 'playlist', id: r.p.id })),
    el('button', { className: 'pill danger', textContent: 'Удалить, оставив ♥', onclick: () => simDeleteBatch(batch) }));
}

function simRow(it) {
  const box = el('input', { type: 'checkbox', checked: it.on, disabled: SIM.downloading });
  box.onchange = () => { it.on = box.checked; simSave(); simPaintButton(); };
  return el('label', { className: 'sim-row' }, box,
    el('div', { className: 'meta' }, el('div', { className: 'title', textContent: it.title }),
      el('div', { className: 'sub', textContent: [it.channel, it.duration ? simTime(it.duration) : ''].filter(Boolean).join(' · ') })),
    el('a', { className: 'sim-open', title: 'Послушать на YouTube', textContent: '↗', href: `https://www.youtube.com/watch?v=${it.id}`, target: '_blank', rel: 'noopener' }));
}

function simSummary() {
  const picked = simPicked();
  return `Выбрано ${picked.length} из ${simShown().length} · ≈ ${simHoursText(picked.reduce((s, it) => s + (it.duration || SIM_AVG), 0))} музыки`;
}

function simPaintButton() {
  const btn = $('#sim-go'), info = $('#sim-info');
  if (info) info.textContent = simSummary();
  if (btn && !SIM.downloading) { const n = simPicked().length; btn.textContent = `Скачать всё выбранное: ${n}`; btn.disabled = !n || DL.running; }
}

function similarScreen() {
  friRegister();
  const busy = SIM.loading || SIM.downloading;
  const other = el('input', { type: 'checkbox', checked: SIM.other, disabled: busy });
  other.onchange = () => { SIM.other = other.checked; localStorage.simOther = other.checked ? '1' : '0'; render(); };
  if (SIM.source !== 'all' && SIM.source !== 'liked' && !playlists.some((p) => p.id === SIM.source)) SIM.source = 'all'; // плейлист удалили
  const source = el('select', { className: 'pill dl-select', disabled: busy, title: 'На чём строить подборку' },
    el('option', { value: 'all', textContent: 'Основа: все мои треки' }),
    el('option', { value: 'liked', textContent: 'Основа: любимые ♥' }),
    ...playlists.filter((p) => !isReader(p) && p.tracks.length).map((p) => el('option', { value: p.id, textContent: `Основа: плейлист «${p.name}»` })));
  source.value = SIM.source;
  source.onchange = () => { SIM.source = source.value; localStorage.simSource = SIM.source; };
  const lang = el('select', { className: 'pill dl-select', disabled: busy, title: 'Язык треков' },
    el('option', { value: 'auto', textContent: 'Язык: как в основе (русские к русским)' }),
    el('option', { value: 'any', textContent: 'Язык: любой' }));
  lang.value = SIM.lang;
  lang.onchange = () => { SIM.lang = lang.value; localStorage.simLang = SIM.lang; };
  const hours = el('div', { className: 'dl-seg' }, ...[1, 2, 4, 8, 12].map((h) =>
    el('button', { className: SIM.hours === h ? 'on' : '', textContent: `${h} ч`, disabled: busy, onclick: () => { SIM.hours = h; localStorage.simHours = h; render(); } })));
  const find = el('button', { className: 'primary dl-go' + (SIM.loading ? ' stop' : ''), textContent: SIM.loading ? 'Остановить поиск' : SIM.items.length ? `Подобрать заново на ${SIM.hours} ч` : `Подобрать музыку на ${SIM.hours} ч`,
    disabled: SIM.downloading, onclick: () => (SIM.loading ? (SIM.stop = true) : simRefresh()) });
  const when = SIM.time ? `Обновлено: ${new Date(SIM.time).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : '';
  const items = simShown();
  const batches = SIM.batches.map(simBatchCard).filter(Boolean);

  const parts = [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'home' })), el('h1', { textContent: 'Подборки' })),
    friCard(),
    el('section', { className: 'dl-card' },
      el('div', { className: 'hint', textContent: 'Программа берёт твои любимые и чаще всего играемые треки (всех, любимых или из выбранного плейлиста), ищет похожие на YouTube Music и набирает музыку на нужное время. Того, что уже есть в медиатеке, и повторов не будет. Выбери, сколько часов нужно, и нажми «Подобрать».' }),
      source,
      lang,
      hours,
      el('label', { className: 'switch' }, other, el('span', { textContent: 'Только новые исполнители (без других песен тех, кого ты уже слушаешь)' })),
      find,
      busy && el('div', { className: 'dl-progress' }, el('div', { id: 'sim-fill', className: 'dl-fill' + (SIM.loading ? ' busy' : '') })),
      el('div', { id: 'sim-status', className: 'sub dl-status', textContent: SIM.downloading ? simDownloadText() : SIM.loading ? SIM.progress : when })),
  ];
  if (items.length) {
    parts.push(el('section', { className: 'dl-card sim-card' },
      el('h3', { textContent: 'Найденная музыка' }),
      el('div', { id: 'sim-info', className: 'hint', textContent: simSummary() }),
      el('div', { className: 'sim-list' }, ...items.map(simRow)),
      el('div', { className: 'bar dl-bar' },
        pill('Отметить / снять все', () => { const on = !items.every((it) => it.on); items.forEach((it) => { it.on = on; }); simSave(); render(); }),
        pill('Убрать отмеченные из списка', () => { const gone = new Set(simPicked().map((it) => it.id)); SIM.items = SIM.items.filter((it) => !gone.has(it.id)); simSave(); render(); })),
      el('button', { id: 'sim-go', className: 'primary dl-go' + (SIM.downloading ? ' stop' : ''), textContent: SIM.downloading ? 'Остановить загрузку' : `Скачать всё выбранное: ${simPicked().length}`,
        disabled: !SIM.downloading && (!simPicked().length || DL.running || SIM.loading), onclick: () => (SIM.downloading ? simStopDownload() : simDownloadAll()) }),
      el('div', { className: 'hint', textContent: 'Всё скачанное сжимается (Opus, качество как в настройках; если там «Без сжатия», то 128), попадает в медиатеку и в плейлист «Подборка» с сегодняшней датой. Слушай, а понравившиеся отмечай сердечком ♥: при удалении подборки они останутся.' })));
  }
  if (batches.length) {
    parts.push(el('section', { className: 'dl-card' }, el('h3', { textContent: 'Скачанные подборки и новинки' }),
      el('div', { className: 'hint', textContent: 'Когда наслушался, удали подборку или новинки. Понравившееся поставь в любимые ♥ или добавь в свой плейлист: такие треки останутся. Удаление можно отменить в течение нескольких секунд.' }),
      ...batches));
  }
  return parts;
}

// Кнопка появляется только в программе для Windows, где есть yt-dlp загрузчика
(async () => {
  if (!SIMX) return;
  try {
    if (!await SIMX.available()) return;
    $('#nav-similar').hidden = false;
  } catch { /* без кнопки */ }
})();

// ---------- Новинки пятницы ----------
// Каждую пятницу Spotify обновляет свой открытый плейлист «New Music Friday» (все главные новинки недели).
// Ключ не нужен: загрузчик читает его как обычный плейлист (до ~100 треков). Всё скачанное идёт в отдельный плейлист «Новинки <дата>».
// world — официальный плейлист Spotify; ru — чужой плейлист с русскими новинками (официального свежего русского нет), может перестать обновляться
const FRI = { ok: false, busy: false, texts: [], note: '', stop: false,
  world: 'https://open.spotify.com/playlist/37i9dQZF1DX4JAvHpjipBk',
  ru: 'https://open.spotify.com/playlist/2juLz00d6TwbU9HGWMyhuO' };
const friOn = (k) => localStorage[k] !== '0';
// Русские: свежий плейлист Spotify из Telegram-канала release_list (еженедельные релизы, много рэпа); не открылся канал — запасной плейлист
async function friLinks(src) {
  if (src === 'spotify') { FRI.texts = []; return [FRI.world, FRI.ru, ...friExtra()]; }
  // Telegram: свежий плейлист канала (если выложен вместе со списком) и сам текстовый список недели
  let url = null;
  FRI.texts = [];
  try { const r = await SIMX.releaseLink?.(); url = r?.url; FRI.texts = r?.texts?.length ? r.texts : r?.text ? [r.text] : []; } catch { /* канал недоступен */ }
  return url ? [url] : [];
}
// Сегодняшняя дата по Москве (пятница начинается в 00:00 МСК, как у канала и бота), независимо от часового пояса телефона/ПК
const mskToday = () => {
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date()).map((x) => [x.type, x.value]));
    return new Date(Number(p.year), Number(p.month) - 1, Number(p.day));
  } catch { const d = new Date(); d.setHours(0, 0, 0, 0); return d; }
};
const friDay = () => { // дата последней пятницы по МСК (сегодня, если сегодня пятница)
  const d = mskToday();
  d.setDate(d.getDate() - ((d.getDay() + 2) % 7));
  return d;
};
const friKey = () => { const d = friDay(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const friName = () => `Новинки ${friDay().toLocaleDateString('ru', { day: 'numeric', month: 'long' })}`;
const friExtra = () => String(localStorage.friLinks || '').split(/[\s,]+/).filter((u) => /^https?:\/\/open\.spotify\.com\//i.test(u));
const friDone = () => localStorage.friDone === friKey();

// Список недели из канала: «1. Исполнитель — Название», в том числе позиции, которые не влезли в плейлист Spotify (там до 100 треков)
function friParse(texts) {
  const now = mskToday();
  const weekFrom = new Date(friDay()); weekFrom.setDate(weekFrom.getDate() - 6); // только текущая неделя
  const out = [], seen = new Set();
  for (const text of texts || []) {
    const head = String(text).match(/Релизы (\d\d)\.(\d\d)\.(\d{4})/);
    if (!head) continue;
    const post = new Date(Number(head[3]), Number(head[2]) - 1, Number(head[1]));
    let week = false, album = false;
    for (const line of String(text).split('\n')) {
      if (/^Релизы на неделе/i.test(line.trim())) { week = true; continue; }
      if (/^\[\s*Альбом/i.test(line.trim())) { album = true; continue; }
      if (/^\[\s*Сингл/i.test(line.trim())) { album = false; continue; }
      const m = line.trim().match(/^\d+\.\s+(.+?)\s+[—–]\s+(.+?)(?:\s*\(https?:[^)]*\))?(?:\s*\[(\d\d)\.(\d\d)\])?$/);
      if (!m || /^\?+$/.test(m[2].trim())) continue;
      // у списка недели у каждой позиции своя дата выхода, у основного списка — дата пятницы
      const date = m[3] ? new Date(post.getFullYear(), Number(m[4]) - 1, Number(m[3])) : post;
      if (date > now) continue; // ещё не вышло: список выложили заранее
      if (date < weekFrom) continue; // прошлые недели не качаем
      const key = (m[1] + m[2]).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({ artist: m[1].trim(), title: m[2].trim(), date, album });
    }
  }
  return out;
}

const friPaint = () => { const box = $('#fri-status'); if (box) box.textContent = FRI.note; };

// Id песни на YouTube (и все найденные кандидаты): сначала «Песни» YouTube Music, потом обычный поиск (там название должно содержать и исполнителя)
async function friFind(e) {
  const want = simTitle(e.title);
  if (want.length < 2) return null;
  const who = simName(e.artist.split(/\s*(?:,|&|\bfeat\.?|\bи\b)\s*/i)[0]);
  const ok = (r, web) => {
    const t = simTitle(r.title);
    // короткие названия сравниваем только целиком: иначе находится чужая старая песня
    const same = t === want || (want.length >= 6 && t.includes(want)) || (!web && t.length >= 6 && want.includes(t));
    if (!t || simJunk.test(r.title) || !same) return false;
    if (simNotSong.test(r.title) && !simNotSong.test(e.title)) return false; // реакция, обзор, подкаст и т.п.
    if (r.channel && simBadChannel.test(r.channel) && !simBadChannel.test(e.artist)) return false;
    if (r.duration && (r.duration < 45 || r.duration > 540)) return false; // песня: от 45 секунд до 9 минут
    return !web || !who || simName(r.title).includes(who);
  };
  for (const web of [false, true]) {
    try {
      const r = ((await SIMX.find(e.artist, e.title, web)).items || []).find((x) => ok(x, web));
      if (r) return r.id;
    } catch { /* пробуем дальше */ }
  }
  return null;
}

// Альбом в YouTube Music: плейлист со всеми треками (подходит название и исполнитель)
async function friFindAlbum(e) {
  const want = simTitle(e.title);
  if (want.length < 2) return null;
  const who = simName(e.artist.split(/\s*(?:,|&|\bfeat\.?|\bи\b)\s*/i)[0]);
  try {
    const items = (await SIMX.album(e.artist, e.title)).items || [];
    for (const c of items) {
      const t = simTitle(c.title);
      const sameTitle = t === want || (want.length >= 5 && (t.includes(want) || want.includes(t)) && t.length >= 5);
      const sameWho = !who || !c.channel || simName(c.channel).includes(who) || simName(c.title).includes(who) || who.includes(simName(c.channel).replace(/topic$/, ''));
      if (sameTitle && sameWho) return c.id;
    }
  } catch { /* альбом не нашёлся */ }
  return null;
}

const friYmd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;

// Докачка: всё из списка недели, чего нет в медиатеке (после плейлиста Spotify), в тот же плейлист
async function friExtras(p) {
  const entries = friParse(FRI.texts).slice(0, 200);
  const owned = simOwned();
  const allMissing = entries.filter((e) => !owned({ title: e.title, channel: e.artist }));
  const missing = allMissing.filter((e) => !e.album); // синглы: ищем отдельные треки
  const gotAlbums = String(localStorage.friAlbums || '').split('|');
  const albumKey = (e) => simName(e.artist) + '~' + simTitle(e.title);
  const albums = allMissing.filter((e) => e.album && !gotAlbums.includes(albumKey(e))); // альбомы: качаем целиком, уже скачанные не повторяем
  if (!allMissing.length) return { done: 0, notFound: 0 };
  const found = []; // { id, entry }
  let next = 0, notFound = 0;
  const worker = async () => {
    while (next < missing.length && !FRI.stop) {
      const e = missing[next++];
      const id = await friFind(e);
      if (id && !found.some((x) => x.id === id)) found.push({ id, entry: e }); else if (!id) notFound++;
      FRI.note = `Ищу недостающее из списка канала: ${next} из ${missing.length}`;
      friPaint();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  // найденное должно быть загружено не раньше даты релиза (минус пара дней): иначе это старая песня с таким же названием
  FRI.note = 'Проверяю даты выхода найденного…';
  friPaint();
  const dates = {};
  const queue = [...found];
  const dateWorker = async () => {
    while (queue.length && !FRI.stop) {
      const chunk = queue.splice(0, 5).map((x) => x.id);
      try { Object.assign(dates, await SIMX.dates(chunk)); } catch { /* дата неизвестна */ }
    }
  };
  await Promise.all([dateWorker(), dateWorker(), dateWorker()]);
  const ids = [];
  for (const { id, entry } of found) {
    const min = new Date(entry.date); min.setDate(min.getDate() - 3);
    if (dates[id] && dates[id] >= friYmd(min)) ids.push(id); else notFound++;
  }
  let done = 0, total = ids.length;
  // альбомы: все треки альбома в этот же плейлист
  const albumUrls = []; let albumLost = 0;
  for (const e of albums) {
    if (FRI.stop) break;
    FRI.note = 'Ищу альбом: ' + e.artist + ' — ' + e.title; friPaint();
    const id = await friFindAlbum(e);
    if (id) { albumUrls.push({ url: 'https://www.youtube.com/playlist?list=' + id, key: albumKey(e) }); } else albumLost++;
  }
  notFound += albumLost;
  while (albumUrls.length && !FRI.stop) {
    const chunk = albumUrls.splice(0, 3);
    Object.assign(DL, { url: chunk.map((x) => x.url).join(' '), dest: p.id, mode: 0 });
    await dlStart();
    if (!DL.running) break;
    while (DL.running || DL.polling) { FRI.note = 'Качаю альбомы: треков ' + (done + DL.done); friPaint(); await simSleep(700); }
    done += DL.done;
    if (DL.done > 0) { // запоминаем альбомы только после успешной закачки
      for (const x of chunk) gotAlbums.push(x.key);
      localStorage.friAlbums = gotAlbums.filter(Boolean).slice(-300).join('|');
    }
  }
  while (ids.length && !FRI.stop) {
    const chunk = ids.splice(0, 50);
    Object.assign(DL, { url: `https://www.youtube.com/watch_videos?video_ids=${chunk.join('%2C')}`, dest: p.id, mode: 0 });
    await dlStart();
    if (!DL.running) break;
    while (DL.running || DL.polling) { FRI.note = `Докачиваю из списка канала: ${done + DL.done} из ${total}`; friPaint(); await simSleep(700); }
    done += DL.done;
  }
  return { done, notFound };
}

async function friDownload(src) {
  src = src === 'tg' ? 'tg' : 'spotify';
  if (!FRI.ok) return toast('Новинки качает программа для Windows');
  if (DL.running || SIM.downloading) return toast('Загрузчик занят: дождись окончания текущей загрузки');
  FRI.note = src === 'tg' ? 'Читаю Telegram-канал…' : '';
  friPaint();
  const links = await friLinks(src);
  if (src === 'tg' && !links.length && !FRI.texts.length) { FRI.note = ''; friPaint(); return toast('В канале пока нет свежего списка новинок'); }
  const name = friName();
  const p = playlists.find((x) => x.name === name && !isReader(x)) || await dlNewPlaylist(name);
  friRegister();
  FRI.busy = true;
  render();
  try {
    FRI.stop = false;
    FRI.note = '';
    let total = 0;
    if (links.length) {
      Object.assign(DL, { url: links.join(' '), dest: p.id, mode: 0 });
      await dlStart();
      while (DL.running || DL.polling) await simSleep(700);
      total = DL.done;
    }
    if (src === 'tg' && FRI.texts.length && !FRI.stop) {
      const r = await friExtras(p);
      total += r.done;
      FRI.note = r.done || r.notFound ? `Из списка канала докачано: ${r.done}${r.notFound ? `, не нашлось свежих версий на YouTube: ${r.notFound}` : ''}` : '';
    }
    if (total > 0) { localStorage.friDone = friKey(); toast(`Новинки скачаны: ${total}. Плейлист «${name}»`); }
  } finally {
    FRI.busy = false;
    render();
  }
}

// Плашка на главной: пятница, суббота и воскресенье, пока новинки не скачаны и плашку не закрыли
function friBanner() {
  const day = mskToday().getDay();
  if (!FRI.ok || ![5, 6, 0].includes(day) || friDone() || localStorage.friHide === friKey()) return null;
  return el('div', { className: 'dl-card fri-banner' },
    el('div', { className: 'title', textContent: 'Новинки пятницы' }),
    el('div', { className: 'sub', textContent: 'Вышли новые треки недели. Скачать их в отдельный плейлист?' }),
    el('div', { className: 'bar dl-bar' },
      el('button', { className: 'primary', textContent: FRI.busy ? 'Скачиваю…' : 'Выбрать новинки', disabled: FRI.busy, onclick: () => go({ name: 'similar' }) }),
      pill('Не сейчас', () => { localStorage.friHide = friKey(); render(); })));
}

// Исправление: убрать из плейлиста недели «не песни» (реакции, обзоры, подкасты, слишком длинные/короткие) и докачать всё, чего нет
async function friFix() {
  if (!FRI.ok) return toast('Новинки качает программа для Windows');
  if (FRI.busy || DL.running || SIM.downloading) return toast('Загрузчик занят: дождись окончания текущей загрузки');
  FRI.busy = true; FRI.note = 'Читаю список канала…'; render();
  try {
    FRI.stop = false;
    await friLinks('tg');
    if (!FRI.texts.length) { FRI.note = ''; return toast('В канале пока нет свежего списка новинок'); }
    const name = friName();
    const p = playlists.find((x) => x.name === name && !isReader(x)) || await dlNewPlaylist(name);
    friRegister();
    const wanted = friParse(FRI.texts).map((e) => simTitle(e.title));
    const bad = p.tracks.map((id) => byId(id)).filter((t) => t && (
      ((simNotSong.test(t.title + ' ' + (t.artist || '')) || simBadChannel.test(t.artist || '')) && !wanted.some((w) => w.length >= 4 && simTitle(t.title).includes(w) && !simNotSong.test(w)))
      || (t.duration && (t.duration < 45 || t.duration > 540))));
    if (bad.length) {
      const list = bad.slice(0, 8).map((t) => '• ' + t.title).join('\n') + (bad.length > 8 ? '\n… и ещё ' + (bad.length - 8) : '');
      if (!await ask('Заменить неправильные треки в «' + name + '» (' + bad.length + ')?\n' + list, '', false)) { FRI.note = ''; return; }
      for (const t of bad) { try { await removeTrack(t.id); } catch { /* уже удалён */ } }
    }
    FRI.note = 'Ищу недостающее…'; friPaint();
    const r = await friExtras(p);
    FRI.note = 'Заменено: ' + bad.length + ', докачано: ' + r.done + (r.notFound ? ', не нашлось свежих версий: ' + r.notFound : '');
    toast(FRI.note);
    if (r.done || bad.length) localStorage.friDone = friKey();
  } finally {
    FRI.busy = false;
    render();
  }
}

// Плейлисты «Новинки <дата>» попадают в «Скачанные подборки»: оттуда их можно удалить, оставив треки с сердечком
function friRegister() {
  let changed = false;
  for (const p of playlists) {
    if (isReader(p) || !/^Новинки \d/.test(p.name) || SIM.batches.some((b) => b.pid === p.id)) continue;
    SIM.batches.push({ pid: p.id, name: p.name, time: p.created || Date.now() });
    changed = true;
  }
  if (changed) simSaveBatches();
}

function friSwitch(key, text) {
  const box = el('input', { type: 'checkbox', checked: friOn(key), disabled: FRI.busy });
  box.onchange = () => { localStorage[key] = box.checked ? '1' : '0'; };
  return el('label', { className: 'switch' }, box, el('span', { textContent: text }));
}

function friCard() {
  if (!FRI.ok) return null;
  const links = el('textarea', { className: 'dl-input', rows: 2, value: localStorage.friLinks || '', disabled: FRI.busy,
    placeholder: 'Свои плейлисты новинок Spotify (необязательно, качаются кнопкой Spotify): ссылки через пробел' });
  links.oninput = () => { localStorage.friLinks = links.value; };
  const busy = FRI.busy || DL.running || SIM.downloading;
  return el('section', { className: 'dl-card' },
    el('h3', { textContent: 'Новинки пятницы' }),
    el('div', { className: 'hint', textContent: 'Выбери, какие новинки скачать. Всё попадёт в один плейлист «' + friName() + '». По пятницам, субботам и воскресеньям на главной появится напоминание.' }),
    el('button', { className: 'primary dl-go', textContent: FRI.busy ? 'Скачиваю новинки…' : 'Мировые и российские (Spotify)', disabled: busy, onclick: () => friDownload('spotify') }),
    el('div', { className: 'hint', textContent: 'Официальный «New Music Friday» и русский плейлист новинок Spotify, до ~200 треков.' }),
    el('button', { className: 'primary dl-go', textContent: 'Из Telegram (release_list)', disabled: busy, onclick: () => friDownload('tg') }),
    el('div', { className: 'hint', textContent: 'Свежий список недели из канала: рэп и русская музыка, треки ищутся на YouTube. Берётся только текущая неделя.' }),
    el('button', { className: 'pill dl-go', textContent: 'Докачать недостающее и заменить неправильные', disabled: busy, onclick: friFix }),
    el('div', { className: 'hint', textContent: 'Сверяет плейлист недели со списком канала: убирает реакции, обзоры и подкасты, докачивает то, чего ещё нет.' }),
    links,
    el('div', { id: 'fri-status', className: 'sub dl-status', textContent: FRI.note }),
    (FRI.busy || DL.running) && el('div', { className: 'dl-progress' }, el('div', { id: 'dl-fill', className: 'dl-fill busy' })),
    (FRI.busy || DL.running) && el('div', { id: 'dl-status', className: 'sub dl-status', textContent: dlStatusText() }));
}

(async () => {
  if (!DLX) return;
  try {
    FRI.ok = await DLX.available();
    if (FRI.ok) setTimeout(() => { try { render(); } catch { /* ещё не готово */ } }, 1500);
  } catch { /* без новинок */ }
})();
