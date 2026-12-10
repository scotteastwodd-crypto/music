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
