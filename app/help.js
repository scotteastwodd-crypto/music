// Понятные сообщения о поломках и самопроверка: «что случилось» и «что делать» вместо технических ошибок.
const HELP_RULES = [
  [/failed to fetch|networkerror|load failed|network request failed|err_internet|offline/i, 'Нет связи с интернетом или сервер не отвечает.', 'Проверь интернет и повтори. Если интернет есть, сервер мог временно лечь: попробуй через пару минут.'],
  [/quotaexceeded|quota|storage is full|disk is full|not enough space/i, 'Память приложения закончилась.', 'Открой «Настройки» → «Сжать уже добавленные» или удали лишние треки. На iPhone добавь сайт на экран «Домой»: так лимит больше.'],
  [/invalid_grant|token.*(expired|invalid|revoked)|401|unauthorized|sign.?in required/i, 'Вход в Google устарел.', 'Открой «Настройки» и войди в аккаунт заново. Музыка на устройстве не пропадёт.'],
  [/403|forbidden|access denied|insufficient/i, 'Нет доступа к файлам Google Диска.', 'Войди заново и разреши доступ к Диску, когда Google спросит.'],
  [/\bcode 404\b|код 404|not found/i, 'Файла уже нет на сервере.', 'Для Telegram: файлы в боте хранятся недолго. Перешли трек боту ещё раз.'],
  [/код 429|429|too many/i, 'Слишком много запросов за короткое время.', 'Подожди 5–10 минут и повтори.'],
  [/conflict|webhook is active/i, 'Telegram подключён сразу двумя способами.', 'Очисти поле токена в «Telegram» (оно не нужно) и нажми «Подключить Telegram».'],
  [/decodeaudiodata|unable to decode|notsupportederror|media_err/i, 'Этот файл не получилось воспроизвести.', 'Возможно, он повреждён. Скачай трек заново или удали его.'],
];
const HELP_NOISE = /resizeobserver|script error|aborterror|play\(\) request|notallowederror|the user aborted|loading chunk|serviceworker|cancel/i;

function explainError(raw) {
  const text = String(raw?.message || raw || '');
  for (const [re, what, fix] of HELP_RULES) if (re.test(text)) return { what, fix };
  return null;
}

let helpLast = 0, helpUnknownLast = 0;
function helpReport(raw) {
  const text = String(raw?.message || raw || '');
  if (!text || HELP_NOISE.test(text)) return;
  const hit = explainError(text);
  const now = Date.now();
  if (hit) {
    if (now - helpLast < 15000) return;
    helpLast = now; toast(`${hit.what} ${hit.fix}`);
  } else {
    console.warn('Необработанная ошибка:', raw);
    if (now - helpUnknownLast < 60000) return;
    helpUnknownLast = now;
    toast('Что-то пошло не так. Закрой и открой приложение; если повторяется: «Настройки» → «Диагностика» покажет, что не так.');
  }
}
window.addEventListener('unhandledrejection', (e) => helpReport(e.reason));
window.addEventListener('error', (e) => helpReport(e.error || e.message));

