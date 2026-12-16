'use strict';
// Подробные фоны: вороны под луной, шёпот роз, хрупкие крылья и детали для остальных сцен.
// Всё сложное рисуется один раз в «спрайты», в кадре они только двигаются.

// ---------- общие детали ----------
// случайность с «зерном»: картинка не меняется при каждом изменении размера окна
function seeded(seed) {
  let s = seed % 2147483647 || 1;
  return (from = 0, to = 1) => from + ((s = (s * 16807) % 2147483647) / 2147483647) * (to - from);
}

// гряда гор или холмов с ёлками по гребню и лунной кромкой
function ridge(w, h, { base = 0.6, rough = 0.18, top = '#1a2230', bottom = '#07090d', rim = 'rgba(160,190,230,.25)', trees = 0, treeSize = 0.06, seed = 7, blur = 0 }) {
  return sprite(w, h, (c) => {
    const rnd = seeded(seed);
    const points = [];
    const amp = Math.min(h, w * 0.8) * rough; // на телефоне горы не вытягиваются в пики
    const waves = [[rnd(1.2, 2.4), rnd(0, 6), 1], [rnd(3, 6), rnd(0, 6), 0.45], [rnd(8, 14), rnd(0, 6), 0.18]];
    for (let i = 0; i <= 160; i++) {
      const x = i / 160;
      const lift = waves.reduce((sum, [f, p, a]) => sum + Math.sin(x * f * TAU + p) * a, 0) / 1.6;
      points.push([x * w, h * base - lift * amp + rnd(-1, 1) * h * 0.004]);
    }
    const g = c.createLinearGradient(0, h * (base - rough), 0, h);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(0, h);
    for (const [x, y] of points) c.lineTo(x, y);
    c.lineTo(w, h);
    c.fill();
    c.strokeStyle = rim;
    c.lineWidth = 1.2;
    c.beginPath();
    points.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.stroke();
    c.fillStyle = top;
    for (let i = 0; i < trees; i++) {
      const [x, y] = points[Math.floor(rnd(0, points.length))];
      pine(c, x + rnd(-6, 6), y + rnd(4, h * 0.035), h * treeSize * rnd(0.45, 1.15), rnd);
    }
  }, blur);
}
function pine(c, x, y, size, rnd) {
  c.beginPath();
  c.moveTo(x, y - size);
  const tiers = 7;
  for (const side of [1, -1]) {
    for (let i = 1; i <= tiers; i++) {
      const k = side > 0 ? i : tiers + 1 - i;
      const wide = size * 0.3 * (k / tiers) * rnd(0.75, 1.15);
      const at = y - size + (size * k) / tiers;
      c.lineTo(x + side * wide, at);
      c.lineTo(x + side * wide * 0.35, at - size * 0.045);
    }
  }
  c.fill();
}

// мягкие лучи света сверху
function rays(w, h, x, color, seed = 3) {
  return sprite(w, h, (c) => {
    const rnd = seeded(seed);
    for (let i = 0; i < 9; i++) {
      const top = x + rnd(-0.06, 0.06) * w, end = x + rnd(-0.55, 0.55) * w, wide = rnd(0.02, 0.09) * w;
      const g = c.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, `rgba(${color},${rnd(0.05, 0.13)})`);
      g.addColorStop(1, `rgba(${color},0)`);
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(top - wide * 0.15, 0);
      c.lineTo(top + wide * 0.15, 0);
      c.lineTo(end + wide, h);
      c.lineTo(end - wide, h);
      c.fill();
    }
  }, 6);
}

// кривое голое дерево
function bareTree(w, h, x, height, dir, color, rim, seed = 11) {
  return sprite(w, h, (c) => {
    const rnd = seeded(seed);
    const limb = (px, py, angle, length, width, depth) => {
      if (depth <= 0 || width < 0.5) return;
      const bend = rnd(-0.5, 0.5);
      const mx = px + Math.cos(angle + bend) * length * 0.55, my = py + Math.sin(angle + bend) * length * 0.55;
      const ex = px + Math.cos(angle) * length, ey = py + Math.sin(angle) * length;
      for (const [stroke, grow, shift] of [[rim, 1, -0.18], [color, 0.92, 0.06]]) {
        c.strokeStyle = stroke;
        c.lineWidth = width * grow;
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(px + width * shift, py);
        c.quadraticCurveTo(mx + width * shift, my, ex + width * shift, ey);
        c.stroke();
      }
      limb(ex, ey, angle + rnd(0.3, 0.75), length * rnd(0.62, 0.8), width * 0.62, depth - 1);
      limb(ex, ey, angle - rnd(0.3, 0.75), length * rnd(0.55, 0.78), width * 0.55, depth - 1);
      if (rnd() < 0.55) limb(mx, my, angle + (rnd() < 0.5 ? 1 : -1) * rnd(0.7, 1.3), length * 0.42, width * 0.34, depth - 2);
    };
    limb(x, h + 10, -Math.PI / 2 + dir * 0.22, height, height * 0.13, 7);
  });
}

// сидящий ворон со сложенным крылом
function perchedRaven(s) {
  const image = sprite(s * 2.4, s * 2, (c) => {
    c.shadowColor = 'rgba(150,185,240,.9)'; // лунный контур, чтобы не терялся в темноте
    c.shadowBlur = s * 0.09;
    c.translate(s * 1.2, s * 1.45);
    for (let i = -2; i <= 2; i++) feather(c, -s * 0.28, -s * 0.12, 2.45 + i * 0.07, s * 0.72, s * 0.07, '#06080d', '#3a4a66');
    const g = c.createLinearGradient(0, -s, 0, 0);
    g.addColorStop(0, '#2c3a55');
    g.addColorStop(0.4, '#0a0d14');
    g.addColorStop(1, '#030406');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(-s * 0.4, -s * 0.08);
    c.bezierCurveTo(-s * 0.3, -s * 0.62, s * 0.06, -s * 0.74, s * 0.2, -s * 0.88);
    c.bezierCurveTo(s * 0.3, -s * 1.08, s * 0.58, -s * 1.02, s * 0.6, -s * 0.84);
    c.bezierCurveTo(s * 0.5, -s * 0.7, s * 0.52, -s * 0.4, s * 0.34, -s * 0.18);
    c.bezierCurveTo(s * 0.14, s * 0.02, -s * 0.18, s * 0.04, -s * 0.4, -s * 0.08);
    c.fill();
    c.fillStyle = '#05070b';
    c.beginPath();
    c.moveTo(s * 0.56, -s * 0.94);
    c.quadraticCurveTo(s * 0.8, -s * 0.92, s * 0.94, -s * 0.78);
    c.quadraticCurveTo(s * 0.74, -s * 0.8, s * 0.56, -s * 0.8);
    c.fill();
    for (let i = 0; i < 9; i++) feather(c, s * (0.2 - i * 0.03), -s * (0.6 - i * 0.035), 2.5 + i * 0.03, s * (0.34 + i * 0.045), s * 0.055, '#07090f', '#46597a');
    c.fillStyle = 'rgba(220,235,255,.9)';
    c.beginPath();
    c.arc(s * 0.46, -s * 0.9, s * 0.022, 0, TAU);
    c.fill();
    c.strokeStyle = '#05070b';
    c.lineWidth = s * 0.035;
    for (const x of [-0.04, 0.14]) {
      c.beginPath();
      c.moveTo(s * x, -s * 0.06);
      c.lineTo(s * (x + 0.02), s * 0.08);
      c.stroke();
    }
  });
  return { ...image, ox: s * 1.2, oy: s * 1.45 };
}

