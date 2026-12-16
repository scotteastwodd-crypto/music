'use strict';
// Живые фоны, нарисованные кодом: вороны, розы, бабочки, трон, луна, паутина, сакура и страж на дереве.
// Каждая сцена — набор частиц и фигур, которые перерисовываются на холсте позади интерфейса.

const R = (from, to) => from + Math.random() * (to - from);
const TAU = Math.PI * 2;
const SCENES = {};
let sceneRun = null;

function startScene(name, holder) {
  stopScene();
  const make = SCENES[name];
  if (!make) return;
  const canvas = Object.assign(document.createElement('canvas'), { className: 'scene' });
  holder.append(canvas);
  const draw = canvas.getContext('2d');
  const scene = make();
  let width = 0, height = 0, scale = 1;
  const resize = () => {
    scale = Math.min(devicePixelRatio || 1, 1.5);
    width = innerWidth;
    height = innerHeight;
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    scene.resize(width, height);
  };
  resize();
  addEventListener('resize', resize);
  const phone = matchMedia('(max-width: 760px)');
  let frame, last = performance.now();
  const loop = (now) => {
    frame = requestAnimationFrame(loop);
    if (phone.matches && now - last < 30) return; // на телефоне ~30 кадров: бережём батарею
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    draw.setTransform(scale, 0, 0, scale, 0, 0);
    scene.draw(draw, width, height, now / 1000, dt);
  };
  frame = requestAnimationFrame(loop);
  sceneRun = () => { cancelAnimationFrame(frame); removeEventListener('resize', resize); canvas.remove(); };
}

function stopScene() {
  sceneRun?.();
  sceneRun = null;
}

// Картинка для кнопки темы в настройках: один кадр сцены.
const previews = new Map();
function scenePreview(name) {
  if (!previews.has(name)) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 360, height: 180 });
    const draw = canvas.getContext('2d');
    const scene = SCENES[name]();
    scene.resize(360, 180, true);
    for (let i = 0; i < 40; i++) scene.draw(draw, 360, 180, 3 + i / 30, 1 / 30);
    previews.set(name, canvas.toDataURL('image/jpeg', 0.85));
  }
  return previews.get(name);
}

// ---------- общее ----------
function glowDot(c, x, y, r, color, alpha) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color.replace('A', alpha));
  g.addColorStop(1, color.replace('A', 0));
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}

// Искорка-крестик, как блик света.
function glint(c, x, y, size, alpha) {
  c.globalAlpha = alpha;
  c.fillStyle = '#fff';
  c.beginPath();
  c.moveTo(x, y - size);
  c.quadraticCurveTo(x, y, x + size, y);
  c.quadraticCurveTo(x, y, x, y + size);
  c.quadraticCurveTo(x, y, x - size, y);
  c.quadraticCurveTo(x, y, x, y - size);
  c.fill();
  c.globalAlpha = 1;
}

function sparkles(count, w, h) {
  return Array.from({ length: count }, () => ({ x: R(0, w), y: R(0, h), r: R(0.6, 1.8), speed: R(0.6, 2.2), phase: R(0, TAU), big: Math.random() < 0.12 }));
}

function drawSparkles(c, list, t, tint = '255,255,255') {
  for (const s of list) {
    const a = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase)) ** 3;
    if (s.big) glint(c, s.x, s.y, s.r * 4 * a + 1, a * 0.9);
    c.globalAlpha = a;
    c.fillStyle = `rgb(${tint})`;
    c.beginPath();
    c.arc(s.x, s.y, s.r, 0, TAU);
    c.fill();
  }
  c.globalAlpha = 1;
}

// ---------- вороны под луной ----------
function drawRaven(c, x, y, size, phase, dir, color, open) {
  c.save();
  c.translate(x, y);
  c.scale(dir * size / 20, size / 20);
  c.fillStyle = color;
  const flap = Math.sin(phase) * open;
  const wingShape = (lift, shift) => {
    const tipY = -lift * 17;
    const tipX = -3 - Math.abs(lift) * 3 + shift;
    c.beginPath();
    c.moveTo(4, -1.5);
    c.quadraticCurveTo(3, tipY * 0.6, tipX + 3, tipY);
    c.lineTo(tipX - 1, tipY * 0.92);
    c.lineTo(tipX + 1, tipY * 0.8);
    c.lineTo(tipX - 3, tipY * 0.7);
    c.lineTo(tipX - 1, tipY * 0.56);
    c.lineTo(tipX - 4, tipY * 0.45);
    c.quadraticCurveTo(-6, tipY * 0.15, -5, -0.5);
    c.closePath();
    c.fill();
  };
  c.globalAlpha *= 0.75;
  wingShape(Math.sin(phase - 0.35) * open * 0.85, 2); // дальнее крыло
  c.globalAlpha /= 0.75;
  c.beginPath();
  c.ellipse(0, 0, 10, 3.4, -0.06, 0, TAU);
  c.fill();
  c.beginPath();
  c.arc(9, -1.6, 2.8, 0, TAU);
  c.fill();
  c.beginPath();
  c.moveTo(11, -2.6);
  c.lineTo(16, -1);
  c.lineTo(11, 0);
  c.fill();
  c.beginPath();
  c.moveTo(-8, -1.2);
  c.lineTo(-16, -4.5);
  c.lineTo(-14.5, -0.5);
  c.lineTo(-17, 2.5);
  c.lineTo(-8, 1.8);
  c.fill();
  wingShape(flap, 0);
  c.restore();
}

// ---------- шёпот роз ----------
function drawPetal(c, p) {
  c.save();
  c.translate(p.x, p.y);
  c.rotate(p.rot);
  c.scale(0.25 + 0.75 * Math.abs(Math.cos(p.flip)), 1);
  const s = p.size;
  const g = c.createLinearGradient(0, -s, 0, s);
  g.addColorStop(0, '#fff8fc');
  g.addColorStop(0.45, p.tint);
  g.addColorStop(1, '#6f5a86');
  c.shadowColor = 'rgba(255,215,240,.65)';
  c.shadowBlur = s * 0.7;
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, s);
  c.bezierCurveTo(s * 0.95, s * 0.45, s * 0.75, -s * 0.85, 0, -s);
  c.bezierCurveTo(-s * 0.75, -s * 0.85, -s * 0.95, s * 0.45, 0, s);
  c.fill();
  c.shadowBlur = 0;
  c.strokeStyle = 'rgba(255,255,255,.55)';
  c.lineWidth = Math.max(1, s * 0.06);
  c.beginPath();
  c.moveTo(0, s * 0.85);
  c.quadraticCurveTo(s * 0.18, 0, -s * 0.1, -s * 0.7);
  c.stroke();
  c.restore();
}

