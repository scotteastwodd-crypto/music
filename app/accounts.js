'use strict';
// Аккаунты Google (только в программе). У каждого аккаунта своя библиотека на этом ПК,
// чтобы при переключении музыка одного не уехала на Диск другого.

const account = localStorage.account || '';
// Первый подключённый аккаунт получает библиотеку, которая уже была в программе.
const isMain = !account || account === localStorage.mainAccount;
const dbName = isMain ? 'my-music' : `my-music:${account}`;
const deletedKey = isMain ? 'deleted' : `deleted:${account}`;

const cleanError = (e) => new Error(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));

// Переключает программу на другой аккаунт. Страница перезагружается с его библиотекой.
function useAccount(email) {
  localStorage.account = email;
  sessionStorage.syncAfterSwitch = email ? '1' : '';
  location.reload();
}

// Вход в новый аккаунт через браузер. Возвращает пропуск, если библиотека осталась той же.
async function addAccount() {
  const result = await window.desktop.addAccount().catch((e) => { throw cleanError(e); });
  if (!localStorage.mainAccount) {
    localStorage.mainAccount = result.email;
    localStorage.account = result.email;
    location.reload();
  } else if (result.email !== account) {
    useAccount(result.email);
  } else {
    return result;
  }
  sessionStorage.syncAfterSwitch = '1';
  return new Promise(() => {}); // страница сейчас перезагрузится
}

const busy = () => syncing || compressing;

async function accountMenu(anchor) {
  const emails = await window.desktop.accounts();
  const menu = $('#menu');
  const option = (text, run) => el('button', {
    textContent: text,
    onclick: async () => {
      menu.hidden = true;
      if (busy()) return toast('Подожди, пока закончится текущая операция');
      try { await run(); } catch (e) { toast(cleanError(e).message); }
    },
  });
  menu.replaceChildren(...[
    ...emails.map((email) => option(`${email === account ? '✓ ' : ''}${email}`, () => email !== account && useAccount(email))),
    option(emails.length ? '＋ Другой аккаунт' : 'Войти в Google', addAccount),
    account && option('Выйти из этого аккаунта', async () => {
      if (!await ask(`Выйти из ${account}? Музыка этого аккаунта останется на ПК и вернётся после входа.`, '', false)) return;
      await window.desktop.forget(account);
      useAccount((await window.desktop.accounts())[0] || '');
    }),
  ].filter(Boolean));
  menu.hidden = false;
  const r = anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, innerWidth - menu.offsetWidth - 8))}px`;
  menu.style.top = `${Math.max(8, Math.min(r.bottom, innerHeight - menu.offsetHeight - 8))}px`;
}

// Кнопка аккаунта под «Поиском». В веб-версии её нет.
function showAccountButton() {
  if (!window.desktop) return;
  const button = el('button', { id: 'account', title: 'Аккаунт Google', className: account ? '' : 'google' },
    el('b', { textContent: account ? account[0].toUpperCase() : 'G' }),
    el('span', { className: 'title', textContent: account || (matchMedia('(max-width: 760px)').matches ? 'Войти' : 'Войти через Google') }));
  button.onclick = (e) => { e.stopPropagation(); openAccount(button); };
  document.querySelector('nav').append(button);
}

async function openAccount(anchor) {
    // пока ни одного аккаунта нет, меню не нужно: сразу открываем выбор аккаунта Google
    if (!account && !(await window.desktop.accounts()).length) {
      if (busy()) return toast('Подожди, пока закончится текущая операция');
      toast('Выбери аккаунт Google');
      return addAccount().catch((err) => toast(cleanError(err).message));
    }
    accountMenu(anchor);
}
