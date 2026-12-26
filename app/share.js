'use strict';
// Совместный плейлист через Google Диск.
//
// Как устроено: у каждого участника на своём Диске лежит «карточка» плейлиста (share.json) — список
// треков, которые добавил он сам. Карточка и файлы ТОЛЬКО этих треков открыты «по ссылке» (только чтение).
// Остальная музыка и сам Диск закрыты. Приложение каждого читает карточки остальных и само скачивает
// чужие треки на устройство — на свой Диск они не копируются, место там не тратится.
// Почему так: Google даёт приложению доступ только к файлам, которые оно само создало у этого человека,
// поэтому чужое читаем «по ссылке» с ключом API (CONFIG.apiKey).

const SHARE_SITE = 'https://scotteastwodd-crypto.github.io/music/app/';
const sharedPlaylists = () => playlists.filter((p) => p.share);

// ---------- запросы ----------
const shareApi = {
  // открытый по ссылке файл — без входа, только с ключом
  async publicGet(fileId, kind = 'json') {
    const res = await fetch(`${API}/${encodeURIComponent(fileId)}?alt=media&key=${CONFIG.apiKey}`);
    if (res.status === 404) return null; // карточку удалили — участник вышел
    if (!res.ok) throw new Error(`Google Диск не отдал общий файл (${res.status})`);
    return kind === 'json' ? res.json() : res.blob();
  },
  async makePublic(fileId, role = 'reader') {
    await call(`${API}/${fileId}/permissions`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'anyone', role }),
    });
  },
  // «подключился»: комментарий на карточке владельца — без писем и ссылок
  async knock(ownerCard, text) {
    await call(`${API}/${ownerCard}/comments?fields=id`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: text }),
    });
  },
  async knocks(card) {
    const data = await (await call(`${API}/${card}/comments?fields=comments(id,content)&pageSize=100`)).json();
    return data.comments || [];
  },
  async forgetKnock(card, id) {
    await call(`${API}/${card}/comments/${id}`, { method: 'DELETE' }).catch(() => {});
  },
  async makePrivate(fileId) {
    try {
      await call(`${API}/${fileId}/permissions/anyoneWithLink`, { method: 'DELETE' });
    } catch { /* уже закрыт или файла нет */ }
  },
  // приглашение по почте: Google сам пришлёт письмо с нашим текстом
  async invite(fileId, email, message) {
    const params = new URLSearchParams({ sendNotificationEmail: 'true', emailMessage: message });
    await call(`${API}/${fileId}/permissions?${params}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ type: 'user', role: 'reader', emailAddress: email }),
    });
  },
  async me() {
    const data = await (await call('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress)')).json();
    return { name: data.user?.displayName || (data.user?.emailAddress || '').split('@')[0] || 'Участник', email: data.user?.emailAddress || '' };
  },
  list: () => drive.list(),
  upload: (...args) => drive.upload(...args),
  trash: (id) => drive.trash(id),
};

// ---------- ссылки ----------
const shareLink = (params) => `${SHARE_SITE}#${new URLSearchParams(params)}`;
function parseShareLink(text) {
  const hash = String(text || '').trim().split('#')[1];
  if (!hash) return null;
  const q = new URLSearchParams(hash);
  if (q.get('join')) return { join: q.get('join'), from: q.get('from') || '' };
  if (q.get('member') && q.get('share')) return { member: q.get('member'), share: q.get('share') };
  return null;
}

// ---------- карточка этого устройства ----------
const audioOf = (files, id) => files.find((f) => f.appProperties?.kind === 'audio' && f.appProperties?.trackId === id);
const coverOf = (files, id) => files.find((f) => f.appProperties?.kind === 'cover' && f.appProperties?.trackId === id);

// Свои треки плейлиста (чужие, пришедшие по ссылке, помечены remote).
function ownCard(p, files) {
  const list = [];
  for (const id of p.tracks) {
    const t = byId(id);
    if (!t || t.remote) continue;
    const audio = audioOf(files, id);
    if (!audio) continue; // ещё не загрузился на Диск — попадёт в следующий раз
    const cover = coverOf(files, id);
    list.push({
      id, title: t.title, artist: t.artist, duration: t.duration, size: t.size, compressed: t.compressed,
      level: t.level, audio: audio.id, cover: cover?.id || null, added: t.added,
    });
  }
  return list;
}

async function writeCard(p, files, api) {
  const s = p.share;
  const card = {
    app: 'MyMusic', kind: 'share', version: 1, shareId: s.id, owner: s.role === 'owner', by: s.me || 'Участник',
    name: p.name, tracks: ownCard(p, files),
    ...(s.role === 'owner' && { members: s.members || {}, hide: s.hide || [], readers: s.readers || [] }),
  };
  const text = JSON.stringify(card);
  const existing = s.manifest && files.find((f) => f.id === s.manifest);
  if (existing && s.written === text) return card;
  const result = await api.upload(new Blob([text], { type: 'application/json' }), `Общий плейлист ${p.name}.json`, { kind: 'share', shareId: s.id }, existing?.id);
  if (!existing) {
    s.manifest = result?.id;
    await api.makePublic(s.manifest, s.role === 'owner' ? 'commenter' : 'reader');
  }
  s.written = text;
  // файлы своих треков открываем по ссылке, убранные — закрываем
  const open = new Set(card.tracks.flatMap((t) => [t.audio, t.cover].filter(Boolean)));
  const was = new Set(s.open || []);
  const elsewhere = new Set(sharedPlaylists().filter((x) => x !== p).flatMap((x) => x.share.open || []));
  for (const id of open) if (!was.has(id)) await api.makePublic(id);
  for (const id of was) if (!open.has(id) && !elsewhere.has(id)) await api.makePrivate(id);
  s.open = [...open];
  return card;
}

// ---------- синхронизация общих плейлистов ----------
// Возвращает true, если что-то поменялось на этом устройстве.
async function shareSync(api = shareApi) {
  const list = sharedPlaylists();
  if (!list.length || !CONFIG.apiKey) return false;
  const files = await api.list();
  let changed = false;
  for (const p of list) {
    try {
      if (await syncOneShare(p, files, api)) changed = true;
    } catch (e) {
      console.warn('Общий плейлист не обновился', p.name, e);
    }
  }
  return changed;
}

async function syncOneShare(p, files, api) {
  const s = p.share;
  const before = JSON.stringify([p.name, p.tracks, s]);
  if (!s.me) s.me = (await api.me()).name;
  await writeCard(p, files, api);

  // карточки остальных: владелец знает всех, участник узнаёт состав у владельца
  let owner = null;
  if (s.role === 'member') {
    owner = await api.publicGet(s.owner);
    if (!owner) { // владелец перестал делиться
      toast(`«${p.name}» больше не общий: владелец закрыл доступ`);
      await dropShare(p, api, false);
      return true;
    }
    p.name = owner.name || p.name;
    s.members = owner.members || {};
    s.hide = owner.hide || [];
    s.readers = owner.readers || [];
  }
  if (s.role === 'owner' && s.manifest) {
    for (const c of await api.knocks(s.manifest).catch(() => [])) {
      const m = /^mymusic-join:([\w-]+)\|(.*)$/s.exec(c.content || '');
      if (m) {
        const card = await api.publicGet(m[1]).catch(() => null);
        if (card?.shareId === s.id) {
          if (!s.members?.[m[1]]) toast(`${card.by} подключился к «${p.name}»`);
          s.members = { ...s.members, [m[1]]: card.by };
        }
      }
      await api.forgetKnock(s.manifest, c.id);
    }
  }
  const others = [s.role === 'member' ? s.owner : null, ...Object.keys(s.members || {})].filter((id) => id && id !== s.manifest);
  const cards = [];
  for (const id of others) {
    const card = id === s.owner ? owner : await api.publicGet(id).catch(() => undefined);
    if (card?.shareId === s.id) cards.push({ ...card, manifest: id });
    else if (card === null && s.role === 'owner') { // участник вышел: его карточки больше нет
      const { [id]: gone, ...rest } = s.members || {};
      s.members = rest;
    }
  }
  s.people = Object.fromEntries(cards.map((c) => [c.manifest, c.by]));

  // чужие треки: добавляем новые, убираем исчезнувшие и скрытые владельцем
  const hide = new Set(s.hide || []);
  const theirs = new Map();
  // «только слушает»: треки такого участника у остальных не показываются
  const readers = new Set(s.readers || []);
  for (const card of cards) if (!readers.has(card.manifest)) for (const t of card.tracks || []) if (!hide.has(t.id)) theirs.set(t.id, { ...t, by: card.by });
  const fresh = {};
  for (const [id, t] of theirs) {
    if (!byId(id)) {
      if (s.synced) fresh[t.by] = (fresh[t.by] || 0) + 1;
      const track = {
        id, title: t.title, artist: t.artist, duration: t.duration || 0, size: t.size || 0, compressed: !!t.compressed,
        liked: false, added: t.added || Date.now(), remote: { audio: t.audio, cover: t.cover || null, share: s.id, by: t.by },
        ...(t.level && { level: t.level }),
      };
      if (t.cover) track.cover = await api.publicGet(t.cover, 'blob').catch(() => null);
      await saveTrack(track);
      tracks.push(track);
    }
    if (!p.tracks.includes(id)) p.tracks.push(id);
  }
  const gone = p.tracks.filter((id) => byId(id)?.remote?.share === s.id && !theirs.has(id));
  p.tracks = p.tracks.filter((id) => !gone.includes(id) && !(hide.has(id) && byId(id)?.remote));
  for (const id of gone) await forgetRemote(id);

  const news = Object.entries(fresh);
  if (news.length) toast(`В «${p.name}» новые треки: ${news.map(([name, n]) => `${name} +${n}`).join(', ')}`);
  s.synced = true;
  const changed = JSON.stringify([p.name, p.tracks, s]) !== before;
  if (changed) await savePlaylist(p);
  return changed;
}

// Чужой трек больше нигде не нужен — убираем с устройства (на чужом Диске он остаётся).
const forgetLater = new Set();
async function flushForget() {
  for (const id of [...forgetLater]) if (id !== current) { forgetLater.delete(id); await forgetRemote(id).catch(console.warn); }
}
async function forgetRemote(id) {
  const t = byId(id);
  if (!t?.remote || t.liked || playlists.some((p) => p.tracks.includes(id))) return;
  // трек сейчас играет: не обрываем музыку, уберём его, когда включится другой
  if (id === current) { forgetLater.add(id); return; }
  await removeTrack(id);
}

// Скачать на устройство чужие треки общих плейлистов (они не на нашем Диске).
async function downloadShared() {
  const ids = sharedPlaylists().flatMap((p) => p.tracks).filter((id) => byId(id)?.remote && !onDevice.has(id));
  for (const id of [...new Set(ids)]) {
    try {
      await fetchRemoteAudio(byId(id));
    } catch (e) {
      console.warn('Не скачался трек из общего плейлиста', e);
      break; // нет сети — попробуем позже
    }
  }
  if (ids.length) render();
}

async function fetchRemoteAudio(t) {
  const blob = await shareApi.publicGet(t.remote.audio, 'blob');
  if (!blob) return null;
  await done(store('files', 'readwrite').put(blob, t.id));
  onDevice.add(t.id);
  return blob;
}

// ---------- действия из интерфейса ----------
async function startSharing(p) {
  if (!CONFIG.apiKey) return toast('Совместные плейлисты ещё не настроены');
  if (storageMode() === 'local') return toast('Для общего плейлиста нужен Google Диск: в настройках выбран режим «Только на этом устройстве»');
  await withDrive(async () => {
    toast('Готовлю общий плейлист…');
    await sync(drive); // свои треки должны быть на Диске
    p.share = { id: crypto.randomUUID(), role: 'owner', members: {}, hide: [] };
    await syncOneShare(p, await shareApi.list(), shareApi);
    await savePlaylist(p);
  });
  if (p.share?.manifest) shareDialog2(p);
}

async function inviteByEmail(p) {
  const email = (await ask('Почта Google друга (…@gmail.com)', '') || '').trim();
  if (!email) return;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return toast('Это не похоже на почту');
  await withDrive(async () => {
    const me = await shareApi.me();
    const link = shareLink({ join: p.share.manifest, from: me.email });
    const message = `${me.name} приглашает тебя в общий плейлист «${p.name}» в приложении «Моя музыка».\n\n`
      + `Как подключиться: скопируй ссылку ниже и открой «Моя музыка» → «Медиатека» → «＋» → «Ссылка из письма» — она вставится сама. `
      + `На iPhone можно просто нажать на ссылку (откроется в Safari).\n\n${link}`;
    await shareApi.invite(p.share.manifest, email, message);
    toast(`Приглашение отправлено на ${email}`);
  });
}

async function joinShare(link) {
  if (!CONFIG.apiKey) return toast('Совместные плейлисты ещё не настроены');
  if (storageMode() === 'local') return toast('Для общего плейлиста нужен Google Диск: смени режим в настройках');
  const owner = await shareApi.publicGet(link.join).catch(() => null);
  if (!owner || owner.kind !== 'share' || !owner.owner) return toast('Ссылка не открылась: возможно, владелец закрыл доступ');
  if (sharedPlaylists().some((p) => p.share.id === owner.shareId)) return toast(`Ты уже в «${owner.name}»`);
  let p = null;
  await withDrive(async () => {
    toast(`Подключаюсь к «${owner.name}»…`);
    p = { id: crypto.randomUUID(), name: owner.name, tracks: [], created: Date.now(), share: { id: owner.shareId, role: 'member', owner: link.join, members: {} } };
    playlists.push(p);
    await syncOneShare(p, await shareApi.list(), shareApi);
    await savePlaylist(p);
    // сообщаем владельцу, где наша карточка: комментарием (само), а если не вышло — письмом со ссылкой
    const me = await shareApi.me();
    const knocked = p.share.manifest && await shareApi.knock(link.join, `mymusic-join:${p.share.manifest}|${me.name}`).then(() => true, (e) => { console.warn(e); return false; });
    if (!knocked && link.from && p.share.manifest) {
      const back = shareLink({ member: p.share.manifest, share: owner.shareId });
      await shareApi.invite(p.share.manifest, link.from,
        `${me.name} подключился к общему плейлисту «${owner.name}».\n\nЧтобы видеть треки, которые он добавит: открой «Моя музыка» → «Медиатека» → «＋» → «Ссылка из письма» и вставь:\n${back}`).catch((e) => console.warn(e));
    }
  });
  if (!p?.share?.manifest) return;
  go({ name: 'playlist', id: p.id });
  toast(`Ты в «${p.name}». Треки скачиваются…`);
  await downloadShared();
}

// Владелец добавляет участника по ссылке из письма «подключился».
async function addMember(link) {
  const p = sharedPlaylists().find((x) => x.share.id === link.share && x.share.role === 'owner');
  if (!p) return toast('Этого общего плейлиста здесь нет. Вставь ссылку на том устройстве, где ты его создал');
  const card = await shareApi.publicGet(link.member).catch(() => null);
  if (!card || card.shareId !== link.share) return toast('Ссылка не открылась');
  p.share.members = { ...p.share.members, [link.member]: card.by };
  await withDrive(async () => { await syncOneShare(p, await shareApi.list(), shareApi); });
  await savePlaylist(p);
  go({ name: 'playlist', id: p.id });
  toast(`${card.by} теперь в «${p.name}»`);
  await downloadShared();
}

async function pasteShareLink() {
  let copied = '';
  try { copied = await navigator.clipboard.readText(); } catch { /* нет доступа к буферу */ }
  const text = await ask('Ссылка из письма-приглашения', parseShareLink(copied) ? copied.trim() : '');
  if (!text) return;
  const link = parseShareLink(text);
  if (!link) return toast('Это не ссылка на общий плейлист');
  return link.join ? joinShare(link) : addMember(link);
}

// Выйти (участник) или перестать делиться (владелец).
async function dropShare(p, api = shareApi, ask_ = true) {
  if (ask_ && !await ask(p.share.role === 'owner'
    ? `Перестать делиться «${p.name}»? У друзей плейлист перестанет обновляться, их треки уберутся у тебя.`
    : `Выйти из «${p.name}»? Чужие треки уберутся с этого устройства, твои останутся у тебя.`, '', false)) return;
  const s = p.share;
  const work = async () => {
    for (const id of s.open || []) await api.makePrivate(id);
    if (s.manifest) await api.trash(s.manifest).catch(() => {});
  };
  if (ask_) await withDrive(work); else await work().catch(() => {});
  delete p.share;
  const remote = p.tracks.filter((id) => byId(id)?.remote);
  p.tracks = p.tracks.filter((id) => !remote.includes(id));
  await savePlaylist(p);
  for (const id of remote) await forgetRemote(id);
  render();
}

async function removeMember(p, manifestId) {
  const name = p.share.people?.[manifestId] || p.share.members?.[manifestId] || 'участника';
  if (!await ask(`Убрать ${name} из «${p.name}»? Его треки уберутся из плейлиста.`, '', false)) return;
  const { [manifestId]: removed, ...rest } = p.share.members || {};
  p.share.members = rest;
  p.share.readers = (p.share.readers || []).filter((x) => x !== manifestId);
  await savePlaylist(p);
  await withDrive(async () => { await syncOneShare(p, await shareApi.list(), shareApi); });
  render();
}

// Владелец: разрешить участнику добавлять треки или оставить только слушать.
async function toggleReader(p, manifestId) {
  const readers = new Set(p.share.readers || []);
  if (readers.has(manifestId)) readers.delete(manifestId); else readers.add(manifestId);
  p.share.readers = [...readers];
  await savePlaylist(p);
  await withDrive(async () => { await syncOneShare(p, await shareApi.list(), shareApi); });
  render();
  const name = p.share.people?.[manifestId] || p.share.members?.[manifestId] || 'Участник';
  toast(readers.has(manifestId) ? `${name} теперь только слушает: его треки скрыты` : `${name} снова может добавлять треки`);
}

// Убрать трек из общего плейлиста: свой — просто убираем, чужой может убрать только владелец.
async function removeFromShared(p, id) {
  const t = byId(id);
  if (t?.remote) {
    if (p.share.role !== 'owner') return toast(`Этот трек добавил ${t.remote.by || 'другой участник'} — убрать его может он или владелец`);
    p.share.hide = [...new Set([...(p.share.hide || []), id])];
  }
  p.tracks = p.tracks.filter((x) => x !== id);
  await savePlaylist(p);
  render();
  if (t?.remote) await forgetRemote(id);
}

// Окно «Совместный доступ»: участники, пригласить, выйти.
function shareDialog2(p) {
  const s = p.share;
  const dialog = el('dialog', { className: 'where share-dialog' });
  const close = () => dialog.close();
  const people = Object.entries({ ...(s.members || {}), ...(s.people || {}) }).filter(([id]) => id !== s.manifest);
  const option = (text, run, extra = '') => el('button', { className: `option ${extra}`, textContent: text, onclick: async () => { close(); await run(); } });
  dialog.append(
    el('p', { textContent: `Общий плейлист «${p.name}»` }),
    el('div', { className: 'sub', textContent: s.role === 'owner'
      ? 'Ты владелец. Участники слушают и добавляют треки; каждый трек хранится на Диске того, кто его добавил, у остальных он скачивается на устройство.'
      : 'Ты участник. Можешь слушать и добавлять свои треки. Чужие треки скачиваются на это устройство, на твой Диск они не копируются.' }),
    isReader(p) ? el('div', { className: 'sub', textContent: 'Владелец разрешил тебе только слушать: добавлять свои треки в этот плейлист нельзя.' }) : '',
    el('div', { className: 'share-people' },
      el('div', { className: 'person' }, el('span', { textContent: `${s.me || 'Ты'} (ты${s.role === 'owner' ? ', владелец' : ''})` })),
      ...people.map(([id, name]) => el('div', { className: 'person' }, el('span', { textContent: name || 'Участник' }),
        s.role === 'owner' && el('button', { className: 'pill', textContent: (s.readers || []).includes(id) ? 'Только слушает' : 'Может добавлять', onclick: async () => { close(); await toggleReader(p, id); } }),
        s.role === 'owner' && el('button', { className: 'pill', textContent: 'Убрать', onclick: async () => { close(); await removeMember(p, id); } })))),
    el('div', { className: 'options' },
      s.role === 'owner' && option('Пригласить по почте', () => inviteByEmail(p), 'primary'),
      option('Обновить сейчас', () => syncNow()),
      option(s.role === 'owner' ? 'Перестать делиться' : 'Выйти из плейлиста', () => dropShare(p), 'danger'),
      el('button', { className: 'option', textContent: 'Закрыть', onclick: close })));
  dialog.onclose = () => setTimeout(() => dialog.remove(), 300);
  document.body.append(dialog);
  dialog.showModal();
}

// Ссылка в адресе (веб-версия): #join=… или #member=…
addEventListener('DOMContentLoaded', () => {
  const link = parseShareLink(location.href);
  if (!link) return;
  history.replaceState(null, '', location.pathname + location.search);
  setTimeout(() => (link.join ? joinShare(link) : addMember(link)), 2500);
});

// пока приложение открыто — раз в 3 минуты проверяем, не добавили ли друзья что-то
setInterval(() => { if (sharedPlaylists().length && !document.hidden && typeof scheduleSync === 'function') scheduleSync(0); }, 3 * 60000);
