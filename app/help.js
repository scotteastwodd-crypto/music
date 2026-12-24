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
    } catch { add(false, 'Бот Telegram', 'Бот не отвечает.', { text: 'Проверь интернет. Если интернет есть, сервер бота временно недоступен: повтори позже.' }); }
  }
  // Google
  try {
    const t = JSON.parse(localStorage.googleToken || '{}');
    if (t.token) add(!t.tokenUntil || t.tokenUntil > Date.now(), 'Вход в Google', (!t.tokenUntil || t.tokenUntil > Date.now()) ? 'Вход выполнен.' : 'Вход устарел.', (!t.tokenUntil || t.tokenUntil > Date.now()) ? null : { text: 'Открой «Настройки» и войди в аккаунт заново.', label: 'Настройки', run: () => go({ name: 'settings' }) });
  } catch { /* нет входа: не ошибка */ }
  // загрузчик
  try { if (typeof DLX !== 'undefined') { const ok = await DLX.available(); add(!!ok, 'Загрузчик', ok ? 'Установлен.' : 'Не найден.', ok ? null : { text: 'В этой версии приложения загрузчика нет (например, в сборке для друзей). Скачивание доступно в версии для ПК или в APK.' }); } } catch { /* не критично */ }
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
    list.append(el('div', { className: 'sub', style: 'margin-top:10px', textContent: bad ? `Нужно внимания: ${bad}.` : 'Всё в порядке.' }));
  };
  draw();
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'settings' })), el('h1', { textContent: 'Диагностика' })),
    list,
    el('div', { className: 'bar' }, pill('Проверить снова', () => { list.replaceChildren(el('div', { className: 'sub', textContent: 'Проверяю…' })); draw(); })),
  ];
}
