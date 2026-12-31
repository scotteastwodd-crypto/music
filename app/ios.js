'use strict';
// Всё, что нужно для iPhone и iPad (Safari и сайт на экране «Домой»).

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

if (IOS) document.documentElement.classList.add('ios');

// ---------- формат ----------
// Сжатые треки лежат в Ogg Opus, а Safari Ogg почти не понимает, хотя сам звук Opus играет внутри WebM.
// Поэтому перед проигрыванием перекладываем те же пакеты звука в WebM: без пересжатия, качество то же.
const probe = document.createElement('audio');
const needsWebm = () => localStorage.forceWebm === 'on'
  || (!probe.canPlayType('audio/ogg; codecs=opus') && !!probe.canPlayType('audio/webm; codecs=opus'));

async function playableFile(file) {
  if (!needsWebm()) return file;
  const start = new Uint8Array(await file.slice(0, 64).arrayBuffer());
  const isOgg = start[0] === 0x4f && start[1] === 0x67 && start[2] === 0x67 && start[3] === 0x53;
  if (!isOgg || !String.fromCharCode(...start.slice(28, 36)).startsWith('OpusHead')) return file;
  try {
    return oggToWebm(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    console.error('Не получилось переложить в WebM', e);
    return file;
  }
}

// Пакеты из страниц Ogg: сегменты по 255 байт склеиваются, пока не встретится короткий.
function oggPackets(bytes) {
  const packets = [];
  let part = [];
  for (let at = 0; at + 27 <= bytes.length;) {
    if (bytes[at] !== 0x4f || bytes[at + 1] !== 0x67 || bytes[at + 2] !== 0x67 || bytes[at + 3] !== 0x53) throw new Error('Повреждённый Ogg');
    const count = bytes[at + 26];
    const sizes = bytes.subarray(at + 27, at + 27 + count);
    let data = at + 27 + count;
    for (const size of sizes) {
      part.push(bytes.subarray(data, data + size));
      data += size;
      if (size < 255) {
        const length = part.reduce((sum, p) => sum + p.length, 0);
        const packet = new Uint8Array(length);
        let o = 0;
        for (const p of part) { packet.set(p, o); o += p.length; }
        packets.push(packet);
        part = [];
      }
    }
    at = data;
  }
  return packets;
}

// Сколько отсчётов (при 48 кГц) в пакете Opus — по его первому байту.
function opusSamples(packet) {
  const config = packet[0] >> 3;
  const frame = config < 12 ? [480, 960, 1920, 2880][config & 3]
    : config < 16 ? [480, 960][config & 1]
    : [120, 240, 480, 960][config & 3];
  const code = packet[0] & 3;
  const frames = code === 0 ? 1 : code < 3 ? 2 : (packet[1] & 0x3f);
  return frame * frames;
}

// ---------- WebM (Matroska) ----------
const ebmlId = (hex) => Uint8Array.from(hex.match(/../g), (h) => parseInt(h, 16));
function ebmlSize(n) {
  for (let length = 1; length <= 8; length++) {
    if (n < 2 ** (7 * length) - 1) {
      const out = new Uint8Array(length);
      let v = n;
      for (let i = length - 1; i >= 0; i--) { out[i] = v % 256; v = Math.floor(v / 256); }
      out[0] |= 0x80 >> (length - 1);
      return out;
    }
  }
  throw new Error('Слишком большой элемент');
}
const joinBytes = (parts) => {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
};
const element = (id, ...payload) => {
  const body = joinBytes(payload);
  return joinBytes([ebmlId(id), ebmlSize(body.length), body]);
};
const uint = (id, value, width = 0) => {
  const bytes = [];
  let v = value;
  do { bytes.unshift(v % 256); v = Math.floor(v / 256); } while (v > 0);
  while (bytes.length < width) bytes.unshift(0);
  return element(id, Uint8Array.from(bytes));
};
const float = (id, value) => {
  const b = new Uint8Array(8);
  new DataView(b.buffer).setFloat64(0, value);
  return element(id, b);
};
const text = (id, value) => element(id, new TextEncoder().encode(value));

function oggToWebm(bytes) {
  const packets = oggPackets(bytes);
  const head = packets[0];
  if (!head || String.fromCharCode(...head.slice(0, 8)) !== 'OpusHead') throw new Error('Это не Opus');
  return webmFromPackets(head, packets.slice(2).filter((p) => p.length));
}

function webmFromPackets(head, audioPackets) {
  const channels = head[9];
  const preSkip = head[10] | (head[11] << 8);

  // кластеры по ~5 секунд, у каждого блока время относительно начала кластера
  const clusters = [];
  let samples = 0, cluster = null;
  for (const packet of audioPackets) {
    const ms = Math.round(samples / 48);
    if (!cluster || ms - cluster.time >= 5000) {
      cluster = { time: ms, blocks: [] };
      clusters.push(cluster);
    }
    const header = new Uint8Array(4);
    header[0] = 0x81; // дорожка 1
    new DataView(header.buffer).setInt16(1, ms - cluster.time);
    header[3] = 0x80; // ключевой кадр
    cluster.blocks.push(element('A3', header, packet));
    samples += opusSamples(packet);
  }
  const duration = Math.max(0, (samples - preSkip) / 48);
  const clusterBytes = clusters.map((c) => element('1F43B675', uint('E7', c.time), ...c.blocks));

  const info = element('1549A966', uint('2AD7B1', 1000000), text('4D80', 'MyMusic'), text('5741', 'MyMusic'), float('4489', duration));
  const tracks = element('1654AE6B', element('AE',
    uint('D7', 1), uint('73C5', 1), uint('83', 2), text('86', 'A_OPUS'), element('63A2', head),
    uint('56AA', Math.round(preSkip / 48000 * 1e9)), uint('56BB', 80000000),
    element('E1', float('B5', 48000), uint('9F', channels))));
  // оглавление для перемотки: где начинается каждый кластер (числа фиксированной ширины, чтобы размер не зависел от них)
  const cuesFor = (positions) => element('1C53BB6B', ...clusters.map((c, i) => element('BB',
    uint('B3', c.time, 8), element('B7', uint('F7', 1), uint('F1', positions[i], 8)))));
  const before = info.length + tracks.length + cuesFor(clusters.map(() => 0)).length;
  const positions = [];
  let at = before;
  for (const c of clusterBytes) { positions.push(at); at += c.length; }
  const segment = element('18538067', info, tracks, cuesFor(positions), ...clusterBytes);
  const ebml = element('1A45DFA3', uint('4286', 1), uint('42F7', 1), uint('42F2', 4), uint('42F3', 8),
    text('4282', 'webm'), uint('4287', 4), uint('4285', 2));
  return new Blob([ebml, segment], { type: 'audio/webm' });
}

// ---------- первый звук ----------
// iPhone разрешает плееру звучать только после касания. Первое касание «разблокирует» плеер
// короткой тишиной, и дальше треки включаются, даже если файл готовится чуть дольше.
if (IOS) {
  const silence = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
  const unlock = () => {
    if (audio.getAttribute('src')) return;
    audio.src = silence;
    audio.play().then(() => { audio.pause(); audio.removeAttribute('src'); audio.load(); }).catch(() => {});
  };
  document.addEventListener('touchend', unlock, { once: true, capture: true });
}

// ---------- запросы к каталогу обложек на сайте ----------
// Каталог Deezer не отвечает страницам напрямую, но умеет отдавать ответ «через скрипт» (JSONP).
let jsonpCount = 0;
function jsonp(url) {
  return new Promise((ok, fail) => {
    const name = `deezerAnswer${Date.now()}${jsonpCount++}`;
    const script = document.createElement('script');
    const finish = () => { delete window[name]; script.remove(); clearTimeout(timer); };
    const timer = setTimeout(() => { finish(); fail(new Error('Нет ответа')); }, 15000);
    window[name] = (data) => { finish(); ok(data); };
    script.onerror = () => { finish(); fail(new Error('Нет связи')); };
    script.src = `${url}&output=jsonp&callback=${name}`;
    document.head.append(script);
  });
}

// ---------- звук на iPhone ----------
// Обработка звука в браузере iPhone останавливает музыку при блокировке экрана.
// Поэтому громкость, выравнивание и басс «вшиваем» в звук заранее, а играет обычный файл —
// как любая музыка: в фоне, на заблокированном экране, с кнопками в шторке.
const LONG_TRACK = 15 * 60; // длиннее — обрабатываем кусками (иначе не хватит памяти телефона)
const rendered = new Map(); // готовый звук: «трек|настройки» → файл
let renderedKey = ''; // какие настройки вшиты в то, что играет сейчас

const soundKey = (track) => {
  const level = normalizing() ? levelGain(track.level || TYPICAL_LEVEL) : 1;
  const total = level * boost * eqHeadroom();
  return { total, key: `${track.id}|${total.toFixed(3)}|${bass}|${eqSignature()}` };
};

// Файл для плеера: на iPhone — с обработкой, на остальных — как есть (для Safari — в WebM).
async function sourceFor(id, file) {
  if (!IOS || localStorage.iosRender === 'off') return playableFile(file);
  const track = byId(id);
  try {
    return await renderSound(track, file);
  } catch (e) {
    console.error('Не получилось обработать звук, играю как есть', e);
    return playableFile(file);
  }
}

async function renderSound(track, file) {
  let { total, key } = soundKey(track);
  if (rendered.has(key)) { renderedKey = key; return rendered.get(key); }
  const plain = await playableFile(file);
  if ((track.duration || 0) > LONG_TRACK) {
    // длинный микс: первые минуты обрабатываем сразу (секунда-две), остальное — пока играет
    const start = await prepareLong(track, file, key, true).catch(() => null);
    if (!longJobs.has(key)) prepareLong(track, file, key);
    if (start) { renderedKey = 'start:' + key; return start; }
    return plain;
  }
  const pcm = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await plain.arrayBuffer());
  if (!track.level) { // заодно измеряем громкость — пригодится и на других устройствах
    track.level = measure(pcm);
    if (byId(track.id) === track) await done(store('tracks', 'readwrite').put(track));
    ({ total, key } = soundKey(track));
  }
  if (Math.abs(total - 1) < 0.01 && !bass && !eqOn()) { renderedKey = key; return plain; }

  const out = toWav(await processPcm(pcm, total));
  rendered.set(key, out);
  // держим в памяти: играющий, два следующих и предыдущий
  while (rendered.size > 4) rendered.delete(rendered.keys().next().value);
  renderedKey = key;
  return out;
}

