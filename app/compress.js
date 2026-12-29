'use strict';
// Сжатие средствами браузера (WebCodecs): Opus в файле Ogg, а где Opus нет (iPhone) — AAC в файле m4a.

const CRC = new Uint32Array(256).map((_, i) => {
  let r = i << 24;
  for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
  return r >>> 0;
});

function oggPage(packets, granule, serial, sequence, flags) {
  const lacing = [];
  for (const p of packets) {
    for (let n = p.length; n >= 255; n -= 255) lacing.push(255);
    lacing.push(p.length % 255);
  }
  const body = packets.reduce((sum, p) => sum + p.length, 0);
  const page = new Uint8Array(27 + lacing.length + body);
  const view = new DataView(page.buffer);
  page.set([0x4f, 0x67, 0x67, 0x53, 0, flags]); // "OggS"
  view.setBigUint64(6, BigInt(granule), true);
  view.setUint32(14, serial, true);
  view.setUint32(18, sequence, true);
  page[26] = lacing.length;
  page.set(lacing, 27);
  let at = 27 + lacing.length;
  for (const p of packets) { page.set(p, at); at += p.length; }
  let crc = 0;
  for (const byte of page) crc = ((crc << 8) ^ CRC[(crc >>> 24) ^ byte]) >>> 0;
  view.setUint32(22, crc, true);
  return page;
}

function opusHead(channels) {
  const head = new Uint8Array(19);
  head.set(new TextEncoder().encode('OpusHead'));
  const view = new DataView(head.buffer);
  head[8] = 1;
  head[9] = channels;
  view.setUint16(10, 312, true); // стандартная задержка кодировщика
  view.setUint32(12, 48000, true);
  return head;
}

// Возвращает Blob с Opus или null, если этот файл сжать нельзя.
async function toOpus(file, kbps) {
  if (!window.AudioEncoder) return null;
  // декодируем сразу в 48 кГц — это родная частота Opus
  let pcm = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await file.arrayBuffer());
  if (pcm.numberOfChannels > 2) pcm = await toStereo(pcm); // например, 5.1 из видео
  const channels = pcm.numberOfChannels;
  const level = measure(pcm); // громкость трека: для выравнивания, чтобы не измерять потом

  const config = { codec: 'opus', sampleRate: 48000, numberOfChannels: channels, bitrate: kbps * 1000, opus: { application: 'audio', signal: 'music', complexity: 10, frameDuration: 20000 } }; // режим «музыка» и лучший разбор: чище звук при том же размере
  // Opus умеют не все браузеры (например, Safari на iPhone) — тогда сжимаем в AAC, родной формат Apple
  if (localStorage.forceAac === 'on' || !(await AudioEncoder.isConfigSupported(config)).supported) return toAac(pcm, kbps, level);

  // в конец добавляем немного тишины, чтобы задержка кодировщика не срезала хвост трека
  const { packets, description } = await encodePcm(pcm, config, 4800);
  let head = description;
  head = head || opusHead(channels);
  const preSkip = head[10] | (head[11] << 8);
  const end = preSkip + pcm.length;
  const tags = new Uint8Array(16);
  tags.set(new TextEncoder().encode('OpusTags'));

  const serial = crypto.getRandomValues(new Uint32Array(1))[0];
  const pages = [oggPage([head], 0, serial, 0, 2), oggPage([tags], 0, serial, 1, 0)];
  let granule = 0;
  for (let i = 0; i < packets.length; i += 50) {
    const group = packets.slice(i, i + 50);
    granule += group.reduce((sum, p) => sum + p.samples, 0);
    const last = i + 50 >= packets.length;
    pages.push(oggPage(group.map((p) => p.data), last ? Math.min(granule, end) : granule, serial, pages.length, last ? 4 : 0));
  }
  return Object.assign(new Blob(pages, { type: 'audio/ogg' }), { level });
}

// Прогоняет звук через кодировщик браузера; tail — сколько тишины добавить в конце.
async function encodePcm(pcm, config, tail) {
  const channels = pcm.numberOfChannels;
  const packets = [];
  let description = null;
  let failure = null;
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      const extra = meta?.decoderConfig?.description;
      if (extra && !description) description = new Uint8Array(extra.slice ? extra.slice(0) : extra.buffer.slice(0));
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      packets.push({ data, samples: Math.round((chunk.duration || 20000) * 0.048) });
    },
    error: (e) => { failure = e; },
  });
  encoder.configure(config);
  const total = pcm.length + tail;
  for (let at = 0; at < total; at += 4800) {
    const frames = Math.min(4800, total - at);
    const data = new Float32Array(frames * channels);
    for (let c = 0; c < channels; c++) data.set(pcm.getChannelData(c).subarray(at, Math.min(at + frames, pcm.length)), c * frames);
    const chunk = new AudioData({
      format: 'f32-planar', sampleRate: 48000, numberOfChannels: channels,
      numberOfFrames: frames, timestamp: Math.round(at / 0.048), data,
    });
    encoder.encode(chunk);
    chunk.close();
    // без пауз через setTimeout: в свёрнутой вкладке браузер растягивает их до секунды
    if (failure) throw failure;
  }
  await encoder.flush();
  encoder.close();
  if (failure) throw failure;
  return { packets, description };
}