// ---------- вороны под луной ----------
SCENES.ravens = () => {
  let moon, face, halo, star, cloud, far, mid, near, tree, sitter, sit = { x: 0, y: 0 };
  let birds = [], stars = [], clouds = [], fog = [], quills = [], shooting = { wait: 4, life: 0, x: 0, y: 0 }, tx = 0;
  return {
    resize(w, h) {
      const phone = w < 760;
      const u = Math.min(w, h);
      moon = { r: u * (phone ? 0.24 : 0.2), x: w * (phone ? 0.62 : 0.68), y: h * 0.29 };
      face = moonFace(moon.r);
      halo = orb('186,208,240');
      star = orb('225,235,255');
      cloud = smokeSprite('118,136,168');
      far = ridge(w, h, { base: 0.72, rough: 0.12, top: '#1b2536', bottom: '#0d121c', trees: 0, seed: 21, blur: 1.2 });
      mid = ridge(w, h, { base: 0.83, rough: 0.07, top: '#101724', bottom: '#080b11', trees: phone ? 70 : 170, treeSize: 0.075, seed: 5 });
      near = ridge(w, h, { base: 0.95, rough: 0.035, top: '#05070b', bottom: '#020304', trees: phone ? 34 : 80, treeSize: 0.12, seed: 9, rim: 'rgba(150,180,225,.12)' });
      tx = w * (phone ? 0.07 : 0.09);
      tree = bareTree(w, h, tx, h * 0.26, 1, '#04060a', 'rgba(110,140,190,.55)', 14);
      const s = u * (phone ? 0.13 : 0.12);
      sitter = perchedRaven(s);
      sit = { x: w * (phone ? 0.36 : 0.27), y: h * 0.6, s };
      const sizes = [0.06, 0.095, 0.14];
      const looks = sizes.map((k, i) => {
        const size = u * k * (phone ? 1.2 : 1);
        const tone = [['#1a2234', '#53678c'], ['#0c111c', '#41557a'], ['#05070d', '#324464']][i];
        return { s: size, wing: wingSprite(size, tone, i === 0 ? 0.8 : 0), body: ravenBody(size, tone, i === 0 ? 0.8 : 0) };
      });
      birds = Array.from({ length: phone ? 9 : 15 }, (_, i) => {
        const look = looks[i < (phone ? 4 : 7) ? 0 : i < (phone ? 7 : 12) ? 1 : 2];
        const orbit = i % 5 < 2;
        return { look, orbit, x: R(0, w), y: R(h * 0.08, h * 0.62), dir: Math.random() < 0.5 ? 1 : -1, speed: R(0.7, 1.3) * look.s * 1.5, angle: R(0, TAU), radius: R(1.3, 2.3), turn: R(0.1, 0.24) * (Math.random() < 0.5 ? 1 : -1), phase: R(0, TAU), beat: R(5, 7.5), wobble: R(0, TAU) };
      });
      stars = Array.from({ length: phone ? 110 : 240 }, (_, i) => ({ x: R(0, w), y: R(0, h * 0.7) ** 1, r: i % 17 === 0 ? R(2.4, 4.2) : R(0.6, 1.6), phase: R(0, TAU), speed: R(0.6, 2) }));
      clouds = Array.from({ length: 9 }, (_, i) => ({ x: R(0, w), y: moon.y + R(-0.9, 1.6) * moon.r + (i > 5 ? h * 0.2 : 0), wide: R(2.2, 4.6) * moon.r, tall: R(0.35, 0.9) * moon.r, speed: R(3, 11), o: R(0.35, 0.8) }));
      fog = Array.from({ length: 8 }, () => ({ x: R(0, w), y: R(0.76, 0.98) * h, wide: R(0.35, 0.7) * w, speed: R(4, 14) * (Math.random() < 0.5 ? 1 : -1) }));
      quills = Array.from({ length: phone ? 4 : 8 }, () => ({ x: R(0, w), y: R(0, h), len: R(u * 0.02, u * 0.045), vy: R(12, 26), phase: R(0, TAU) }));
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#04070f'], [0.4, '#121b2e'], [0.68, '#2a3854'], [1, '#07090f']]);
      for (const s of stars) dot(c, star, s.x, s.y, s.r * 2, 0.3 + 0.6 * (0.5 + 0.5 * Math.sin(t * s.speed + s.phase)));
      // падающая звезда
      if (shooting.wait > 0) shooting.wait -= dt;
      else if (shooting.life <= 0) shooting = { wait: 0, life: 1, x: R(w * 0.15, w * 0.6), y: R(h * 0.05, h * 0.3) };
      if (shooting.life > 0) {
        shooting.life -= dt * 1.3;
        const p = 1 - shooting.life, x = shooting.x + p * w * 0.25, y = shooting.y + p * h * 0.14;
        const g = c.createLinearGradient(x - 90, y - 50, x, y);
        g.addColorStop(0, 'rgba(200,220,255,0)');
        g.addColorStop(1, `rgba(230,240,255,${Math.max(0, shooting.life)})`);
        c.strokeStyle = g;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x - 90, y - 50);
        c.lineTo(x, y);
        c.stroke();
        if (shooting.life <= 0) shooting.wait = R(6, 14);
      }
      const { x, y, r } = moon;
      dot(c, halo, x, y, r * 3.8, 0.28 + 0.03 * Math.sin(t * 0.7));
      dot(c, halo, x, y, r * 1.8, 0.5);
      stamp(c, face, x - r, y - r);
      for (const q of clouds) {
        q.x = q.x > w + q.wide ? -q.wide : q.x + q.speed * dt;
        c.globalAlpha = q.o;
        c.drawImage(cloud.image, q.x - q.wide / 2, q.y - q.tall / 2, q.wide, q.tall);
      }
      c.globalAlpha = 1;
      stamp(c, far, 0, 0);

      for (const b of birds) {
        const { s, wing, body } = b.look;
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
          b.y += Math.sin(b.wobble * 0.7) * 9 * dt;
          if (b.x > w + s * 3) b.x = -s * 3;
          if (b.x < -s * 3) b.x = w + s * 3;
        }
        const glide = Math.sin(b.wobble * 0.4 + b.angle) > 0.55 ? 0.25 : 1;
        const wave = Math.sin(b.phase) * glide;
        const flap = Math.sign(wave || 1) * (0.34 + 0.66 * Math.abs(wave)); // крыло не сплющивается в полоску
        c.save();
        c.translate(b.x, b.y);
        c.scale(dir, 1);
        const flapWing = (dx, sx, sy, alpha) => {
          c.save();
          c.translate(dx, -s * 0.05);
          c.scale(sx, sy);
          c.globalAlpha = alpha;
          stamp(c, wing, -wing.ox, -wing.oy);
          c.restore();
        };
        flapWing(s * 0.1, -0.7, flap * 0.75, 0.85);
        stamp(c, body, -body.ox, -body.oy);
        flapWing(s * 0.06, -1, flap, 1);
        c.restore();
      }

      stamp(c, mid, 0, 0);
      for (const f of fog) {
        f.x += f.speed * dt;
        if (f.x - f.wide / 2 > w) f.x = -f.wide / 2;
        if (f.x + f.wide / 2 < 0) f.x = w + f.wide / 2;
        c.globalAlpha = 0.5;
        c.drawImage(cloud.image, f.x - f.wide / 2, f.y - f.wide * 0.1, f.wide, f.wide * 0.2);
      }
      c.globalAlpha = 1;
      stamp(c, near, 0, 0);
      stamp(c, tree, 0, 0);
      // ворон на ветке: дышит и иногда поворачивает голову
      c.strokeStyle = '#04060a';
      c.lineCap = 'round';
      c.lineWidth = sit.s * 0.12;
      c.beginPath();
      c.moveTo(tx, sit.y + sit.s * 1.5);
      c.quadraticCurveTo(sit.x - sit.s * 1.4, sit.y - sit.s * 0.1, sit.x + sit.s * 0.9, sit.y + sit.s * 0.1);
      c.stroke();
      c.save();
      c.translate(sit.x, sit.y);
      c.scale(t % 9 > 7.4 ? -1 : 1, 1 + 0.02 * Math.sin(t * 1.6));
      stamp(c, sitter, -sitter.ox, -sitter.oy);
      c.restore();
      for (const q of quills) {
        q.y += q.vy * dt;
        q.x += Math.sin(t * 0.9 + q.phase) * 20 * dt;
        if (q.y > h + 30) { q.y = -30; q.x = R(0, w); }
        feather(c, q.x, q.y, Math.sin(t * 0.8 + q.phase) + 0.6, q.len, q.len * 0.17, '#0b0f18', '#52678c');
      }
    },
  };
};