// Громкость, басс и ограничитель — тот же звук, что на компьютере.
async function processPcm(pcm, total) {
  const context = new OfflineAudioContext(pcm.numberOfChannels, pcm.length, pcm.sampleRate);
  const source = context.createBufferSource();
  source.buffer = pcm;
  const gain = context.createGain();
  gain.gain.value = total;
  const chain = [gain, ...(eqOn() ? eqFilters(context) : [])];
  if (total > 1.001 || bass > 0 || eqOn()) { // тот же ограничитель, что на компьютере: громко, но без треска
    const limiter = context.createDynamicsCompressor();
    limiter.threshold.value = -2;
    limiter.knee.value = 4;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.25;
    chain.push(limiter);
  }
  if (bass > 0) { // басс после ограничителя, как на компьютере
    const { trim, low, clip } = bassStages(context);
    chain.push(trim, low, clip);
  }
  let last = chain.reduce((from, to) => from.connect(to), source);
  if (loudMax()) { const guard = peakGuard(context); last.connect(guard.input); last = guard.output; }
  last.connect(context.destination);
  source.start();
  return context.startRendering();
}

// Звук → WAV 16 бит: его iPhone играет сам, без браузерной обработки.
function toWav(buffer) {
  return new Blob([wavHeader(buffer.numberOfChannels, buffer.length, buffer.sampleRate), pcm16(buffer)], { type: 'audio/wav' });
}