// ---------- AAC в файле m4a ----------
async function toAac(pcm, kbps, level, tags) {
  const channels = pcm.numberOfChannels;
  const config = { codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: channels, bitrate: Math.max(96, kbps) * 1000, aac: { format: 'aac' } };
  if (!(await AudioEncoder.isConfigSupported(config)).supported) return null;
  const { packets, description } = await encodePcm(pcm, config, 2048);
  // настройки звука для проигрывателя (AudioSpecificConfig): AAC-LC, 48 кГц, число каналов
  const asc = description?.length ? description : Uint8Array.of(0x11, 0x80 | (channels << 3));
  return Object.assign(new Blob([mp4Audio(packets.map((p) => p.data), asc, channels, pcm.length, tags)], { type: 'audio/mp4' }), { level });
}

// Минимальный файл MP4 со звуком: описание (moov) в начале, чтобы перемотка работала сразу.
function mp4Audio(frames, asc, channels, length, tags) {
  const u8 = (...b) => Uint8Array.from(b);
  const u16 = (n) => u8(n >> 8 & 255, n & 255);
  const u32 = (n) => u8(n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255);
  const join = (parts) => {
    const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
    let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  };
  const box = (type, ...parts) => {
    const body = join(parts);
    return join([u32(body.length + 8), typeof type === 'string' ? new TextEncoder().encode(type) : type, body]);
  };
  const full = (type, version, flags, ...parts) => box(type, u8(version, flags >> 16 & 255, flags >> 8 & 255, flags & 255), ...parts);
  const zeros = (n) => new Uint8Array(n);
  const matrix = join([u32(0x10000), u32(0), u32(0), u32(0), u32(0x10000), u32(0), u32(0), u32(0), u32(0x40000000)]);
  const rate = 48000;
  const total = frames.length * 1024;
  const seconds = length / rate;
  const descriptor = (tag, ...parts) => { const body = join(parts); return join([u8(tag, body.length), body]); };
  const esds = full('esds', 0, 0, descriptor(3, u16(1), u8(0),
    descriptor(4, u8(0x40, 0x15), u8(0, 0, 0), u32(0), u32(0), descriptor(5, asc)),
    descriptor(6, u8(2))));
  const stsd = full('stsd', 0, 0, u32(1), box('mp4a', zeros(6), u16(1), zeros(8), u16(channels), u16(16), zeros(4), u32(rate * 65536), esds));
  const build = (offset) => {
    const stbl = box('stbl', stsd,
      full('stts', 0, 0, u32(1), u32(frames.length), u32(1024)),
      full('stsc', 0, 0, u32(1), u32(1), u32(frames.length), u32(1)),
      full('stsz', 0, 0, u32(0), u32(frames.length), ...frames.map((f) => u32(f.length))),
      full('stco', 0, 0, u32(1), u32(offset)));
    const minf = box('minf', full('smhd', 0, 0, zeros(4)), box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))), stbl);
    const mdia = box('mdia',
      full('mdhd', 0, 0, u32(0), u32(0), u32(rate), u32(total), u16(0x55c4), u16(0)),
      full('hdlr', 0, 0, u32(0), new TextEncoder().encode('soun'), zeros(12), u8(0)), minf);
    const ms = Math.round(seconds * 1000);
    const trak = box('trak', full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(ms), zeros(8), u16(0), u16(0), u16(0x100), u16(0), matrix, u32(0), u32(0)), mdia);
    return box('moov', full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(ms), u32(0x10000), u16(0x100), zeros(10), matrix, zeros(24), u32(2)), trak, ...udta());
  };
  function udta() {
    if (!tags) return [];
    const item = (name, kind, bytes) => box(name, box('data', u32(kind), u32(0), bytes));
    const text = (str) => new TextEncoder().encode(String(str));
    const list = [
      tags.title && item(u8(0xa9, 0x6e, 0x61, 0x6d), 1, text(tags.title)), // ©nam
      tags.artist && item(u8(0xa9, 0x41, 0x52, 0x54), 1, text(tags.artist)), // ©ART
      tags.album && item(u8(0xa9, 0x61, 0x6c, 0x62), 1, text(tags.album)), // ©alb
      tags.cover && item('covr', tags.coverPng ? 14 : 13, tags.cover),
    ].filter(Boolean);
    if (!list.length) return [];
    return [box('udta', full('meta', 0, 0, full('hdlr', 0, 0, u32(0), text('mdir'), text('appl'), zeros(9)), box('ilst', ...list)))];
  }
  const ftyp = box('ftyp', new TextEncoder().encode('M4A '), u32(0), new TextEncoder().encode('M4A mp42isom'));
  const size = build(0).length;
  const moov = build(ftyp.length + size + 8);
  return join([ftyp, moov, u32(frames.reduce((s, f) => s + f.length, 0) + 8), new TextEncoder().encode('mdat'), ...frames]);
}

async function toStereo(pcm) {
  const mix = new OfflineAudioContext(2, pcm.length, pcm.sampleRate);
  const source = mix.createBufferSource();
  source.buffer = pcm;
  source.connect(mix.destination);
  source.start();
  return mix.startRendering();
}
