'use strict';
// Синхронизация сама: после изменений, при запуске, при возвращении в приложение и раз в пару минут.
// Окон входа не показывает: если доступа нет, тихо ждёт ручной синхронизации.

let autoTimer;
let autoDirty = false;
// в программе и APK вход запоминается; на сайте — синхронизируем сами, пока действует вход (около часа)
const canAutoSync = () => autoSync() && navigator.onLine && (window.desktop ? !!account : signedIn());

function scheduleSync(delay = 4000) {
  autoDirty = true;
  clearTimeout(autoTimer);
  autoTimer = setTimeout(syncQuietly, delay);
}

async function syncQuietly() {
  clearTimeout(autoTimer);
  if (!db || !canAutoSync()) return;
  if (syncing || compressing) return scheduleSync();
  syncing = true;
  autoDirty = false;
  autoRun = true;
  try {
    await signIn(true);
    let changed = await sync(drive);
    if (await shareSync().catch((e) => { console.warn(e); return false; })) changed = true;
    localStorage[`${deletedKey}:synced`] = Date.now();
    if (changed) {
      await refresh();
      if (autoDownload()) await downloadMissing(wanted());
    }
    await downloadShared(); // треки друзей в общих плейлистах качаются всегда
    dlServeRequests(); // ПК: заявки на скачивание с телефона и сайта
  } catch (e) {
    autoDirty = true; // попробуем в следующий раз
    console.warn('Автосинхронизация не прошла:', e.message);
  } finally {
    syncing = false;
    autoRun = false;
  }
}

// Показывает пришедшее с Диска, не сбивая то, чем человек сейчас занят.
async function refresh() {
  while (dragging || document.querySelector('dialog[open]') || !$('#menu').hidden) await new Promise((ok) => setTimeout(ok, 500));
  await load();
  if (view.name === 'playlist' && !playlists.some((p) => p.id === view.id)) view = { name: 'home' };
  if (view.name !== 'search' && view.name !== 'libsearch') render();
}

function lastSynced() {
  const at = Number(localStorage[`${deletedKey}:synced`]);
  return el('div', { className: 'sub', textContent: at ? `Последняя синхронизация: ${new Date(at).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : 'Ещё не синхронизировалось' });
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) scheduleSync(500);
  else if (autoDirty) syncQuietly(); // уходим из приложения: отправляем изменения сразу
});
window.addEventListener('online', () => scheduleSync(2000));
setInterval(() => { if (!document.hidden) syncQuietly(); }, 120000);
