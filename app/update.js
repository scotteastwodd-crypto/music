'use strict';
// Обновление приложения на Android: сравнивает свою версию с последним релизом на GitHub.
// APK скачивается обычным браузером, а установку подтверждает сам пользователь.

const APP_VERSION = '2.17';
const REPO = 'scotteastwodd-crypto/music';
let newVersion = null; // { version, url }

const isAndroidApp = () => document.documentElement.classList.contains('android');
// телефон с пальцем вместо мыши: Android-приложение или iPhone/iPad
const touchPhone = () => isAndroidApp() || document.documentElement.classList.contains('ios');

// 1.10 новее, чем 1.9
function isNewer(candidate, current) {
  const parts = (v) => v.replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const a = parts(candidate), b = parts(current);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}

const isDesktopApp = () => !!window.desktop?.applyUpdate;

// Берём только файлы из релизов своего репозитория: APK для Android, app.asar для программы на ПК.
function pickUpdate(release, current) {
  const prefix = `https://github.com/${REPO}/releases/download/`;
  if (isDesktopApp()) {
    const asar = release.assets?.find((a) => a.name === 'app.asar' && a.browser_download_url.startsWith(prefix));
    const sha = /sha256[^0-9a-f]*([0-9a-f]{64})/i.exec(release.body || '')?.[1];
    return asar && sha && isNewer(release.tag_name || '', current)
      ? { version: release.tag_name.replace(/^v/i, ''), url: asar.browser_download_url, sha: sha.toLowerCase() }
      : null;
  }
  const apk = release.assets?.find((a) => a.name.endsWith('.apk') && a.browser_download_url.startsWith(prefix));
  return apk && isNewer(release.tag_name || '', current)
    ? { version: release.tag_name.replace(/^v/i, ''), url: apk.browser_download_url }
    : null;
}

async function checkUpdate(manual = false) {
  try {
    const res = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { cache: 'no-store' });
    if (res.status !== 404 && !res.ok) throw new Error(`код ${res.status}`);
    newVersion = res.ok ? pickUpdate(await res.json(), APP_VERSION) : null;
    if (newVersion) render();
    else if (manual) toast(`У тебя последняя версия: ${APP_VERSION}`);
  } catch (e) {
    console.error(e);
    if (manual) toast('Не удалось проверить обновление: нужен интернет');
  }
}

// На ПК обновляемся сами: качаем, проверяем, подменяем файл и перезапускаемся.
async function installDesktopUpdate() {
  try {
    toast('Скачиваю обновление…');
    await window.desktop.applyUpdate(newVersion.url, newVersion.sha);
    toast('Обновляю: программа перезапустится сама');
  } catch (e) {
    const reason = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    console.warn(e);
    toast(`Не получилось обновиться: ${reason}. Что делать: проверь интернет и повтори; если не выходит, попроси новый установщик у того, кто дал тебе программу.`);
  }
}

function updateButton() {
  return newVersion
    ? el('button', { className: 'update', textContent: `⬆ Обновить до ${newVersion.version}`, onclick: () => (isDesktopApp() ? installDesktopUpdate() : window.open(newVersion.url, '_blank')) })
    : null;
}