function wavHeader(channels, length, rate) {
  const out = new DataView(new ArrayBuffer(44));
  const word = (at, s) => [...s].forEach((c, i) => out.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF'); out.setUint32(4, 36 + length * channels * 2, true); word(8, 'WAVE'); word(12, 'fmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, channels, true);
  out.setUint32(24, rate, true); out.setUint32(28, rate * channels * 2, true); out.setUint16(32, channels * 2, true); out.setUint16(34, 16, true);
  word(36, 'data'); out.setUint32(40, length * channels * 2, true);
  return out.buffer;
}

// Звук → 16 бит; from/count — какую часть взять.
function pcm16(buffer, from = 0, count = buffer.length - from) {
  const channels = buffer.numberOfChannels;
  const out = new Int16Array(count * channels);
  const data = [...Array(channels)].map((_, c) => buffer.getChannelData(c));
  let at = 0;
  for (let i = from; i < from + count; i++) {
    for (let c = 0; c < channels; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]));
      out[at++] = v < 0 ? v * 0x8000 : v * 0x7fff;
    }
  }
  return out;
}


// Поменяли громкость или басс во время трека: пересчитываем звук и продолжаем с того же места.
let reworking = null;
function iosApplyVolume() {
  const track = byId(current);
  if (!track || notLoaded() || soundKey(track).key === renderedKey) return;
  clearTimeout(reworking);
  reworking = setTimeout(async () => {
    const id = current;
    const file = await done(store('files').get(id));
    if (!file || id !== current) return;
    const out = await sourceFor(id, file);
    if (id !== current) return;
    swapSource(out, renderedKey);
  }, 120);
}