SCENES.roses = () => {
  let petals = [], dust = [], stars = [];
  const tints = ['#efc9df', '#e6bfe6', '#f3d6e4', '#d9c3f0'];
  const petal = (w, h, anywhere) => ({
    x: R(-0.1 * w, w), y: anywhere ? R(-h * 0.1, h) : R(-h * 0.25, -40),
    size: R(10, 26) * (w < 760 ? 0.9 : 1.2), rot: R(0, TAU), spin: R(-0.8, 0.8),
    flip: R(0, TAU), flipSpeed: R(0.8, 2.2), vx: R(8, 30), vy: R(18, 42), sway: R(0, TAU),
    tint: tints[Math.floor(R(0, tints.length))],
  });
  let W = 0, H = 0;
  return {
    resize(w, h) {
      W = w; H = h;
      petals = Array.from({ length: w < 760 ? 10 : 16 }, () => petal(w, h, true));
      dust = Array.from({ length: w < 760 ? 40 : 70 }, () => ({ x: R(0, w), y: R(0, h), r: R(0.6, 2), vy: R(-14, -4), vx: R(-4, 6), phase: R(0, TAU) }));
      stars = sparkles(w < 760 ? 45 : 90, w, h);
    },
    draw(c, w, h, t, dt) {
      const bg = c.createRadialGradient(w * 0.6, h * 0.35, 0, w * 0.6, h * 0.35, Math.max(w, h) * 0.85);
      bg.addColorStop(0, '#3a3150');
      bg.addColorStop(0.5, '#1d1829');
      bg.addColorStop(1, '#0b0a10');
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);
      drawSparkles(c, stars, t, '235,225,255');
      for (const d of dust) {
        d.x += (d.vx + Math.sin(t + d.phase) * 6) * dt;
        d.y += d.vy * dt;
        if (d.y < -5) { d.y = h + 5; d.x = R(0, w); }
        glowDot(c, d.x, d.y, d.r * 4, 'rgba(255,230,245,A)', 0.5 + 0.4 * Math.sin(t * 2 + d.phase));
      }
      for (const p of petals) {
        p.sway += dt;
        p.x += (p.vx + Math.sin(p.sway * 0.9) * 22) * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;
        p.flip += p.flipSpeed * dt;
        if (p.y - p.size > H || p.x - p.size > W) Object.assign(p, petal(W, H, false));
        drawPetal(c, p);
      }
    },
  };
};

