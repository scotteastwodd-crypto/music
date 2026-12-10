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
  const name = fileNameFor(t, file);
  try {
    if (isAndroidApp()) {
      toast('Готовлю файл…');
      const path = await nativeTemp(file, name);
      await nativeTools('share', { path, mime: mimeFor(name, file), title: t.title });
      return;
    }
    // iPhone и Android в браузере: системное окно «Поделиться» (Telegram, AirDrop, «Сохранить в Файлы»…)
    let shared = new File([file], name, { type: mimeFor(name, file) });
    // .ogg у получателей с iPhone может не открыться — перегоняем в m4a, если телефон это умеет
    if (IOS && name.endsWith('.ogg')) shared = await toM4aForShare(shared) || shared;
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

async function toM4aForShare(file) {
  try {
    toast('Готовлю файл…');
    const pcm = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await (await playableFile(file)).arrayBuffer());
    const m4a = await toAac(pcm, 160, null);
    return m4a && new File([m4a], file.name.replace(/.ogg$/, '.m4a'), { type: 'audio/mp4' });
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