// Пока играет трек, заранее готовим два следующих и предыдущий:
// тогда «вперёд» и «назад» с заблокированного экрана срабатывают сразу.
let preparing = false;
const upcoming = () => [...new Set([userQueue[0], userQueue[1], plan[position + 1], plan[position + 2], played[played.length - 1]])]
  .map(byId).filter((t) => t && t.id !== current && onDevice.has(t.id) && (t.duration || 0) <= LONG_TRACK);
setInterval(async () => {
  if (!IOS || preparing || audio.paused || !db) return;
  const next = upcoming().find((t) => !rendered.has(soundKey(t).key));
  if (!next) return;
  preparing = true;
  try {
    const file = await done(store('files').get(next.id));
    const keep = renderedKey;
    if (file) await renderSound(next, file);
    renderedKey = keep; // играет всё ещё текущий трек
  } catch (e) {
    console.warn(e);
  } finally {
    preparing = false;
  }
}, 3000);

// ---------- подсказка «поставь на экран Домой» ----------
// Пока сайт открыт во вкладке Safari, iPhone может со временем стереть музыку. С иконки — не стирает.
function iosInstallHint() {
  if (!IOS || navigator.standalone || localStorage.iosHintClosed) return null;
  const box = el('div', { className: 'ios-hint' },
    el('b', { textContent: 'Поставь приложение на экран «Домой»' }),
    el('ol', {},
      el('li', { textContent: 'Нажми внизу Safari кнопку «Поделиться» (квадрат со стрелкой вверх).' }),
      el('li', { textContent: 'Выбери «На экран Домой» → «Добавить».' }),
      el('li', { textContent: 'Дальше открывай музыку с этой иконки.' })),
    el('div', { className: 'sub', textContent: 'Так музыка не сотрётся, работает без интернета и играет при заблокированном экране. Не открывай в режиме «Частный доступ».' }),
    el('div', { className: 'sub', textContent: 'Важно: если удалить иконку, iPhone удалит и музыку из приложения. Чтобы её не потерять, войди через Google — копия будет на твоём Диске.' }));
  box.append(el('button', { className: 'pill', textContent: 'Понятно', onclick: () => { localStorage.iosHintClosed = '1'; box.remove(); } }));
  return box;
}

