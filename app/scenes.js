'use strict';
// Живые фоны, нарисованные кодом: вороны под луной, лепестки роз, бабочка и владыка на троне.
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

SCENES.ravens = () => {
  let W = 0, H = 0;
  const moon = {};
  let craters = [], clouds = [], birds = [], stars = [];
  const bird = (anywhere) => {
    const depth = R(0.35, 1);
    const orbit = Math.random() < 0.4;
    const dir = Math.random() < 0.5 ? 1 : -1;
    return {
      depth, orbit, dir,
      x: anywhere ? R(0, W) : dir > 0 ? -60 : W + 60,
      y: R(H * 0.06, H * 0.8),
      angle: R(0, TAU), radius: R(1.25, 2.3), turn: R(0.12, 0.28) * (Math.random() < 0.5 ? 1 : -1),
      speed: R(45, 95) * depth, phase: R(0, TAU), beat: R(6, 9), wobble: R(0, TAU),
      size: 14 + 32 * depth,
    };
  };
  return {
    resize(w, h) {
      W = w; H = h;
      moon.r = Math.min(w, h) * (w < 760 ? 0.26 : 0.2);
      moon.x = w * (w < 760 ? 0.6 : 0.68);
      moon.y = h * 0.3;
      craters = Array.from({ length: 11 }, () => ({ a: R(0, TAU), d: R(0, 0.78), r: R(0.05, 0.17), o: R(0.06, 0.16) }));
      clouds = Array.from({ length: 7 }, () => ({ x: R(0, w), y: R(h * 0.2, h * 1.05), r: R(h * 0.25, h * 0.55), speed: R(5, 14) * (Math.random() < 0.5 ? 1 : -1), o: R(0.18, 0.4) }));
      birds = Array.from({ length: w < 760 ? 10 : 17 }, () => bird(true)).sort((a, b) => a.depth - b.depth);
      stars = sparkles(w < 760 ? 40 : 80, w, h * 0.7);
    },
    draw(c, w, h, t, dt) {
      const sky = c.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#0a0e15');
      sky.addColorStop(0.55, '#1c2531');
      sky.addColorStop(1, '#090b0f');
      c.fillStyle = sky;
      c.fillRect(0, 0, w, h);
      drawSparkles(c, stars, t, '190,205,225');

      const { x, y, r } = moon;
      glowDot(c, x, y, r * 2.8, 'rgba(190,210,230,A)', 0.3);
      const disk = c.createRadialGradient(x - r * 0.35, y - r * 0.35, r * 0.1, x, y, r);
      disk.addColorStop(0, '#eef2f5');
      disk.addColorStop(0.6, '#bcc7cf');
      disk.addColorStop(1, '#7c8994');
      c.fillStyle = disk;
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
      for (const k of craters) {
        c.fillStyle = `rgba(70,82,95,${k.o})`;
        c.beginPath();
        c.arc(x + Math.cos(k.a) * k.d * r, y + Math.sin(k.a) * k.d * r, k.r * r, 0, TAU);
        c.fill();
      }

      for (const cloud of clouds) {
        cloud.x += cloud.speed * dt;
        if (cloud.x - cloud.r > w) cloud.x = -cloud.r;
        if (cloud.x + cloud.r < 0) cloud.x = w + cloud.r;
        glowDot(c, cloud.x, cloud.y, cloud.r, 'rgba(120,135,150,A)', cloud.o * 0.5);
      }

      for (const b of birds) {
        b.phase += b.beat * dt;
        b.wobble += dt;
        let dir = b.dir;
        if (b.orbit) {
          b.angle += b.turn * dt;
          b.x = x + Math.cos(b.angle) * r * b.radius;
          b.y = y + Math.sin(b.angle) * r * b.radius * 0.5 + Math.sin(b.wobble) * 6;
          dir = -Math.sin(b.angle) * Math.sign(b.turn) > 0 ? 1 : -1;
        } else {
          b.x += b.dir * b.speed * dt;
          b.y += Math.sin(b.wobble * 0.7) * 10 * dt;
          if (b.x < -80 || b.x > w + 80) Object.assign(b, bird(false), { depth: b.depth, size: b.size, speed: b.speed });
        }
        const gliding = Math.sin(b.wobble * 0.4 + b.angle) > 0.55;
        const shade = Math.round(8 + (1 - b.depth) * 40);
        c.globalAlpha = 0.55 + b.depth * 0.45;
        drawRaven(c, b.x, b.y, b.size, b.phase, dir, `rgb(${shade},${shade + 4},${shade + 9})`, gliding ? 0.25 : 1);
        c.globalAlpha = 1;
      }
      const shadow = c.createLinearGradient(0, h * 0.75, 0, h);
      shadow.addColorStop(0, 'rgba(5,6,8,0)');
      shadow.addColorStop(1, 'rgba(5,6,8,.85)');
      c.fillStyle = shadow;
      c.fillRect(0, h * 0.75, w, h * 0.25);
    },
  };
};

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

// ---------- хрупкие крылья ----------
function drawButterfly(c, x, y, size, open, tilt, alpha) {
  c.save();
  c.translate(x, y);
  c.rotate(tilt);
  c.globalAlpha = alpha;
  const g = c.createRadialGradient(0, 0, size * 0.05, 0, 0, size * 1.1);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, '#fbf3d2');
  g.addColorStop(0.75, 'rgba(215,205,255,.75)');
  g.addColorStop(1, 'rgba(180,170,255,.2)');
  c.shadowColor = 'rgba(235,228,255,.9)';
  c.shadowBlur = size * 0.45;
  c.fillStyle = g;
  for (const side of [1, -1]) {
    c.save();
    c.scale(side * open, 1);
    c.beginPath();
    c.moveTo(0, -size * 0.05);
    c.bezierCurveTo(size * 0.5, -size * 0.95, size * 1.2, -size * 0.8, size * 0.98, -size * 0.25);
    c.bezierCurveTo(size * 0.88, -size * 0.02, size * 0.4, size * 0.05, 0, size * 0.02);
    c.fill();
    c.beginPath();
    c.moveTo(0, size * 0.02);
    c.bezierCurveTo(size * 0.58, size * 0.05, size * 0.78, size * 0.58, size * 0.46, size * 0.74);
    c.bezierCurveTo(size * 0.25, size * 0.84, size * 0.08, size * 0.46, 0, size * 0.1);
    c.fill();
    c.restore();
  }
  c.shadowBlur = 0;
  c.fillStyle = '#3d3a4a';
  c.beginPath();
  c.ellipse(0, size * 0.05, size * 0.05, size * 0.38, 0, 0, TAU);
  c.fill();
  c.strokeStyle = 'rgba(230,225,255,.8)';
  c.lineWidth = Math.max(1, size * 0.02);
  for (const side of [1, -1]) {
    c.beginPath();
    c.moveTo(0, -size * 0.3);
    c.quadraticCurveTo(side * size * 0.12, -size * 0.6, side * size * 0.25, -size * 0.7);
    c.stroke();
  }
  c.restore();
}