// ---------- шёпот роз ----------
function rosePetal(c, len, wide, inner, outer, rim, cup) {
  c.beginPath();
  c.moveTo(0, 0);
  c.bezierCurveTo(-wide * 0.55, -len * 0.18, -wide * 0.95, -len * 0.86, -wide * 0.32, -len * (1 + cup * 0.05));
  c.quadraticCurveTo(0, -len * (0.9 + cup * 0.18), wide * 0.34, -len);
  c.bezierCurveTo(wide * 0.98, -len * 0.82, wide * 0.55, -len * 0.18, 0, 0);
  const g = c.createRadialGradient(0, 0, len * 0.05, 0, -len * 0.3, len * 1.05);
  g.addColorStop(0, inner);
  g.addColorStop(0.55, outer);
  g.addColorStop(1, rim);
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = 'rgba(255,240,250,.5)';
  c.lineWidth = Math.max(0.6, len * 0.012);
  c.stroke();
  c.strokeStyle = 'rgba(90,30,80,.18)';
  c.lineWidth = Math.max(0.5, len * 0.008);
  for (const k of [-0.35, 0, 0.35]) {
    c.beginPath();
    c.moveTo(0, -len * 0.08);
    c.quadraticCurveTo(k * wide * 0.7, -len * 0.45, k * wide, -len * 0.8);
    c.stroke();
  }
}
function roseHead(r, tone, seed) {
  return sprite(r * 2.6, r * 2.6, (c) => {
    const rnd = seeded(seed);
    const [inner, outer, rim] = tone;
    c.translate(r * 1.3, r * 1.3);
    const rings = [[1.14, 6, 1.0], [0.98, 6, 0.95], [0.82, 5, 0.86], [0.66, 5, 0.72], [0.5, 5, 0.58], [0.36, 4, 0.44], [0.25, 3, 0.34]];
    let turn = rnd(0, TAU);
    for (const [len, count, wide] of rings) {
      for (let i = 0; i < count; i++) {
        c.save();
        c.rotate(turn + (i / count) * TAU + rnd(-0.18, 0.18));
        c.shadowColor = 'rgba(35,5,35,.55)';
        c.shadowBlur = r * 0.1 * DETAIL;
        rosePetal(c, r * len * rnd(0.9, 1.06), r * wide * rnd(0.9, 1.12), inner, outer, rim, rnd(-1, 1));
        c.restore();
      }
      turn += 0.62;
    }
    c.lineCap = 'round';
    for (let i = 0; i < 6; i++) { // свёрнутая сердцевина
      const radius = r * (0.2 - i * 0.027);
      c.strokeStyle = i % 2 ? inner : rim;
      c.lineWidth = r * 0.035;
      c.beginPath();
      c.arc(rnd(-1, 1) * r * 0.02, rnd(-1, 1) * r * 0.02, radius, turn + i * 2.1, turn + i * 2.1 + 3.6);
      c.stroke();
    }
    for (let i = 0; i < 14; i++) { // капли росы
      const a = rnd(0, TAU), d = rnd(0.45, 0.95) * r, size = rnd(0.012, 0.032) * r;
      const g = c.createRadialGradient(Math.cos(a) * d - size * 0.3, Math.sin(a) * d - size * 0.3, 0, Math.cos(a) * d, Math.sin(a) * d, size);
      g.addColorStop(0, 'rgba(255,255,255,.95)');
      g.addColorStop(0.5, 'rgba(230,220,255,.35)');
      g.addColorStop(1, 'rgba(255,255,255,.05)');
      c.fillStyle = g;
      c.beginPath();
      c.arc(Math.cos(a) * d, Math.sin(a) * d, size, 0, TAU);
      c.fill();
    }
  });
}
function leafShape(c, x, y, angle, len) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  const g = c.createLinearGradient(0, -len * 0.35, 0, len * 0.35);
  g.addColorStop(0, '#3d6a68');
  g.addColorStop(0.5, '#1d3a40');
  g.addColorStop(1, '#0e1d26');
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, 0);
  const teeth = 9;
  for (const side of [-1, 1]) {
    for (let i = 1; i <= teeth; i++) {
      const k = side < 0 ? i / teeth : 1 - i / teeth;
      const wide = Math.sin(Math.PI * Math.min(0.98, k * 0.92 + 0.04)) * len * 0.3;
      c.lineTo(len * k, side * wide * (i % 2 ? 1 : 0.88));
    }
  }
  c.fill();
  c.strokeStyle = 'rgba(170,220,210,.35)';
  c.lineWidth = Math.max(0.6, len * 0.012);
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(len * 0.94, 0);
  for (let i = 1; i < 6; i++) {
    const k = i / 6;
    for (const side of [-1, 1]) {
      c.moveTo(len * k, 0);
      c.quadraticCurveTo(len * (k + 0.08), side * len * 0.08, len * (k + 0.14), side * len * 0.19 * Math.sin(Math.PI * k));
    }
  }
  c.stroke();
  c.restore();
}
const ROSE_TONES = [['#6d2a63', '#d685b8', '#ffdcef'], ['#4c2a70', '#a981cf', '#ecdcff'], ['#8a3a66', '#e8a7c4', '#fff0f5']];
// куст в углу: стебли с шипами, листья и розы
function roseBush(width, height, k, seed, flip) {
  return sprite(width, height, (c) => {
    const rnd = seeded(seed);
    if (flip) { c.translate(width, 0); c.scale(-1, 1); }
    const heads = [[0.16, 0.66, 62], [0.4, 0.82, 48], [0.09, 0.38, 36], [0.62, 0.92, 36], [0.3, 0.55, 26], [0.54, 0.7, 19]];
    const stems = heads.map(([x, y, size]) => ({ x: width * x, y: height * y, size: size * k }));
    for (const s of stems) {
      const sx = width * rnd(-0.05, 0.2), sy = height * 1.08, mx = (sx + s.x) / 2 + rnd(-50, 50) * k, my = (sy + s.y) / 2;
      c.strokeStyle = '#18323a';
      c.lineWidth = 5.5 * k;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(sx, sy);
      c.quadraticCurveTo(mx, my, s.x, s.y);
      c.stroke();
      c.strokeStyle = 'rgba(150,200,200,.3)';
      c.lineWidth = 1.2 * k;
      c.stroke();
      for (let i = 1; i < 9; i++) {
        const t = i / 9, q = 1 - t;
        const px = q * q * sx + 2 * q * t * mx + t * t * s.x, py = q * q * sy + 2 * q * t * my + t * t * s.y;
        const side = i % 2 ? 1 : -1;
        c.fillStyle = '#6b8a92';
        c.beginPath();
        c.moveTo(px, py - 3 * k);
        c.lineTo(px + side * 11 * k, py - 9 * k);
        c.lineTo(px, py + 3 * k);
        c.fill();
        if (i % 2 === 0) leafShape(c, px, py, -Math.PI / 2 + side * rnd(0.6, 1.5), rnd(34, 62) * k);
      }
    }
    for (const s of stems) for (let i = 0; i < 4; i++) leafShape(c, s.x + rnd(-20, 20) * k, s.y + rnd(0, 30) * k, rnd(0, TAU), s.size * rnd(0.9, 1.5));
    stems.slice().reverse().forEach((s, i) => {
      const head = roseHead(s.size, ROSE_TONES[(i + seed) % ROSE_TONES.length], seed * 31 + i);
      stamp(c, head, s.x - head.w / 2, s.y - head.h / 2);
    });
  });
}
function loosePetal(tone, seed) {
  return sprite(70, 80, (c) => {
    const rnd = seeded(seed);
    c.translate(35, 74);
    c.shadowColor = 'rgba(255,205,240,.8)';
    c.shadowBlur = 8;
    rosePetal(c, 66, 46 + rnd(-6, 6), tone[0], tone[1], tone[2], rnd(-1, 1));
  });
}