// ---------- владыка на троне ----------
// Оригинальный персонаж: рогатый владыка в плаще на готическом троне. Дышит, моргает, глаза светятся.
SCENES.throne = () => {
  let embers = [], fog = [], blinkAt = 4, W = 0, H = 0;
  const ember = (w, h, anywhere) => ({
    x: R(0, w), y: anywhere ? R(0, h) : h + 10, vy: R(-35, -12), vx: R(-8, 8), r: R(0.8, 2.4), phase: R(0, TAU),
    color: Math.random() < 0.7 ? 'rgba(110,235,255,A)' : 'rgba(255,120,170,A)',
  });
  const poly = (c, points) => {
    c.beginPath();
    c.moveTo(points[0], points[1]);
    for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
    c.closePath();
  };
  const mirror = (c, draw) => { draw(1); c.save(); c.scale(-1, 1); draw(-1); c.restore(); };

  function throneShape(c) {
    const stone = c.createLinearGradient(0, -900, 0, 0);
    stone.addColorStop(0, '#2c333d');
    stone.addColorStop(1, '#14181e');
    c.fillStyle = stone;
    c.strokeStyle = 'rgba(150,175,200,.35)';
    c.lineWidth = 3;
    // спинка с острой аркой
    c.beginPath();
    c.moveTo(-185, -360);
    c.lineTo(-185, -700);
    c.quadraticCurveTo(-150, -820, 0, -930);
    c.quadraticCurveTo(150, -820, 185, -700);
    c.lineTo(185, -360);
    c.closePath();
    c.fill();
    c.stroke();
    // узор: внутренняя арка и круглое окно
    c.strokeStyle = 'rgba(150,180,210,.22)';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(-140, -380);
    c.lineTo(-140, -690);
    c.quadraticCurveTo(-110, -790, 0, -880);
    c.quadraticCurveTo(110, -790, 140, -690);
    c.lineTo(140, -380);
    c.stroke();
    c.beginPath();
    c.arc(0, -720, 78, 0, TAU);
    c.stroke();
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU;
      c.beginPath();
      c.moveTo(Math.cos(a) * 22, -720 + Math.sin(a) * 22);
      c.lineTo(Math.cos(a) * 78, -720 + Math.sin(a) * 78);
      c.stroke();
    }
    c.fillStyle = stone;
    c.strokeStyle = 'rgba(150,175,200,.35)';
    c.lineWidth = 3;
    mirror(c, () => {
      // высокие шпили по бокам
      poly(c, [-262, -350, -262, -760, -235, -870, -208, -760, -208, -350]);
      c.fill();
      c.stroke();
      poly(c, [-330, -300, -330, -610, -310, -690, -290, -610, -290, -300]);
      c.fill();
      c.stroke();
      // подлокотник
      poly(c, [-300, -440, -165, -440, -165, -395, -300, -395]);
      c.fill();
      c.stroke();
      poly(c, [-292, -395, -250, -395, -250, -170, -292, -170]);
      c.fill();
      c.stroke();
    });
    // сиденье и ступени
    poly(c, [-230, -400, 230, -400, 245, -330, -245, -330]);
    c.fill();
    c.stroke();
    poly(c, [-300, -175, 300, -175, 320, -95, -320, -95]);
    c.fill();
    c.stroke();
    poly(c, [-360, -95, 360, -95, 380, 0, -380, 0]);
    c.fill();
    c.stroke();
  }

  function lord(c, breath, eyes, blink) {
    const body = c.createLinearGradient(-200, -900, 150, -100);
    body.addColorStop(0, '#2a323c');
    body.addColorStop(0.35, '#12161b');
    body.addColorStop(1, '#07090b');
    const rim = 'rgba(160,195,225,.3)';
    c.lineJoin = 'round';
    c.fillStyle = body;
    c.strokeStyle = rim;
    c.lineWidth = 2;
    // плащ до пола
    c.beginPath();
    c.moveTo(-150, -600);
    c.quadraticCurveTo(-245, -360, -230, -110);
    c.quadraticCurveTo(-120, -80, 0, -95);
    c.quadraticCurveTo(120, -80, 230, -110);
    c.quadraticCurveTo(245, -360, 150, -600);
    c.closePath();
    c.fill();
    c.stroke();
    // ноги прикрыты полами плаща, видны колени и сапоги
    mirror(c, () => {
      c.beginPath();
      c.moveTo(-15, -405);
      c.quadraticCurveTo(-125, -415, -128, -335);
      c.quadraticCurveTo(-150, -230, -140, -125);
      c.lineTo(-58, -125);
      c.quadraticCurveTo(-60, -250, -40, -330);
      c.closePath();
      c.fill();
      c.stroke();
      poly(c, [-150, -128, -50, -128, -44, -100, -160, -100]);
      c.fill();
      c.stroke();
    });
    // меч, воткнутый в пол между ног: руны на клинке светятся вместе с глазами
    c.save();
    c.fillStyle = '#1b2129';
    poly(c, [-14, -455, 14, -455, 10, -120, 0, -95, -10, -120]);
    c.fill();
    c.stroke();
    c.shadowColor = 'rgba(90,230,255,.9)';
    c.shadowBlur = 14;
    c.fillStyle = `rgba(140,240,255,${0.35 + 0.5 * eyes})`;
    for (let y = -430; y < -150; y += 46) poly(c, [-3, y, 3, y, 2, y + 22, -2, y + 22]), c.fill();
    c.restore();
    c.fillStyle = body;
    poly(c, [-62, -470, 62, -470, 70, -452, -70, -452]);
    c.fill();
    c.stroke();
    poly(c, [-9, -540, 9, -540, 9, -470, -9, -470]);
    c.fill();
    c.stroke();
    c.beginPath();
    c.arc(0, -552, 14, 0, TAU);
    c.fill();
    c.stroke();

    // верхняя часть тела дышит: грудь чуть поднимается, плечи расходятся
    c.save();
    c.translate(0, -420);
    c.scale(1 + breath * 0.008, 1 + breath * 0.016);
    c.translate(0, 420);
    // торс
    c.beginPath();
    c.moveTo(-148, -640);
    c.quadraticCurveTo(-120, -520, -85, -420);
    c.lineTo(85, -420);
    c.quadraticCurveTo(120, -520, 148, -640);
    c.quadraticCurveTo(0, -690, -148, -640);
    c.fill();
    c.stroke();
    // узор на доспехе
    c.strokeStyle = 'rgba(120,220,255,.25)';
    c.beginPath();
    c.moveTo(0, -655);
    c.lineTo(0, -440);
    c.moveTo(-70, -600);
    c.quadraticCurveTo(0, -560, 70, -600);
    c.stroke();
    c.strokeStyle = rim;
    // руки на подлокотниках
    mirror(c, () => {
      c.beginPath();
      c.moveTo(-140, -630);
      c.quadraticCurveTo(-205, -560, -215, -455);
      c.lineTo(-240, -430);
      c.lineTo(-200, -420);
      c.quadraticCurveTo(-165, -520, -110, -600);
      c.closePath();
      c.fill();
      c.stroke();
      // кисть с когтями
      c.beginPath();
      c.moveTo(-250, -440);
      c.lineTo(-282, -432);
      c.lineTo(-286, -412);
      c.lineTo(-272, -418);
      c.lineTo(-268, -404);
      c.lineTo(-255, -414);
      c.lineTo(-245, -402);
      c.lineTo(-232, -418);
      c.closePath();
      c.fill();
      c.stroke();
      // наплечник с шипами
      c.beginPath();
      c.moveTo(-95, -665);
      c.quadraticCurveTo(-170, -700, -200, -640);
      c.lineTo(-232, -662);
      c.lineTo(-206, -612);
      c.quadraticCurveTo(-170, -600, -120, -610);
      c.closePath();
      c.fill();
      c.stroke();
      poly(c, [-170, -690, -190, -745, -150, -697]);
      c.fill();
      c.stroke();
    });
    // высокий воротник
    c.beginPath();
    c.moveTo(-95, -650);
    c.lineTo(-120, -770);
    c.lineTo(-60, -700);
    c.lineTo(60, -700);
    c.lineTo(120, -770);
    c.lineTo(95, -650);
    c.closePath();
    c.fill();
    c.stroke();

    // голова чуть кивает в такт дыханию
    c.translate(0, -breath * 3);
    c.beginPath();
    c.moveTo(-42, -740);
    c.quadraticCurveTo(-48, -800, 0, -812);
    c.quadraticCurveTo(48, -800, 42, -740);
    c.quadraticCurveTo(30, -690, 0, -680);
    c.quadraticCurveTo(-30, -690, -42, -740);
    c.fill();
    c.stroke();
    // рога и корона
    mirror(c, () => {
      c.beginPath();
      c.moveTo(-26, -800);
      c.quadraticCurveTo(-70, -840, -62, -905);
      c.quadraticCurveTo(-100, -860, -92, -830);
      c.quadraticCurveTo(-60, -810, -40, -785);
      c.closePath();
      c.fill();
      c.stroke();
    });
    poly(c, [-36, -805, -24, -850, -10, -815, 0, -870, 10, -815, 24, -850, 36, -805]);
    c.fill();
    c.stroke();
    // светящиеся глаза
    const open = blink ? 0.12 : 1;
    c.save();
    c.shadowColor = `rgba(90,230,255,${0.9 * eyes})`;
    c.shadowBlur = 28;
    c.fillStyle = `rgba(215,250,255,${0.6 + 0.4 * eyes})`;
    for (const side of [-1, 1]) {
      c.beginPath();
      c.ellipse(side * 17, -742, 10, 3.2 * open, side * -0.18, 0, TAU);
      c.fill();
    }
    c.restore();
    for (const side of [-1, 1]) glowDot(c, side * 17, -742, 55, 'rgba(90,225,255,A)', 0.35 * eyes * open);
    c.restore();
  }

  return {
    resize(w, h) {
      W = w; H = h;
      embers = Array.from({ length: w < 760 ? 35 : 60 }, () => ember(w, h, true));
      fog = Array.from({ length: 6 }, () => ({ x: R(0, w), y: R(h * 0.7, h * 1.05), r: R(h * 0.2, h * 0.4), speed: R(6, 16) * (Math.random() < 0.5 ? 1 : -1) }));
    },
    draw(c, w, h, t, dt) {
      const bg = c.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, '#05070a');
      bg.addColorStop(0.6, '#111720');
      bg.addColorStop(1, '#07080b');
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);
      const cx = w < 760 ? w * 0.5 : w * 0.6;
      const k = Math.min(h / 1000, w / (w < 760 ? 820 : 900));
      const floor = h * 0.98;
      // свет из-за трона
      glowDot(c, cx, floor - 650 * k, 720 * k, 'rgba(80,130,180,A)', 0.4);
      const beam = c.createLinearGradient(cx, 0, cx, floor);
      beam.addColorStop(0, 'rgba(150,190,230,.16)');
      beam.addColorStop(1, 'rgba(150,190,230,0)');
      c.fillStyle = beam;
      c.beginPath();
      c.moveTo(cx - 90 * k, 0);
      c.lineTo(cx + 90 * k, 0);
      c.lineTo(cx + 420 * k, floor);
      c.lineTo(cx - 420 * k, floor);
      c.fill();

      const breath = Math.sin(t * 1.25);
      if (t > blinkAt + 0.14) blinkAt = t + R(3.5, 7.5);
      const blink = t > blinkAt && t < blinkAt + 0.14;
      const eyes = 0.65 + 0.35 * (0.5 + 0.5 * breath);
      c.save();
      c.translate(cx, floor);
      c.scale(k, k);
      throneShape(c);
      lord(c, breath, eyes, blink);
      c.restore();

      for (const f of fog) {
        f.x += f.speed * dt;
        if (f.x - f.r > w) f.x = -f.r;
        if (f.x + f.r < 0) f.x = w + f.r;
        glowDot(c, f.x, f.y, f.r, 'rgba(120,140,165,A)', 0.16);
      }
      for (const e of embers) {
        e.x += (e.vx + Math.sin(t + e.phase) * 8) * dt;
        e.y += e.vy * dt;
        if (e.y < -10) Object.assign(e, ember(W, H, false));
        glowDot(c, e.x, e.y, e.r * 5, e.color, 0.45 + 0.4 * Math.sin(t * 3 + e.phase));
      }
    },
  };
};

