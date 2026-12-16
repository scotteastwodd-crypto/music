'use strict';
// Плавность: отклик на нажатия, свайпы между вкладками и сворачивание плеера.

// ---------- нажатия ----------
// Класс .pressed держится хотя бы чуть-чуть, чтобы быстрый тап тоже было видно.
// Включается с задержкой, чтобы при прокрутке строки не мигали.
const PRESSABLE = 'button, .row, .choice';
document.addEventListener('pointerdown', (e) => {
  const node = e.target.closest(PRESSABLE);
  if (!node) return;
  let released = false;
  const on = setTimeout(() => node.classList.add('pressed'), 45);
  const finish = (event) => {
    if (released) return;
    released = true;
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    clearTimeout(on);
    if (event.type === 'pointercancel') return node.classList.remove('pressed');
    node.classList.add('pressed');
    setTimeout(() => node.classList.remove('pressed'), 110);
  };
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
}, { passive: true });

// ---------- листание вкладок ----------
const TABS = ['home', 'search', 'library'];

function swipeable(element, { allow, move, end }) {
  let start = null;
  element.addEventListener('touchstart', (e) => {
    start = null;
    if (e.touches.length !== 1 || !allow(e.target)) return;
    start = { x: e.touches[0].clientX, y: e.touches[0].clientY, time: Date.now(), axis: null, dx: 0, dy: 0 };
  }, { passive: true });
  element.addEventListener('touchmove', (e) => {
    if (!start) return;
    start.dx = e.touches[0].clientX - start.x;
    start.dy = e.touches[0].clientY - start.y;
    // направление определяем один раз: либо листаем вбок, либо прокручиваем
    if (!start.axis && Math.hypot(start.dx, start.dy) > 12) start.axis = Math.abs(start.dx) > Math.abs(start.dy) * 1.4 ? 'x' : 'y';
    if (start.axis) move(start);
  }, { passive: true });
  const finish = (cancelled) => {
    if (start?.axis) end(start, cancelled, Date.now() - start.time);
    start = null;
  };
  element.addEventListener('touchend', () => finish(false));
  element.addEventListener('touchcancel', () => finish(true));
}

function slideBack(node) {
  node.style.transition = 'transform .28s var(--ease), opacity .28s';
  node.style.transform = '';
  node.style.opacity = '';
  setTimeout(() => { node.style.transition = ''; }, 300);
}

const mainView = document.querySelector('#main');
let onRow = false;
const neighbour = (dx) => TABS[TABS.indexOf(view.name) + (dx < 0 ? 1 : -1)];
swipeable(mainView, {
  allow: (target) => { onRow = !!target.closest('.row[data-id]'); return isPhone() && !selecting && TABS.includes(view.name) && !target.closest('input[type=range], select'); },
  move: ({ axis, dx }) => {
    if (axis !== 'x' || dragging || (dx > 0 && onRow)) return;
    const shift = neighbour(dx) ? dx * 0.55 : dx * 0.12; // на краю тянется туго
    mainView.style.transform = `translateX(${shift}px)`;
    mainView.style.opacity = String(1 - Math.min(Math.abs(shift) / 600, 0.35));
  },
  end: ({ axis, dx }, cancelled, took) => {
    if (axis !== 'x') return;
    if (dragging || (dx > 0 && onRow)) return slideBack(mainView);
    const next = neighbour(dx);
    const far = Math.abs(dx) > 90 || (Math.abs(dx) > 40 && took < 260);
    if (!cancelled && next && far) {
      mainView.style.transform = '';
      mainView.style.opacity = '';
      go({ name: next });
    } else {
      slideBack(mainView);
    }
  },
});

// ---------- плеер на весь экран ----------
const playerView = document.querySelector('#player');

function closePlayer() {
  if (!document.body.classList.contains('full-player')) return;
  playerView.style.transition = 'transform .26s var(--ease), opacity .26s';
  playerView.style.transform = 'translateY(100%)';
  playerView.style.opacity = '0.4';
  setTimeout(() => {
    document.body.classList.remove('full-player');
    playerView.style.transition = playerView.style.transform = playerView.style.opacity = '';
  }, 260);
}

// свайп вниз сворачивает
swipeable(playerView, {
  allow: (target) => document.body.classList.contains('full-player') && !target.closest('input, select, button'),
  move: ({ axis, dy }) => { if (axis === 'y' && dy > 0) playerView.style.transform = `translateY(${dy}px)`; },
  end: ({ axis, dy }, cancelled) => {
    if (axis !== 'y') return;
    if (!cancelled && dy > 110) closePlayer();
    else slideBack(playerView);
  },
});
document.querySelector('#collapse').onclick = closePlayer;