SCENES.roses = () => {
  let petals = [], dust = [], bokeh = [], looks = [], mote, light, bushes = [], beams, moonlit;
  return {
    resize(w, h) {
      const phone = w < 760;
      const k = Math.min(w, h) / 620 * (phone ? 1.05 : 1.1);
      mote = orb('255,226,244');
      light = orb('168,126,214');
      moonlit = orb('214,190,255');
      beams = rays(w, h, w * 0.6, '205,180,255', 4);
      looks = [...ROSE_TONES, ...ROSE_TONES].map((tone, i) => loosePetal(tone, i * 13 + 5));
      const bw = Math.min(w * (phone ? 0.85 : 0.42), 560 * k), bh = Math.min(h * (phone ? 0.42 : 0.72), 520 * k);
      bushes = [
        { image: roseBush(bw, bh, k, 2, false), x: -14 * k, y: h - bh + 12, phase: 0 },
        { image: roseBush(bw * 0.92, bh * 0.82, k * 0.86, 5, true), x: w - bw * 0.92 + 14 * k, y: h - bh * 0.82 + 12, phase: 2 },
      ];
      petals = Array.from({ length: phone ? 16 : 30 }, (_, i) => {
        const near = i / (phone ? 16 : 30);
        return { look: looks[i % looks.length], x: R(-0.1, 1) * w, y: R(-0.1, 1) * h, size: (0.22 + near * 0.5) * k * 1.15, rot: R(0, TAU), spin: R(-0.8, 0.8), flip: R(0, TAU), flipSpeed: R(0.7, 2), vx: 8 + near * 22, vy: 14 + near * 30, sway: R(0, TAU), alpha: 0.5 + near * 0.5 };
      });
      dust = Array.from({ length: phone ? 55 : 120 }, () => ({ x: R(0, w), y: R(0, h), r: R(1.2, 4), vy: R(-14, -3), vx: R(-4, 6), phase: R(0, TAU) }));
      bokeh = Array.from({ length: phone ? 10 : 20 }, () => ({ x: R(0, w), y: R(0, h), r: R(14, 52), phase: R(0, TAU), o: R(0.08, 0.2) }));
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#0d0a18'], [0.4, '#231a38'], [0.75, '#171226'], [1, '#07060c']]);
      dot(c, moonlit, w * 0.6, h * 0.1, Math.max(w, h) * 0.55, 0.3);
      for (const b of bokeh) dot(c, light, b.x + Math.sin(t * 0.15 + b.phase) * 20, b.y + Math.cos(t * 0.12 + b.phase) * 14, b.r * 1.7, b.o * (1.2 + Math.sin(t * 0.7 + b.phase)));
      c.globalAlpha = 0.75 + 0.25 * Math.sin(t * 0.45);
      stamp(c, beams, 0, 0);
      c.globalAlpha = 1;
      for (const d of dust) {
        d.x += (d.vx + Math.sin(t + d.phase) * 6) * dt;
        d.y += d.vy * dt;
        if (d.y < -5) { d.y = h + 5; d.x = R(0, w); }
        dot(c, mote, d.x, d.y, d.r * 2, 0.35 + 0.45 * Math.sin(t * 2 + d.phase) ** 2);
      }
      for (const b of bushes) {
        c.save();
        c.translate(b.x + b.image.w / 2, b.y + b.image.h);
        c.rotate(Math.sin(t * 0.6 + b.phase) * 0.008);
        stamp(c, b.image, -b.image.w / 2, -b.image.h);
        c.restore();
      }
      for (const p of petals) {
        p.sway += dt;
        p.x += (p.vx + Math.sin(p.sway * 0.9) * 22) * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;
        p.flip += p.flipSpeed * dt;
        if (p.y - 60 > h || p.x - 60 > w) { p.y = R(-0.25, -0.02) * h; p.x = R(-0.1, 1) * w; }
        c.save();
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.scale(p.size * (0.25 + 0.75 * Math.abs(Math.cos(p.flip))), p.size);
        c.globalAlpha = p.alpha;
        stamp(c, p.look, -35, -40);
        c.restore();
      }
      c.globalAlpha = 1;
    },
  };
};

