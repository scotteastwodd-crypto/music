'use strict';
// Где лежит музыка: на устройстве, на Диске или и там и там. Настройка своя на каждом устройстве.

const STORAGE_MODES = [
  ['both', 'И на устройстве, и на Диске', 'Всё играет без интернета, а на Диске лежит запасная копия. Советую.'],
  ['space', 'Экономить место', 'Музыка хранится на Диске. Трек скачивается, когда ты его включаешь или нажимаешь «Скачать».'],
  ['local', 'Только на этом устройстве', 'На Диск ничего не отправляется и между устройствами не переносится. Если потеряешь устройство, музыка пропадёт.'],
];

function storageMode() {
  const saved = localStorage.storageMode;
  if (STORAGE_MODES.some(([id]) => id === saved)) return saved;
  return localStorage.autoDownload === 'off' ? 'space' : 'both'; // настройка из прошлых версий
}
const autoDownload = () => storageMode() === 'both';
const autoSync = () => storageMode() !== 'local';

// Треки, которые человек сам убрал с устройства: автоматически обратно не скачиваем.
const offloadedKey = () => `${deletedKey}:offloaded`;
const offloaded = () => new Set(JSON.parse(localStorage[offloadedKey()] || '[]'));
function setOffloaded(id, value) {
  const list = offloaded();
  if (value === list.has(id)) return;
  list[value ? 'add' : 'delete'](id);
  localStorage[offloadedKey()] = JSON.stringify([...list]);
}
const wanted = () => {
  const skip = offloaded();
  return tracks.map((t) => t.id).filter((id) => !skip.has(id));
};

// Убирает файлы с устройства. Только те, что точно лежат на Диске целиком.
async function removeCopies(ids, remote = drive) {
  const files = await remote.list();
  let count = 0, freed = 0, kept = 0;
  for (const id of ids) {
    const blob = await done(store('files').get(id));
    if (!blob) continue;
    const copy = files.find((f) => f.appProperties?.kind === 'audio' && f.appProperties?.trackId === id);
    if (!copy || Number(copy.size) !== blob.size) { kept++; continue; }
    await done(store('files', 'readwrite').delete(id));
    onDevice.delete(id);
    setOffloaded(id, true);
    count++;
    freed += blob.size;
  }
  return { count, freed, kept };
}

async function removeFromDevice(ids) {
  const here = ids.filter((id) => onDevice.has(id));
  if (!here.length) return toast('На устройстве и так нет этих файлов');
  const what = here.length === 1 ? `«${byId(here[0]).title}»` : `треки (${here.length})`;
  if (!await ask(`Убрать ${what} с этого устройства? На Диске они останутся, но без интернета играть не будут.`, '', false)) return;
  await withDrive(async () => {
    toast('Проверяю копии на Диске…');
    const { count, freed, kept } = await removeCopies(here);
    render();
    toast(`Убрано: ${count}, освободилось ${mb(freed)}` + (kept ? `. Оставлено ${kept}: их копии ещё нет на Диске, сначала синхронизируй` : ''));
  });
}

function setStorageMode(mode) {
  localStorage.storageMode = mode;
  if (mode === 'both') localStorage.removeItem(offloadedKey()); // снова хотим всё на устройстве
  render();
  const away = tracks.filter((t) => !onDevice.has(t.id)).length;
  if (mode === 'local' && away) toast(`${away} тр. сейчас только на Диске. Нажми «Скачать всё», чтобы они были на устройстве`);
  if (mode !== 'local') scheduleSync(500);
}

// Весь раздел настроек про хранение в одном месте.
function storageSection() {
  const mode = storageMode();
  const here = tracks.filter((t) => onDevice.has(t.id));
  const away = tracks.length - here.length;
  const size = here.reduce((sum, t) => sum + storedSize(t), 0);
  const choice = ([id, name, text]) => {
    const radio = el('input', { type: 'radio', name: 'storage', checked: id === mode });
    radio.onchange = () => setStorageMode(id);
    return el('label', { className: 'choice' + (id === mode ? ' active' : '') }, radio,
      el('div', {}, el('b', { textContent: name }), el('div', { className: 'hint', textContent: text })));
  };
  const note = (text) => el('div', { className: 'hint', textContent: text });
  const signedOut = window.desktop && !account;
  return el('section', {}, ...[
    el('h3', { textContent: 'Где хранить музыку' }),
    googleWhy(!localStorage.driveUsed && !(window.desktop && account)),
    note(`На этом устройстве: ${here.length} из ${tracks.length} тр., ${mb(size)}` + (away ? `. Только на Диске: ${away}` : '')),
    signedOut && note('Вход в Google не выполнен: сейчас вся музыка только на этом устройстве.'),
    ...STORAGE_MODES.map(choice),
    mode !== 'local' && syncButton(),
    mode !== 'local' && window.desktop && !signedOut && lastSynced(),
    away > 0 && offlineButton(tracks.map((t) => t.id)),
    mode !== 'local' && !signedOut && here.length > 0 && pill('Освободить место на устройстве', () => removeFromDevice(here.map((t) => t.id))),
    el('details', {},
      el('summary', { textContent: 'Как это работает' }),
      el('ul', {}, ...[
        'Значок ⬇ у трека значит, что он лежит на устройстве и играет без интернета.',
        'Убрать один трек с устройства или скачать обратно: нажми «⋯» у трека.',
        '«Убрать с устройства» освобождает место, на Диске трек остаётся.',
        '«Удалить везде» убирает трек из приложения, с Диска и с других устройств после синхронизации.',
        'Плейлисты переносятся между устройствами, пока не выбрано «Только на этом устройстве».',
        'То, что уже загружено на Диск, при смене режима там остаётся.',
        'Диск твой личный: другие люди твою музыку не видят.',
      ].map((text) => el('li', { textContent: text })))),
  ].filter(Boolean));
}

// Простое объяснение, зачем вообще входить через Google. Пока вход не выполнен — открыто сразу.
function googleWhy(open = false) {
  const point = (title, text) => el('li', {}, el('b', { textContent: title }), ` ${text}`);
  return el('details', { className: 'google-why', open },
    el('summary', { textContent: 'Зачем входить через Google и нужно ли это тебе' }),
    el('p', { textContent: 'Без входа всё работает: можно добавлять треки, делать плейлисты и слушать без интернета. Вход нужен только для своей копии музыки в Google Диске.' }),
    el('ul', {},
      point('Музыка на всех устройствах.', 'Добавил трек на компьютере — он появится на телефоне. Плейлисты тоже.'),
      point('Не потеряешь музыку.', 'Сломался или потерялся телефон — вошёл на новом, и всё вернулось.'),
      point('Место на телефоне.', 'Треки можно держать только на Диске и скачивать, когда нужны.'),
      point('Это бесплатно.', 'У каждого Google-аккаунта 15 ГБ на Диске — это примерно 3–4 тысячи сжатых треков.')),
    el('p', { textContent: 'Что видит приложение: только свои файлы на твоём Диске. Твои фото, документы и почту — нет. Пароль ты вводишь на странице Google, приложение его не получает. Другие люди твою музыку не видят.' }),
    el('p', { textContent: 'Не нужно входить, если слушаешь на одном устройстве и не боишься его потерять.' }),
    IOS && el('p', { className: 'ios-note', textContent: 'На iPhone вход в Google действует около часа — так Google устроил для сайтов. Приложение само продлевает его, когда ты его открываешь. Если вход всё-таки слетел, ничего страшного: музыка играет и без него. Google нужен только для синхронизации — просто нажми «Синхронизировать», и приложение снова войдёт (обычно одним нажатием, без пароля).' }));
}
