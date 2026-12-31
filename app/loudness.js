'use strict';
// Громкость: выравнивание треков между собой, усиление выше обычного и басс. Файлы не меняются.

const TARGET_DB = -14; // «рекомендуемый» средний уровень
// Пока трек ещё не измерен, считаем его типичным современным треком (они громкие),
// чтобы после измерения громкость почти не менялась.
const TYPICAL_LEVEL = { db: -9, peak: 1 };
const BOOSTS = [[1, 'Обычная'], [1.8, 'Громко'], [3, 'Очень громко'], [5, 'Максимум']];
const BASSES = [[0, 'Выключен'], [3, '+3 дБ (чуть-чуть)'], [6, '+6 дБ (заметно)'], [9, '+9 дБ (мощно)'], [12, '+12 дБ (очень мощно)'], [15, '+15 дБ (максимум)']];
let boost = Number(localStorage.boost || 1);
let bass = Number(localStorage.bass || 0);
let userVolume = 0.8;
let graph = null; // Web Audio нужен, только когда громкость надо поднять выше 100% или включён басс

const normalizing = () => localStorage.normalize !== 'off';

// Средний уровень по блокам 0,4 с (тишину не считаем) и самый высокий пик.
function measure(buffer) {
  const size = Math.round(buffer.sampleRate * 0.4);
  const channels = [...Array(buffer.numberOfChannels)].map((_, i) => buffer.getChannelData(i));
  let sum = 0, blocks = 0, peak = 0;
  for (let at = 0; at < buffer.length; at += size) {
    const end = Math.min(at + size, buffer.length);
    let power = 0;
    for (const data of channels) {
      for (let i = at; i < end; i++) {
        const v = data[i];
        power += v * v;
        if (Math.abs(v) > peak) peak = Math.abs(v);
      }
    }
    power /= (end - at) * channels.length;
    if (power > 1e-5) { sum += power; blocks++; }
  }
  return { db: blocks ? 10 * Math.log10(sum / blocks) : TARGET_DB, peak: peak || 1 };
}

// То же самое, но кусками по ~8 мс с паузами — чтобы интерфейс не подвисал.
async function measureAsync(buffer) {
  const size = Math.round(buffer.sampleRate * 0.4);
  const channels = [...Array(buffer.numberOfChannels)].map((_, i) => buffer.getChannelData(i));
  let sum = 0, blocks = 0, peak = 0, started = performance.now();
  for (let at = 0; at < buffer.length; at += size) {
    const end = Math.min(at + size, buffer.length);
    let power = 0;
    for (const data of channels) {
      for (let i = at; i < end; i++) {
        const v = data[i];
        power += v * v;
        if (Math.abs(v) > peak) peak = Math.abs(v);
      }
    }
    power /= (end - at) * channels.length;
    if (power > 1e-5) { sum += power; blocks++; }
    if (performance.now() - started > 8) { await idle(); started = performance.now(); }
  }
  return { db: blocks ? 10 * Math.log10(sum / blocks) : TARGET_DB, peak: peak || 1 };
}

// Во сколько раз изменить громкость трека, чтобы он звучал как остальные.
function levelGain({ db, peak }) {
  const wanted = 10 ** ((TARGET_DB - db) / 20);
  // тихие треки поднимаем не выше, чем позволяет самый громкий момент
  return Math.max(0.2, Math.min(wanted, Math.max(1, 1 / peak), 3));
}

function applyVolume() {
  // на iPhone обработка вшивается в звук заранее (ios.js)
  if (IOS) return iosApplyVolume();
  const track = byId(current);
  const level = normalizing() ? levelGain(Number.isFinite(track?.level) ? track.level : TYPICAL_LEVEL) : 1; // у полной тишины уровень не число
  // поднятый басс добавляет громкости: немного убавляем общий уровень, чтобы не упираться в ограничитель
  const total = level * boost * eqHeadroom();
  if (!graph && (total > 1.001 || bass > 0 || sub > 0 || crossfadeSeconds() || eqOn())) buildGraph();
  if (!graph) {
    audio.volume = Math.min(1, userVolume * total);
    return;
  }
  audio.volume = 1;
  const { context, gain, low } = graph;
  graph.total = userVolume * total; // для плавного перехода: с какой громкостью доигрывает старый трек
  // меняем плавно: резкий скачок слышен как щелчок
  gain.gain.setTargetAtTime(userVolume * total, context.currentTime, 0.12);
  setBass(graph, context.currentTime);
  eqGains().forEach((g, i) => graph.eq[i].gain.setTargetAtTime(g, context.currentTime, 0.12));
  if (!audio.paused) context.resume();
}