// ---------- хрупкие крылья ----------
// правое крыло: перламутр, прожилки, ячейки, «глазки» и чешуйки; тело бабочки в точке (0,0)
function pearlWing(s) {
  const W = s * 1.5, H = s * 2.1, ox = s * 0.08, oy = s * 1.15;
  const upper = new Path2D();
  upper.moveTo(0, -s * 0.06);
  upper.bezierCurveTo(s * 0.12, -s * 0.66, s * 0.62, -s * 1.1, s * 1.14, -s * 1.04);
  upper.bezierCurveTo(s * 1.34, -s * 0.98, s * 1.24, -s * 0.72, s * 1.08, -s * 0.52);
  upper.bezierCurveTo(s * 0.96, -s * 0.26, s * 0.8, -s * 0.04, s * 0.46, 0);
  upper.quadraticCurveTo(s * 0.2, s * 0.05, 0, s * 0.02);
  upper.closePath();
  const lower = new Path2D();
  lower.moveTo(0, s * 0.02);
  lower.bezierCurveTo(s * 0.4, -s * 0.04, s * 0.94, s * 0.16, s * 0.86, s * 0.46);
  lower.quadraticCurveTo(s * 0.84, s * 0.64, s * 0.66, s * 0.62);
  lower.quadraticCurveTo(s * 0.66, s * 0.82, s * 0.5, s * 0.8);
  lower.bezierCurveTo(s * 0.44, s * 1.02, s * 0.3, s * 1.0, s * 0.3, s * 0.76);
  lower.bezierCurveTo(s * 0.14, s * 0.64, s * 0.03, s * 0.34, 0, s * 0.12);
  lower.closePath();
  const image = sprite(W, H, (c) => {
    const rnd = seeded(77);
    c.translate(ox, oy);
    for (const [path, ex, ey, fanY] of [[lower, 0.6, 0.44, -0.7], [upper, 0.78, -0.62, 0.95]]) {
      c.save();
      c.shadowColor = 'rgba(215,200,255,.95)';
      c.shadowBlur = s * 0.12 * DETAIL;
      const g = c.createRadialGradient(0, 0, s * 0.04, 0, 0, s * 1.4);
      g.addColorStop(0, '#fffdf2');
      g.addColorStop(0.28, '#f6e9c9');
      g.addColorStop(0.52, '#cfc2f4');
      g.addColorStop(0.76, '#8f86cc');
      g.addColorStop(1, '#3f3a6e');
      c.fillStyle = g;
      c.fill(path);
      c.restore();
      c.save();
      c.clip(path);
      for (const [color, x, y, r] of [['150,220,255', 0.75, -0.75, 0.5], ['255,180,225', 0.5, 0.45, 0.45], ['200,255,230', 0.35, -0.3, 0.35]]) {
        const tint = c.createRadialGradient(s * x, s * y, 0, s * x, s * y, s * r);
        tint.addColorStop(0, `rgba(${color},.45)`);
        tint.addColorStop(1, `rgba(${color},0)`);
        c.fillStyle = tint;
        c.fillRect(-s, -s * 1.3, s * 2.6, s * 2.6);
      }
      for (let i = 0; i < 11; i++) { // прожилки веером с ответвлениями
        const k = i / 10 - 0.5;
        const tx = s * (ex + k * 0.7), ty = s * (ey + k * fanY);
        c.strokeStyle = 'rgba(62,48,110,.5)';
        c.lineWidth = s * 0.008;
        c.beginPath();
        c.moveTo(0, 0);
        c.quadraticCurveTo(tx * 0.38, ty * 0.75, tx * 1.2, ty * 1.15);
        c.stroke();
        c.lineWidth = s * 0.0035;
        for (const at of [0.42, 0.62, 0.8]) {
          c.beginPath();
          c.moveTo(tx * at * 0.9, ty * at * 1.1);
          c.quadraticCurveTo(tx * (at + 0.08), ty * (at + 0.06), tx * (at + 0.18), ty * (at + 0.26 * (i % 2 ? 1 : -1)));
          c.stroke();
        }
      }
      for (let i = 0; i < 1300; i++) { // чешуйки
        const a = rnd(0, TAU), d = rnd(0.1, 1.3) * s;
        c.fillStyle = i % 3 ? `rgba(255,255,255,${rnd(0.1, 0.45)})` : `rgba(80,60,140,${rnd(0.1, 0.35)})`;
        c.fillRect(Math.abs(Math.cos(a)) * d, Math.sin(a) * d, s * 0.008, s * 0.008);
      }
      c.strokeStyle = 'rgba(48,38,92,.85)'; // тёмная кайма
      c.lineWidth = s * 0.1;
      c.stroke(path);
      c.restore();
      c.strokeStyle = 'rgba(250,246,255,.9)';
      c.lineWidth = s * 0.008;
      c.stroke(path);
    }
    c.fillStyle = '#fff';
    for (const [x, y, r] of [[1.14, -0.96, 0.022], [1.2, -0.86, 0.016], [1.13, -0.73, 0.02], [1.03, -0.58, 0.016], [0.94, -0.42, 0.012], [0.86, -0.27, 0.01], [0.8, 0.44, 0.018], [0.68, 0.54, 0.014], [0.56, 0.68, 0.012], [0.4, 0.86, 0.016], [1.0, -0.99, 0.01]]) {
      c.beginPath();
      c.arc(s * x, s * y, s * r, 0, TAU);
      c.fill();
    }
    for (const [x, y, r] of [[0.8, -0.72, 0.085], [0.5, 0.46, 0.07]]) { // «глазки»
      for (const [k, color] of [[1, '#4a3f86'], [0.72, '#f3e6c8'], [0.46, '#3a2f70'], [0.18, '#dff6ff']]) {
        c.fillStyle = color;
        c.beginPath();
        c.arc(s * x, s * y, s * r * k, 0, TAU);
        c.fill();
      }
    }
  });
  return { ...image, ox, oy };
}
// одуванчик-паутинка на тонком стебле
function seedHead(r, seed) {
  return sprite(r * 2.4, r * 2.4, (c) => {
    const rnd = seeded(seed);
    c.translate(r * 1.2, r * 1.2);
    c.strokeStyle = 'rgba(214,206,255,.5)';
    c.lineWidth = 0.7;
    for (let i = 0; i < 80; i++) {
      const a = (i / 80) * TAU + rnd(-0.06, 0.06), len = r * rnd(0.72, 1);
      const x = Math.cos(a) * len, y = Math.sin(a) * len;
      c.beginPath();
      c.moveTo(0, 0);
      c.quadraticCurveTo(x * 0.5 + rnd(-3, 3), y * 0.5 + rnd(-3, 3), x, y);
      for (let k = -2; k <= 2; k++) {
        c.moveTo(x, y);
        c.lineTo(x + Math.cos(a + k * 0.5) * r * 0.14, y + Math.sin(a + k * 0.5) * r * 0.14);
      }
      c.stroke();
    }
    c.fillStyle = '#e9e2ff';
    c.beginPath();
    c.arc(0, 0, r * 0.09, 0, TAU);
    c.fill();
  });
}