// ---------- свайп «назад» ----------
// В приложении с экрана «Домой» у iPhone нет жеста «назад»: делаем свой — провести от левого края вправо.
if (IOS) {
  let start = null;
  document.addEventListener('touchstart', (e) => {
    const t = e.touches[0];
    start = e.touches.length === 1 && t.clientX < 24 ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x, dy = Math.abs(t.clientY - start.y);
    start = null;
    if (dx > 70 && dy < dx * 0.6) window.handleBack?.();
  }, { passive: true });
}

// ---------- длинные миксы кусками ----------
// Целиком часовой микс в память телефона не влезет. Режем его на куски по минуте,
// каждый распаковываем, обрабатываем и сразу сжимаем обратно в 16 бит — в памяти держится только один кусок.
// На стыках берём полсекунды «разгона» из предыдущего куска, чтобы не было щелчков.
const longJobs = new Set();
const PIECE = 48000 * 60; // минута
const WARM = 24000; // полсекунды перед куском

async function prepareLong(track, file, key, quick = false) {
  if (!quick) longJobs.add(key);
  try {
    const start = new Uint8Array(await file.slice(0, 64).arrayBuffer());
    if (String.fromCharCode(...start.slice(0, 4)) !== 'OggS') return; // кусками умеем только наши сжатые треки
    const packets = oggPackets(new Uint8Array(await file.arrayBuffer()));
    const head = packets[0];
    const audioPackets = packets.slice(2).filter((p) => p.length);
    const sizes = audioPackets.map(opusSamples);
    const preSkip = head[10] | (head[11] << 8);
    const noSkip = head.slice();
    noSkip[10] = 0; noSkip[11] = 0;

    // куски: [первый пакет с разгоном, первый «свой» пакет, конец]
    const pieces = [];
    for (let i = 0, filled = 0, begin = 0; i < audioPackets.length; i++) {
      filled += sizes[i];
      if (filled >= PIECE || i === audioPackets.length - 1) {
        let warm = begin, got = 0;
        while (warm > 0 && got < WARM) got += sizes[--warm];
        pieces.push({ warm, begin, end: i + 1 });
        begin = i + 1;
        filled = 0;
      }
    }
    const decodePiece = async ({ warm, begin, end }, first) => {
      const webm = webmFromPackets(first ? head : noSkip, audioPackets.slice(warm, end));
      const pcm = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await webm.arrayBuffer());
      let own = sizes.slice(begin, end).reduce((s, n) => s + n, 0) - (first ? preSkip : 0);
      own = Math.min(own, pcm.length);
      return { pcm, from: pcm.length - own, own };
    };

    if (quick) { // начало трека: первые две минуты
      const first = pieces.slice(0, 2);
      const decoded = [];
      for (const [n, piece] of first.entries()) decoded.push(await decodePiece(piece, n === 0));
      let level = track.level;
      if (!level) { // громкость пока не знаем — оцениваем по началу
        let power = 0, blocks = 0, peak = 0;
        for (const { pcm, from, own } of decoded) { const p = measurePart(pcm, from, own); power += p.power; blocks += p.blocks; peak = Math.max(peak, p.peak); }
        level = { db: blocks ? 10 * Math.log10(power / blocks) : TARGET_DB, peak: peak || 1 };
      }
      const total = soundKey({ ...track, level }).total;
      if (Math.abs(total - 1) < 0.01 && !bass && !eqOn()) return null;
      const parts = [];
      let length = 0;
      for (const { pcm, from, own } of decoded) { parts.push(new Blob([pcm16(await processPcm(pcm, total), from, own)])); length += own; }
      return new Blob([wavHeader(2, length, 48000), ...parts], { type: 'audio/wav' });
    }

    // 1) громкость трека, если ещё не измерена
    if (!track.level) {
      let power = 0, blocks = 0, peak = 0;
      for (const [n, piece] of pieces.entries()) {
        const { pcm, from, own } = await decodePiece(piece, n === 0);
        const part = measurePart(pcm, from, own);
        power += part.power; blocks += part.blocks; peak = Math.max(peak, part.peak);
      }
      track.level = { db: blocks ? 10 * Math.log10(power / blocks) : TARGET_DB, peak: peak || 1 };
      if (byId(track.id) === track) await done(store('tracks', 'readwrite').put(track));
    }
    const { total, key: wanted } = soundKey(track);
    if (Math.abs(total - 1) < 0.01 && !bass && !eqOn()) return;

    // 2) обработка по кускам
    const parts = [];
    let length = 0;
    for (const [n, piece] of pieces.entries()) {
      if (current !== track.id) return; // переключили трек — бросаем
      const { pcm, from, own } = await decodePiece(piece, n === 0);
      const done16 = pcm16(await processPcm(pcm, total), from, own);
      parts.push(new Blob([done16])); // кусок уходит из памяти страницы
      length += own;
    }
    const out = new Blob([wavHeader(2, length, 48000), ...parts], { type: 'audio/wav' });
    for (const k of [...rendered.keys()]) rendered.delete(k); // большой файл — остальное выбрасываем
    rendered.set(wanted, out);
    if (current === track.id && soundKey(track).key === wanted) swapSource(out, wanted);
  } catch (e) {
    console.warn('Длинный трек не обработался, играет как есть', e);
  } finally {
    if (!quick) longJobs.delete(key);
  }
}

