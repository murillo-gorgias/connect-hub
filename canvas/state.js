// Design canvas: the document. One layout per format, kept in the browser, with undo.
// Nothing here is changed in place: every edit makes a new document, so undo is a list of earlier documents.
(function () {
  'use strict';
  const STORE = 'connect-canvas-v1';
  // Ultramarine was picked on 2026-12-17. While LOCKED_SET names a set, every format uses it (saved layouts too),
  // and the colour swatches and "Edit colours" stay hidden. Set it to null to bring them back.
  const LOCKED_SET = 'ultramarine';
  const LOCKED_COLOURS = LOCKED_SET && { set: LOCKED_SET, custom: null, saturation: 1 };
  const HISTORY = 120;

  // Pixel sizes are the 1x export. Print formats keep the real object's proportions.
  const FORMATS = [
    { id: 'kv', group: 'Screen', name: 'Key visual, landscape 16:9', size: [1920, 1080] },
    { id: 'social-landscape', group: 'Social post', name: 'Social post, landscape 1.91:1', size: [1200, 628] },
    { id: 'social-square', group: 'Social post', name: 'Social post, square', size: [1080, 1080] },
    { id: 'social-vertical', group: 'Social post', name: 'Social post, vertical 4:5', size: [1080, 1350] },
    { id: 'story', group: 'Social post', name: 'Story, vertical 9:16', size: [1080, 1920] },
    { id: 'stage', group: 'Event', name: 'Stage banner 3:1', size: [2400, 800] },
    { id: 'rollup', group: 'Event', name: 'Roll-up banner 85 x 200 cm', size: [1020, 2400] },
    { id: 'badge', group: 'Event', name: 'Badge 5:7', size: [750, 1050] },
    { id: 'bag', group: 'Event', name: 'Bag print', size: [1000, 1164] },
    { id: 'poster', group: 'Event', name: 'Poster 5:7', size: [900, 1260] },
    { id: 'custom', group: 'Other', name: 'Custom size', size: [1600, 1600] },
  ];

  // The 16:9 key visual as reveal v3 draws it (story.js HERO_BASE). Every format starts from this.
  const BASE = {
    colours: LOCKED_COLOURS || { set: 'cobalt', custom: null, saturation: 1 },
    glass: {
      visible: true, form: 0, pal: 'connect', x: 0.667, y: -0.211, size: 100, lens: 56.45,
      rx: -13, ry: 27, rz: 19, spin: 0, depth: 1, lift: 0,
      coverage: 0.48, glow: 1.5, flow: 1.76, sweep: 2.2, sweepAt: 8.376,
    },
    // u, v: the sharp point, on the shape's own flat plane (0, 0 is its centre).
    focus: { u: 0, v: 0, strength: 6, most: 11 },
    cast: { visible: true, shadow: 0.2, caustic: 0.075, spill: 0.6, lightX: 0, lightY: 0 },
    ground: {
      visible: true, white: false, poolX: -0.42, poolY: 0.34, poolSize: 1.25,
      veil: 0.12, fold: 0.8, wash: 0.4, angle: 22, calm: 0.7,
      shiftX: 0, shiftY: 0, size: 1, drift: 40, vignette: 0.05, grain: 0.016,
    },
    lockup: { visible: true, logo: true, title: true, text: 'Connect', x: 0.0585, y: 0.615, scale: 1 },
    texts: [],
  };
  const RICH = { coverage: 0.62, glow: 1.9 };
  const sizeAt = (dist) => Math.round((4.45 / dist) * 1000) / 10;
  // Starting layouts, from the applications' "Signature" stills (applications/studio/jobs.js) where one exists.
  const STARTS = {
    'social-square': { glass: { ...RICH, size: sizeAt(7.0), x: 0.34, y: 0.3 }, ground: { poolX: -0.3, poolY: -0.4 }, lockup: { scale: 1.5, x: 0.08, y: 0.88 } },
    'social-vertical': { glass: { ...RICH, size: sizeAt(6.4), x: 0.45, y: 0.36 }, ground: { poolX: -0.3, poolY: -0.5 }, lockup: { scale: 1.7, x: 0.08, y: 0.86 } },
    story: { glass: { ...RICH, size: sizeAt(7.4), x: 0.42, y: 0.4 }, ground: { poolX: -0.2, poolY: -0.5 }, lockup: { scale: 1.9, x: 0.09, y: 0.82 } },
    stage: { glass: { ...RICH, size: sizeAt(4.1), x: 0.5, y: -0.2 }, ground: { poolX: -0.5 }, lockup: { scale: 1.75, x: 0.06, y: 0.68 } },
    rollup: { glass: { ...RICH, size: sizeAt(7.4), x: 0.42, y: 0.4 }, ground: { poolX: -0.2, poolY: -0.5 }, lockup: { scale: 2.0, x: 0.1, y: 0.84 } },
    badge: { glass: { ...RICH, size: sizeAt(8.2), x: 0.58, y: -0.24 }, ground: { poolX: -0.3, poolY: 0.6 }, lockup: { scale: 1.62, x: 0.09, y: 0.265 } },
    bag: {
      glass: { coverage: 0.74, glow: 2.1, size: sizeAt(8.9), x: 0, y: 0.31, rx: -10, ry: 20, rz: 8 },
      cast: { shadow: 0.14 }, ground: { white: true, veil: 0, wash: 0, calm: 0, vignette: 0 }, lockup: { scale: 1.6, x: 0.185, y: 0.93 },
    },
    poster: { glass: { ...RICH, size: sizeAt(6.4), x: 0.45, y: 0.36 }, ground: { poolX: -0.3, poolY: -0.5 }, lockup: { scale: 1.9, x: 0.08, y: 0.86 } },
  };
  STARTS.custom = STARTS['social-square'];
  // Each city's model as it rests in reveal v3 (story.js CITY_POSE), and the colours it wears.
  const SHAPES = [
    { name: 'Gorgias symbol', pal: 'connect', pose: { rx: -13, ry: 27, rz: 19 } },
    { name: 'Sydney', pal: 'sydney', pose: { rx: 12, ry: 30, rz: 0 } },
    { name: 'New York', pal: 'newyork', pose: { rx: 5, ry: 22, rz: 3 } },
    { name: 'Los Angeles', pal: 'losangeles', pose: { rx: -4, ry: 24, rz: 4 } },
    { name: 'London', pal: 'london', pose: { rx: -2, ry: 18, rz: 5 } },
  ];
  const TEXT = { visible: true, text: 'New York', face: 'deck', size: 9, x: 0.5, y: 0.5, align: 'center', turn: 0, tracking: -0.028, leading: 0.95, ink: 'gradient', colour: '#2A2731' };

  const merge = (base, over) => Object.fromEntries(Object.entries(base).map(([key, value]) => [key,
    over && key in over ? (value && typeof value === 'object' && !Array.isArray(value) && over[key] && typeof over[key] === 'object' ? merge(value, over[key]) : over[key]) : value]));
  const startOf = (formatId) => merge(BASE, STARTS[formatId]);

  function fresh() {
    return { version: 1, format: 'kv', customSize: [1600, 1600], scenes: { kv: startOf('kv') } };
  }
  // A saved document may come from an older build: fill anything it lacks from the starting layout.
  function repair(saved) {
    if (!saved || saved.version !== 1 || !saved.scenes) return fresh();
    const format = FORMATS.some((f) => f.id === saved.format) ? saved.format : 'kv';
    const scenes = Object.fromEntries(Object.entries(saved.scenes).filter(([id]) => FORMATS.some((f) => f.id === id))
      .map(([id, scene]) => [id, { ...merge(BASE, scene), ...(LOCKED_COLOURS && { colours: LOCKED_COLOURS }), texts: (scene.texts || []).map((t) => ({ ...TEXT, ...t })) }]));
    if (!scenes[format]) scenes[format] = startOf(format);
    const size = Array.isArray(saved.customSize) ? saved.customSize.map((v) => Math.max(64, Math.min(8192, Math.round(v) || 1600))) : [1600, 1600];
    return { version: 1, format, customSize: size, scenes };
  }
  function load() {
    try { return repair(JSON.parse(localStorage.getItem(STORE))); } catch (error) { console.error('The saved layouts could not be read; starting fresh.', error); return fresh(); }
  }

  let doc = load();
  let past = [], future = [], settled = doc;
  const listeners = [];
  let saving = 0;
  const save = () => {
    clearTimeout(saving);
    saving = setTimeout(() => {
      try { localStorage.setItem(STORE, JSON.stringify(doc)); } catch (error) { console.error('The layouts could not be saved in this browser.', error); }
    }, 300);
  };
  const tell = (why) => { for (const listener of listeners) listener(why); };
  function replace(next, why) { doc = next; save(); tell(why || 'edit'); }
  // A change becomes one undo step when it is committed (a drag ends, a field loses focus).
  function commit() {
    if (doc === settled) return;
    past = [...past.slice(-HISTORY), settled];
    future = [];
    settled = doc;
    tell('history');
  }
  const setIn = (node, path, value) => {
    if (!path.length) return value;
    const [head, ...rest] = path;
    if (Array.isArray(node)) return node.map((item, i) => (i === head ? setIn(item, rest, value) : item));
    return { ...node, [head]: setIn(node[head], rest, value) };
  };

  const api = {
    FORMATS, SHAPES, TEXT, LOCKED_SET,
    get doc() { return doc; },
    get scene() { return doc.scenes[doc.format]; },
    get format() { return FORMATS.find((f) => f.id === doc.format); },
    // The 1x pixel size of the format on show.
    get size() { return doc.format === 'custom' ? doc.customSize : api.format.size; },
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    onChange(listener) { listeners.push(listener); },
    commit,
    // path: where in the layout on show, as a list of keys (['glass', 'x'] or ['texts', 2, 'size']).
    set(path, value) { replace(setIn(doc, ['scenes', doc.format, ...path], value)); },
    setScene(scene, why) { replace(setIn(doc, ['scenes', doc.format], scene), why); },
    setFormat(id) {
      const scenes = doc.scenes[id] ? doc.scenes : { ...doc.scenes, [id]: startOf(id) };
      replace({ ...doc, format: id, scenes }, 'format');
      commit();
    },
    setCustomSize(size) { replace({ ...doc, customSize: size }, 'format'); commit(); },
    // Replace the layout on show with the starting layout, or with a copy of another format's layout.
    resetScene() { api.setScene(startOf(doc.format), 'structure'); commit(); },
    copyFrom(id) { if (doc.scenes[id]) { api.setScene(doc.scenes[id], 'structure'); commit(); } },
    pasteScene(scene) { api.setScene({ ...merge(BASE, scene), texts: (scene.texts || []).map((t) => ({ ...TEXT, ...t })) }, 'structure'); commit(); },
    undo() { commit(); if (!past.length) return; future = [settled, ...future]; settled = past[past.length - 1]; past = past.slice(0, -1); replace(settled, 'structure'); },
    redo() { if (!future.length) return; past = [...past, settled]; settled = future[0]; future = future.slice(1); replace(settled, 'structure'); },
  };
  window.CANVAS = { state: api };
})();