SCENES.butterfly = () => {
  let s = 80, wing, glow, haze, stars = [], trail = [], small = [], flowers = [], seeds = [], grass = [], seedImg, beams;
  return {
    resize(w, h) {
      const phone = w < 760;
      const u = Math.min(w, h);
      s = u * (phone ? 0.2 : 0.17);
      wing = pearlWing(s);
      glow = orb('236,230,255');
      haze = smokeSprite('132,118,190');
      beams = rays(w, h, w * 0.5, '190,180,255', 12);
      stars = sparkles(phone ? 60 : 130, w, h);
      trail = [];
      small = [0, 1, 2].map((i) => ({ phase: R(0, TAU), speed: R(0.15, 0.26), scale: [0.34, 0.24, 0.16][i], seed: i * 2.4 + 1 }));
      flowers = Array.from({ length: phone ? 8 : 16 }, (_, i) => {
        const x = w * (i + R(0.1, 0.9)) / (phone ? 8 : 16);
        const edge = Math.abs(x / w - 0.5) * 2;
        const r = u * R(0.022, 0.05) * (0.7 + edge * 0.6);
        return { x, len: h * R(0.07, 0.17) * (0.6 + edge), lean: R(-30, 30), phase: R(0, TAU), head: seedHead(r, i * 7 + 3) };
      });
      seedImg = seedHead(u * 0.018, 99);
      seeds = Array.from({ length: phone ? 8 : 16 }, () => ({ x: R(0, w), y: R(0, h), vx: R(5, 18), vy: R(-14, -4), phase: R(0, TAU), scale: R(0.5, 1.2) }));
      grass = Array.from({ length: phone ? 110 : 240 }, () => ({ x: R(0, w), len: R(0.025, 0.12) * h, lean: R(-0.55, 0.55), phase: R(0, TAU), wide: R(1.2, 3.4), far: Math.random() < 0.4 }));
    },
    draw(c, w, h, t, dt) {
      fill(c, w, h, [[0, '#0c0b16'], [0.5, '#201d33'], [0.82, '#171527'], [1, '#08080f']]);
      for (let i = 0; i < 4; i++) {
        const size = Math.max(w, h) * 0.6;
        c.globalAlpha = 0.55;
        c.drawImage(haze.image, w * (i * 0.3 - 0.2) + Math.sin(t * 0.08 + i * 2) * w * 0.1, h * (0.15 + 0.18 * (i % 3)), size, size * 0.6);
      }
      c.globalAlpha = 0.8;
      stamp(c, beams, 0, 0);
      c.globalAlpha = 1;
      drawSparkles(c, stars, t, '235,230,255');

      // дальняя трава и пушинки
      const blades = (far) => {
        c.fillStyle = far ? '#26233f' : '#0b0a14';
        for (const g of grass) {
          if (g.far !== far) continue;
          const lean = g.lean + Math.sin(t * 1.1 + g.phase) * 0.08;
          c.beginPath();
          c.moveTo(g.x - g.wide, h);
          c.quadraticCurveTo(g.x, h - g.len * 0.7, g.x + lean * g.len, h - g.len * (far ? 1.3 : 1));
          c.quadraticCurveTo(g.x + g.wide * 0.4, h - g.len * 0.6, g.x + g.wide, h);
          c.fill();
        }
      };
      blades(true);
      for (const f of flowers) {
        const sway = Math.sin(t * 0.9 + f.phase) * 7;
        const x = f.x + f.lean + sway, y = h - f.len;
        c.strokeStyle = 'rgba(150,140,200,.55)';
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(f.x, h + 4);
        c.quadraticCurveTo(f.x + f.lean * 0.2, h - f.len * 0.6, x, y);
        c.stroke();
        dot(c, glow, x, y, f.head.w * 0.6, 0.18 + 0.08 * Math.sin(t * 1.4 + f.phase));
        stamp(c, f.head, x - f.head.w / 2, y - f.head.h / 2);
      }
      blades(false);
      for (const p of seeds) {
        p.x += (p.vx + Math.sin(t * 0.8 + p.phase) * 10) * dt;
        p.y += p.vy * dt;
        if (p.y < -30 || p.x > w + 30) { p.y = h * R(0.6, 1); p.x = R(-0.1, 0.9) * w; }
        c.globalAlpha = 0.75;
        stamp(c, seedImg, p.x, p.y, p.scale);
      }
      c.globalAlpha = 1;

      const path = (k, phase) => ({
        x: w * (0.5 + 0.32 * Math.sin(t * 0.21 * k + phase)),
        y: h * (0.44 + 0.22 * Math.sin(t * 0.34 * k + 1 + phase)),
      });
      const fly = (x, y, scale, open, tilt, alpha) => {
        c.save();
        c.translate(x, y);
        c.rotate(tilt);
        c.scale(scale, scale);
        c.globalAlpha = alpha;
        for (const side of [1, -1]) {
          c.save();
          c.scale(side * open, 1);
          stamp(c, wing, -wing.ox, -wing.oy);
          c.restore();
        }
        c.fillStyle = '#2d2848';
        c.strokeStyle = 'rgba(232,226,255,.85)';
        c.lineWidth = s * 0.012;
        c.beginPath();
        c.ellipse(0, s * 0.14, s * 0.045, s * 0.34, 0, 0, TAU);
        c.ellipse(0, -s * 0.14, s * 0.065, s * 0.13, 0, 0, TAU);
        c.arc(0, -s * 0.32, s * 0.06, 0, TAU);
        c.fill();
        c.lineWidth = s * 0.004;
        for (let i = 0; i < 5; i++) {
          c.beginPath();
          c.moveTo(-s * 0.035, s * (0.04 + i * 0.08));
          c.lineTo(s * 0.035, s * (0.04 + i * 0.08));
          c.stroke();
        }
        c.lineWidth = s * 0.01;
        for (const side of [1, -1]) {
          c.beginPath();
          c.moveTo(side * s * 0.02, -s * 0.36);
          c.bezierCurveTo(side * s * 0.07, -s * 0.66, side * s * 0.2, -s * 0.8, side * s * 0.34, -s * 0.8);
          c.stroke();
          c.beginPath();
          c.arc(side * s * 0.34, -s * 0.8, s * 0.022, 0, TAU);
          c.fill();
          c.stroke();
        }
        c.restore();
        c.globalAlpha = 1;
      };
      const now = path(1, 0), ahead = path(1, 0.05);
      const tilt = Math.max(-0.5, Math.min(0.5, (ahead.x - now.x) * 0.02));
      if (trail.length < 90 && Math.random() < 0.85) trail.push({ x: now.x + R(-0.9, 0.9) * s, y: now.y + R(0.1, 0.8) * s, vx: R(-14, 14), vy: R(8, 40), life: 1, size: R(1.5, s * 0.06), rot: R(0, TAU), spin: R(-2, 2) });
      trail = trail.filter((p) => (p.life -= dt * 0.4) > 0);
      trail.forEach((p, i) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.rot += p.spin * dt;
        if (i % 3) return dot(c, glow, p.x, p.y, p.size * 1.6, p.life * 0.8);
        c.save(); // осколки крыла
        c.translate(p.x, p.y);
        c.rotate(p.rot);
        c.globalAlpha = p.life;
        c.fillStyle = '#d7ccfa';
        c.beginPath();
        c.moveTo(-p.size, 0);
        c.lineTo(p.size * 0.4, -p.size * 0.6);
        c.lineTo(p.size * 0.7, p.size * 0.5);
        c.fill();
        c.restore();
      });
      c.globalAlpha = 1;
      for (const b of small) {
        const at = path(b.speed * 4, b.seed);
        fly(w - at.x, h * 0.9 - at.y, b.scale, 0.2 + 0.8 * Math.abs(Math.cos(t * 7 + b.phase)), Math.sin(t + b.phase) * 0.25, 0.75);
      }
      dot(c, glow, now.x, now.y, s * 2.6, 0.32);
      fly(now.x, now.y, 1, 0.3 + 0.7 * Math.abs(Math.cos(t * 3.2)), tilt, 1);
    },
  };
};