// Начало длинного микса доиграло, а весь он ещё обрабатывается: продолжаем без обработки, не переходя к следующему.
function longStillCooking() {
  if (!IOS || !renderedKey.startsWith('start:')) return false;
  const track = byId(current);
  if (!track || audio.currentTime >= (track.duration || 0) - 2) return false;
  const at = audio.currentTime;
  done(store('files').get(current)).then(playableFile).then((plain) => {
    swapSource(plain, 'plain:' + current);
    audio.currentTime = at;
    audio.play().catch(() => {});
  });
  return true;
}

// Средняя громкость куска (как measure, но для части записи и с суммами, чтобы сложить куски).
function measurePart(buffer, from, count) {
  const size = 19200; // 0,4 с
  const channels = [...Array(buffer.numberOfChannels)].map((_, i) => buffer.getChannelData(i));
  let power = 0, blocks = 0, peak = 0;
  for (let at = from; at < from + count; at += size) {
    const end = Math.min(at + size, from + count);
    let sum = 0;
    for (const data of channels) {
      for (let i = at; i < end; i++) {
        const v = data[i];
        sum += v * v;
        if (Math.abs(v) > peak) peak = Math.abs(v);
      }
    }
    sum /= (end - at) * channels.length;
    if (sum > 1e-5) { power += sum; blocks++; }
  }
  return { power, blocks, peak };
}

// Подменяет звук у играющего трека, не сбивая место.
function swapSource(out, key) {
  const at = audio.currentTime, wasPlaying = !audio.paused;
  if (audio.src.startsWith('blob:')) URL.revokeObjectURL(audio.src);
  audio.src = URL.createObjectURL(out);
  audio.currentTime = at;
  renderedKey = key;
  if (wasPlaying) audio.play().catch(() => {});
}

// Музыка на iPhone не глохнет от беззвучного режима и ведёт себя как плеер, а не как звук игры.
if (IOS && navigator.audioSession) {
  try { navigator.audioSession.type = 'playback'; } catch { /* старый iOS */ }
}
