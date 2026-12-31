'use strict';
// Эквалайзер: 10 полос и готовые настройки. Работает вместе с бассом и усилением, файлы не меняются.
// На ПК и Android — сразу, на iPhone вшивается в звук перед включением трека (как басс).

const EQ_BANDS = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const EQ_PRESETS = [
  ['off', 'Выключен', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ['rock', 'Рок', [5, 4, 2, 0, -1, -1, 1, 3, 4, 4]],
  ['pop', 'Поп', [-1, 1, 3, 4, 3, 0, -1, -1, 0, 1]],
  ['hiphop', 'Хип-хоп и рэп', [5, 4, 1, 2, -1, -1, 1, 0, 2, 3]],
  ['electro', 'Электроника', [5, 4, 1, 0, -2, 1, 0, 2, 4, 5]],
  ['vocal', 'Голос и подкасты', [-3, -2, 0, 2, 4, 4, 3, 1, 0, -2]],
  ['clear', 'Чёткость (наушники)', [2, 1, 0, 0, -1, 0, 2, 3, 3, 2]],
  ['night', 'Тихо ночью', [-4, -3, -1, 0, 1, 1, 1, 0, -1, -2]],
  ['spk-loud', 'Колонки: максимум громкости', [-8, 1, 4, 2, -1, 0, 2, 4, 3, 1]],
  ['spk-bass', 'Колонки: максимум баса', [-3, 7, 7, 3, 0, 0, 1, 2, 2, 1]],
  ['custom', 'Свой', null],
];
const EQ_LIMIT = 12;

let eqPreset = EQ_PRESETS.some(([id]) => id === localStorage.eq) ? localStorage.eq : 'off';

function eqCustom() {
  try {
    const saved = JSON.parse(localStorage.eqCustom || '[]');
    return EQ_BANDS.map((_, i) => Math.max(-EQ_LIMIT, Math.min(EQ_LIMIT, Number(saved[i]) || 0)));
  } catch {
    return EQ_BANDS.map(() => 0);
  }
}

const eqGains = () => (eqPreset === 'custom' ? eqCustom() : EQ_PRESETS.find(([id]) => id === eqPreset)[2]);
const eqOn = () => eqGains().some((g) => g !== 0);
// поднятые полосы добавляют громкости: немного убавляем общий уровень, чтобы не упираться в ограничитель
const eqHeadroom = () => 10 ** (-Math.max(0, ...eqGains()) * 0.5 / 20);
const eqSignature = () => (eqOn() ? eqGains().join(',') : '');

// фильтры для любой цепочки звука (живой и для обработки заранее на iPhone)
function eqFilters(context, gains = eqGains()) {
  return EQ_BANDS.map((frequency, i) => {
    const filter = context.createBiquadFilter();
    filter.type = i === 0 ? 'lowshelf' : i === EQ_BANDS.length - 1 ? 'highshelf' : 'peaking';
    filter.frequency.value = frequency;
    filter.Q.value = 1.1;
    filter.gain.value = gains[i];
    return filter;
  });
}

function setEq(preset, custom) {
  eqPreset = preset;
  localStorage.eq = preset;
  if (custom) localStorage.eqCustom = JSON.stringify(custom);
  applyVolume();
}

function eqControls() {
  const select = el('select', { className: 'pill', title: 'Эквалайзер' },
    ...EQ_PRESETS.map(([id, name]) => el('option', { value: id, textContent: `Эквалайзер: ${name}` })));
  select.value = eqPreset;
  const sliders = el('div', { className: 'eq' });
  const draw = () => {
    const gains = eqGains();
    sliders.replaceChildren(...EQ_BANDS.map((frequency, i) => {
      const value = el('span', { className: 'eq-value', textContent: gains[i] > 0 ? `+${gains[i]}` : String(gains[i]) });
      const input = el('input', { type: 'range', min: -EQ_LIMIT, max: EQ_LIMIT, step: 1, value: gains[i], title: `${frequency} Гц` });
      input.oninput = () => {
        const custom = eqGains().slice();
        custom[i] = Number(input.value);
        value.textContent = custom[i] > 0 ? `+${custom[i]}` : String(custom[i]);
        select.value = 'custom';
        setEq('custom', custom);
      };
      const live = el('i', { className: 'eq-lv' }); // живой уровень этой полосы: двигается в такт музыке
      return el('label', { className: 'eq-band' }, value, el('span', { className: 'eq-track' }, live, input),
        el('span', { className: 'eq-freq', textContent: frequency >= 1000 ? `${frequency / 1000}к` : String(frequency) }));
    }));
  };
  select.onchange = () => {
    // «Свой» начинаем с того, что было выбрано
    if (select.value === 'custom' && eqPreset !== 'custom') localStorage.eqCustom = JSON.stringify(eqGains());
    setEq(select.value);
    draw();
  };
  draw();
  // анимация: каждая полоса подсвечивается по реальному уровню звука на своей частоте
  let an = null, bins = null, raf = 0, level = [];
  const loop = () => {
    raf = 0;
    if (!sliders.isConnected) return;
    if (!sliders.offsetParent) { raf = setTimeout(() => { raf = requestAnimationFrame(loop); }, 600); return; } // раздел свёрнут
    const playing = !audio.paused && !document.hidden && typeof graph !== 'undefined' && graph?.clip;
    if (playing && !an) { an = graph.context.createAnalyser(); an.fftSize = 2048; an.smoothingTimeConstant = 0.8; graph.clip.connect(an); bins = new Uint8Array(an.frequencyBinCount); }
    if (playing) an.getByteFrequencyData(bins);
    let any = false;
    sliders.querySelectorAll('.eq-lv').forEach((node, i) => {
      let v = 0;
      if (playing) {
        const hz = graph.context.sampleRate / 2 / bins.length, f = EQ_BANDS[i];
        const from = Math.max(0, Math.floor(f / 1.41 / hz)), to = Math.min(bins.length - 1, Math.max(from, Math.ceil(f * 1.41 / hz)));
        for (let b = from; b <= to; b++) v = Math.max(v, bins[b]);
        v /= 255;
      }
      level[i] = Math.max(v, (level[i] || 0) - 0.04);
      if (level[i] > 0.01) any = true;
      node.style.transform = 'scaleY(' + level[i].toFixed(3) + ')';
    });
    if (playing || any) raf = setTimeout(() => { raf = requestAnimationFrame(loop); }, 30);
  };
  const kick = () => { if (!raf && sliders.isConnected) raf = requestAnimationFrame(loop); };
  audio.addEventListener('play', kick);
  setTimeout(kick, 100);
  return el('div', { className: 'eq-box' }, select, sliders,
    el('div', { className: 'sub', textContent: 'Двигай ползунки — сохранится как «Свой». Басс выше работает вместе с эквалайзером.' }));
}