// ---------- тронный зал (для «Владыки трона») ----------
function throneHall(w, h, cx, floor, k) {
  return sprite(w, h, (c) => {
    const rnd = seeded(31);
    const horizon = floor - 120 * k;
    // каменная кладка
    const tall = 46 * k, long = 112 * k;
    for (let row = 0, y = 0; y < horizon; row++, y += tall) {
      for (let x = -(row % 2) * long * 0.5; x < w; x += long) {
        const v = rnd(0, 1);
        c.fillStyle = `rgba(${96 + v * 30},${118 + v * 30},${150 + v * 34},${0.035 + v * 0.05})`;
        c.fillRect(x + 1.5, y + 1.5, long - 3, tall - 3);
        c.strokeStyle = 'rgba(0,0,0,.5)';
        c.strokeRect(x, y, long, tall);
        if (v > 0.82) { // трещины
          c.beginPath();
          c.moveTo(x + rnd(0, long), y);
          c.lineTo(x + rnd(0, long), y + tall * 0.5);
          c.lineTo(x + rnd(0, long), y + tall);
          c.stroke();
        }
      }
    }
    // витражное окно-роза за троном
    const wy = floor - 720 * k, r = 280 * k;
    c.save();
    c.translate(cx, wy);
    const glass = c.createRadialGradient(0, 0, 0, 0, 0, r);
    glass.addColorStop(0, 'rgba(160,225,255,.55)');
    glass.addColorStop(0.6, 'rgba(60,120,190,.4)');
    glass.addColorStop(1, 'rgba(20,40,80,.25)');
    c.fillStyle = glass;
    c.beginPath();
    c.arc(0, 0, r, 0, TAU);
    c.fill();
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      c.fillStyle = ['rgba(90,210,255,.2)', 'rgba(120,90,200,.2)', 'rgba(230,110,170,.14)'][i % 3];
      c.beginPath();
      c.ellipse(Math.cos(a) * r * 0.68, Math.sin(a) * r * 0.68, r * 0.24, r * 0.075, a, 0, TAU);
      c.fill();
    }
    c.strokeStyle = '#080b10';
    c.lineWidth = 6 * k;
    for (const ring of [1, 0.93, 0.42, 0.18]) {
      c.beginPath();
      c.arc(0, 0, r * ring, 0, TAU);
      c.stroke();
    }
    c.lineWidth = 4 * k;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      c.beginPath();
      c.moveTo(Math.cos(a) * r * 0.18, Math.sin(a) * r * 0.18);
      c.lineTo(Math.cos(a) * r * 0.93, Math.sin(a) * r * 0.93);
      c.stroke();
      c.beginPath();
      c.arc(Math.cos(a) * r * 0.73, Math.sin(a) * r * 0.73, r * 0.13, a - 1.6, a + 1.6);
      c.stroke();
    }
    c.restore();
    // колонны с капителями и арки между ними
    for (const [off, wide, tone] of [[380, 62, '#1c2430'], [620, 90, '#131923'], [920, 116, '#0b0f16']]) {
      for (const side of [-1, 1]) {
        const x = cx + side * off * k, wd = wide * k, top = floor - (760 - (off - 380) * 0.25) * k;
        const g = c.createLinearGradient(x - wd / 2, 0, x + wd / 2, 0);
        g.addColorStop(0, side < 0 ? '#06080c' : '#3a4a60');
        g.addColorStop(0.5, tone);
        g.addColorStop(1, side < 0 ? '#3a4a60' : '#06080c');
        c.fillStyle = g;
        c.fillRect(x - wd / 2, top, wd, floor - top);
        c.strokeStyle = 'rgba(0,0,0,.55)';
        c.lineWidth = 2;
        for (let i = -2; i <= 2; i++) {
          c.beginPath();
          c.moveTo(x + (i * wd) / 6, top);
          c.lineTo(x + (i * wd) / 6, floor);
          c.stroke();
        }
        c.fillStyle = g;
        for (const [dy, extra, hh] of [[0, 34, 16], [16, 20, 14], [30, 10, 12]]) c.fillRect(x - wd / 2 - (extra * k) / 2, top + dy * k, wd + extra * k, hh * k);
        for (const [dy, extra] of [[-60, 24], [-36, 40]]) c.fillRect(x - wd / 2 - (extra * k) / 2, floor + dy * k, wd + extra * k, 24 * k);
        c.strokeStyle = tone;
        c.lineWidth = 16 * k;
        c.beginPath(); // стрельчатая арка к центру
        c.moveTo(x, top);
        c.quadraticCurveTo(x - side * 30 * k, top - 210 * k, x - side * 230 * k, top - 290 * k);
        c.stroke();
        c.strokeStyle = 'rgba(130,165,205,.22)';
        c.lineWidth = 2;
        c.stroke();
      }
    }
    // пол: плиты в перспективе и ковровая дорожка
    const ground = c.createLinearGradient(0, horizon, 0, h);
    ground.addColorStop(0, '#0d1219');
    ground.addColorStop(1, '#05070a');
    c.fillStyle = ground;
    c.fillRect(0, horizon, w, h - horizon);
    c.strokeStyle = 'rgba(120,150,190,.18)';
    c.lineWidth = 1;
    for (let i = -14; i <= 14; i++) {
      c.beginPath();
      c.moveTo(cx + i * 55 * k, horizon);
      c.lineTo(cx + i * 190 * k, h);
      c.stroke();
    }
    for (let i = 0, y = horizon; y < h; i++, y += (8 + i * 7) * k) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(w, y);
      c.stroke();
    }
    const carpet = c.createLinearGradient(0, horizon, 0, h);
    carpet.addColorStop(0, 'rgba(90,20,52,.85)');
    carpet.addColorStop(1, 'rgba(40,8,26,.95)');
    c.fillStyle = carpet;
    c.beginPath();
    c.moveTo(cx - 250 * k, horizon);
    c.lineTo(cx + 250 * k, horizon);
    c.lineTo(cx + 420 * k, h);
    c.lineTo(cx - 420 * k, h);
    c.fill();
    c.strokeStyle = 'rgba(210,170,110,.45)';
    c.lineWidth = 3 * k;
    for (const off of [0, 26]) {
      c.beginPath();
      c.moveTo(cx - (232 - off) * k, horizon);
      c.lineTo(cx - (398 - off) * k, h);
      c.moveTo(cx + (232 - off) * k, horizon);
      c.lineTo(cx + (398 - off) * k, h);
      c.stroke();
    }
    const dim = c.createRadialGradient(cx, wy, r, cx, wy, Math.max(w, h) * 0.85);
    dim.addColorStop(0, 'rgba(3,5,8,0)');
    dim.addColorStop(1, 'rgba(3,5,8,.82)');
    c.fillStyle = dim;
    c.fillRect(0, 0, w, h);
  });
}
// знамёна, цепи и чаши с голубым огнём по бокам от трона
function throneProps(c, t, cx, floor, k, flame) {
  for (const side of [-1, 1]) {
    const bx = cx + side * 500 * k, by = floor - 640 * k;
    c.fillStyle = '#3a0f2a';
    c.strokeStyle = 'rgba(214,170,110,.6)';
    c.lineWidth = 2.5 * k;
    const sway = (y) => Math.sin(t * 1.1 + y * 0.012 + side) * 7 * k * (y / (300 * k));
    c.beginPath();
    c.moveTo(bx - 48 * k, by);
    c.lineTo(bx + 48 * k, by);
    for (let y = 0; y <= 300 * k; y += 30 * k) c.lineTo(bx + 48 * k + sway(y), by + y);
    c.lineTo(bx + sway(300 * k), by + 250 * k);
    for (let y = 300 * k; y >= 0; y -= 30 * k) c.lineTo(bx - 48 * k + sway(y), by + y);
    c.closePath();
    c.fill();
    c.stroke();
    c.beginPath(); // герб: рогатый знак
    const gx = bx + sway(130 * k), gy = by + 130 * k;
    c.arc(gx, gy, 20 * k, 0, TAU);
    c.moveTo(gx - 20 * k, gy - 8 * k);
    c.quadraticCurveTo(gx - 46 * k, gy - 20 * k, gx - 30 * k, gy - 54 * k);
    c.moveTo(gx + 20 * k, gy - 8 * k);
    c.quadraticCurveTo(gx + 46 * k, gy - 20 * k, gx + 30 * k, gy - 54 * k);
    c.stroke();
    c.strokeStyle = 'rgba(130,150,175,.45)'; // цепь
    c.lineWidth = 3 * k;
    const chain = cx + side * 690 * k;
    for (let i = 0; i < 26; i++) {
      c.beginPath();
      c.ellipse(chain + Math.sin(t * 0.7 + side) * i * 0.8 * k, i * 19 * k, i % 2 ? 4 * k : 8 * k, 12 * k, 0, 0, TAU);
      c.stroke();
    }
    const fx = cx + side * 455 * k, fy = floor - 190 * k;
    dot(c, flame, fx, fy - 40 * k, 190 * k, 0.3 + 0.07 * Math.sin(t * 9 + side));
    for (let i = 0; i < 9; i++) {
      const p = (t * (0.9 + i * 0.07) + i * 0.31 + side) % 1;
      dot(c, flame, fx + Math.sin(t * 4 + i * 2) * 22 * k * (1 - p), fy - p * 130 * k, (42 - p * 30) * k, 1 - p);
    }
    c.fillStyle = '#1d232c';
    c.strokeStyle = 'rgba(160,195,225,.45)';
    c.lineWidth = 2 * k;
    c.beginPath();
    c.moveTo(fx - 56 * k, fy);
    c.quadraticCurveTo(fx - 40 * k, fy + 46 * k, fx, fy + 48 * k);
    c.quadraticCurveTo(fx + 40 * k, fy + 46 * k, fx + 56 * k, fy);
    c.closePath();
    c.moveTo(fx - 8 * k, fy + 48 * k);
    c.lineTo(fx - 12 * k, floor);
    c.lineTo(fx - 36 * k, floor + 10 * k);
    c.lineTo(fx + 36 * k, floor + 10 * k);
    c.lineTo(fx + 12 * k, floor);
    c.lineTo(fx + 8 * k, fy + 48 * k);
    c.fill();
    c.stroke();
  }
}
// чеканка на троне
function throneCarving(c) {
  const rnd = seeded(8);
  c.lineWidth = 1.5;
  for (const side of [-1, 1]) {
    c.strokeStyle = 'rgba(170,200,230,.28)';
    for (let i = 0; i < 7; i++) {
      const y = -420 - i * 46;
      c.beginPath();
      c.moveTo(side * 180, y);
      c.bezierCurveTo(side * 150, y - 34, side * 142, y + 12, side * 164, y - 8);
      c.stroke();
      c.beginPath();
      c.arc(side * 172, y - 22, 4, 0, TAU);
      c.stroke();
    }
    for (const [x, top] of [[235, -740], [310, -590]]) {
      for (let y = top; y < -380; y += 40) {
        c.beginPath();
        c.moveTo(side * (x - 14), y);
        c.lineTo(side * x, y - 14);
        c.lineTo(side * (x + 14), y);
        c.lineTo(side * x, y + 14);
        c.closePath();
        c.stroke();
      }
    }
  }
  c.strokeStyle = 'rgba(190,210,235,.2)';
  for (let i = -5; i <= 5; i++) {
    c.strokeRect(i * 54 - 20, -165, 40, 58);
    c.strokeRect(i * 62 - 24, -84, 48, 70);
  }
  for (let i = 0; i < 520; i++) { // щербины в камне
    c.fillStyle = rnd() < 0.5 ? 'rgba(180,205,235,.14)' : 'rgba(0,0,0,.35)';
    c.fillRect(rnd(-180, 180), rnd(-700, -20), rnd(1, 4), rnd(1, 3));
  }
}
// доспех: заклёпки, пластины, цепь и складки плаща
function lordDetails(c, eyes) {
  c.lineWidth = 1.5;
  c.strokeStyle = 'rgba(150,190,225,.22)';
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      c.moveTo(side * (150 + i * 14), -580 + i * 26);
      c.quadraticCurveTo(side * (175 + i * 12), -360, side * (158 + i * 15), -112);
      c.stroke();
    }
    for (let i = 0; i < 5; i++) {
      c.beginPath();
      c.moveTo(side * 8, -520 + i * 22);
      c.quadraticCurveTo(side * 50, -515 + i * 22, side * (92 - i * 5), -548 + i * 24);
      c.stroke();
    }
    c.fillStyle = 'rgba(190,220,250,.55)';
    for (let i = 0; i < 7; i++) {
      c.beginPath();
      c.arc(side * (104 + i * 14), -652 + Math.abs(i - 3) * 5, 2.6, 0, TAU);
      c.fill();
    }
    c.strokeStyle = 'rgba(150,190,225,.3)';
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.moveTo(side * 62, -330 + i * 48);
      c.quadraticCurveTo(side * 98, -312 + i * 48, side * 134, -334 + i * 48);
      c.stroke();
    }
  }
  c.strokeStyle = 'rgba(214,180,120,.6)';
  c.lineWidth = 2;
  for (let i = 0; i <= 20; i++) {
    const p = i / 20, x = -88 + p * 176, y = -642 + Math.sin(Math.PI * p) * 66;
    c.beginPath();
    c.ellipse(x, y, 5.5, 3.5, Math.cos(Math.PI * p) * 0.8, 0, TAU);
    c.stroke();
  }
  c.fillStyle = `rgba(150,240,255,${0.5 + 0.4 * eyes})`;
  c.beginPath();
  c.moveTo(0, -590);
  c.lineTo(11, -574);
  c.lineTo(0, -552);
  c.lineTo(-11, -574);
  c.fill();
}