// ---------- общее для новых сцен ----------
// неподвижные части рисуем один раз на отдельном холсте: телефону так легче
function layer(w, h, paint) {
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.max(1, Math.ceil(w)), height: Math.max(1, Math.ceil(h)) });
  paint(canvas.getContext('2d'));
  return canvas;
}

function fill(c, w, h, stops) {
  const g = c.createLinearGradient(0, 0, 0, h);
  stops.forEach(([at, color]) => g.addColorStop(at, color));
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}

// ветка, которая делится на ветки; ends собирает концы — туда вешают цветы
function branch(c, x, y, angle, length, width, depth, ends) {
  const bend = R(-0.35, 0.35);
  const mx = x + Math.cos(angle + bend) * length * 0.5;
  const my = y + Math.sin(angle + bend) * length * 0.5;
  const ex = x + Math.cos(angle) * length;
  const ey = y + Math.sin(angle) * length;
  c.lineWidth = Math.max(1, width);
  c.beginPath();
  c.moveTo(x, y);
  c.quadraticCurveTo(mx, my, ex, ey);
  c.stroke();
  if (ends && depth < 3) ends.push({ x: mx, y: my });
  if (depth <= 0) return ends?.push({ x: ex, y: ey });
  for (const turn of [R(-0.8, -0.3), R(0.25, 0.75)]) branch(c, ex, ey, angle + turn, length * R(0.66, 0.8), width * 0.62, depth - 1, ends);
}

// ---------- вороны в снегопаде ----------
SCENES.ravens = () => {
  let birds = [], snow = [], fog = [], feathers = [];
  const bird = (w, h, anywhere, depth) => {
    const dir = Math.random() < 0.5 ? 1 : -1;
    return {
      dir, depth, x: anywhere ? R(0, w) : dir > 0 ? -160 : w + 160, y: R(h * 0.08, h * 0.75),
      vx: R(55, 110) * depth, vy: R(-16, 10), tilt: R(-0.35, 0.2), phase: R(0, TAU), beat: R(3.4, 5.5), wobble: R(0, TAU),
      size: Math.min(w, h) * (0.07 + 0.2 * depth * depth),
    };
  };
  return {
    resize(w, h) {
      const phone = w < 760;
      birds = [0.3, 0.38, 0.45, 0.55, 0.62, 0.75, 0.9, 1].slice(phone ? 2 : 0).map((d) => bird(w, h, true, d));
      snow = Array.from({ length: phone ? 90 : 190 }, () => ({ x: R(0, w), y: R(0, h), r: R(0.5, 2.6), vy: R(12, 40), phase: R(0, TAU) }));
      fog = Array.from({ length: 8 }, () => ({ x: R(0, w), y: R(h * 0.1, h), r: R(h * 0.2, h * 0.55), speed: R(6, 18), o: R(0.08, 0.2) }));
      feathers = Array.from({ length: phone ? 5 : 9 }, () => ({ x: R(0, w), y: R(0, h), s: R(6, 15), rot: R(0, TAU), vy: R(14, 30), phase: R(0, TAU) }));
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#6d6f74'], [0.35, '#3a3c41'], [0.75, '#121316'], [1, '#050506']]);
      for (const f of fog) {
        f.x += f.speed * dt;
        if (f.x - f.r > w) f.x = -f.r;
        glowDot(c, f.x, f.y, f.r, 'rgba(205,208,214,A)', f.o);
      }
      for (const b of birds) {
        b.phase += b.beat * dt;
        b.wobble += dt;
        b.x += b.dir * b.vx * dt;
        b.y += (b.vy + Math.sin(b.wobble * 0.9) * 14) * dt;
        if (b.x < -200 || b.x > w + 200 || b.y < -120 || b.y > h) Object.assign(b, bird(w, h, false, b.depth));
        const shade = Math.round(6 + (1 - b.depth) * 46);
        c.save();
        c.translate(b.x, b.y);
        c.rotate(b.tilt * b.dir + Math.sin(b.wobble * 0.8) * 0.12);
        c.globalAlpha = 0.45 + b.depth * 0.5;
        c.shadowColor = 'rgba(0,0,0,.8)';
        c.shadowBlur = b.depth > 0.8 ? 16 : 4;
        drawRaven(c, 0, 0, b.size, b.phase, b.dir, `rgb(${shade},${shade},${shade + 3})`, 1);
        c.restore();
      }
      c.fillStyle = '#0a0a0c';
      for (const f of feathers) {
        f.y += f.vy * dt;
        f.x += Math.sin(t * 1.3 + f.phase) * 22 * dt;
        if (f.y > h + 20) { f.y = -20; f.x = R(0, w); }
        c.save();
        c.translate(f.x, f.y);
        c.rotate(f.rot + Math.sin(t + f.phase) * 0.9);
        c.beginPath();
        c.moveTo(0, -f.s);
        c.quadraticCurveTo(f.s * 0.45, 0, 0, f.s);
        c.quadraticCurveTo(-f.s * 0.2, 0, 0, -f.s);
        c.fill();
        c.restore();
      }
      c.fillStyle = '#eef1f5';
      for (const s of snow) {
        s.y += s.vy * dt;
        s.x += Math.sin(t * 0.8 + s.phase) * 10 * dt - 6 * dt;
        if (s.y > h + 4) { s.y = -4; s.x = R(0, w * 1.1); }
        c.globalAlpha = 0.25 + s.r / 4;
        c.beginPath();
        c.arc(s.x, s.y, s.r, 0, TAU);
        c.fill();
      }
      c.globalAlpha = 1;
    },
  };
};

