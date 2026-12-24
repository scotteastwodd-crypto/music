'use strict';
// Перенос музыки из Telegram: пересылаешь треки своему боту, приложение забирает их оттуда.
// Бот только «почтовый ящик» у Telegram: сервер не нужен, токен хранится только на этом устройстве.

const TG_API = 'https://api.telegram.org';
const tgToken = () => (localStorage.tgToken || '').trim();
const TG_AUDIO = /\.(mp3|m4a|flac|ogg|opus|wav|aac)$/i;
let tgBusy = false;

async function tgCall(method, params = {}) {
  const res = await fetch(`${TG_API}/bot${tgToken()}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(params),
  });
  const json = await res.json().catch(() => ({}));
  if (!json.ok) throw new Error(json.description || `код ${res.status}`);
  return json.result;
}

// Что в сообщении можно добавить как музыку: { fileId, name, size } или null
function tgAudioOf(message) {
  const a = message.audio;
  if (a) {
    const ext = (a.file_name || '').match(/\.\w+$/)?.[0] || (a.mime_type === 'audio/mp4' ? '.m4a' : '.mp3');
    const named = a.performer && a.title ? `${a.performer} - ${a.title}${ext}` : '';
    return { fileId: a.file_id, name: a.file_name || named || `${a.title || 'track'}${ext}`, size: a.file_size || 0 };
  }
  const d = message.document;
  if (d && (String(d.mime_type || '').startsWith('audio/') || TG_AUDIO.test(d.file_name || ''))) {
    return { fileId: d.file_id, name: d.file_name || 'track.mp3', size: d.file_size || 0 };
  }
  return null;
}

async function tgFetchTracks(silent = false) {
  if (silent !== true) silent = false;
  if (tgBusy) return silent || toast('Уже забираю из Telegram');
  if (!tgToken()) return silent || toast('Сначала вставь токен бота');
  tgBusy = true;
  try {
    if (!silent) await tgCall('getMe').catch((e) => { throw new Error('токен не подошёл: ' + e.message); });
    let added = 0, tooBig = 0, failed = 0, offset = 0, seen = 0;
    const files = [];
    for (let round = 0; round < 30; round++) { // до 3000 сообщений за раз
      const updates = await tgCall('getUpdates', { offset, limit: 100, timeout: 0, allowed_updates: ['message'] });
      if (!updates.length) break;
      for (const u of updates) {
        offset = u.update_id + 1;
        const audio = u.message && tgAudioOf(u.message);
        if (!audio) continue;
        seen++;
        toast(`Telegram: скачиваю ${files.length + 1}…`); // если что-то пришло, показываем даже при автозаборе
        try {
          const info = await tgCall('getFile', { file_id: audio.fileId });
          const res = await fetch(`${TG_API}/file/bot${tgToken()}/${info.file_path}`);
          if (!res.ok) throw new Error('код ' + res.status);
          const blob = await res.blob();
          files.push(new File([blob], audio.name, { type: blob.type || 'audio/mpeg' }));
        } catch (e) {
          if (/too big/i.test(e.message)) tooBig++; else { failed++; console.error(e); }
        }
      }
    }
    if (files.length) {
      const before = tracks.length;
      await addFiles(files);
      added = Math.max(0, tracks.length - before);
    }
    // забранное подтверждаем, чтобы оно не пришло второй раз (offset уйдёт со следующим запросом)
    if (offset) await tgCall('getUpdates', { offset, limit: 1, timeout: 0 }).catch(() => {});
    if (!seen) return silent || toast('В Telegram нет новой музыки: перешли треки своему боту');
    toast(`Telegram: добавлено ${added || files.length}` + (tooBig ? `, слишком больших (>20 МБ): ${tooBig}` : '') + (failed ? `, не скачалось: ${failed}` : ''));
  } catch (e) {
    if (!silent) toast('Telegram: ' + e.message);
    else console.warn('Telegram:', e.message);
  } finally {
    tgBusy = false;
  }
}

// Отдельный экран «Музыка из Telegram» с пошаговой инструкцией (для устройств без загрузчика)
function telegramScreen() {
  const section = (title, ...children) => el('section', { className: 'dl-card' }, title && el('h3', { textContent: title }), ...children.filter(Boolean));
  const steps = ['В Telegram найди @BotFather и отправь ему /newbot.', 'Придумай боту любое имя. BotFather пришлёт длинный токен: скопируй его.', 'Вставь токен ниже (один раз).',
    'В чате с музыкой выдели много треков, нажми «Переслать» и выбери своего бота.', 'Вернись сюда и нажми «Забрать из Telegram»: треки добавятся в медиатеку.']
    .map((t, i) => el('li', { textContent: t }));
  const pc = el('input', { type: 'checkbox', checked: localStorage.hasPc === '1' });
  pc.onchange = () => { localStorage.hasPc = pc.checked ? '1' : '0'; };
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'home' })), el('h1', { textContent: 'Музыка из Telegram' })),
    section('Как перенести', el('ol', { className: 'tg-steps' }, ...steps)),
    telegramSection(section),
    isIOSDevice() && section('Чтобы музыка не пропала', el('div', { className: 'sub', textContent: 'На айфоне открой сайт в Safari, нажми «Поделиться» → «На экран «Домой»» и пользуйся приложением оттуда. И включи синхронизацию с Google Диском в настройках: Safari может стереть данные сайта, если его долго не открывать, а с Диска всё вернётся.' })),
    section('', el('label', { className: 'switch' }, pc, el('span', { textContent: 'У меня есть ПК с этим плеером (покажет «Скачать через ПК» на главной)' }))),
  ];
}

function telegramSection(section) {
  const input = el('input', { className: 'dl-key', type: 'password', value: localStorage.tgToken || '', placeholder: 'Токен бота (от @BotFather)', autocomplete: 'off' });
  input.oninput = () => { localStorage.tgToken = input.value.trim(); };
  return section('Музыка из Telegram', input,
    el('div', { className: 'bar' }, pill('Забрать из Telegram', tgFetchTracks)),
    el('div', { className: 'sub', textContent: 'Один раз: в Telegram открой @BotFather, отправь /newbot, придумай имя и вставь сюда выданный токен. Дальше: в чате с музыкой выдели много треков, нажми «Переслать» и выбери своего бота, потом здесь «Забрать из Telegram». Бот берёт файлы до 20 МБ, пересланное хранится у Telegram около суток. Токен лежит только на этом устройстве.' }));
}

const isIOSDevice = () => document.documentElement.classList.contains('ios') || /iPhone|iPad|iPod/.test(navigator.userAgent);

// Само: при открытии приложения и когда возвращаешься в него (если токен уже введён)
let tgLast = 0;
function tgAuto() {
  if (!tgToken() || document.hidden || !navigator.onLine || !db || Date.now() - tgLast < 60000) return;
  tgLast = Date.now();
  tgFetchTracks(true);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(tgAuto, 1500); });
setTimeout(tgAuto, 6000);