// ---------- басс ----------
// Басс поднимаем ПОСЛЕ ограничителя: если до него, то на «Громко» ограничитель прижимает басс обратно
// и его не слышно. Середину при этом чуть убавляем, а пики мягко скругляем, чтобы не было треска.
// Мягкое скругление: до 0.8 звук не меняется, выше — плавно упирается в 1 (вход заранее делим на 2).
const SOFT_CLIP = (() => {
  const curve = new Float32Array(2049);
  for (let i = 0; i < curve.length; i++) {
    const v = (i / 1024 - 1) * 2;
    const a = Math.abs(v);
    curve[i] = a <= 0.8 ? v : Math.sign(v) * (0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2));
  }
  return curve;
})();
// Сабвуфер: звук делится на низ (ниже 80 Гц) и всё остальное фильтрами Линквица-Райли: они складываются обратно ровно, без провалов.
// Низ усиливается отдельно и мягко прижимается своим компрессором, середина и верх не меняются, поэтому искажений нет.
// Замерено на тонах: без сабвуфера характеристика плоская (0 дБ), «Мягкий» даёт +6 дБ на 30–50 Гц, гармоники ниже −60 дБ.
const SUBS = [[0, 'Выключен'], [1, 'Мягкий (+6 дБ глубже)'], [2, 'Средний (+9 дБ)'], [3, 'Мощный (до +12 дБ, как в машине)']];
let sub = Number(localStorage.sub || 0);
const SUB_GAIN = [0, 2, 2.8, 4]; // во сколько раз усиливается полоса ниже 80 Гц
const SUB_MAKEUP = 0.9; // компрессор сам добавляет около +1 дБ: убираем, чтобы без усиления было ровно 0 дБ
const SUB_HEADROOM = [0, 1.5, 2.5, 3.5]; // дБ запаса в общем звуке
// Сильное усиление громкости или баса: пики ловит общая защита на самом выходе, а не скругление баса — так нет хрипа
const loudMax = () => boost >= 3 || bass >= 12;
const softBass = () => bass > 0 && !loudMax();
const bassTrim = () => (bass ? 10 ** (-bass * 0.4 / 20) / (softBass() ? 2 : 1) : 1) * 10 ** (-SUB_HEADROOM[sub] / 20);

// Потолок: компрессор прижимает пики, мягкое скругление не даёт ни одному отсчёту выйти за 0,97
function peakGuard(context) {
  const input = context.createDynamicsCompressor();
  input.threshold.value = -1;
  input.knee.value = 0;
  input.ratio.value = 20;
  input.attack.value = 0.002;
  input.release.value = 0.1;
  const half = context.createGain(); // кривая скругления ждёт сигнал, заранее делённый на 2
  half.gain.value = boost >= 5 ? 0.65 : 0.5; // на «Максимуме» чуть плотнее прижимаемся к потолку
  const shape = context.createWaveShaper();
  shape.curve = SOFT_CLIP;
  const output = context.createGain();
  output.gain.value = 0.97;
  input.connect(half).connect(shape).connect(output);
  return { input, output, half };
}