// ---------- чёрные бабочки ----------
function drawNoirButterfly(c, x, y, size, open, tilt, broken) {
  c.save();
  c.translate(x, y);
  c.rotate(tilt);
  for (const side of [1, -1]) {
    c.save();
    c.scale(side * open, 1);
    const paint = c.createRadialGradient(0, 0, size * 0.1, 0, 0, size * 1.15);
    paint.addColorStop(0, '#2b2b2e');
    paint.addColorStop(0.55, '#0c0c0e');
    paint.addColorStop(1, '#000');
    c.fillStyle = paint;
    c.strokeStyle = 'rgba(225,225,230,.5)';
    c.lineWidth = Math.max(1, size * 0.012);
    c.beginPath(); // верхнее крыло
    c.moveTo(size * 0.02, -size * 0.08);
    c.bezierCurveTo(size * 0.35, -size * 0.75, size * 0.85, -size * 1.05, size * 1.18, -size * 0.86);
    c.bezierCurveTo(size * 1.2, -size * 0.5, size * 0.95, -size * 0.1, size * 0.55, -size * 0.02);
    c.quadraticCurveTo(size * 0.25, size * 0.04, size * 0.02, 0);
    c.fill();
    c.stroke();
    c.beginPath(); // нижнее, у «разбитого» край рваный
    c.moveTo(size * 0.02, size * 0.04);
    c.bezierCurveTo(size * 0.45, size * 0.02, size * 0.85, size * 0.22, size * 0.8, size * 0.5);
    if (broken && side === 1) {
      c.lineTo(size * 0.6, size * 0.4); c.lineTo(size * 0.62, size * 0.66); c.lineTo(size * 0.42, size * 0.5);
      c.lineTo(size * 0.34, size * 0.72); c.lineTo(size * 0.18, size * 0.45);
    } else {
      c.bezierCurveTo(size * 0.72, size * 0.86, size * 0.32, size * 0.9, size * 0.18, size * 0.66);
    }
    c.quadraticCurveTo(size * 0.06, size * 0.3, size * 0.02, size * 0.1);
    c.fill();
    c.stroke();
    c.strokeStyle = 'rgba(190,190,200,.28)'; // прожилки
    for (const [vx, vy] of [[1.02, -0.78], [0.95, -0.48], [0.75, -0.18], [0.62, 0.34], [0.34, 0.6]]) {
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(size * vx * 0.4, size * vy * 0.75, size * vx, size * vy);
      c.stroke();
    }
    c.fillStyle = 'rgba(240,240,245,.75)';
    for (const [dx, dy, r] of [[1.04, -0.74, 0.028], [0.98, -0.58, 0.022], [0.9, -0.42, 0.018], [0.7, 0.46, 0.022], [0.6, 0.6, 0.016]]) {
      c.beginPath();
      c.arc(size * dx, size * dy, size * r, 0, TAU);
      c.fill();
    }
    c.restore();
  }
  c.fillStyle = '#050506';
  c.beginPath();
  c.ellipse(0, size * 0.08, size * 0.06, size * 0.42, 0, 0, TAU);
  c.arc(0, -size * 0.38, size * 0.08, 0, TAU);
  c.fill();
  c.strokeStyle = 'rgba(210,210,220,.7)';
  c.lineWidth = Math.max(1, size * 0.014);
  for (const side of [1, -1]) {
    c.beginPath();
    c.moveTo(0, -size * 0.42);
    c.quadraticCurveTo(side * size * 0.1, -size * 0.75, side * size * 0.3, -size * 0.82);
    c.stroke();
  }
  c.restore();
}

SCENES.butterfly = () => {
  let dots = [], smoke = [], shards = [], flyers = [];
  return {
    resize(w, h) {
      const phone = w < 760;
      dots = Array.from({ length: phone ? 40 : 80 }, () => ({ x: R(0, w), y: R(0, h), r: R(1, 3.6), vy: R(-12, -3), phase: R(0, TAU) }));
      smoke = Array.from({ length: 9 }, () => ({ x: R(0, w), y: R(h * 0.3, h * 1.05), r: R(h * 0.15, h * 0.4), speed: R(-10, 10), o: R(0.1, 0.24) }));
      shards = [];
      flyers = [
        { size: Math.min(w, h) * (phone ? 0.24 : 0.2), k: 1, seed: 0, broken: true },
        { size: Math.min(w, h) * 0.075, k: 1.7, seed: 2.6, broken: false },
        { size: Math.min(w, h) * 0.05, k: 2.3, seed: 4.4, broken: false },
      ];
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#4a4a4d'], [0.42, '#1d1d1f'], [1, '#040405']]);
      for (const s of smoke) {
        s.x += s.speed * dt;
        if (s.x - s.r > w) s.x = -s.r;
        if (s.x + s.r < 0) s.x = w + s.r;
        glowDot(c, s.x, s.y, s.r, 'rgba(215,215,220,A)', s.o * (0.75 + 0.25 * Math.sin(t * 0.5 + s.r)));
      }
      for (const d of dots) {
        d.y += d.vy * dt;
        d.x += Math.sin(t * 0.7 + d.phase) * 7 * dt;
        if (d.y < -8) { d.y = h + 8; d.x = R(0, w); }
        const a = 0.35 + 0.6 * (0.5 + 0.5 * Math.sin(t * 1.6 + d.phase)) ** 2;
        glowDot(c, d.x, d.y, d.r * 4, 'rgba(235,235,240,A)', a * 0.55);
        glowDot(c, d.x, d.y, d.r, 'rgba(255,255,255,A)', a);
      }
      for (const f of [...flyers].reverse()) {
        const x = w * (0.56 + 0.3 * Math.sin(t * 0.13 * f.k + f.seed));
        const y = h * (0.52 + 0.2 * Math.sin(t * 0.21 * f.k + 1 + f.seed));
        const tilt = 0.28 * Math.cos(t * 0.13 * f.k + f.seed);
        const open = 0.3 + 0.7 * Math.abs(Math.cos(t * (f.broken ? 1.9 : 4) + f.seed));
        glowDot(c, x, y, f.size * 2.1, 'rgba(235,235,245,A)', 0.2);
        drawNoirButterfly(c, x, y, f.size, open, tilt, f.broken);
        if (f.broken && shards.length < 70 && Math.random() < 0.5) {
          shards.push({ x: x + f.size * open * R(0.2, 0.8), y: y + f.size * R(0.35, 0.7), vx: R(-4, 40), vy: R(4, 36), s: R(2, f.size * 0.08), rot: R(0, TAU), spin: R(-3, 3), life: 1 });
        }
      }
      shards = shards.filter((p) => (p.life -= dt * 0.3) > 0);
      c.fillStyle = '#070708';
      c.strokeStyle = 'rgba(230,230,235,.45)';
      c.lineWidth = 1;
      for (const p of shards) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.globalAlpha = p.life;
        c.beginPath();
        c.moveTo(-p.s, 0); c.lineTo(p.s * 0.6, -p.s * 0.7); c.lineTo(p.s, p.s * 0.5); c.closePath();
        c.fill();
        c.stroke();
        c.restore();
      }
      c.globalAlpha = 1;
    },
  };
};

