'use strict';
// «Скачать через ПК»: там, где загрузчика нет (айфон, сайт), ссылки и выбранные треки уходят заявкой на Google Диск.
// Программа на ПК забирает заявку, скачивает всё своим загрузчиком, и треки приходят обратно обычной синхронизацией.

const REQ_OK = /^(https?:\/\/(?:[\w-]+\.)?(?:youtube\.com|youtu\.be|spotify\.com)\/|mymusic-track:\/\/x\?)/i;
let reqServing = false;
let reqPending = null; // сколько заявок ещё ждут ПК

async function remoteSend(urls, dest) {
  const list = String(urls).split(/[\s,]+/).filter((u) => REQ_OK.test(u));
  if (!list.length) return toast('Нужна ссылка на YouTube или Spotify');
  try {
    await signIn();
    await drive.upload(new Blob([JSON.stringify({ urls: list, dest: dest || 'none', mode: 0, at: Date.now() })], { type: 'application/json' }),
      'заявка на скачивание', { kind: 'dlreq', stamp: String(Date.now()) });
    reqPending = (reqPending || 0) + 1;
    toast(`Отправлено на ПК (${list.length}). Скачается, когда на ПК запущен плеер, и придёт после синхронизации`);
    if (typeof remotePaint === 'function') remotePaint();
  } catch (e) {
    console.error(e);
    toast(e.message || 'Не получилось отправить заявку');
  }
}

// Сколько заявок ждут ПК (показываем на экране)
async function remoteCount() {
  try {
    await signIn(true);
    reqPending = (await drive.list()).filter((f) => f.appProperties?.kind === 'dlreq').length;
  } catch { /* без входа не считаем */ }
  remotePaint();
}

function remotePaint() {
  const box = document.getElementById('rq-status');
  if (box) box.textContent = reqPending ? `Ждут ПК: ${reqPending}` : 'Пока заявок нет';
}

function remoteScreen() {
  const section = (title, ...children) => el('section', { className: 'dl-card' }, title && el('h3', { textContent: title }), ...children.filter(Boolean));
  const input = el('textarea', { className: 'dl-input', rows: 3, placeholder: 'Ссылки на YouTube или Spotify (трек, альбом, плейлист), по одной или несколько' });
  const send = el('button', { className: 'primary dl-go', textContent: 'Отправить на ПК', onclick: async () => {
    await remoteSend(input.value, DL.dest);
    input.value = '';
  } });
  setTimeout(remoteCount);
  return [
    el('header', { className: 'top' }, iconButton('back', 'Назад', () => go({ name: 'home' })), el('h1', { textContent: 'Скачать через ПК' })),
    el('div', { className: 'hint', textContent: 'На этом устройстве скачивать нельзя, зато можно поручить это программе на ПК: выбери трек или вставь ссылку, нажми «Отправить на ПК», и когда плеер на ПК запущен, он скачает музыку и она придёт сюда синхронизацией (обычно в течение нескольких минут).' }),
    dlSearchSection(),
    section('Ссылки', input, el('div', { className: 'bar dl-bar' }, el('label', { className: 'dl-pick-dest' }, el('span', { textContent: 'Куда добавить:' }), dlDestination(true))), send,
      el('div', { id: 'rq-status', className: 'sub' })),
  ];
}

// На ПК: забираем заявки с Диска и скачиваем по одной
async function dlServeRequests() {
  if (!window.desktop?.dl || reqServing || DL.running || !signedIn?.()) return;
  reqServing = true;
  try {
    const reqs = (await drive.list()).filter((f) => f.appProperties?.kind === 'dlreq');
    for (const r of reqs) {
      let job = null;
      try { job = JSON.parse(await (await drive.download(r.id)).text()); } catch { /* битая заявка */ }
      await drive.trash(r.id); // сначала убираем, чтобы заявка не повторялась, даже если что-то пойдёт не так
      const urls = (job?.urls || []).filter((u) => typeof u === 'string' && REQ_OK.test(u)).slice(0, 300);
      if (!urls.length) continue;
      DL.dest = job.dest === 'none' || playlists.some((p) => p.id === job.dest) ? job.dest : 'none';
      DL.mode = job.mode === 1 ? 1 : 0;
      toast(`Заявка с телефона: скачиваю (${urls.length})`);
      await dlStart(urls.join(' '));
      for (let i = 0; i < 3600 && DL.running; i++) await dlSleep(2000); // до двух часов
    }
    if (reqs.length) scheduleSync(1500);
  } catch (e) {
    console.warn('Заявки на скачивание:', e.message);
  } finally {
    reqServing = false;
  }
}
