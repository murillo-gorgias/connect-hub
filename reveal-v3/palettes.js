// Concept reveal v3: the colour sets. Classic script, after story.js. Sets window.REVEAL_PALETTES.
// The review note on v2 (2026-12-15): less purple and coral (it feels generic), more saturation, lean blue more than
// purple, and more of the moments where red, green and blue split apart at the glass's edges.
// Each set answers that a different way. A set is: six glass colours (the first three run through the outer
// square, the last three through the inner one), one ground tint, the title's three-colour ink, and how far
// red, green and blue split (1 is v2's amount), and how much colour the glass holds (vivid, 1 is v2's). The cities, the ground, the studio the glass reflects and the
// button all come from those few values, so the custom set needs only a handful of controls.
(function () {
  'use strict';
  const E = window.REVEAL_ENGINE;
  if (!E || !E.PALETTES) return;

  const SETS = [
    {
      id: 'cobalt', name: 'Cobalt', note: 'The nearest step from v2. Blue leads; one coral and one amber stay inside, no violet or pink.',
      glass: ['#1FB8FF', '#1E7BFF', '#3D8CFF', '#5FD8FF', '#FF8456', '#FFC35C'],
      ground: '#8DB4E6', ink: ['#36405A', '#38558F', '#2E4552'], split: 1.8, vivid: 1.2,
    },
    {
      id: 'prism', name: 'Prism', note: 'Built around the colour split. Electric blue with aqua, hot red and yellow flicks; the strongest split.',
      glass: ['#00CFFF', '#0A66FF', '#1F4DFF', '#00E5B5', '#FF2D6F', '#FFD12E'],
      ground: '#A7B9CC', ink: ['#2E3440', '#2F4672', '#264A4E'], split: 3.2, vivid: 1.3,
    },
    {
      id: 'ultramarine', name: 'Ultramarine', note: 'Deep and rich, almost all blue. A single gold accent inside.',
      glass: ['#3388FF', '#1446F0', '#2F6BFF', '#00B8F5', '#8BE6FF', '#FFC846'],
      ground: '#7FA0E8', ink: ['#2A3460', '#2A4AA0', '#253E63'], split: 2.3, vivid: 1.45,
    },
    {
      id: 'lagoon', name: 'Lagoon', note: 'Fresh: blue running into teal and mint, with a little sunlight.',
      glass: ['#12BEF2', '#1A7FFF', '#00CFC4', '#5CF0C9', '#FFE16A', '#FF9455'],
      ground: '#8FC4D8', ink: ['#2F3E4A', '#2D5A7A', '#24504F'], split: 1.6, vivid: 1.2,
    },
  ];

  // Purple Coral: v2's original colours, for comparison (swatch 0, #pal=v2). Its cities and ground are kept as they were.
  const P = window.LOOK63.dye.palettes, MIST = window.LOOK63.grounds.mist, ENV = window.LOOK63.env;
  const V2 = {
    id: 'v2', name: 'Purple Coral', note: 'The original colours, as reviewed in v2.',
    glass: P.connect, ground: '#9095D8', ink: ['#4D3A39', '#625F80', '#39464D'], split: 1, vivid: 1,
    cities: [P.sydney, P.newyork, P.losangeles, P.london],
    grounds: { ...MIST, ...ENV, milk: window.LOOK63.glass.milkColor },
  };

  const CITY_KEYS = ['sydney', 'newyork', 'losangeles', 'london'];
  // Each city takes the set's colours a little turned (degrees of hue) and led by a different colour of each square.
  const CITY_TURN = [-12, 6, -4, 10];
  const CITY_LEAD = [1, 2, 0, 1];
  const PAPER = '#F7F7F8';

  // ---------------------------------------------------------------- colour maths (sRGB hex)
  const rgbOf = (hex) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const hexOf = (rgb) => '#' + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('').toUpperCase();
  const mix = (a, b, t) => { const x = rgbOf(a), y = rgbOf(b); return hexOf(x.map((v, i) => v + (y[i] - v) * t)); };
  const shade = (hex, k) => hexOf(rgbOf(hex).map((v) => v * k));
  function toHsl(hex) {
    const [r, g, b] = rgbOf(hex).map((v) => v / 255);
    const max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
    if (d === 0) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [(h * 60 + 360) % 360, s, l];
  }
  function fromHsl([h, s, l]) {
    const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = l - c / 2;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return hexOf([r, g, b].map((v) => (v + m) * 255));
  }
  // Turn the hue (degrees) and scale the saturation. Above 1, saturation instead adds colour to the glass (expand).
  const adjust = (hex, turn, saturation) => {
    const [h, s, l] = toHsl(hex);
    return fromHsl([(h + turn + 360) % 360, Math.min(1, s * saturation), l]);
  };
  const lead = (six, k) => [0, 1, 2].map((i) => six[(i + k) % 3]).concat([0, 1, 2].map((i) => six[3 + ((i + k) % 3)]));

  // ---------------------------------------------------------------- a set to every colour the page uses
  function expand(set, saturation = 1) {
    const glass = set.glass.map((c) => adjust(c, 0, saturation));
    const cities = set.cities
      ? set.cities.map((six) => six.map((c) => adjust(c, 0, saturation)))
      : CITY_TURN.map((turn, k) => lead(glass, CITY_LEAD[k]).map((c) => adjust(c, turn, 1)));
    const t = set.ground;
    const grounds = set.grounds || {
      light: mix(PAPER, t, 0.05), mid: mix(PAPER, t, 0.2), deep: mix(PAPER, t, 0.42), room: mix(PAPER, shade(t, 0.9), 0.88),
      sky: mix(PAPER, t, 0.3), floor: mix(PAPER, t, 0.55), flag: shade(t, 0.92), milk: mix('#FFFFFF', t, 0.08),
    };
    return { glass, cities, grounds, ink: set.ink, split: set.split, vivid: (set.vivid || 1) * Math.max(1, saturation) };
  }

  // The same in linear rgb, flat, so two of them can be blended number by number.
  function linear(x) {
    const L = E.toLinear, g = x.grounds;
    return {
      connect: x.glass.flatMap(L),
      cities: x.cities.map((six) => six.flatMap(L)),
      ground: [g.light, g.mid, g.deep].flatMap(L), room: L(g.room), sky: L(g.sky), floor: L(g.floor), flag: L(g.flag), milk: L(g.milk),
      inkStart: L(x.ink[0]), inkMid: L(x.ink[1]), inkEnd: L(x.ink[2]),
      split: x.split, vivid: x.vivid,
    };
  }
  const lerp = (a, b, t) => (Array.isArray(a) ? a.map((v, i) => lerp(v, b[i], t)) : typeof a === 'object'
    ? Object.fromEntries(Object.keys(a).map((k) => [k, lerp(a[k], b[k], t)])) : a + (b - a) * t);

  // ---------------------------------------------------------------- handing colours to the film
  // The shots in story.js hold the engine's palette lists by reference, so the lists are rewritten in place.
  function write(c) {
    const fill = (list, values) => { for (let i = 0; i < values.length; i++) list[i] = values[i]; };
    fill(E.PALETTES.connect, c.connect);
    CITY_KEYS.forEach((key, k) => fill(E.PALETTES[key], c.cities[k]));
    window.REVEAL_COLOURS = c;
  }
  function styleButtons(x) {
    const root = document.documentElement.style, g = x.glass;
    const [r, gg, b] = rgbOf(g[1]);
    root.setProperty('--dye-gradient', `linear-gradient(100deg, ${g.join(', ')}, ${g[0]})`);
    root.setProperty('--dye-glow', `rgba(${r}, ${gg}, ${b}, 0.18)`);
    root.setProperty('--dye-focus', g[1]);
  }

  const BLEND = 0.7;   // seconds a change of set takes
  let shown = null, from = null, to = null, start = 0, running = false;
  function step(now) {
    const t = Math.min(1, (now - start) / (BLEND * 1000));
    const k = t * t * (3 - 2 * t);
    shown = lerp(from, to, k);
    write(shown);
    if (t < 1) requestAnimationFrame(step); else running = false;
  }
  // Show a set. glide: blend from the colours on screen (a change of set); otherwise switch at once (a custom edit).
  function show(set, { saturation = 1, glide = true } = {}) {
    const x = expand(set, saturation);
    styleButtons(x);
    const next = linear(x);
    if (!glide || !shown) { shown = next; from = next; to = next; write(next); return x; }
    from = shown;
    to = next;
    start = performance.now();
    if (!running) { running = true; requestAnimationFrame(step); }
    return x;
  }

  window.REVEAL_PALETTES = { SETS, V2, show, expand };
})();