// ---------- лунные травы ----------
SCENES.moon = () => {
  let stars = [], clouds = [], tufts = [], flies = [], moon, face;
  return {
    resize(w, h) {
      const phone = w < 760;
      const r = Math.min(w, h) * (phone ? 0.2 : 0.17);
      moon = { x: w * (phone ? 0.68 : 0.74), y: h * 0.24, r };
      face = layer(r * 2, r * 2, (c) => {
        c.beginPath();
        c.arc(r, r, r, 0, TAU);
        c.clip();
        const g = c.createRadialGradient(r * 0.75, r * 0.7, r * 0.1, r, r, r);
        g.addColorStop(0, '#fff');
        g.addColorStop(0.7, '#e4e4e6');
        g.addColorStop(1, '#a9a9ae');
        c.fillStyle = g;
        c.fillRect(0, 0, r * 2, r * 2);
        for (let i = 0; i < 46; i++) glowDot(c, R(0, r * 2), R(0, r * 2), R(r * 0.05, r * 0.3), 'rgba(95,95,105,A)', R(0.12, 0.42));
      });
      stars = sparkles(phone ? 40 : 90, w, h * 0.7);
      clouds = Array.from({ length: 6 }, (_, i) => ({ x: R(0, w), y: moon.y + R(-r, r * 1.6), speed: R(5, 13), puffs: Array.from({ length: 9 }, () => ({ dx: R(-r * 1.3, r * 1.3), dy: R(-r * 0.22, r * 0.22), r: R(r * 0.22, r * 0.55) })), o: i < 3 ? 0.3 : 0.17 }));
      // пучки острых листьев по низу
      const n = phone ? 6 : 11;
      tufts = Array.from({ length: n }, (_, i) => ({
        x: (w * (i + R(0.1, 0.9))) / n, y: h + R(0, h * 0.04), phase: R(0, TAU),
        blades: Array.from({ length: phone ? 13 : 19 }, () => ({ a: R(-1.15, 1.15), len: h * R(0.08, 0.27), w: R(4, 11) })),
      }));
      flies = Array.from({ length: phone ? 18 : 34 }, () => ({ x: R(0, w), y: R(h * 0.45, h), phase: R(0, TAU), vy: R(-12, -3), r: R(1, 2.4) }));
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#1b1c20'], [0.5, '#0c0d0f'], [1, '#020203']]);
      drawSparkles(c, stars, t, '225,228,235');
      const { x, y, r } = moon;
      glowDot(c, x, y, r * 3.4, 'rgba(225,230,240,A)', 0.26 + 0.04 * Math.sin(t * 0.8));
      glowDot(c, x, y, r * 1.7, 'rgba(255,255,255,A)', 0.3);
      c.drawImage(face, x - r, y - r, r * 2, r * 2);
      for (const cloud of clouds) {
        cloud.x += cloud.speed * dt;
        if (cloud.x - r * 2 > w) cloud.x = -r * 2;
        for (const p of cloud.puffs) glowDot(c, cloud.x + p.dx, cloud.y + p.dy, p.r, 'rgba(150,153,162,A)', cloud.o);
      }
      for (const tuft of tufts) {
        const wind = Math.sin(t * 0.9 + tuft.phase) * 0.09 + Math.sin(t * 2.1 + tuft.phase) * 0.025;
        const light = Math.max(0, 1 - Math.abs(tuft.x - x) / (w * 0.7));
        for (const b of tuft.blades) {
          const a = -Math.PI / 2 + b.a + wind * (1 + Math.abs(b.a));
          const tipX = tuft.x + Math.cos(a) * b.len;
          const tipY = tuft.y + Math.sin(a) * b.len + Math.abs(b.a) * b.len * 0.18;
          const midX = tuft.x + Math.cos(a) * b.len * 0.5 - Math.sin(a) * b.w * 0.4;
          const midY = tuft.y + Math.sin(a) * b.len * 0.72;
          const g = c.createLinearGradient(tuft.x, tuft.y, tipX, tipY);
          g.addColorStop(0, '#000');
          const lit = Math.round(28 + light * 100);
          g.addColorStop(1, `rgb(${lit},${lit + 2},${lit + 8})`);
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(tuft.x - b.w, tuft.y);
          c.quadraticCurveTo(midX - b.w * 0.6, midY, tipX, tipY);
          c.quadraticCurveTo(midX + b.w * 0.6, midY, tuft.x + b.w, tuft.y);
          c.fill();
        }
      }
      for (const f of flies) {
        f.y += f.vy * dt;
        f.x += Math.sin(t + f.phase) * 12 * dt;
        if (f.y < h * 0.35) { f.y = h; f.x = R(0, w); }
        glowDot(c, f.x, f.y, f.r * 4, 'rgba(235,240,250,A)', 0.5 * (0.5 + 0.5 * Math.sin(t * 2.4 + f.phase)));
      }
    },
  };
};

// ---------- кровавая паутина ----------
SCENES.web = () => {
  let nodes = [], links = [], drops = [], falling = [], motes = [];
  return {
    resize(w, h) {
      const phone = w < 760;
      const cols = phone ? 8 : 15, rows = 5;
      // полотно паутины идёт волной наискосок через экран
      nodes = [];
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          const u = i / (cols - 1), v = j / (rows - 1);
          const spread = h * (0.16 + 0.2 * Math.abs(Math.cos(u * 3.4)));
          nodes.push({
            bx: -w * 0.08 + u * w * 1.16 + R(-w * 0.025, w * 0.025),
            by: h * (0.12 + u * 0.3) + Math.sin(u * 5.2) * h * 0.11 + (v - 0.5) * spread * 1.7 + R(-h * 0.025, h * 0.025),
            x: 0, y: 0, phase: R(0, TAU), col: i, row: j,
          });
        }
      }
      links = [];
      const at = (i, j) => nodes[i * rows + j];
      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          if (i + 1 < cols) links.push({ a: at(i, j), b: at(i + 1, j), w: j === 0 || j === rows - 1 ? R(3, 6) : R(1, 2.6), sag: R(-14, 22) });
          if (j + 1 < rows && Math.random() < 0.85) links.push({ a: at(i, j), b: at(i, j + 1), w: R(0.7, 2), sag: R(-16, 16) });
          if (i + 1 < cols && j + 1 < rows && Math.random() < 0.4) links.push({ a: at(i, j), b: at(i + 1, j + 1), w: R(0.6, 1.6), sag: R(-20, 20) });
        }
      }
      drops = Array.from({ length: phone ? 9 : 18 }, () => ({ node: Math.floor(R(0, nodes.length)), r: R(4, phone ? 14 : 22), phase: R(0, TAU) }));
      falling = Array.from({ length: phone ? 4 : 8 }, () => ({ node: Math.floor(R(0, nodes.length)), y: R(0, h), speed: 0, wait: R(0, 4) }));
      motes = sparkles(phone ? 24 : 50, w, h);
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#1c0306'], [0.55, '#0b0102'], [1, '#030001']]);
      glowDot(c, w * 0.72, h * 0.3, Math.max(w, h) * 0.55, 'rgba(160,8,20,A)', 0.34 + 0.08 * Math.sin(t * 0.9));
      drawSparkles(c, motes, t, '255,90,90');
      for (const n of nodes) {
        n.x = n.bx + Math.sin(t * 0.55 + n.phase) * 6;
        n.y = n.by + Math.cos(t * 0.7 + n.phase + n.col * 0.4) * 8;
      }
      c.lineCap = 'round';
      for (const l of links) {
        const mx = (l.a.x + l.b.x) / 2, my = (l.a.y + l.b.y) / 2 + l.sag;
        c.strokeStyle = 'rgba(128,6,16,.92)';
        c.lineWidth = l.w;
        c.beginPath();
        c.moveTo(l.a.x, l.a.y);
        c.quadraticCurveTo(mx, my, l.b.x, l.b.y);
        c.stroke();
        c.strokeStyle = 'rgba(255,95,95,.38)'; // блик по нити
        c.lineWidth = Math.max(0.5, l.w * 0.28);
        c.stroke();
      }
      const bead = (x, y, r, stretch = 1) => {
        c.save();
        c.translate(x, y);
        c.scale(1, stretch);
        const g = c.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.05, 0, 0, r);
        g.addColorStop(0, '#ffb3a8');
        g.addColorStop(0.3, '#e5232c');
        g.addColorStop(1, '#4a0008');
        c.fillStyle = g;
        c.beginPath();
        c.arc(0, 0, r, 0, TAU);
        c.fill();
        c.fillStyle = 'rgba(255,255,255,.75)';
        c.beginPath();
        c.ellipse(-r * 0.32, -r * 0.4, r * 0.18, r * 0.11, -0.6, 0, TAU);
        c.fill();
        c.restore();
      };
      for (const d of drops) {
        const n = nodes[d.node];
        const r = d.r * (1 + 0.09 * Math.sin(t * 1.7 + d.phase));
        glowDot(c, n.x, n.y + r * 0.6, r * 2.6, 'rgba(255,30,40,A)', 0.2);
        bead(n.x, n.y + r * 0.6, r, 1.08 + 0.06 * Math.sin(t * 1.2 + d.phase));
      }
      for (const f of falling) {
        const n = nodes[f.node];
        if (f.wait > 0) {
          f.wait -= dt;
          f.y = n.y;
          continue;
        }
        f.speed += 260 * dt;
        f.y += f.speed * dt;
        if (f.y > h + 20) Object.assign(f, { node: Math.floor(R(0, nodes.length)), speed: 0, wait: R(0.5, 4) });
        else bead(n.x, f.y, 3.4, 1.5 + f.speed / 500);
      }
    },
  };
};

