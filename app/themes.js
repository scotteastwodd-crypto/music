'use strict';
// Темы оформления. Живой фон лежит в #backdrop позади всего интерфейса.

const THEMES = [['classic', 'Обычная'], ['neon', 'Неон'], ['stars', 'Звёздное небо'], ['cover', 'Под обложку'],
  ['ravens', 'Вороны под луной'], ['roses', 'Шёпот роз'], ['butterfly', 'Хрупкие крылья'], ['throne', 'Владыка трона'],
  ['crows', 'Вороны в тумане'], ['noir', 'Бабочка нуар'],
  ['moon', 'Лунные травы'], ['web', 'Кровавая паутина'], ['sakura', 'Цветущая сакура'], ['guard', 'Ночной страж']];
const theme = () => (THEMES.some(([id]) => id === localStorage.theme) ? localStorage.theme : 'classic');
let coverShown;

const part = (className, style = {}) => {
  const node = document.createElement('i');
  node.className = className;
  for (const [key, value] of Object.entries(style)) node.style.setProperty(key, value);
  return node;
};

function applyTheme() {
  const name = theme();
  document.documentElement.dataset.theme = name;
  const backdrop = document.querySelector('#backdrop');
  const random = (from, to) => from + Math.random() * (to - from);
  let parts = [];
  if (name === 'neon') parts = [part('blob one'), part('blob two'), part('blob three')];
  if (name === 'stars') {
    parts = Array.from({ length: 90 }, () => part('star', {
      left: `${random(0, 100)}%`, top: `${random(0, 100)}%`, '--size': `${random(1, 3)}px`,
      'animation-duration': `${random(2, 6)}s`, 'animation-delay': `${-random(0, 6)}s`,
    }));
    parts.push(...[0, 1, 2].map((i) => part('comet', { left: `${random(30, 100)}%`, top: `${random(0, 45)}%`, 'animation-delay': `${i * 2.7 + 1}s` })));
  }
  if (name === 'cover') parts = [part('art')];
  stopScene();
  backdrop.replaceChildren(...parts);
  if (SCENES[name]) startScene(name, backdrop);
  document.documentElement.style.removeProperty('--accent');
  document.documentElement.style.removeProperty('--tint');
  coverShown = undefined;
}

// Тема «Под обложку»: фон из картинки играющего трека и цвет кнопок из неё же.
async function themeCover(track) {
  if (theme() !== 'cover') return;
  const key = track ? `${track.id} ${!!track.cover}` : '';
  if (key === coverShown) return;
  coverShown = key;
  const art = document.querySelector('#backdrop .art');
  const canvas = Object.assign(document.createElement('canvas'), { width: 24, height: 24 });
  const draw = canvas.getContext('2d', { willReadFrequently: true });
  let hue = track ? [...track.title].reduce((h, c) => (h + c.charCodeAt(0) * 7) % 360, 0) : 160;
  let saturation = 55;
  if (track?.cover) {
    try {
      const picture = await createImageBitmap(track.cover);
      draw.drawImage(picture, 0, 0, 24, 24);
      picture.close();
      if (coverShown !== key) return; // пока читали картинку, включили другой трек
      [hue, saturation] = mainColor(draw.getImageData(0, 0, 24, 24).data);
      art.style.backgroundImage = `url("${canvas.toDataURL()}")`;
    } catch (e) {
      console.warn('Обложка не читается', e);
      art.style.backgroundImage = '';
    }
  } else {
    art.style.backgroundImage = '';
  }
  const root = document.documentElement.style;
  root.setProperty('--tint', `hsl(${hue} ${saturation}% 22%)`);
  root.setProperty('--accent', `hsl(${hue} ${Math.max(saturation, saturation < 12 ? 0 : 65)}% 66%)`);
}

// Самый заметный цвет: яркие насыщенные точки весят больше серых.
function mainColor(pixels) {
  const buckets = Array.from({ length: 24 }, () => ({ weight: 0, hue: 0, saturation: 0 }));
  for (let i = 0; i < pixels.length; i += 4) {
    const [r, g, b] = [pixels[i] / 255, pixels[i + 1] / 255, pixels[i + 2] / 255];
    const max = Math.max(r, g, b), min = Math.min(r, g, b), spread = max - min;
    if (spread < 0.12 || max < 0.2) continue;
    const sector = max === r ? (g - b) / spread : max === g ? (b - r) / spread + 2 : (r - g) / spread + 4;
    const hue = (sector * 60 + 360) % 360;
    const bucket = buckets[Math.floor(hue / 15) % 24];
    const weight = spread * max;
    bucket.weight += weight;
    bucket.hue += hue * weight;
    bucket.saturation += (spread / max) * 100 * weight;
  }
  const best = buckets.reduce((a, b) => (b.weight > a.weight ? b : a));
  if (!best.weight) return [220, 8]; // чёрно-белая обложка
  return [Math.round(best.hue / best.weight), Math.round(best.saturation / best.weight)];
}

applyTheme();