// ---------- Экран «Диагностика» ----------
async function runChecks() {
  const rows = [];
  const add = (ok, title, text, fix) => rows.push({ ok, title, text, fix });
  add(navigator.onLine, 'Интернет', navigator.onLine ? 'Подключение есть.' : 'Нет интернета.', navigator.onLine ? null : { text: 'Включи Wi-Fi или мобильный интернет: без него не работают бот, Диск и загрузки.' });
  // память и защита от очистки
  try {
    const est = await navigator.storage.estimate();
    const used = est.usage || 0, quota = est.quota || 0, pct = quota ? Math.round(used / quota * 100) : 0;
    const mb = (n) => Math.round(n / 1048576);
    add(pct < 90, 'Память приложения', `Занято ${mb(used)} МБ из ${mb(quota)} МБ (${pct}%).`, pct < 90 ? null : { text: 'Почти заполнена: сожми или удали ненужные треки.' });
    const persisted = await navigator.storage.persisted?.();
    if (persisted === false) add(false, 'Защита от очистки', 'Браузер может стереть музыку, если не хватит места или сайт долго не открывали.', { text: 'Нажми кнопку: попросим браузер не стирать данные.', label: 'Защитить', run: async () => { const ok = await navigator.storage.persist(); toast(ok ? 'Готово: данные защищены' : 'Браузер отказал. Добавь сайт на экран «Домой» и попробуй снова'); render(); } });
    else if (persisted) add(true, 'Защита от очистки', 'Данные защищены от автоматической очистки.');
  } catch { add(true, 'Память приложения', 'Проверить не удалось (не критично).'); }
  // айфон: не с экрана «Домой»
  if (typeof iosHomeHint === 'function' && iosHomeHint()) add(false, 'Экран «Домой»', 'Плеер открыт во вкладке Safari: данные могут стереться.', { text: '«Поделиться» → «На экран «Домой»», и открывай оттуда.' });
  // бот Telegram
  if (typeof tgShared === 'function' && tgShared()) {
    try {
      const r = await fetch(tgSharedUrl('status'), { cache: 'no-store' });
      const j = await r.json();
      add(r.ok, 'Бот Telegram', r.ok ? (j.paired ? 'Работает, Telegram подключён.' : 'Бот работает, но Telegram не подключён к плееру.') : 'Бот ответил ошибкой.', j.paired ? null : { text: 'Нажми «Подключить Telegram» и «Старт» в боте.', label: 'Открыть', run: () => go({ name: 'telegram' }) });
      const hs = j.health;
      if (hs && Date.now() - hs.at < 6 * 3600e3) {
        const l = hs.link || {};
        if (l.token === 'bad') add(false, 'Токен бота', 'Telegram не принимает токен бота (его мог сбросить @BotFather).', { text: '@BotFather → /mybots → твой бот → API Token. Потом запусти «ввести токен.cmd» в папке telegram-bot и вставь новый токен.' });
        else if (l.hook === 'bad') add(false, 'Связь бота с Telegram', 'Бот не получает сообщения: ' + (l.note || 'адрес не задан') + '.', { text: 'Запусти «выложить бота.cmd» в папке telegram-bot и открой адрес бота с «/setup/» и секретом из webhook-secret.txt.' });
        else if (l.hook === 'healed') add(true, 'Связь бота с Telegram', 'Слетала (' + (l.note || 'причина неизвестна') + '), бот переподключился сам.');
        const down = (hs.sources || []).filter((x) => !x.ok).map((x) => x.name);
        if (down.length) add(false, 'Источники музыки у бота', 'Не отвечают: ' + down.join(', ') + '.', { text: down.includes('SoundCloud') ? 'Бот сам получит новый ключ при следующем запросе. Если через час не починится, напиши Claude: «бот не ищет».' : 'Обычно временно: основной поиск работает.' });
      }
    } catch { add(false, 'Бот Telegram', 'Бот не отвечает.', { text: 'Проверь интернет. Если интернет есть, сервер бота временно недоступен: повтори позже.' }); }
  }
  // Google
  try {
    const t = JSON.parse(localStorage.googleToken || '{}');
    if (t.token) add(!t.tokenUntil || t.tokenUntil > Date.now(), 'Вход в Google', (!t.tokenUntil || t.tokenUntil > Date.now()) ? 'Вход выполнен.' : 'Вход устарел.', (!t.tokenUntil || t.tokenUntil > Date.now()) ? null : { text: 'Открой «Настройки» и войди в аккаунт заново.', label: 'Настройки', run: () => go({ name: 'settings' }) });
  } catch { /* нет входа: не ошибка */ }
  // загрузчик
  try { if (typeof DLX !== 'undefined') { const ok = await DLX.available(); add(!!ok, 'Загрузчик', ok ? 'Установлен.' : 'Не найден.', ok ? null : { text: 'В этой версии приложения загрузчика нет (например, в сборке для друзей). Скачивание доступно в версии для ПК или в APK.' }); } } catch { /* не критично */ }
  // база данных (там вся музыка): пробная запись и чтение
  try {
    const ok = await new Promise((resolve) => {
      const rq = indexedDB.open('mm-probe', 1);
      rq.onupgradeneeded = () => rq.result.createObjectStore('p');
      rq.onerror = () => resolve(false);
      rq.onsuccess = () => {
        const d = rq.result, tx = d.transaction('p', 'readwrite');
        tx.objectStore('p').put(1, 'k');
        tx.oncomplete = () => { d.close(); indexedDB.deleteDatabase('mm-probe'); resolve(true); };
        tx.onerror = tx.onabort = () => { d.close(); resolve(false); };
      };
    });
    add(ok, 'База данных', ok ? 'Читает и пишет.' : 'Не получилось записать в хранилище браузера.', ok ? null : { text: 'Закрой и открой приложение. Если не помогло: освободи память телефона/диска (хранилище переполнено или закрыто режимом «Инкогнито»).', label: 'Перезапустить', run: () => location.reload() });
  } catch { add(false, 'База данных', 'Хранилище недоступно.', { text: 'Открой приложение не в режиме «Инкогнито» и не в приватной вкладке.' }); }
  // звук: после звонка или чужого видео система может его приостановить
  if (typeof graph !== 'undefined' && graph && graph.context) {
    const run = graph.context.state === 'running' || audio.paused;
    add(run, 'Звуковой движок', run ? 'Работает.' : 'Приостановлен системой, звука не будет.', run ? null : { text: 'Нажми кнопку: звук включится снова.', label: 'Включить звук', run: async () => { await graph.context.resume(); render(); toast('Звук включён'); } });
  }
  // версия программы
  try {
    const rel = await (await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store' })).json();
    const latest = String(rel.tag_name || '').replace(/^v/i, '');
    if (latest && isNewer(latest, APP_VERSION)) {
      add(false, 'Версия программы', `Есть новая версия ${latest}, у тебя ${APP_VERSION}. Старая может не знать про новые исправления.`, window.desktop?.applyUpdate
        ? { text: 'Нажми кнопку: программа скачает обновление и перезапустится сама.', label: 'Обновить', run: async () => { await checkUpdate(); if (newVersion) await installDesktopUpdate(); else toast('Обновление ещё готовится, попробуй через пару минут'); } }
        : isAndroidApp()
        ? { text: 'Нажми кнопку: скачается обновление, потом открой файл и подтверди установку.', label: 'Обновить', run: () => { const apk = (rel.assets || []).find((a) => /\.apk$/i.test(a.name)); window.open(apk ? apk.browser_download_url : rel.html_url, '_blank'); } }
        : { text: 'Нажми кнопку: страница перезагрузится с последней версией (для программы на ПК скачай новую с сайта).', label: 'Обновить', run: async () => { try { for (const k of await caches.keys()) await caches.delete(k); for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister(); } catch { /* не критично */ } location.reload(); } });
    } else add(true, 'Версия программы', `Последняя: ${APP_VERSION}.`);
  } catch { /* нет связи с GitHub: не критично, «Интернет» уже показан */ }
  return rows;
}

function diagScreen() {
  const list = el('div', { className: 'dl-card' }, el('div', { className: 'sub', textContent: 'Проверяю…' }));
  const draw = async () => {
    const rows = await runChecks();
    list.replaceChildren(...rows.map((r) => el('div', { className: 'diag-row' },
      el('b', { textContent: (r.ok ? '✓ ' : '⚠ ') + r.title, style: `color:${r.ok ? '#4ade80' : '#fb923c'}` }),
      el('div', { className: 'sub', textContent: r.text }),
      r.fix && el('div', { className: 'sub', textContent: 'Что делать: ' + r.fix.text }),
      r.fix?.run && el('div', { className: 'bar' }, pill(r.fix.label || 'Исправить', r.fix.run)))));
    const bad = rows.filter((r) => !r.ok).length;
    list.append(el('div', { className: 'sub', style: 'padding:12px 16px', textContent: bad ? `Нужно внимания: ${bad}.` : 'Всё в порядке.' }));
    // всё, что программа умеет починить сама, одной кнопкой
    const fixable = rows.filter((r) => !r.ok && r.fix?.run);
    if (fixable.length > 1) list.append(el('div', { className: 'bar' }, pill('Исправить всё, что можно', async () => {
      for (const r of fixable) { try { await r.fix.run(); } catch (e) { console.warn(e); } }
      toast('Готово. Проверяю ещё раз'); draw();
    })));
  };
  draw();
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'settings' })), el('h1', { textContent: 'Диагностика' })),
    list,
    el('div', { className: 'bar', style: 'margin-bottom:24px' }, pill('Проверить снова', () => { list.replaceChildren(el('div', { className: 'sub', textContent: 'Проверяю…' })); draw(); })),
  ];
}