function subStages(context) {
  // у фильтров низа и верха параметр Q задаётся в дБ: −3,01 дБ = чистый фильтр Баттерворта (двое подряд = Линквиц-Райли 24 дБ/окт)
  const filter = (type) => { const f = context.createBiquadFilter(); f.type = type; f.frequency.value = 80; f.Q.value = -3.0103; return f; };
  const input = context.createGain(), output = context.createGain();
  const delay = context.createDelay(0.02); // у компрессора своя задержка около 6 мс: такую же ставим верхней части, чтобы они сошлись по времени
  delay.delayTime.value = 0.006;
  input.connect(filter('highpass')).connect(filter('highpass')).connect(delay).connect(output);
  const low = context.createGain();
  low.gain.value = SUB_GAIN[sub] * SUB_MAKEUP;
  const comp = context.createDynamicsCompressor(); // держит только низ
  // медленные атака и спад: компрессор не «рубит» каждую волну баса, а мягко прижимает громкие места
  comp.threshold.value = -10;
  comp.knee.value = 20;
  comp.ratio.value = 4;
  comp.attack.value = 0.05;
  comp.release.value = 0.6;
  input.connect(filter('lowpass')).connect(filter('lowpass')).connect(low).connect(comp).connect(output);
  return { subIn: input, subOut: output, subLow: low };
}

// Страховка на самом выходе: сумма никогда не превысит потолок. Включается вместе с сабвуфером и при сильном усилении,
// без них звук идёт напрямую: лишний компрессор на слабых телефонах даёт шипение и треск.
function outputGuard(context) {
  const master = context.createGain();
  const guard = peakGuard(context);
  guard.output.connect(context.destination);
  let state = null;
  const route = () => {
    guard.half.gain.value = boost >= 5 ? 0.65 : 0.5;
    const on = !!sub || loudMax();
    if (on === state) return;
    state = on;
    master.disconnect();
    master.connect(on ? guard.input : context.destination);
  };
  route();
  return { master, route };
}

function setSub(g, at) {
  g.subLow.gain.setTargetAtTime(SUB_GAIN[sub] * SUB_MAKEUP, at, 0.12);
  if (!!sub !== !!g.subOn) { // выключен: цепочку обходим совсем, чтобы не тратить заряд
    if (sub) { g.limiter.disconnect(g.trim); g.limiter.connect(g.subIn); }
    else { g.limiter.disconnect(g.subIn); g.limiter.connect(g.trim); }
    g.subOn = !!sub;
  }
  g.route();
}

function bassStages(context) {
  const trim = context.createGain();
  trim.gain.value = bassTrim();
  const low = context.createBiquadFilter(); // всё, что ниже ~110 Гц
  low.type = 'lowshelf';
  low.frequency.value = 110;
  low.gain.value = bass;
  const clip = context.createWaveShaper();
  clip.oversample = '2x';
  clip.curve = softBass() ? SOFT_CLIP : null;
  return { trim, low, clip };
}

function setBass({ trim, low, clip }, at) {
  const curve = softBass() ? SOFT_CLIP : null;
  if (clip.curve === null ? curve !== null : curve === null) clip.curve = curve;
  trim.gain.setTargetAtTime(bassTrim(), at, 0.03);
  low.gain.setTargetAtTime(bass, at, 0.12);
  if (graph && graph.subIn) setSub(graph, at);
}

function buildGraph() {
  const context = new AudioContext({ latencyHint: 'playback' }); // большие буферы: на слабых телефонах меньше треска
  const gain = context.createGain();
  const { trim, low, clip } = bassStages(context);
  const mix = context.createGain(); // сюда приходят и этот трек, и уходящий при плавном переходе
  // ограничитель не даёт усиленному звуку превратиться в треск
  const limiter = context.createDynamicsCompressor();
  limiter.threshold.value = -2;
  limiter.knee.value = 4;
  limiter.ratio.value = 20;
  limiter.attack.value = 0.004;
  limiter.release.value = 0.25;
  const fade = context.createGain(); // плавный переход между треками (crossfade.js)
  const eq = eqFilters(context);
  context.createMediaElementSource(audio).connect(fade).connect(gain).connect(mix);
  const { subIn, subOut, subLow } = subStages(context);
  const { master, route } = outputGuard(context);
  eq.reduce((from, filter) => from.connect(filter), mix).connect(limiter);
  subOut.connect(trim); // после сабвуфера звук идёт дальше тем же путём, что и без него
  trim.connect(low).connect(clip).connect(master);
  if (sub) limiter.connect(subIn); else limiter.connect(trim);
  // после звонка или чужого видео система может приостановить звук: просыпаемся вместе с плеером
  context.onstatechange = () => { if (context.state !== 'running' && !audio.paused) context.resume().catch(() => {}); };
  graph = { context, gain, mix, trim, low, clip, fade, eq, total: 1, limiter, subIn, subLow, subOn: !!sub, route };
}