// ---------- мелочи для остальных сцен ----------
// паутинка в углу с каплями
function cobweb(r, seed, dew) {
  return sprite(r, r, (c) => {
    const rnd = seeded(seed);
    const spokes = Array.from({ length: 9 }, (_, i) => (i / 8) * (Math.PI / 2) + rnd(-0.05, 0.05));
    c.strokeStyle = 'rgba(255,150,140,.45)';
    c.lineWidth = 0.9;
    for (const a of spokes) {
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      c.stroke();
    }
    const drops = [];
    for (let ring = 0.12; ring < 0.98; ring += 0.075) {
      for (let i = 0; i < spokes.length - 1; i++) {
        const [a, b] = [spokes[i], spokes[i + 1]], m = (a + b) / 2;
        const d = r * ring * rnd(0.97, 1.03);
        c.beginPath();
        c.moveTo(Math.cos(a) * d, Math.sin(a) * d);
        c.quadraticCurveTo(Math.cos(m) * d * 0.85, Math.sin(m) * d * 0.85, Math.cos(b) * d, Math.sin(b) * d);
        c.stroke();
        if (rnd() < 0.22) drops.push([Math.cos(a) * d, Math.sin(a) * d, rnd(1, 3.2)]);
      }
    }
    for (const [x, y, size] of drops) stamp(c, dew, x - size * 2, y - size * 2, (size * 4) / dew.w);
  });
}
// бумажный фонарик
function lantern(s) {
  const image = sprite(s * 2, s * 2.8, (c) => {
    c.translate(s, s * 1.2);
    const g = c.createRadialGradient(0, 0, s * 0.1, 0, 0, s);
    g.addColorStop(0, '#fff2c4');
    g.addColorStop(0.45, '#ff9e6b');
    g.addColorStop(1, '#a81f52');
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(0, 0, s * 0.72, s * 0.86, 0, 0, TAU);
    c.fill();
    c.strokeStyle = 'rgba(90,10,40,.45)';
    c.lineWidth = 1;
    for (const k of [0.2, 0.45, 0.68]) {
      c.beginPath();
      c.ellipse(0, 0, s * k, s * 0.86, 0, 0, TAU);
      c.stroke();
    }
    c.fillStyle = '#1a0b16';
    c.fillRect(-s * 0.38, -s * 1.02, s * 0.76, s * 0.22);
    c.fillRect(-s * 0.38, s * 0.8, s * 0.76, s * 0.22);
    c.strokeStyle = '#e8b36a';
    c.beginPath();
    for (let i = -3; i <= 3; i++) {
      c.moveTo(i * s * 0.05, s * 1.02);
      c.lineTo(i * s * 0.08, s * 1.55);
    }
    c.stroke();
  });
  return { ...image, ox: s, oy: s * 1.2 };
}