// ---------- Резерв настроек и плейлистов одним файлом (без музыки) ----------
const SECRET_KEYS = /token|secret|tgPair|spId|spSecret|dlJob|googleToken|iosHint/i;
async function saveSettingsBackup() {
  const settings = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (!SECRET_KEYS.test(k)) settings[k] = localStorage.getItem(k); }
  const data = {
    app: 'MyMusic', kind: 'settings', version: APP_VERSION, date: new Date().toISOString(),
    playlists: playlists.map((p) => ({ id: p.id, name: p.name, tracks: p.tracks, created: p.created, pinned: p.pinned })),
    liked: tracks.filter((t) => t.liked).map((t) => t.id),
    names: Object.fromEntries(tracks.map((t) => [t.id, `${t.artist} — ${t.title}`])),
    settings,
  };
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  await deliverFile(blob, `MyMusic настройки ${new Date().toISOString().slice(0, 10)}.json`, true);
  toast('Готово: настройки, плейлисты и лайки сохранены в файл (музыки в нём нет)');
}
function restoreSettingsBackup() {
  const input = el('input', { type: 'file', accept: '.json,application/json' });
  input.onchange = async () => {
    try {
      const data = JSON.parse(await input.files[0].text());
      if (data.kind !== 'settings') return toast('Это не файл настроек MyMusic');
      for (const [k, v] of Object.entries(data.settings || {})) if (!SECRET_KEYS.test(k)) localStorage.setItem(k, v);
      let addedLists = 0, liked = 0;
      for (const sp of data.playlists || []) {
        let p = playlists.find((x) => x.id === sp.id);
        if (!p) { p = { id: sp.id, name: sp.name, tracks: [], created: sp.created || Date.now(), ...(sp.pinned && { pinned: true }) }; playlists.push(p); addedLists++; }
        const fresh = (sp.tracks || []).filter((id) => !p.tracks.includes(id));
        if (fresh.length) { p.tracks.push(...fresh); }
        await savePlaylist(p);
      }
      for (const id of data.liked || []) { const t = byId(id); if (t && !t.liked) { t.liked = true; await saveTrack(t); liked++; } }
      render();
      toast(`Вернул: плейлистов ${addedLists}, лайков ${liked}. Настройки применятся после перезапуска`);
    } catch (e) { toast('Не получилось прочитать файл настроек'); console.warn(e); }
  };
  input.click();
}