// Уровень громкости трека: считаем один раз и запоминаем (он синхронизируется на другие устройства).
const idle = () => new Promise((r) => setTimeout(r, 0));
async function measureTrack(id, file) {
  const track = byId(id);
  if (!track || track.level || !normalizing() || IOS) return;
  // на телефоне полный разбор файла во время музыки даёт хрип и треск в случайный момент: считаем только когда музыка стоит
  if (isAndroidApp() && !audio.paused) return;
  try {
    file = file || await done(store('files').get(id));
    if (!file) return;
    const pcm = await new OfflineAudioContext(2, 1, 22050).decodeAudioData(await file.arrayBuffer());
    await idle();
    track.level = await measureAsync(pcm);
    if (byId(id) !== track) return; // пока считали, трек удалили
    await done(store('tracks', 'readwrite').put(track)); // без отметки «изменён»: это не правка пользователя
    if (current === id) applyVolume();
  } catch (e) {
    console.error(e);
  }
}

// Измеряем заранее, чтобы громкость не менялась в начале трека:
// пока музыка играет — только следующий трек, на паузе — понемногу всё остальное.
let measuring = false;
// Когда человек последний раз трогал экран: фоновый разбор треков (громкость, тишина) идёт только в покое, иначе приложение лагает
let lastTouchAt = Date.now();
for (const name of ['pointerdown', 'touchstart', 'touchmove', 'wheel', 'keydown']) addEventListener(name, () => { lastTouchAt = Date.now(); }, { passive: true, capture: true });
const quietFor = (ms) => Date.now() - lastTouchAt > ms;
async function measureAhead() {
  if (measuring || !normalizing() || !db) return;
  if (isAndroidApp() && !audio.paused) return;
  if (!quietFor(audio.paused ? 30000 : 4000)) return;
  const next = plan[position + 1];
  const candidates = audio.paused ? tracks.filter((t) => !t.level && onDevice.has(t.id)).map((t) => t.id) : [next];
  const id = candidates.find((x) => x && byId(x) && !byId(x).level && onDevice.has(x));
  if (!id) return;
  measuring = true;
  try { await measureTrack(id); } finally { measuring = false; }
}
setInterval(() => { if (!document.hidden || !audio.paused) measureAhead(); }, 4000);

function boostSelect() {
  const select = $('#boost');
  select.replaceChildren(...BOOSTS.map(([value, text]) => el('option', { value, textContent: `🔊 ${text}` })));
  select.value = boost;
  select.onchange = () => {
    boost = Number(select.value);
    localStorage.boost = boost;
    applyVolume();
    if (boost > 1) toast('Долгое громкое прослушивание вредит слуху и динамикам');
  };
}

function bassSelect() {
  const select = el('select', { className: 'pill', title: 'Басс' },
    ...BASSES.map(([value, text]) => el('option', { value, textContent: `Басс: ${text}` })));
  select.value = bass;
  select.onchange = () => {
    bass = Number(select.value);
    localStorage.bass = bass;
    applyVolume();
    if (typeof syncQuickBass === 'function') syncQuickBass();
  };
  return select;
}

function subSelect() {
  if (IOS) return null; // на iPhone звук обрабатывается заранее, саб там недоступен
  const select = el('select', { className: 'pill', title: 'Сабвуфер: глубокий чистый низ без искажений' },
    ...SUBS.map(([value, text]) => el('option', { value, textContent: `Сабвуфер: ${text}` })));
  select.value = sub;
  select.onchange = () => {
    sub = Number(select.value);
    localStorage.sub = sub;
    applyVolume();
    if (sub) toast('Сабвуфер включён. Лучше слышно в наушниках и на колонках: динамик телефона глубокий бас не воспроизводит');
  };
  return select;
}

function normalizeSwitch() {
  const box = el('input', { type: 'checkbox', checked: normalizing() });
  box.onchange = () => {
    localStorage.normalize = box.checked ? 'on' : 'off';
    applyVolume();
  };
  return el('label', { className: 'switch' }, box, ' Выравнивать громкость (рекомендуется)');
}
