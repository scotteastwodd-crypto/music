'use strict';
// Обновление приложения на Android: сравнивает свою версию с последним релизом на GitHub.
// APK скачивается обычным браузером, а установку подтверждает сам пользователь.

const APP_VERSION = '1.18';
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

// Берём только APK из релизов своего репозитория.
function pickUpdate(release, current) {
  const prefix = `https://github.com/${REPO}/releases/download/`;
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

function updateButton() {
  return newVersion
    ? el('button', { className: 'update', textContent: `⬆ Обновить до ${newVersion.version}`, onclick: () => window.open(newVersion.url, '_blank') })
    : null;
}