// ---------- цветущая сакура ----------
SCENES.sakura = () => {
  let trees = [], petals = [], lights = [], stars = [];
  const petal = (w, h, anywhere) => ({ x: R(0, w * 1.15), y: anywhere ? R(0, h) : R(-60, -10), s: R(4, 9), rot: R(0, TAU), spin: R(-1.6, 1.6), flip: R(0, TAU), vy: R(18, 44), vx: R(-32, -6) });
  const flower = (c, x, y, r, tint) => {
    c.save();
    c.translate(x, y);
    c.rotate(R(0, TAU));
    c.fillStyle = tint;
    for (let i = 0; i < 5; i++) {
      c.rotate(TAU / 5);
      c.beginPath();
      c.ellipse(0, -r * 0.62, r * 0.46, r * 0.66, 0, 0, TAU);
      c.fill();
    }
    c.fillStyle = '#fff1f8';
    c.beginPath();
    c.arc(0, 0, r * 0.24, 0, TAU);
    c.fill();
    c.restore();
  };
  return {
    resize(w, h) {
      const phone = w < 760;
      const reach = Math.max(w * 0.17, h * 0.2);
      // две ветви из правого верхнего угла, нарисованные заранее
      trees = [[1.0, 0.04, Math.PI - 0.1, 1.15], [1.02, 0.3, Math.PI + 0.16, 0.7]].map(([px, py, angle, size], i) => {
        const lw = w * 1.1, lh = h * 0.85;
        const image = layer(lw, lh, (c) => {
          const ends = [];
          c.strokeStyle = '#1d0b1c';
          c.lineCap = 'round';
          branch(c, w * px, h * py + 8, angle, reach * size * (phone ? 0.75 : 1), 16 * size, 5, ends);
          const tints = ['#ff8fd0', '#ff6fc0', '#ffc2e6', '#e95bb4', '#ffdcf0'];
          for (const e of ends) {
            const n = phone ? 3 : 4;
            for (let k = 0; k < n; k++) flower(c, e.x + R(-22, 22), e.y + R(-14, 18), R(4, 9) * size + 1, tints[Math.floor(R(0, tints.length))]);
          }
        });
        return { image, x: w * px, y: h * py, phase: i * 2.1 };
      });
      petals = Array.from({ length: phone ? 28 : 55 }, () => petal(w, h, true));
      lights = Array.from({ length: phone ? 14 : 28 }, () => ({ x: R(0, w), y: R(0, h), r: R(6, 26), phase: R(0, TAU) }));
      stars = sparkles(phone ? 30 : 60, w, h * 0.8);
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#3b2a55'], [0.3, '#24294a'], [0.65, '#101524'], [1, '#06070d']]);
      glowDot(c, w * 0.75, h * 0.14, Math.max(w, h) * 0.5, 'rgba(255,110,200,A)', 0.28);
      drawSparkles(c, stars, t, '255,205,240');
      for (const l of lights) glowDot(c, l.x + Math.sin(t * 0.3 + l.phase) * 14, l.y, l.r, 'rgba(255,150,215,A)', 0.14 + 0.12 * Math.sin(t * 0.9 + l.phase));
      for (const tree of trees) {
        c.save();
        c.translate(tree.x, tree.y);
        c.rotate(Math.sin(t * 0.6 + tree.phase) * 0.014);
        c.drawImage(tree.image, -tree.x, -tree.y);
        c.restore();
      }
      c.fillStyle = '#ff9fd6';
      for (const p of petals) {
        p.y += p.vy * dt;
        p.x += (p.vx + Math.sin(t * 1.4 + p.flip) * 26) * dt;
        p.rot += p.spin * dt;
        p.flip += dt * 2.4;
        if (p.y > h + 12 || p.x < -20) Object.assign(p, petal(w, h, false));
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.scale(0.2 + 0.8 * Math.abs(Math.cos(p.flip)), 1);
        c.globalAlpha = 0.85;
        c.beginPath();
        c.moveTo(0, -p.s);
        c.quadraticCurveTo(p.s * 0.9, -p.s * 0.1, 0, p.s);
        c.quadraticCurveTo(-p.s * 0.9, -p.s * 0.1, 0, -p.s);
        c.fill();
        c.restore();
      }
      c.globalAlpha = 1;
    },
  };
};