SCENES.butterfly = () => {
  let stars = [], trail = [], small = [];
  return {
    resize(w, h) {
      stars = sparkles(w < 760 ? 45 : 90, w, h);
      trail = [];
      small = [0, 1].map((i) => ({ phase: R(0, TAU), speed: R(0.15, 0.25), scale: R(0.3, 0.45), seed: i * 2.4 }));
    },
    draw(c, w, h, t, dt) {
      const bg = c.createRadialGradient(w * 0.5, h * 0.45, 0, w * 0.5, h * 0.45, Math.max(w, h) * 0.8);
      bg.addColorStop(0, '#2a2836');
      bg.addColorStop(0.6, '#14131b');
      bg.addColorStop(1, '#08080c');
      c.fillStyle = bg;
      c.fillRect(0, 0, w, h);
      drawSparkles(c, stars, t, '235,230,255');

      const size = Math.min(w, h) * (w < 760 ? 0.16 : 0.12);
      const path = (k, phase) => ({
        x: w * (0.5 + 0.33 * Math.sin(t * 0.21 * k + phase)),
        y: h * (0.45 + 0.24 * Math.sin(t * 0.34 * k + 1 + phase)),
      });
      const now = path(1, 0);
      const ahead = path(1, 0.05);
      const tilt = Math.max(-0.5, Math.min(0.5, (ahead.x - now.x) * 0.02));
      if (Math.random() < 0.55) {
        for (let i = 0; i < 1; i++) trail.push({ x: now.x + R(-size * 0.4, size * 0.4), y: now.y + R(-size * 0.2, size * 0.4), vx: R(-12, 12), vy: R(10, 40), life: 1, r: R(0.8, 2.6) });
      }
      trail = trail.filter((p) => (p.life -= dt * 0.45) > 0);
      for (const p of trail) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        glowDot(c, p.x, p.y, p.r * 3, 'rgba(250,245,220,A)', p.life * 0.75);
      }
      for (const b of small) {
        const at = path(b.speed * 4, b.seed);
        drawButterfly(c, w - at.x, h - at.y, size * b.scale, 0.2 + 0.8 * Math.abs(Math.cos(t * 7 + b.phase)), 0, 0.35);
      }
      glowDot(c, now.x, now.y, size * 2.2, 'rgba(240,235,255,A)', 0.22);
      drawButterfly(c, now.x, now.y, size, 0.18 + 0.82 * Math.abs(Math.cos(t * 4.5)), tilt, 1);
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


// =====================================================================================
// Детальные сцены. Всё сложное (перья, цветы, паутина) рисуется один раз в «спрайты»,
// а в каждом кадре они только двигаются: поэтому красиво и не тормозит.
// =====================================================================================
const DETAIL = 1.5;
function sprite(w, h, paint, blur = 0) {
  const make = () => Object.assign(document.createElement('canvas'), { width: Math.max(2, Math.ceil(w * DETAIL)), height: Math.max(2, Math.ceil(h * DETAIL)) });
  let image = make();
  const c = image.getContext('2d');
  c.scale(DETAIL, DETAIL);
  paint(c);
  if (blur && 'filter' in c) { // мягкая «глубина резкости»; на старых iPhone просто без неё
    const soft = make();
    const s = soft.getContext('2d');
    s.filter = `blur(${blur * DETAIL}px)`;
    s.drawImage(image, 0, 0);
    image = soft;
  }
  return { image, w, h };
}
const stamp = (c, s, x, y, scale = 1) => c.drawImage(s.image, x, y, s.w * scale, s.h * scale);
const orb = (color) => sprite(64, 64, (c) => {
  const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, `rgba(${color},1)`);
  g.addColorStop(0.22, `rgba(${color},.85)`);
  g.addColorStop(0.45, `rgba(${color},.25)`);
  g.addColorStop(1, `rgba(${color},0)`);
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 64);
});
const dot = (c, s, x, y, r, alpha = 1) => { c.globalAlpha = alpha; c.drawImage(s.image, x - r, y - r, r * 2, r * 2); c.globalAlpha = 1; };
const smokeSprite = (color) => sprite(256, 256, (c) => {
  for (let i = 0; i < 70; i++) {
    const a = R(0, TAU), d = R(0, 78) ** 1;
    const x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d * 0.7, r = R(16, 48);
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${color},.11)`);
    g.addColorStop(1, `rgba(${color},0)`);
    c.fillStyle = g;
    c.fillRect(x - r, y - r, r * 2, r * 2);
  }
});

// одно перо: от корня вдоль оси X, с сердцевиной и светлой кромкой
function feather(c, x, y, angle, len, width, dark, light) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  const g = c.createLinearGradient(0, -width, 0, width);
  g.addColorStop(0, light);
  g.addColorStop(0.35, dark);
  g.addColorStop(1, '#000');
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, -width * 0.35);
  c.bezierCurveTo(len * 0.3, -width * 0.8, len * 0.78, -width * 0.62, len, width * 0.08);
  c.bezierCurveTo(len * 0.82, width * 0.55, len * 0.35, width * 0.62, 0, width * 0.35);
  c.fill();
  c.strokeStyle = 'rgba(170,175,188,.22)';
  c.lineWidth = Math.max(0.5, width * 0.06);
  c.beginPath();
  c.moveTo(0, 0);
  c.quadraticCurveTo(len * 0.5, -width * 0.14, len * 0.93, width * 0.06);
  c.stroke();
  c.restore();
}

// крыло: плечо в точке (0,0), кончик уходит вправо-вверх, перья свисают вниз
function wingSprite(s, tone, blur) {
  const W = s * 2.3, H = s * 2.1, ox = s * 0.15, oy = s * 1.15;
  const image = sprite(W, H, (c) => {
    c.translate(ox, oy);
    const arm = (t) => ({ // кость крыла
      x: 2 * (1 - t) * t * s * 0.35 + t * t * s * 0.95,
      y: 2 * (1 - t) * t * -s * 0.62 + t * t * -s * 0.6,
    });
    const [dark, light] = tone;
    const wrist = arm(1);
    for (let i = 0; i < 12; i++) { // маховые на конце веером
      const k = i / 11;
      feather(c, wrist.x - k * s * 0.08, wrist.y + k * s * 0.06, -0.55 + k * 1.75, s * (1.12 - 0.45 * k * k - 0.1 * (1 - k)), s * 0.085, dark, light);
    }
    for (let i = 14; i >= 0; i--) { // второстепенные вдоль руки
      const t = i / 14, p = arm(t);
      feather(c, p.x, p.y, 1.75 - t * 0.55, s * (0.55 + 0.2 * t), s * 0.09, dark, light);
    }
    for (const [row, size] of [[0, 0.34], [1, 0.19]]) { // кроющие в два ряда
      for (let i = 16; i >= 0; i--) {
        const t = i / 16, p = arm(t);
        feather(c, p.x, p.y + (1 - row) * s * 0.015, 1.5 - t * 1.0, s * size, s * 0.06, dark, light);
      }
    }
    c.strokeStyle = dark;
    c.lineWidth = s * 0.075;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(0, 0);
    c.quadraticCurveTo(s * 0.35, -s * 0.62, s * 0.95, -s * 0.6);
    c.stroke();
  }, blur);
  return { ...image, ox, oy };
}

function ravenBody(s, tone, blur) {
  const [dark, light] = tone;
  const W = s * 2.2, H = s * 1.1, ox = s * 1.05, oy = s * 0.55;
  const image = sprite(W, H, (c) => {
    c.translate(ox, oy);
    for (let i = -3; i <= 3; i++) feather(c, -s * 0.38, i * s * 0.018, Math.PI + i * 0.09, s * (0.66 - Math.abs(i) * 0.03), s * 0.07, dark, light);
    const g = c.createLinearGradient(0, -s * 0.25, 0, s * 0.25);
    g.addColorStop(0, light);
    g.addColorStop(0.3, dark);
    g.addColorStop(1, '#000');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(-s * 0.48, -s * 0.03);
    c.bezierCurveTo(-s * 0.2, -s * 0.22, s * 0.2, -s * 0.24, s * 0.4, -s * 0.2);
    c.bezierCurveTo(s * 0.52, -s * 0.3, s * 0.7, -s * 0.24, s * 0.72, -s * 0.13); // голова
    c.bezierCurveTo(s * 0.66, -s * 0.02, s * 0.5, s * 0.02, s * 0.42, s * 0.08);
    c.bezierCurveTo(s * 0.18, s * 0.24, -s * 0.22, s * 0.18, -s * 0.48, s * 0.05);
    c.fill();
    c.fillStyle = dark; // клюв
    c.beginPath();
    c.moveTo(s * 0.68, -s * 0.21);
    c.quadraticCurveTo(s * 0.92, -s * 0.18, s * 1.02, -s * 0.07);
    c.quadraticCurveTo(s * 0.86, -s * 0.09, s * 0.68, -s * 0.07);
    c.fill();
    c.fillStyle = 'rgba(225,230,240,.85)';
    c.beginPath();
    c.arc(s * 0.6, -s * 0.15, s * 0.018, 0, TAU);
    c.fill();
    for (let i = 0; i < 26; i++) feather(c, R(-s * 0.35, s * 0.35), R(-s * 0.13, s * 0.1), Math.PI + R(-0.25, 0.25), R(s * 0.1, s * 0.2), s * 0.022, dark, light);
  }, blur);
  return { ...image, ox, oy };
}

// ---------- вороны в тумане ----------
SCENES.crows = () => {
  let birds = [], snow = [], smoke, flake, puffs = [], quills = [];
  return {
    resize(w, h) {
      const phone = w < 760;
      const u = Math.min(w, h);
      smoke = smokeSprite('232,234,238');
      flake = orb('245,247,250');
      puffs = Array.from({ length: 11 }, () => ({ x: R(-0.2, 1), y: R(-0.2, 0.75), s: R(0.7, 1.5), v: R(3, 11), o: R(0.45, 0.95) }));
      // [где x, где y, размер, размытие, наклон, куда летит, тон]
      const plan = [
        [0.86, 0.16, 0.07, 1.6, 0.25, -1, ['#3b3d44', '#8a8d97']],
        [0.24, 0.3, 0.08, 2.2, -0.2, 1, ['#383a41', '#82858f']],
        [0.66, 0.43, 0.25, 0.7, -0.32, -1, ['#0d0e12', '#4a4e5a']],
        [0.22, 0.68, 0.36, 2.6, 0.38, 1, ['#08090c', '#343842']],
        [0.9, 0.8, 0.15, 1.2, -0.12, -1, ['#101116', '#454955']],
      ];
      birds = plan.map(([px, py, size, blur, tilt, dir, tone], i) => {
        const s = u * size * (phone ? 1.05 : 1);
        return { x: w * px, y: h * py, home: h * py, s, tilt, dir, phase: i * 1.9, beat: 2.6 - size * 3, v: 9 + size * 60, wing: wingSprite(s, tone, blur), body: ravenBody(s, tone, blur) };
      });
      snow = Array.from({ length: phone ? 110 : 230 }, () => { const near = Math.random() ** 3; return { x: R(0, w), y: R(0, h), r: 1 + near * 9, vy: 9 + near * 46, phase: R(0, TAU), a: 0.85 - near * 0.45 }; });
      quills = Array.from({ length: phone ? 4 : 8 }, () => ({ x: R(0, w), y: R(0, h), len: R(u * 0.03, u * 0.07), rot: R(0, TAU), vy: R(10, 24), phase: R(0, TAU) }));
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#a9acb2'], [0.3, '#6c6f76'], [0.62, '#2a2c31'], [0.85, '#0d0e10'], [1, '#050506']]);
      for (const p of puffs) {
        const size = Math.max(w, h) * 0.55 * p.s;
        const x = ((p.x * w + t * p.v) % (w + size)) - size * 0.3;
        c.globalAlpha = p.o;
        c.drawImage(smoke.image, x, p.y * h, size, size);
      }
      c.globalAlpha = 1;
      for (const b of birds) {
        b.x += b.dir * b.v * dt;
        if (b.x > w + b.s * 2) b.x = -b.s * 2;
        if (b.x < -b.s * 2) b.x = w + b.s * 2;
        b.phase += b.beat * dt;
        const flap = 0.18 + 0.82 * Math.sin(b.phase);
        c.save();
        c.translate(b.x, b.home + Math.sin(b.phase - 1.2) * b.s * 0.11);
        c.scale(b.dir, 1);
        c.rotate(b.tilt + Math.sin(t * 0.4 + b.phase * 0.1) * 0.05);
        const wing = (dx, dy, rot, sx, sy, alpha) => {
          c.save();
          c.translate(dx, dy);
          c.rotate(rot);
          c.scale(sx, sy);
          c.globalAlpha = alpha;
          stamp(c, b.wing, -b.wing.ox, -b.wing.oy);
          c.restore();
        };
        wing(b.s * 0.14, -b.s * 0.08, -0.12, 0.82, flap * 0.86, 0.9); // дальнее
        wing(b.s * 0.02, -b.s * 0.06, 0.05, -0.55, flap * 0.7, 0.9);
        stamp(c, b.body, -b.body.ox, -b.body.oy);
        wing(b.s * 0.08, 0, 0.02, -1.05, flap, 1); // ближнее, раскрыто назад
        c.restore();
      }
      c.fillStyle = 'rgba(12,13,17,.85)';
      for (const q of quills) {
        q.y += q.vy * dt;
        q.x += Math.sin(t * 0.9 + q.phase) * 20 * dt;
        if (q.y > h + 30) { q.y = -30; q.x = R(0, w); }
        feather(c, q.x, q.y, q.rot + Math.sin(t * 0.8 + q.phase), q.len, q.len * 0.16, '#111218', '#50545f');
      }
      for (const s of snow) {
        s.y += s.vy * dt;
        s.x += (Math.sin(t * 0.7 + s.phase) * 9 - 7) * dt;
        if (s.y > h + 10) { s.y = -10; s.x = R(0, w * 1.15); }
        dot(c, flake, s.x, s.y, s.r, s.a);
      }
      const shade = c.createLinearGradient(0, h * 0.72, 0, h);
      shade.addColorStop(0, 'rgba(3,3,4,0)');
      shade.addColorStop(1, 'rgba(3,3,4,.9)');
      c.fillStyle = shade;
      c.fillRect(0, h * 0.72, w, h * 0.28);
    },
  };
};

// ---------- бабочка нуар ----------
function noirWing(s) {
  const W = s * 1.4, H = s * 2.1, ox = s * 0.05, oy = s * 1.15;
  const upper = () => { const p = new Path2D(); p.moveTo(0, -s * 0.06);
    p.bezierCurveTo(s * 0.06, -s * 0.62, s * 0.5, -s * 1.12, s * 0.98, -s * 1.08);
    p.bezierCurveTo(s * 1.2, -s * 1.05, s * 1.24, -s * 0.82, s * 1.12, -s * 0.58);
    p.bezierCurveTo(s * 1.0, -s * 0.3, s * 0.86, -s * 0.06, s * 0.5, 0);
    p.quadraticCurveTo(s * 0.2, s * 0.05, 0, s * 0.02); p.closePath(); return p; };
  const lower = () => { const p = new Path2D(); p.moveTo(0, s * 0.02);
    p.bezierCurveTo(s * 0.42, -s * 0.04, s * 0.92, s * 0.14, s * 0.9, s * 0.42);
    // рваный край: крыло рассыпается
    p.lineTo(s * 0.7, s * 0.4); p.lineTo(s * 0.78, s * 0.58); p.lineTo(s * 0.58, s * 0.56); p.lineTo(s * 0.6, s * 0.78);
    p.lineTo(s * 0.44, s * 0.66); p.lineTo(s * 0.34, s * 0.86); p.lineTo(s * 0.24, s * 0.62);
    p.bezierCurveTo(s * 0.12, s * 0.5, s * 0.03, s * 0.3, 0, s * 0.12); p.closePath(); return p; };
  const image = sprite(W, H, (c) => {
    c.translate(ox, oy);
    for (const [path, ex, ey] of [[lower(), 0.55, 0.4], [upper(), 0.7, -0.6]]) {
      const g = c.createRadialGradient(0, 0, s * 0.05, 0, 0, s * 1.35);
      g.addColorStop(0, '#000');
      g.addColorStop(0.45, '#0b0b0d');
      g.addColorStop(0.72, '#2c2c30');
      g.addColorStop(1, '#08080a');
      c.fillStyle = g;
      c.fill(path);
      c.save();
      c.clip(path);
      c.lineCap = 'round';
      for (let i = 0; i < 9; i++) { // прожилки веером с ответвлениями
        const k = i / 8 - 0.5;
        const tx = s * (ex + k * 0.75), ty = s * (ey + k * (ey < 0 ? 0.95 : -0.55));
        c.strokeStyle = 'rgba(200,202,212,.34)';
        c.lineWidth = s * 0.008;
        c.beginPath();
        c.moveTo(0, 0);
        c.quadraticCurveTo(tx * 0.38, ty * 0.75, tx * 1.15, ty * 1.1);
        c.stroke();
        c.lineWidth = s * 0.004;
        for (const at of [0.45, 0.66]) {
          c.beginPath();
          c.moveTo(tx * at * 0.9, ty * at * 1.12);
          c.quadraticCurveTo(tx * (at + 0.1), ty * (at + 0.05), tx * (at + 0.27), ty * (at + 0.34 * (i % 2 ? 1 : -1)));
          c.stroke();
        }
      }
      for (let i = 0; i < 700; i++) { // чешуйки
        const a = R(0, TAU), d = R(0.2, 1.25) * s;
        c.fillStyle = `rgba(235,235,245,${R(0.03, 0.16)})`;
        c.fillRect(Math.abs(Math.cos(a)) * d, Math.sin(a) * d, 1.2, 1.2);
      }
      c.shadowColor = 'rgba(255,255,255,.9)'; // свечение по краю изнутри
      c.shadowBlur = s * 0.09 * DETAIL;
      c.strokeStyle = 'rgba(255,255,255,.55)';
      c.lineWidth = s * 0.022;
      c.stroke(path);
      c.restore();
      c.strokeStyle = 'rgba(235,236,245,.65)';
      c.lineWidth = s * 0.006;
      c.stroke(path);
    }
    c.fillStyle = 'rgba(245,246,255,.92)';
    for (const [dx, dy, r] of [[1.04, -0.94, 0.02], [1.11, -0.82, 0.024], [1.1, -0.68, 0.018], [1.03, -0.53, 0.015], [0.92, -0.36, 0.012], [0.8, 0.26, 0.018], [0.68, 0.3, 0.012]]) {
      c.beginPath();
      c.arc(s * dx, s * dy, s * r, 0, TAU);
      c.fill();
    }
  });
  return { ...image, ox, oy };
}

SCENES.noir = () => {
  let s = 100, wing, light, smoke, puffs = [], orbs = [], shards = [], x = 0, y = 0;
  return {
    resize(w, h) {
      const phone = w < 760;
      s = Math.min(w, h) * (phone ? 0.36 : 0.3);
      x = w * (phone ? 0.52 : 0.6);
      y = h * 0.66;
      wing = noirWing(s);
      light = orb('245,246,252');
      smoke = smokeSprite('220,222,230');
      puffs = Array.from({ length: 12 }, () => ({ dx: R(-1, 1), dy: R(-0.25, 0.9), size: R(1.8, 3.6), phase: R(0, TAU), o: R(0.25, 0.7) }));
      orbs = Array.from({ length: phone ? 34 : 60 }, () => ({ x: R(0, w), y: R(0, h * 0.85), r: R(2, 6) + (Math.random() < 0.12 ? R(6, 12) : 0), phase: R(0, TAU), v: R(3, 11) }));
      shards = [];
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#3c3c40'], [0.35, '#232326'], [0.75, '#0c0c0e'], [1, '#020203']]);
      dot(c, light, x, y - s * 0.35, s * 3.1, 0.34 + 0.04 * Math.sin(t));
      for (const p of puffs) {
        const size = s * p.size;
        c.globalAlpha = p.o * (0.8 + 0.2 * Math.sin(t * 0.5 + p.phase));
        c.drawImage(smoke.image, x + p.dx * s * 2.6 + Math.sin(t * 0.14 + p.phase) * s * 0.5 - size / 2, y + p.dy * s - size / 2, size, size);
      }
      c.globalAlpha = 1;
      for (const o of orbs) {
        o.y -= o.v * dt;
        o.x += Math.sin(t * 0.6 + o.phase) * 7 * dt;
        if (o.y < -12) { o.y = h * 0.85; o.x = R(0, w); }
        dot(c, light, o.x, o.y, o.r * 2.2, 0.25 + 0.7 * (0.5 + 0.5 * Math.sin(t * 1.7 + o.phase)) ** 2);
      }
      const bx = x + Math.sin(t * 0.37) * s * 0.22;
      const by = y + Math.sin(t * 0.81) * s * 0.11;
      const open = 0.42 + 0.58 * Math.abs(Math.cos(t * 1.35));
      c.save();
      c.translate(bx, by);
      c.rotate(-0.16 + Math.sin(t * 0.37) * 0.08);
      for (const [side, k] of [[-1, 0.82], [1, 1]]) {
        c.save();
        c.scale(side * open * k, 1);
        stamp(c, wing, -wing.ox, -wing.oy);
        c.restore();
      }
      c.fillStyle = '#040405'; // тельце
      c.strokeStyle = 'rgba(225,226,235,.6)';
      c.lineWidth = Math.max(1, s * 0.008);
      c.beginPath();
      c.ellipse(0, s * 0.14, s * 0.05, s * 0.36, 0.05, 0, TAU);
      c.ellipse(0, -s * 0.16, s * 0.07, s * 0.14, 0, 0, TAU);
      c.arc(0, -s * 0.34, s * 0.065, 0, TAU);
      c.fill();
      for (const side of [1, -1]) {
        c.beginPath();
        c.moveTo(side * s * 0.02, -s * 0.38);
        c.bezierCurveTo(side * s * 0.08, -s * 0.7, side * s * 0.22, -s * 0.82, side * s * 0.34, -s * 0.84);
        c.stroke();
        c.beginPath();
        c.arc(side * s * 0.34, -s * 0.84, s * 0.018, 0, TAU);
        c.fill();
      }
      c.restore();
      if (shards.length < 110 && Math.random() < 0.8) {
        const side = Math.random() < 0.75 ? 1 : -1;
        const life = 1;
        shards.push({ x: bx + side * open * s * R(0.25, 0.8), y: by + s * R(0.38, 0.75), vx: side * R(2, 34), vy: R(-6, 30), size: R(1.5, s * 0.065), rot: R(0, TAU), spin: R(-2.5, 2.5), life });
      }
      shards = shards.filter((p) => (p.life -= dt * 0.26) > 0);
      c.fillStyle = '#060607';
      c.strokeStyle = 'rgba(240,240,248,.55)';
      c.lineWidth = 0.8;
      for (const p of shards) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.globalAlpha = Math.min(1, p.life * 1.6);
        c.beginPath();
        c.moveTo(-p.size, -p.size * 0.2); c.lineTo(p.size * 0.3, -p.size * 0.75); c.lineTo(p.size, p.size * 0.25); c.lineTo(-p.size * 0.2, p.size * 0.6); c.closePath();
        c.fill();
        c.stroke();
        c.restore();
      }
      c.globalAlpha = 1;
    },
  };
};

// ---------- лунные травы ----------
function moonFace(r) {
  return sprite(r * 2, r * 2, (c) => {
    c.beginPath();
    c.arc(r, r, r, 0, TAU);
    c.clip();
    const g = c.createRadialGradient(r * 0.8, r * 0.75, r * 0.1, r, r, r);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.75, '#e9e9ea');
    g.addColorStop(1, '#b9b9be');
    c.fillStyle = g;
    c.fillRect(0, 0, r * 2, r * 2);
    const spot = (x, y, size, a) => {
      const s = c.createRadialGradient(x, y, size * 0.2, x, y, size);
      s.addColorStop(0, `rgba(105,105,115,${a})`);
      s.addColorStop(1, 'rgba(105,105,115,0)');
      c.fillStyle = s;
      c.fillRect(x - size, y - size, size * 2, size * 2);
    };
    // тёмные «моря» как на настоящей луне
    for (const [mx, my, mr] of [[0.7, 0.62, 0.34], [1.15, 0.5, 0.24], [1.3, 0.9, 0.3], [0.95, 1.05, 0.2], [0.55, 1.15, 0.22], [1.45, 1.25, 0.18]]) {
      for (let i = 0; i < 14; i++) spot(r * mx + R(-r * mr, r * mr) * 0.7, r * my + R(-r * mr, r * mr) * 0.7, r * mr * R(0.3, 0.7), R(0.12, 0.26));
    }
    for (let i = 0; i < 260; i++) {
      const x = R(0, r * 2), y = R(0, r * 2), size = r * (Math.random() < 0.05 ? R(0.06, 0.1) : R(0.008, 0.035));
      c.fillStyle = `rgba(110,110,120,${R(0.1, 0.3)})`;
      c.beginPath();
      c.arc(x, y, size, 0, TAU);
      c.fill();
      c.strokeStyle = 'rgba(255,255,255,.45)';
      c.lineWidth = Math.max(0.5, size * 0.3);
      c.beginPath();
      c.arc(x, y, size, 0.2, 2.6);
      c.stroke();
    }
  });
}

// пушистый султан из сотен тонких травинок, верхушки в лунном свете
function plume(len, spread, lean) {
  const W = len * 1.8, H = len * 1.35, ox = W / 2, oy = H;
  const image = sprite(W, H, (c) => {
    c.translate(ox, oy);
    c.lineCap = 'round';
    const count = 900;
    for (let i = 0; i < count; i++) {
      const k = i / count;
      const along = R(0.05, 1);
      const bx = Math.sin(along * 1.6) * lean * len * along, by = -along * len * 0.72; // стебель
      const a = -Math.PI / 2 + lean * along * 1.4 + R(-spread, spread) * (1 - along * 0.35);
      const l = len * R(0.18, 0.48) * (1.15 - along * 0.45);
      const ex = bx + Math.cos(a) * l, ey = by + Math.sin(a) * l;
      const bright = Math.round(12 + k * k * 150 * along);
      const g = c.createLinearGradient(bx, by, ex, ey);
      g.addColorStop(0, 'rgba(3,3,5,.95)');
      g.addColorStop(1, `rgba(${bright},${bright + 2},${bright + 10},.92)`);
      c.strokeStyle = g;
      c.lineWidth = R(0.6, 2.2);
      c.beginPath();
      c.moveTo(bx, by);
      c.quadraticCurveTo(bx + Math.cos(a) * l * 0.55, by + Math.sin(a) * l * 0.75, ex + R(-6, 6), ey + R(0, 8));
      c.stroke();
    }
  });
  return { ...image, ox, oy };
}

SCENES.moon = () => {
  let stars = [], face, wisp, glow, plumes = [], wisps = [], flies = [], moon;
  return {
    resize(w, h) {
      const phone = w < 760;
      const u = Math.min(w, h);
      moon = { x: w * (phone ? 0.68 : 0.73), y: h * (phone ? 0.2 : 0.24), r: u * (phone ? 0.2 : 0.17) };
      face = moonFace(moon.r);
      glow = orb('225,230,245');
      wisp = smokeSprite('178,182,194');
      stars = sparkles(phone ? 55 : 120, w, h * 0.7);
      wisps = [[-0.9, 0.45, 3.8, 1.5, 0.95], [0.5, 0.95, 3, 1.2, 0.9], [-2.6, 0.1, 3, 0.75, 0.6], [1.9, -0.4, 2.4, 0.6, 0.55], [-4.2, 1.6, 4, 1, 0.35]]
        .map(([dx, dy, sx, sy, o], i) => ({ dx: dx * moon.r, dy: dy * moon.r, w: sx * moon.r, h: sy * moon.r, o, phase: i * 1.7 }));
      const set = [[0.5, 0.44, 0.1], [0.34, 0.33, -0.35], [0.66, 0.36, 0.42], [0.14, 0.24, 0.2], [0.86, 0.27, -0.25], [0.45, 0.27, -0.6], [0.6, 0.22, 0.65], [0.02, 0.2, 0.4], [0.98, 0.2, -0.4]];
      plumes = set.map(([px, len, lean], i) => ({ x: w * px, y: h + u * 0.04, lean, phase: i * 1.3, sprite: plume(h * len * (phone ? 0.95 : 1.12), 1.15, lean) })).reverse();
      flies = Array.from({ length: phone ? 18 : 36 }, () => ({ x: R(w * 0.1, w * 0.9), y: R(h * 0.4, h), phase: R(0, TAU), v: R(4, 14), r: R(1.5, 3.6) }));
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#121317'], [0.55, '#08090b'], [1, '#010102']]);
      drawSparkles(c, stars, t, '225,228,240');
      const { x, y, r } = moon;
      dot(c, glow, x, y, r * 3.6, 0.3 + 0.03 * Math.sin(t * 0.8));
      dot(c, glow, x, y, r * 1.9, 0.45);
      stamp(c, face, x - r, y - r);
      for (const p of wisps) {
        const dx = p.dx + Math.sin(t * 0.07 + p.phase) * r * 0.9;
        c.globalAlpha = p.o;
        c.drawImage(wisp.image, x + dx - p.w / 2, y + p.dy - p.h / 2, p.w, p.h);
        c.drawImage(wisp.image, x + dx - p.w * 0.1, y + p.dy - p.h * 0.3, p.w * 0.8, p.h * 0.6);
      }
      c.globalAlpha = 1;
      dot(c, glow, w * 0.5, h * 0.98, Math.min(w, h) * 0.55, 0.13);
      for (const p of plumes) {
        c.save();
        c.translate(p.x, p.y);
        c.rotate(Math.sin(t * 0.8 + p.phase) * 0.035 + Math.sin(t * 1.9 + p.phase) * 0.008);
        stamp(c, p.sprite, -p.sprite.ox, -p.sprite.oy);
        c.restore();
      }
      for (const f of flies) {
        f.y -= f.v * dt;
        f.x += Math.sin(t + f.phase) * 14 * dt;
        if (f.y < h * 0.3) { f.y = h; f.x = R(w * 0.1, w * 0.9); }
        dot(c, glow, f.x, f.y, f.r * 3, 0.75 * (0.5 + 0.5 * Math.sin(t * 2.2 + f.phase)));
      }
    },
  };
};

// ---------- кровавая паутина ----------
// тягучее полотно: сплошная красная лента, в которой вырезаны овальные дыры, по краям дыр блики
function membrane(w, h, holeSize, tone, blur) {
  const [deep, mid, rim] = tone;
  const top = (x) => h * (0.08 + 0.2 * (x / w)) + Math.sin((x / w) * 6.2) * h * 0.09;
  const bottom = (x) => h * (0.55 + 0.22 * (x / w)) + Math.sin((x / w) * 4.1 + 2) * h * 0.15;
  return sprite(w, h, (c) => {
    const g = c.createLinearGradient(0, 0, w * 0.2, h);
    g.addColorStop(0, mid);
    g.addColorStop(0.5, deep);
    g.addColorStop(1, mid);
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, top(0));
    for (let x = 0; x <= w; x += 12) c.lineTo(x, top(x));
    for (let x = w; x >= 0; x -= 12) c.lineTo(x, bottom(x));
    c.closePath();
    c.fill();
    const holes = [];
    const step = holeSize * 1.5;
    for (let col = 0; col * step < w + step; col++) {
      const x = col * step;
      for (let y = top(Math.min(w, x)) + holeSize * 0.3; y < bottom(Math.min(w, x)); y += step * 0.72) {
        const size = holeSize * R(0.45, 1.05);
        holes.push({ x: x + R(-step, step) * 0.3, y: y + R(-step, step) * 0.22, rx: size * R(0.8, 1.25), ry: size * R(0.35, 0.6), a: 0.35 + R(-0.45, 0.45) });
      }
    }
    const oval = (o, grow = 1) => { c.beginPath(); c.ellipse(o.x, o.y, o.rx * grow, o.ry * grow, o.a, 0, TAU); };
    c.globalCompositeOperation = 'destination-out';
    for (const o of holes) { oval(o); c.fill(); }
    c.globalCompositeOperation = 'source-atop';
    for (const o of holes) { // объём: тёмная тень и яркая кромка вокруг каждой дыры
      c.strokeStyle = 'rgba(20,0,3,.55)';
      c.lineWidth = holeSize * 0.3;
      oval(o, 1.18);
      c.stroke();
      c.strokeStyle = rim;
      c.lineWidth = Math.max(1, holeSize * 0.075);
      c.beginPath();
      c.ellipse(o.x, o.y, o.rx * 1.04, o.ry * 1.08, o.a, Math.PI * 0.95, Math.PI * 1.9);
      c.stroke();
    }
    c.globalCompositeOperation = 'source-over';
    c.lineCap = 'round';
    for (let i = 0; i < holes.length * 0.7; i++) { // тонкие нити поперёк дыр
      const o = holes[Math.floor(R(0, holes.length))];
      c.strokeStyle = deep;
      c.lineWidth = R(0.6, 2);
      c.beginPath();
      c.moveTo(o.x - o.rx, o.y + R(-o.ry, o.ry));
      c.quadraticCurveTo(o.x, o.y + R(-o.ry, o.ry) * 1.3, o.x + o.rx, o.y + R(-o.ry, o.ry));
      c.stroke();
    }
    for (const edge of [top, bottom]) { // свободные нити по краям
      for (let i = 0; i < 9; i++) {
        const x = R(0, w), x2 = x + R(w * 0.06, w * 0.2);
        c.strokeStyle = mid;
        c.lineWidth = R(0.8, 3.2);
        c.beginPath();
        c.moveTo(x, edge(x));
        c.quadraticCurveTo((x + x2) / 2, edge((x + x2) / 2) + (edge === top ? -1 : 1) * R(8, h * 0.12), x2, edge(Math.min(w, x2)));
        c.stroke();
      }
    }
  }, blur);
}

function bloodBead(r) {
  return sprite(r * 4, r * 4, (c) => {
    c.translate(r * 2, r * 2);
    const halo = c.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 2);
    halo.addColorStop(0, 'rgba(255,30,40,.45)');
    halo.addColorStop(1, 'rgba(255,30,40,0)');
    c.fillStyle = halo;
    c.fillRect(-r * 2, -r * 2, r * 4, r * 4);
    const g = c.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.05, 0, 0, r);
    g.addColorStop(0, '#ffd0c4');
    g.addColorStop(0.22, '#ff4a44');
    g.addColorStop(0.7, '#b30c18');
    g.addColorStop(1, '#4d0208');
    c.fillStyle = g;
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.fill();
    c.strokeStyle = 'rgba(255,130,110,.7)';
    c.lineWidth = r * 0.09;
    c.beginPath();
    c.arc(0, 0, r * 0.82, 0.35, 1.9);
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,.92)';
    c.beginPath();
    c.ellipse(-r * 0.36, -r * 0.42, r * 0.22, r * 0.13, -0.7, 0, TAU);
    c.fill();
  });
}

SCENES.web = () => {
  let back, front, beads = [], bead, glow, falling = [], motes = [], size = { w: 0, h: 0 };
  return {
    resize(w, h) {
      const phone = w < 760;
      const u = Math.min(w, h);
      size = { w: w * 1.16, h: h * 0.86 };
      back = membrane(size.w, size.h, u * 0.05, ['#2c0206', '#4a040b', 'rgba(150,20,30,.7)'], 2.5);
      front = membrane(size.w, size.h, u * 0.085, ['#66040d', '#a80c18', 'rgba(255,120,105,.95)'], 0);
      bead = bloodBead(40);
      glow = orb('255,40,50');
      beads = Array.from({ length: phone ? 11 : 22 }, (_, i) => {
        const x = R(0.04, 0.96);
        return { x: size.w * x, y: size.h * (0.12 + 0.2 * x + R(0.02, 0.44)), r: u * (i < 4 ? R(0.035, 0.06) : R(0.008, 0.026)), phase: R(0, TAU) };
      });
      falling = Array.from({ length: phone ? 4 : 8 }, () => ({ x: R(0, w), y: h * R(0.55, 0.75), v: 0, wait: R(0, 5) }));
      motes = sparkles(phone ? 26 : 55, w, h);
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#14010a'], [0.5, '#0a0103'], [1, '#020000']]);
      dot(c, glow, w * 0.7, h * 0.26, Math.max(w, h) * 0.6, 0.3 + 0.07 * Math.sin(t * 0.9));
      drawSparkles(c, motes, t, '255,80,80');
      const x = -w * 0.08, y = h * 0.01;
      c.save();
      c.translate(x + size.w, y + size.h * 0.3);
      c.scale(-1, 1);
      stamp(c, back, Math.sin(t * 0.23) * 12, Math.sin(t * 0.41) * 9 + h * 0.08);
      c.restore();
      const dx = x + Math.sin(t * 0.31) * 10, dy = y + Math.sin(t * 0.53) * 7;
      const stretch = 1 + Math.sin(t * 0.7) * 0.022; // полотно «дышит»
      c.save();
      c.translate(dx, dy);
      c.scale(1, stretch);
      stamp(c, front, 0, 0);
      c.restore();
      c.globalCompositeOperation = 'lighter'; // по полотну ползёт отблеск
      dot(c, glow, ((t * 0.06) % 1.4 - 0.2) * w, h * 0.36 + Math.sin(t * 0.4) * h * 0.08, Math.min(w, h) * 0.3, 0.2);
      c.globalCompositeOperation = 'source-over';
      for (const b of beads) {
        const r = b.r * (1 + 0.08 * Math.sin(t * 1.6 + b.phase));
        c.drawImage(bead.image, dx + b.x - r * 2, (dy + b.y * stretch) - r * 2, r * 4, r * 4);
      }
      for (const f of falling) {
        if (f.wait > 0) { f.wait -= dt; continue; }
        f.v += 240 * dt;
        f.y += f.v * dt;
        if (f.y > h + 20) Object.assign(f, { x: R(0, w), y: h * R(0.55, 0.75), v: 0, wait: R(0.5, 5) });
        else c.drawImage(bead.image, f.x - 7, f.y - 9 - f.v * 0.02, 14, 18 + f.v * 0.05);
      }
    },
  };
};

// ---------- цветущая сакура ----------
function blossom(r, petal, heart) {
  return sprite(r * 2.4, r * 2.4, (c) => {
    c.translate(r * 1.2, r * 1.2);
    for (let i = 0; i < 5; i++) {
      c.save();
      c.rotate((i * TAU) / 5);
      const g = c.createRadialGradient(0, 0, r * 0.1, 0, -r * 0.5, r);
      g.addColorStop(0, heart);
      g.addColorStop(0.45, petal);
      g.addColorStop(1, '#ffe6f6');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(0, 0);
      c.bezierCurveTo(-r * 0.72, -r * 0.32, -r * 0.6, -r * 1.08, -r * 0.14, -r);
      c.lineTo(0, -r * 0.82); // выемка на лепестке
      c.lineTo(r * 0.14, -r);
      c.bezierCurveTo(r * 0.6, -r * 1.08, r * 0.72, -r * 0.32, 0, 0);
      c.fill();
      c.restore();
    }
    c.strokeStyle = 'rgba(255,255,255,.85)';
    c.fillStyle = '#ffe58a';
    c.lineWidth = r * 0.04;
    for (let i = 0; i < 7; i++) {
      const a = (i * TAU) / 7 + 0.3, x = Math.cos(a) * r * 0.36, y = Math.sin(a) * r * 0.36;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(x, y);
      c.stroke();
      c.beginPath();
      c.arc(x, y, r * 0.06, 0, TAU);
      c.fill();
    }
  });
}

// толстая извилистая ветка с корой и розовой подсветкой сверху
function limb(c, points, from, to) {
  const at = (t) => {
    const [a, b, d, e] = points, m = 1 - t;
    return { x: m ** 3 * a[0] + 3 * m * m * t * b[0] + 3 * m * t * t * d[0] + t ** 3 * e[0], y: m ** 3 * a[1] + 3 * m * m * t * b[1] + 3 * m * t * t * d[1] + t ** 3 * e[1] };
  };
  for (const [color, grow, lift] of [['#c2408f', 1, -0.16], ['#2a0c28', 1, 0], ['#140514', 0.55, 0.14]]) {
    c.fillStyle = color;
    for (let i = 0; i <= 90; i++) {
      const t = i / 90, p = at(t), r = ((from + (to - from) * t) / 2) * grow * (1 + 0.12 * Math.sin(t * 31));
      c.beginPath();
      c.arc(p.x, p.y + r * lift * 2, r, 0, TAU);
      c.fill();
    }
  }
  return at;
}

SCENES.sakura = () => {
  let layers = [], petals = [], lights = [], stars = [], petalImg, glow;
  return {
    resize(w, h) {
      const phone = w < 760;
      const u = Math.min(w, h);
      const k = u / 400;
      const flowers = [blossom(11 * k, '#ff86cf', '#d8338f'), blossom(9 * k, '#ff5fbb', '#b81f7c'), blossom(10 * k, '#ffc4e8', '#ee6bbb')];
      const dim = [blossom(8 * k, '#a8408f', '#5a1a58'), blossom(7 * k, '#7d3684', '#3d1248')];
      const W = w * 1.08, H = h * 0.72;
      const cluster = (c, set, x, y, radius, count) => {
        for (let i = 0; i < count; i++) {
          const a = R(0, TAU), d = Math.sqrt(Math.random()) * radius;
          const f = set[Math.floor(R(0, set.length))], s = R(0.6, 1.15);
          c.save();
          c.translate(x + Math.cos(a) * d, y + Math.sin(a) * d * 0.7);
          c.rotate(R(0, TAU));
          stamp(c, f, -f.w * s / 2, -f.h * s / 2, s);
          c.restore();
        }
      };
      // дальняя крона: тёмная и мягкая
      const far = sprite(W, H, (c) => {
        for (let i = 0; i < (phone ? 22 : 46); i++) {
          const x = R(0, W);
          cluster(c, dim, x, R(-H * 0.02, H * (0.14 + 0.16 * (x / W))), u * R(0.05, 0.11), 34);
        }
      }, 1.4);
      const near = sprite(W, H, (c) => {
        const main = limb(c, [[W * 1.02, H * 0.3], [W * 0.8, H * 0.44], [W * 0.66, H * 0.02], [W * (phone ? 0.08 : 0.2), H * 0.2]], 34 * k, 5 * k);
        const side = limb(c, [[W * 0.82, H * 0.31], [W * 0.72, H * 0.5], [W * 0.62, H * 0.36], [W * 0.46, H * 0.55]], 15 * k, 3 * k);
        const up = limb(c, [[W * 1.02, H * 0.08], [W * 0.86, H * 0.16], [W * 0.72, -H * 0.02], [W * 0.5, H * 0.05]], 18 * k, 4 * k);
        const twig = (p, dx, dy, width) => limb(c, [[p.x, p.y], [p.x + dx * 0.3, p.y + dy * 0.1], [p.x + dx * 0.7, p.y + dy * 0.5], [p.x + dx, p.y + dy]], width, 1.5 * k);
        const ends = [];
        for (const [curve, list] of [[main, [0.25, 0.42, 0.55, 0.68, 0.8, 0.92, 1]], [side, [0.35, 0.65, 1]], [up, [0.3, 0.6, 0.85, 1]]]) {
          for (const t of list) {
            const p = curve(t);
            const dx = R(-50, 30) * k, dy = R(-36, 52) * k;
            twig(p, dx, dy, 5 * k);
            ends.push({ x: p.x + dx, y: p.y + dy }, { x: p.x + R(-18, 18) * k, y: p.y - R(4, 26) * k });
          }
        }
        for (const e of ends) {
          cluster(c, flowers, e.x, e.y, R(22, 42) * k, Math.floor(R(14, 30)));
          cluster(c, flowers, e.x + R(-34, 34) * k, e.y + R(-26, 34) * k, R(8, 18) * k, Math.floor(R(3, 9)));
        }
      });
      layers = [{ sprite: far, x: -w * 0.04, y: -h * 0.02, sway: 0.006, phase: 2 }, { sprite: near, x: -w * 0.04, y: 0, sway: 0.011, phase: 0 }];
      petalImg = sprite(16, 20, (c) => {
        const g = c.createLinearGradient(0, 0, 16, 20);
        g.addColorStop(0, '#ffe1f4');
        g.addColorStop(1, '#f25cb6');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(8, 20);
        c.bezierCurveTo(-3, 13, 0, -1, 6, 1);
        c.lineTo(8, 4);
        c.lineTo(10, 1);
        c.bezierCurveTo(16, -1, 19, 13, 8, 20);
        c.fill();
      });
      glow = orb('255,130,210');
      petals = Array.from({ length: phone ? 34 : 70 }, () => ({ x: R(0, w * 1.2), y: R(0, h), s: R(0.45, 1.15) * Math.max(0.8, k), rot: R(0, TAU), spin: R(-1.5, 1.5), flip: R(0, TAU), vy: R(16, 46), vx: R(-34, -6) }));
      lights = Array.from({ length: phone ? 16 : 32 }, () => ({ x: R(0, w), y: R(0, h), r: R(3, 16), phase: R(0, TAU) }));
      stars = sparkles(phone ? 30 : 60, w, h);
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#4b3570'], [0.28, '#2c325c'], [0.6, '#131a2e'], [1, '#05060c']]);
      dot(c, glow, w * 0.68, h * 0.12, Math.max(w, h) * 0.55, 0.34);
      drawSparkles(c, stars, t, '255,205,240');
      for (const l of layers) {
        c.save();
        c.translate(l.x + l.sprite.w, l.y);
        c.rotate(Math.sin(t * 0.7 + l.phase) * l.sway);
        stamp(c, l.sprite, -l.sprite.w, 0);
        c.restore();
      }
      for (const l of lights) dot(c, glow, l.x + Math.sin(t * 0.3 + l.phase) * 16, l.y + Math.cos(t * 0.23 + l.phase) * 10, l.r * 1.6, 0.18 + 0.18 * Math.sin(t * 0.9 + l.phase));
      for (const p of petals) {
        p.y += p.vy * dt;
        p.x += (p.vx + Math.sin(t * 1.3 + p.flip) * 28) * dt;
        p.rot += p.spin * dt;
        p.flip += dt * 2.6;
        if (p.y > h + 20 || p.x < -20) { p.y = R(-20, h * 0.3); p.x = R(w * 0.15, w * 1.2); }
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.scale(p.s * (0.2 + 0.8 * Math.abs(Math.cos(p.flip))), p.s);
        stamp(c, petalImg, -8, -10);
        c.restore();
      }
    },
  };
};

// ---------- ночной страж на ветке ----------
function fur(c, cx, cy, rx, ry, count, len, color) {
  c.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const a = R(0, TAU), d = Math.sqrt(Math.random());
    const x = cx + Math.cos(a) * rx * d, y = cy + Math.sin(a) * ry * d;
    const dir = Math.PI / 2 + Math.cos(a) * d * 0.7 + R(-0.25, 0.25); // шерсть вниз и в стороны
    const l = len * R(0.5, 1.2);
    c.strokeStyle = color(x, y, d);
    c.lineWidth = R(0.8, 2);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(dir) * l, y + Math.sin(dir) * l);
    c.stroke();
  }
}

// тело с головой: пушистое, с лунной кромкой справа
function guardBody(s) {
  const W = s * 2.4, H = s * 3.2, ox = s * 1.2, oy = s * 2.7;
  const image = sprite(W, H, (c) => {
    c.translate(ox, oy);
    const tint = (x, y, d) => {
      const moon = Math.max(0, (x / s) * 0.8 - (y / s + 1.2) * 0.25) * d * d;
      const v = Math.round(6 + moon * 120 + R(0, 10));
      return `rgb(${v},${v + 7},${v + 8})`;
    };
    for (const [cx, cy, rx, ry, n] of [[0, -0.75, 0.56, 0.82, 900], [0, -1.55, 0.47, 0.43, 500], [0, -1.22, 0.62, 0.3, 450]]) {
      c.fillStyle = '#050809';
      c.beginPath();
      c.ellipse(cx * s, cy * s, rx * s * 0.86, ry * s * 0.86, 0, 0, TAU);
      c.fill();
      fur(c, cx * s, cy * s, rx * s, ry * s, n, s * 0.14, tint);
    }
    c.strokeStyle = '#06090a'; // лапы
    c.lineWidth = s * 0.1;
    for (const side of [-1, 1]) {
      for (let toe = -1; toe <= 1; toe++) {
        c.beginPath();
        c.moveTo(side * s * 0.24, -s * 0.08);
        c.quadraticCurveTo(side * s * 0.24 + toe * s * 0.1, s * 0.02, side * s * 0.24 + toe * s * 0.14, s * 0.2);
        c.stroke();
      }
    }
  });
  return { ...image, ox, oy };
}

// крыло стража: длинное, ниже ветки, из рядов перьев
function guardWing(s) {
  const W = s * 2.2, H = s * 3.4, ox = s * 0.2, oy = s * 0.35;
  const image = sprite(W, H, (c) => {
    c.translate(ox, oy);
    const edge = (t) => ({ x: s * (0.05 + 1.35 * Math.sin(t * Math.PI * 0.72)), y: s * (t * 1.75 - 0.12) });
    for (let i = 0; i < 13; i++) { // длинные нижние
      const t = i / 12, p = edge(0.22 + t * 0.72);
      feather(c, p.x * 0.62, p.y * 0.62, 1.52 - t * 0.38, s * (1.15 + t * 0.55), s * 0.14, '#070c0e', '#5d7a7c');
    }
    for (const [row, len] of [[0.72, 0.72], [0.46, 0.55], [0.2, 0.4]]) {
      for (let i = 14; i >= 0; i--) {
        const t = i / 14, p = edge(t);
        feather(c, p.x * row, p.y * (0.5 + row * 0.5), 1.45 - t * 0.2 + R(-0.05, 0.05), s * len, s * 0.1, '#0a1012', '#4c6668');
      }
    }
  });
  return { ...image, ox, oy };
}

SCENES.guard = () => {
  let stars = [], bats = [], mist, glow, red, face, wood, wing, body, perch, moon, grass = [], streaks = [];
  return {
    resize(w, h) {
      const phone = w < 760;
      const u = Math.min(w, h);
      moon = { x: w * (phone ? 0.7 : 0.76), y: h * (phone ? 0.2 : 0.25), r: u * (phone ? 0.19 : 0.17) };
      face = moonFace(moon.r);
      const s = u * (phone ? 0.145 : 0.14);
      perch = { x: w * (phone ? 0.52 : 0.6), y: h * (phone ? 0.58 : 0.57), s };
      glow = orb('205,235,228');
      red = orb('255,30,40');
      mist = smokeSprite('160,190,188');
      wing = guardWing(s);
      body = guardBody(s);
      // дерево: ствол справа, толстый сук влево, кривые ветки
      wood = sprite(w, h, (c) => {
        c.lineCap = 'round';
        const trunk = w * (phone ? 0.98 : 0.93);
        const bark = (points, from, to) => {
          const at = (t) => {
            const [a, b, d, e] = points, m = 1 - t;
            return { x: m ** 3 * a[0] + 3 * m * m * t * b[0] + 3 * m * t * t * d[0] + t ** 3 * e[0], y: m ** 3 * a[1] + 3 * m * m * t * b[1] + 3 * m * t * t * d[1] + t ** 3 * e[1] };
          };
          for (const [color, grow, dx, dy] of [['#3f5a5b', 1, -0.14, -0.14], ['#070c0d', 1, 0, 0]]) {
            c.fillStyle = color;
            for (let i = 0; i <= 110; i++) {
              const t = i / 110, p = at(t), r = ((from + (to - from) * t) / 2) * grow * (1 + 0.09 * Math.sin(t * 37));
              c.beginPath();
              c.arc(p.x + r * dx, p.y + r * dy, r, 0, TAU);
              c.fill();
            }
          }
          return at;
        };
        const main = bark([[trunk + s, h * 1.05], [trunk - s * 0.6, h * 0.72], [trunk + s * 0.9, h * 0.44], [trunk - s * 0.2, h * 0.02]], s * 1.6, s * 0.25);
        const seat = bark([[trunk, perch.y + s * 0.9], [perch.x + s * 3, perch.y + s * 0.75], [perch.x + s * 0.8, perch.y + s * 0.05], [perch.x - s * 3.4, perch.y + s * 0.5]], s * 0.62, s * 0.12);
        const small = (p, angle, len, width) => {
          c.strokeStyle = '#070c0d';
          branch(c, p.x, p.y, angle, len, width, 3);
        };
        small(main(0.62), Math.PI + 0.7, s * 1.1, s * 0.22);
        small(main(0.8), -0.9, s * 0.9, s * 0.18);
        small(main(0.9), Math.PI + 0.35, s * 1.0, s * 0.18);
        small(seat(0.7), Math.PI / 2 + 0.7, s * 0.6, s * 0.1);
        small(seat(0.9), Math.PI + 0.5, s * 0.7, s * 0.1);
      });
      stars = sparkles(phone ? 55 : 120, w, h * 0.75);
      streaks = [[-0.6, 0.45, 3.6, 0.55, 0.75], [0.9, -0.25, 2.8, 0.4, 0.55], [-3, 0.9, 4, 0.7, 0.45]].map(([dx, dy, sx, sy, o], i) => ({ dx: dx * moon.r, dy: dy * moon.r, w: sx * moon.r, h: sy * moon.r, o, phase: i * 2 }));
      bats = Array.from({ length: phone ? 5 : 8 }, () => ({ x: R(0, w), y: R(h * 0.08, h * 0.48), v: R(26, 70) * (Math.random() < 0.5 ? 1 : -1), phase: R(0, TAU), size: R(8, 19) }));
      grass = Array.from({ length: phone ? 90 : 190 }, () => ({ x: R(0, w), len: R(h * 0.025, h * 0.11), lean: R(-0.5, 0.5), phase: R(0, TAU), w: R(1.5, 4) }));
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#0e1a1d'], [0.55, '#1b2b2d'], [0.82, '#0b1214'], [1, '#020405']]);
      drawSparkles(c, stars, t, '210,235,228');
      const { x: mx, y: my, r } = moon;
      dot(c, glow, mx, my, r * 3.4, 0.33);
      dot(c, glow, mx, my, r * 1.7, 0.45);
      stamp(c, face, mx - r, my - r);
      for (const p of streaks) {
        c.globalAlpha = p.o;
        c.drawImage(mist.image, mx + p.dx + Math.sin(t * 0.08 + p.phase) * r - p.w / 2, my + p.dy - p.h / 2, p.w, p.h);
      }
      c.globalAlpha = 1;
      c.fillStyle = '#04080a';
      for (const b of bats) {
        b.phase += dt * 11;
        b.x += b.v * dt;
        if (b.x < -40) b.x = w + 40;
        if (b.x > w + 40) b.x = -40;
        drawBat(c, b.x, b.y + Math.sin(b.phase * 0.21) * 17, b.size, Math.sin(b.phase));
      }
      const { x, y, s } = perch;
      dot(c, glow, x + s * 0.3, y - s * 0.6, s * 3, 0.16);
      stamp(c, wood, 0, 0);
      const breathe = Math.sin(t * 1.25);
      for (const side of [-1, 1]) {
        c.save();
        c.translate(x + side * s * 0.26, y - s * 1.12);
        c.scale(side * (1 + breathe * 0.025), 1);
        c.rotate(-0.04 - breathe * 0.02);
        stamp(c, wing, -wing.ox, -wing.oy);
        c.restore();
      }
      c.save();
      c.translate(x, y + s * 0.12);
      c.scale(1 + breathe * 0.012, 1 + breathe * 0.022);
      stamp(c, body, -body.ox, -body.oy);
      c.strokeStyle = '#05090a'; // перистые усики
      for (const side of [1, -1]) {
        const sway = Math.sin(t * 0.9 + side) * s * 0.05;
        const a = { x: side * s * 0.17, y: -s * 1.9 }, m = { x: side * s * 0.36, y: -s * 2.7 }, e = { x: side * s * 0.98 + sway, y: -s * 2.55 };
        c.lineWidth = s * 0.05;
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.quadraticCurveTo(m.x, m.y, e.x, e.y);
        c.stroke();
        c.lineWidth = Math.max(1, s * 0.018);
        for (let i = 2; i <= 13; i++) {
          const k = i / 14, q = 1 - k;
          const px = q * q * a.x + 2 * q * k * m.x + k * k * e.x, py = q * q * a.y + 2 * q * k * m.y + k * k * e.y;
          c.beginPath();
          c.moveTo(px, py);
          c.lineTo(px + side * s * 0.05, py + s * 0.14);
          c.moveTo(px, py);
          c.lineTo(px - side * s * 0.02, py - s * 0.13);
          c.stroke();
        }
      }
      const blink = t % 5.3 > 5.14 ? 0.08 : 1;
      for (const side of [1, -1]) {
        const ex = side * s * 0.19, ey = -s * 1.56;
        dot(c, red, ex, ey, s * 0.55, (0.65 + 0.15 * Math.sin(t * 2.3)) * blink);
        const g = c.createRadialGradient(ex, ey, 0, ex, ey, s * 0.12);
        g.addColorStop(0, '#ffd9d0');
        g.addColorStop(0.35, '#ff3b3f');
        g.addColorStop(1, '#8d0009');
        c.fillStyle = g;
        c.beginPath();
        c.ellipse(ex, ey, s * 0.115, s * 0.115 * blink, side * 0.25, 0, TAU);
        c.fill();
      }
      c.restore();
      for (let i = 0; i < 5; i++) {
        c.globalAlpha = 0.5;
        const size = w * 0.55;
        c.drawImage(mist.image, ((i * w * 0.27 + t * (6 + i)) % (w + size)) - size * 0.6, h - size * 0.3, size, size * 0.42);
      }
      c.globalAlpha = 1;
      c.fillStyle = '#020506';
      for (const g of grass) {
        const lean = g.lean + Math.sin(t * 1.1 + g.phase) * 0.09;
        c.beginPath();
        c.moveTo(g.x - g.w, h);
        c.quadraticCurveTo(g.x, h - g.len * 0.7, g.x + lean * g.len, h - g.len);
        c.quadraticCurveTo(g.x + g.w * 0.4, h - g.len * 0.6, g.x + g.w, h);
        c.fill();
      }
    },
  };
};
