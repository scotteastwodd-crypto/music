'use strict';
// Сжатие в Opus средствами браузера (WebCodecs) и упаковка в файл Ogg.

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

  const config = { codec: 'opus', sampleRate: 48000, numberOfChannels: channels, bitrate: kbps * 1000 };
  if (!(await AudioEncoder.isConfigSupported(config)).supported) return null;

  const packets = [];
  let head = null;
  let failure = null;
  const encoder = new AudioEncoder({
    output: (chunk, meta) => {
      const description = meta?.decoderConfig?.description;
      if (description && !head) head = new Uint8Array(description.slice(0));
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      packets.push({ data, samples: Math.round((chunk.duration || 20000) * 0.048) });
    },
    error: (e) => { failure = e; },
  });
  encoder.configure(config);

  // в конец добавляем немного тишины, чтобы задержка кодировщика не срезала хвост трека
  const total = pcm.length + 4800;
  for (let at = 0; at < total; at += 4800) {
    const frames = Math.min(4800, total - at);
    const data = new Float32Array(frames * channels);
    for (let c = 0; c < channels; c++) data.set(pcm.getChannelData(c).subarray(at, at + frames), c * frames);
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

async function toStereo(pcm) {
  const mix = new OfflineAudioContext(2, pcm.length, pcm.sampleRate);
  const source = mix.createBufferSource();
  source.buffer = pcm;
  source.connect(mix.destination);
  source.start();
  return mix.startRendering();
}