// ---------- ночной страж на дереве ----------
function drawBat(c, x, y, size, flap) {
  c.save();
  c.translate(x, y);
  c.scale(size / 20, size / 20);
  c.beginPath();
  for (const side of [1, -1]) {
    c.moveTo(0, -2);
    c.quadraticCurveTo(side * 9, -8 - flap * 9, side * 20, -3 - flap * 10);
    c.quadraticCurveTo(side * 16, -1 - flap * 5, side * 14, 3 - flap * 3);
    c.quadraticCurveTo(side * 11, 0, side * 8, 4);
    c.quadraticCurveTo(side * 5, 1, 0, 4);
  }
  c.moveTo(-3, -1); c.lineTo(-2.4, -6); c.lineTo(0, -3); c.lineTo(2.4, -6); c.lineTo(3, -1);
  c.fill();
  c.restore();
}

SCENES.guard = () => {
  let stars = [], bats = [], fog = [], tree, perch, moon;
  return {
    resize(w, h) {
      const phone = w < 760;
      moon = { x: w * (phone ? 0.64 : 0.7), y: h * 0.25, r: Math.min(w, h) * (phone ? 0.2 : 0.17) };
      perch = { x: w * (phone ? 0.58 : 0.74), y: h * 0.66, s: Math.min(w, h) * (phone ? 0.11 : 0.1) };
      tree = layer(w, h, (c) => {
        c.strokeStyle = '#030505';
        c.fillStyle = '#030505';
        c.lineCap = 'round';
        const base = w * (phone ? 0.96 : 0.94);
        c.beginPath(); // ствол
        c.moveTo(base - w * 0.035, h);
        c.quadraticCurveTo(base - w * 0.055, h * 0.62, base - w * 0.005, h * 0.3);
        c.lineTo(base + w * 0.012, h * 0.27); // верхушка сходит на нет
        c.lineTo(base + w * 0.028, h * 0.36);
        c.quadraticCurveTo(base + w * 0.015, h * 0.65, base + w * 0.075, h);
        c.fill();
        branch(c, base + w * 0.012, h * 0.34, -Math.PI / 2 - 0.35, h * 0.14, 12, 4);
        branch(c, base, h * 0.46, Math.PI + 0.55, h * 0.12, 8, 3);
        c.lineWidth = Math.max(10, perch.s * 0.22); // сук, на котором сидят
        c.beginPath();
        c.moveTo(base - w * 0.02, perch.y + perch.s * 0.55);
        c.quadraticCurveTo(perch.x + perch.s * 1.4, perch.y + perch.s * 1.25, perch.x - perch.s * 1.7, perch.y + perch.s);
        c.stroke();
        branch(c, perch.x - perch.s * 1.6, perch.y + perch.s, Math.PI - 0.25, perch.s * 0.8, 5, 2);
      });
      stars = sparkles(phone ? 45 : 100, w, h * 0.8);
      bats = Array.from({ length: phone ? 4 : 7 }, () => ({ x: R(0, w), y: R(h * 0.08, h * 0.5), vx: R(30, 80) * (Math.random() < 0.5 ? 1 : -1), phase: R(0, TAU), size: R(9, 20) }));
      fog = Array.from({ length: 8 }, () => ({ x: R(0, w), y: R(h * 0.8, h * 1.05), r: R(h * 0.12, h * 0.3), speed: R(5, 14), o: R(0.1, 0.22) }));
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#0b1112'], [0.6, '#162022'], [1, '#040707']]);
      drawSparkles(c, stars, t, '215,230,225');
      glowDot(c, moon.x, moon.y, moon.r * 3, 'rgba(200,225,220,A)', 0.3);
      const disk = c.createRadialGradient(moon.x - moon.r * 0.3, moon.y - moon.r * 0.3, moon.r * 0.1, moon.x, moon.y, moon.r);
      disk.addColorStop(0, '#f1f6f3');
      disk.addColorStop(1, '#9fb1ad');
      c.fillStyle = disk;
      c.beginPath();
      c.arc(moon.x, moon.y, moon.r, 0, TAU);
      c.fill();
      for (const [dx, dy, r] of [[-0.3, -0.2, 0.26], [0.34, 0.12, 0.2], [-0.05, 0.44, 0.16], [0.18, -0.46, 0.12]]) glowDot(c, moon.x + dx * moon.r, moon.y + dy * moon.r, r * moon.r, 'rgba(95,115,112,A)', 0.55);
      c.fillStyle = '#030505';
      for (const b of bats) {
        b.phase += dt * 11;
        b.x += b.vx * dt;
        if (b.x < -40) b.x = w + 40;
        if (b.x > w + 40) b.x = -40;
        drawBat(c, b.x, b.y + Math.sin(b.phase * 0.22) * 16, b.size, Math.sin(b.phase));
      }
      c.drawImage(tree, 0, 0, w, h);
      const { x, y, s } = perch;
      const breathe = Math.sin(t * 1.3) * 0.03;
      c.save();
      c.translate(x, y + s);
      c.scale(1 + breathe * 0.5, 1 + breathe);
      c.fillStyle = '#05080a';
      c.strokeStyle = 'rgba(170,200,195,.32)';
      c.lineWidth = 1.5;
      for (const side of [1, -1]) { // сложенные крылья
        c.beginPath();
        c.moveTo(side * s * 0.2, -s * 1.55);
        c.quadraticCurveTo(side * s * 1.25, -s * 1.25, side * s * 0.95, s * 0.5);
        c.quadraticCurveTo(side * s * 0.72, s * 0.05, side * s * 0.55, s * 0.55);
        c.quadraticCurveTo(side * s * 0.4, s * 0.1, side * s * 0.15, s * 0.2);
        c.closePath();
        c.fill();
        c.stroke();
      }
      c.beginPath(); // тело и голова
      c.ellipse(0, -s * 0.7, s * 0.5, s * 0.78, 0, 0, TAU);
      c.fill();
      c.beginPath();
      c.arc(0, -s * 1.5, s * 0.43, 0, TAU);
      c.fill();
      c.strokeStyle = '#05080a';
      c.lineWidth = Math.max(2, s * 0.07);
      for (const side of [1, -1]) { // усики
        c.beginPath();
        c.moveTo(side * s * 0.16, -s * 1.85);
        c.quadraticCurveTo(side * s * 0.35, -s * 2.4, side * s * (0.75 + Math.sin(t * 0.9 + side) * 0.05), -s * 2.35);
        c.stroke();
      }
      const blink = t % 5.5 > 5.34 ? 0.1 : 1;
      for (const side of [1, -1]) {
        glowDot(c, side * s * 0.17, -s * 1.52, s * 0.42, 'rgba(255,25,35,A)', 0.55 * blink);
        c.fillStyle = '#ff3a40';
        c.beginPath();
        c.ellipse(side * s * 0.17, -s * 1.52, s * 0.085, s * 0.085 * blink, 0, 0, TAU);
        c.fill();
      }
      c.restore();
      for (const f of fog) {
        f.x += f.speed * dt;
        if (f.x - f.r > w) f.x = -f.r;
        glowDot(c, f.x, f.y, f.r, 'rgba(150,180,175,A)', f.o);
      }
    },
  };
};