// ---------- «Что нового» ----------
const CHANGELOG = {
  '1.84': ['Перетащи трек из списка на плейлист слева, и он добавится (ПК); в поиске найденные буквы выделены; быстрее и легче: список больше не перерисовывается при смене трека, меньше записей на диск, анимации замирают в простое'],
  '1.85': ['В полном плеере на телефоне громкость слева, басс справа, всё помещается на экране; при свайпе обложки больше не появляется ложная ошибка воспроизведения'],
  '1.86': ['Анимированный эквалайзер за плеером; красивая шкала громкости вместо надписи и подсказка времени при перемотке — вид зависит от темы; на ПК своя верхняя панель и рамка окна под каждую тему с лёгкой анимацией'],
  '1.87': ['Исправлено: эквалайзер на ПК рисовался на всё окно, теперь только внутри нижней панели плеера'],
  '1.88': ['Эквалайзер в настройках оживает: каждая полоса светится по реальному уровню звука; убрана бегущая рамка окна на ПК'],
  '1.89': ['Убраны полосы-эквалайзер за плеером; анимированный эквалайзер остался в настройках'],
  '1.90': ['ПК: кнопки окна вписаны в верхнюю панель, вместо точек логотип программы, рамка окна вернулась'],
  '1.91': ['Выровнены надписи и отступы: строка «Треков: N» под заголовком, значения статистики не переносятся, нижняя панель не слипается в средних окнах (планшет, узкое окно ПК), одинаковый шрифт у громкости и басса'],
  '1.92': ['ПК: громкость и басс в одной плашке под тему, ровно друг под другом; в очереди поиск, заголовки и треки на одной линии'],
  '1.93': ['Убрана всплывающая плашка при смене громкости; кнопки громкости и басса тонируются цветом темы'],
  '1.94': ['Настройки: разделы сворачиваются и есть поиск; новый раздел «Вид» (компактный список на ПК, размер интерфейса); длинные названия в плеере плавно бегут; размытая обложка в полном плеере на телефоне; плавная смена темы; убран лишний код анимации — приложение легче'],
  '1.95': ['Красивые заглушки для пустых мест с кнопкой; скелетон при запуске; полосы прокрутки и слайдеры перемотки и громкости в цвет темы; уведомления в стиле темы со значком и полоской времени'],
  '1.96': ['Сабвуфер в настройках (раздел «Звук»): отдельная чистая полоса глубокого баса ниже 80 Гц, три уровня, без искажений середины и верха'],
  '1.97': ['Перепроверка всех обложек с каталогом (свои, выбранные вручную, не трогает); проверка треков теперь находит версии с цензурой и заменяет их оригиналом без цензуры'],
  '1.98': ['Диагностика проверяет больше: базу данных, звуковой движок, версию программы и связь бота с Telegram, и кнопкой «Исправить всё» чинит что может; бот сам переподключается к Telegram, если связь слетела, а если не может, пишет причину и что делать; «Осталось» в очереди стоит в одну линию с заголовками'],
  '1.99': ['Программа на ПК и установщики теперь обновляются сами: кнопка «⬆ Обновить» на главной и в настройках скачивает маленькое обновление (около 1 МБ), проверяет его и перезапускается; музыка и настройки не трогаются'],
  '2.0': ['Версия 2.0: ПК-версия обновляется сама кнопкой «⬆ Обновить», APK по-прежнему обновляется кнопкой с подтверждением установки; остальное без изменений'],
  '2.1': ['Сабвуфер переделан и замерен на тонах: низ делится кроссовером и усиливается отдельно (+6 / +9 / до +12 дБ), середина и верх не меняются, искажений нет; перепроверка обложек теперь замечает и другие цвета, а не только рисунок'],
  '2.2': ['Бот: песню, которую он сам нашёл и прислал, добавляет в плеер только после вопроса (если плеер подключён к Telegram); без подключения просто присылает; пересланное тобой по-прежнему добавляется само','Звук: убрал лишний компрессор из обычного пути звука и включил режим больших буферов — на телефонах меньше шипения и треска','Вид: убрал моё лишнее изменение списка эквалайзера на телефоне'],
  '2.3': ['Телефон: главная причина хрипа и треска в случайный момент — фоновый разбор громкости следующего трека во время музыки; теперь на телефоне он идёт только когда музыка стоит'],
  '2.4': ['Телефон: убрана розовая рамка вокруг окна и верхняя панель с иконкой — они остаются только в ПК-версии; вместе с рамкой уходит её постоянная анимация, из-за которой кнопки подвисали'],
  '2.5': ['Ускорение: на телефоне живой фон рисуется вчетверо меньшим холстом, реже и только когда не нажимаешь кнопки; фоновые анимации на телефоне выключены; обложка для шторки уведомлений уменьшается перед отправкой (раньше уходил оригинал на несколько мегабайт — отсюда подвисания при смене трека); на ПК и в вебе фон рисуется реже'],
  '2.6': ['Темы снова плавные и чёткие: вернул полное разрешение и частоту кадров живого фона, он больше не замирает при нажатиях'],
  '1.83': ['Свайп влево и вправо по плееру (мини и большому) надёжнее переключает треки'],
  '1.82': ['Время под курсором на полосе перемотки (ПК); Ctrl+A выбирает все треки; длительность списков в часах; в очереди видно, сколько осталось играть; проценты при скачивании из Telegram; в большом плеере экран не гаснет, пока играет музыка'],
  '1.81': ['В меню трека: «Скопировать Артист — Название»; в большом плеере обложка едет за пальцем, свайп по экрану листает треки; место в треке сохраняется каждые 5 секунд; продолжить с другого устройства предлагается быстрее'],
  '1.80': ['Колесо над полосой перемотки листает трек; плавное затухание и нарастание при паузе и старте; долгое нажатие на трек в списке открывает меню (телефон); значок звука выключает звук; басс в большом плеере на телефоне; на ПК громкость запоминается для разных выходов звука; двойной клик по обложке на ПК ставит лайк'],
  '1.79': ['Усиление и басс стоят друг над другом, громкость на прежнем месте'],
  '1.78': ['Быстрый басс рядом с громкостью стал компактным и больше не выталкивает ползунок громкости'],
  '1.77': ['На ПК громкость регулируется колесом мыши над плеером; рядом с громкостью появился быстрый выбор басса'],
  '1.76': ['Если плеер открыт и на телефоне, и на ПК, трек от бота скачивается только на одном устройстве, а не дважды'],
  '1.75': ['Музыка от бота приходит в плеер за пару секунд (опрос каждые 4 секунды, зависшие загрузки больше не блокируют); меньше лагов: фоновый разбор треков идёт только когда не пользуешься приложением'],
  '1.74': ['Удобства: нажми на время справа — покажется сколько осталось; двойной тап по обложке — в любимые; свайп по мини-плееру — следующий и прошлый трек; на ПК клавиши L (любимое), M (без звука), Q (очередь) и название трека в заголовке окна'],
  '1.73': ['Плеер на весь экран в телефоне как в Spotify: «Из плейлиста» сверху (нажми — откроется плейлист), три точки с настройками трека, любимое справа от названия, «Отправить файлом» и очередь внизу, свайп по обложке — следующий и прошлый трек'],
  '1.72': ['Отправка трека файлом с телефона: Telegram больше не принимает его за голосовое сообщение (m4a и ogg уходят как mp3)'],
  '1.71': ['Исправлено: музыка и мини-плеер пропадали посреди трека, когда хозяин общего плейлиста убирал играющий трек'],
  '1.70': ['Новинки: альбом помечается скачанным только после удачной закачки'],
  '1.69': ['Новинки: отсеиваются клипы и «official video», когда ищется песня'],
  '1.68': ['Новинки: альбомы и EP из списка канала качаются целиком, все треки альбома идут в плейлист недели'],
  '1.67': ['Новинки: кнопка «Докачать недостающее и заменить неправильные» (убирает реакции и обзоры из плейлиста недели, докачивает то, чего нет)'],
  '1.66': ['Новинки и поиск версий: отсеиваются реакции, обзоры, разборы, подкасты, фристайлы и ролики длиннее 9 минут или короче 45 секунд'],
  '1.65': ['Исправлена ошибка 1.64: на главной «Что-то пошло не так» (пропала функция даты по МСК)'],
  '1.64': ['Новинки пятницы: две кнопки — «Мировые и российские (Spotify)» и «Из Telegram (release_list)», выбираешь сам'],
  '1.63': ['Исправлено: новинки не скачивались, если у свежего списка канала ещё нет плейлиста Spotify (теперь качаются по тексту списка)'],
  '1.62': ['Новинки пятницы: качается только список текущей недели, прошлые недели и старые плейлисты канала не берутся'],
  '1.61': ['Плашка «Новинки пятницы» на главной: исправлены отступы'],
  '1.60': ['Новинки пятницы переключаются в 00:00 по Москве (у тебя 23:00) — само подстраивается под часовой пояс'],
  '1.59': ['Если нет сети, трек из поиска встаёт в очередь и скачивается сам', 'Бот: список «что не нашлось» (/missing) и сторож, который предупредит, если поиск сломается'],
  '1.58': ['Поиск в интернете прямо из плеера: найти песню и добавить одной кнопкой', 'Подписка бота на твоих любимых артистов одной кнопкой', 'Бот понимает ссылки на видео и плейлисты YouTube'],
  '1.57': ['Музыка из бота появляется в плеере сама, за несколько секунд', 'Обложки песен из Telegram теперь переносятся', 'Поправлен вид экрана диагностики'],
  '1.56': ['Загрузчик в телефоне ищет оригиналы без цензуры на SoundCloud', 'Не качает ремиксы, концерты и клипы', 'Бот: ссылки Spotify, автоматическое сообщение о новинках в 00:00 по Москве'],
  '1.55': ['Бот: новинки по жанрам (/new), подписки на артистов (/follow), выбор mp3 или m4a (/format)', 'Резервная копия настроек и плейлистов одним небольшим файлом', 'Этот экран «Что нового» после обновления'],
  '1.54': ['Если что-то сломалось, приложение объяснит что и подскажет, как исправить', 'Новый раздел «Диагностика» в настройках'],
  '1.53': ['Подсказка для iPhone про экран «Домой»', 'Бот: один чат Telegram можно подключить к нескольким устройствам'],
  '1.52': ['Выбор плейлиста заранее для музыки из Telegram', 'Ручное подключение Telegram, если кнопка не открылась'],
};
function showWhatsNew(force) {
  const items = CHANGELOG[APP_VERSION];
  if (!items) return;
  const dialog = el('dialog', { className: 'where' });
  dialog.append(el('p', { textContent: `Что нового в версии ${APP_VERSION}` }),
    el('ul', { className: 'tg-steps' }, ...items.map((t) => el('li', { textContent: t }))),
    el('div', { className: 'options' }, el('button', { className: 'option accent', textContent: 'Понятно', onclick: () => dialog.close() })));
  dialog.onclose = () => setTimeout(() => dialog.remove(), 300);
  document.body.append(dialog); dialog.showModal();
}
setTimeout(() => {
  try {
    if (localStorage.seenVersion !== APP_VERSION) {
      const fresh = !localStorage.seenVersion && !tracks.length; // первая установка: без окна
      localStorage.seenVersion = APP_VERSION;
      if (!fresh) showWhatsNew();
    }
  } catch { /* не критично */ }
}, 4000);

// Самолечение без вопросов: просим браузер не стирать данные и будим звук после паузы системы.
setTimeout(async () => {
  try { if (navigator.storage?.persisted && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch { /* не критично */ }
}, 4000);
document.addEventListener('visibilitychange', () => {
  try { if (!document.hidden && typeof graph !== 'undefined' && graph?.context && graph.context.state === 'suspended' && !audio.paused) graph.context.resume().catch(() => {}); } catch { /* не критично */ }
});
