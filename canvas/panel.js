// Design canvas: the two side panels. Left: the layers, to select, hide and add. Right: every setting of the
// selected layer, each as a slider with the exact number beside it.
(function () {
  'use strict';
  const C = window.CANVAS, state = C.state, S = C.scene, view = C.view;
  const list = document.getElementById('layer-list'), inspector = document.getElementById('inspector'), tools = document.getElementById('tools');
  const el = (tag, props, ...children) => {
    const node = Object.assign(document.createElement(tag), props || {});
    node.append(...children.filter((child) => child !== null && child !== undefined));
    return node;
  };
  const getIn = (node, path) => path.reduce((at, key) => (at === undefined || at === null ? at : at[key]), node);
  // Controls re-read the layout when it changes. A field being typed in is left alone.
  let syncs = [];
  const sync = () => { for (const fn of syncs) fn(state.scene); };

  // ---------------------------------------------------------------- control builders
  // path: where the value lives in the layout. times: the number shown is the stored value times this.
  function slider(label, path, { min, max, step = 0.01, times = 1, title = '' }) {
    const range = el('input', { type: 'range', min, max, step });
    const number = el('input', { type: 'number', min, max, step, ariaLabel: `${label}, exact value` });
    const digits = Math.max(0, -Math.floor(Math.log10(step)));
    const write = (shown) => { if (Number.isFinite(shown)) state.set(path, Number((shown / times).toFixed(6))); };
    range.addEventListener('input', () => write(Number(range.value)));
    number.addEventListener('input', () => { if (number.value !== '') write(Number(number.value)); });
    range.addEventListener('change', state.commit);
    number.addEventListener('change', state.commit);
    syncs.push((scene) => {
      const value = getIn(scene, path);
      if (value === undefined) return;
      const shown = (value * times).toFixed(digits);
      range.value = shown;
      if (document.activeElement !== number) number.value = Number(shown);
    });
    return el('label', { className: 'row', title }, el('span', {}, label), range, number);
  }
  function check(label, path) {
    const box = el('input', { type: 'checkbox' });
    box.addEventListener('change', () => { state.set(path, box.checked); state.commit(); });
    syncs.push((scene) => { box.checked = Boolean(getIn(scene, path)); });
    return el('label', { className: 'check' }, box, label);
  }
  function choice(label, path, options) {
    const select = el('select', {}, ...options.map(([value, name]) => el('option', { value }, name)));
    select.addEventListener('change', () => { state.set(path, select.value); state.commit(); });
    syncs.push((scene) => { select.value = getIn(scene, path); });
    return el('label', { className: 'row wide' }, el('span', {}, label), select);
  }
  // A row of buttons, one pressed. pick: what choosing a value does (default: store it at path).
  function segments(path, options, pick) {
    const buttons = options.map(([value, name]) => {
      const button = el('button', { type: 'button' }, name);
      button.addEventListener('click', () => { if (pick) pick(value); else state.set(path, value); state.commit(); });
      return [value, button];
    });
    syncs.push((scene) => { for (const [value, button] of buttons) button.setAttribute('aria-pressed', String(getIn(scene, path) === value)); });
    return el('div', { className: 'seg' }, ...buttons.map(([, button]) => button));
  }
  function words(label, path, rows) {
    const field = rows > 1 ? el('textarea', { rows, spellcheck: false }) : el('input', { type: 'text', spellcheck: false });
    field.dataset.text = 'true';
    field.addEventListener('input', () => state.set(path, field.value));
    field.addEventListener('change', state.commit);
    syncs.push((scene) => { if (document.activeElement !== field) field.value = getIn(scene, path) ?? ''; });
    return el('label', { className: 'row stack' }, el('span', {}, label), field);
  }
  function colour(path, label) {
    const field = el('input', { type: 'color', ariaLabel: label, title: label });
    field.addEventListener('input', () => state.set(path, field.value.toUpperCase()));
    field.addEventListener('change', state.commit);
    syncs.push((scene) => { const value = getIn(scene, path); if (value) field.value = value.toLowerCase(); });
    return field;
  }
  const heading = (text) => el('h3', {}, text);
  const note = (text) => el('p', { className: 'note' }, text);
  const action = (label, run) => { const button = el('button', { type: 'button' }, label); button.addEventListener('click', run); return button; };

  // ---------------------------------------------------------------- what each layer offers
  const PALS = [['connect', 'The colour set, as it is'], ['sydney', 'Sydney variation'], ['newyork', 'New York variation'], ['losangeles', 'Los Angeles variation'], ['london', 'London variation']];
  const LENSES = [24, 35, 50, 85, 135, 200];   // common full-frame lenses, in millimetres
  const FACES = [['deck', 'Feature Deck'], ['deck-italic', 'Feature Deck Italic'], ['inter', 'Inter'], ['inter-semibold', 'Inter SemiBold'], ['mono', 'Red Hat Mono']];
  // Choosing a shape also gives it its own colours and the angle it rests at in reveal v3.
  function pickShape(index) {
    const scene = state.scene, shape = state.SHAPES[index];
    state.setScene({ ...scene, glass: { ...scene.glass, form: index, pal: shape.pal, ...shape.pose, spin: 0 }, focus: { ...scene.focus, u: 0, v: 0 } });
  }
  const SECTIONS = {
    glass: () => [
      el('p', { className: 'title' }, '3D shape'),
      segments(['glass', 'form'], state.SHAPES.map((shape, i) => [i, shape.name]), pickShape),
      choice('Colours inside', ['glass', 'pal'], PALS),
      heading('Place'),
      slider('Across', ['glass', 'x'], { min: -150, max: 150, step: 0.1, times: 100, title: 'Percent of half the width. 0 is the middle.' }),
      slider('Up', ['glass', 'y'], { min: -150, max: 150, step: 0.1, times: 100, title: 'Percent of half the height. 0 is the middle.' }),
      slider('Size', ['glass', 'size'], { min: 10, max: 400, step: 0.5, title: '100 is the size in the 16:9 key visual.' }),
      heading('Camera'),
      slider('Lens (mm)', ['glass', 'lens'], { min: 14, max: 300, step: 0.1, title: 'A short lens exaggerates depth. A long lens flattens it. The shape keeps its size on screen.' }),
      segments(['glass', 'lens'], LENSES.map((mm) => [mm, String(mm)])),
      heading('Turn'),
      slider('Tilt', ['glass', 'rx'], { min: -90, max: 90, step: 0.5 }),
      slider('Turn', ['glass', 'ry'], { min: -180, max: 180, step: 0.5 }),
      slider('Roll', ['glass', 'rz'], { min: -180, max: 180, step: 0.5 }),
      slider('Spin', ['glass', 'spin'], { min: 0, max: 360, step: 1, title: 'A turn about the shape\'s own upright line.' }),
      heading('Focus'),
      el('div', { className: 'buttons' },
        action('Pick the sharp point', () => view.select('glass', 'focus')),
        action('Back to the middle', () => { state.set(['focus'], { ...state.scene.focus, u: 0, v: 0 }); state.commit(); })),
      slider('Blur', ['focus', 'strength'], { min: 0, max: 40, step: 0.1, title: 'How fast the shape blurs away from the sharp point. 0 keeps all of it sharp.' }),
      slider('Most blur', ['focus', 'most'], { min: 0, max: 60, step: 0.5, title: 'The blur stops growing here.' }),
      heading('Body'),
      slider('Thickness', ['glass', 'depth'], { min: 0.3, max: 3, step: 0.01, title: 'The Gorgias symbol only.' }),
      slider('Height', ['glass', 'lift'], { min: 0, max: 2.5, step: 0.01, title: 'How far the shape floats above the ground. Higher gives a softer, further shadow.' }),
      heading('Colour and light'),
      slider('Colour', ['glass', 'coverage'], { min: 0, max: 1, step: 0.01, title: 'How much of the glass holds colour.' }),
      slider('Glow', ['glass', 'glow'], { min: 0, max: 3, step: 0.01 }),
      slider('Colour flow', ['glass', 'flow'], { min: 0, max: 12, step: 0.01, title: 'Moves the colour along the bars.' }),
      slider('Glint', ['glass', 'sweep'], { min: 0, max: 5, step: 0.05, title: 'The thin line of light on the edges.' }),
      slider('Glint place', ['glass', 'sweepAt'], { min: 0, max: 12.57, step: 0.01 }),
    ],
    cast: () => [
      el('p', { className: 'title' }, 'Shadow and light'),
      note('What the shape casts on the ground behind it.'),
      slider('Shadow', ['cast', 'shadow'], { min: 0, max: 0.8, step: 0.005 }),
      slider('Sideways', ['cast', 'lightX'], { min: -2, max: 2, step: 0.01, title: 'Moves the shadow left or right.' }),
      slider('Up or down', ['cast', 'lightY'], { min: -2, max: 2, step: 0.01, title: 'Moves the shadow up or down.' }),
      slider('Focused light', ['cast', 'caustic'], { min: 0, max: 0.5, step: 0.005, title: 'The bright line inside the shadow.' }),
      slider('Colour cast', ['cast', 'spill'], { min: 0, max: 1.5, step: 0.01, title: 'How much of the glass colour lands on the ground.' }),
      note('The shadow also moves and softens with the shape\'s Height.'),
    ],
    ground: () => [
      el('p', { className: 'title' }, 'Background'),
      check('White ground, for print on fabric', ['ground', 'white']),
      heading('Bright area'),
      slider('Across', ['ground', 'poolX'], { min: -150, max: 150, step: 0.5, times: 100 }),
      slider('Up', ['ground', 'poolY'], { min: -150, max: 150, step: 0.5, times: 100 }),
      slider('Size', ['ground', 'poolSize'], { min: 0.3, max: 3, step: 0.01 }),
      heading('Streaks of light'),
      slider('Strength', ['ground', 'veil'], { min: 0, max: 0.5, step: 0.005 }),
      slider('Sharpness', ['ground', 'fold'], { min: 0, max: 0.97, step: 0.01 }),
      slider('Colour clouds', ['ground', 'wash'], { min: 0, max: 1, step: 0.01 }),
      slider('Direction', ['ground', 'angle'], { min: -90, max: 90, step: 0.5 }),
      slider('Slide across', ['ground', 'shiftX'], { min: -4, max: 4, step: 0.01 }),
      slider('Slide up', ['ground', 'shiftY'], { min: -4, max: 4, step: 0.01 }),
      slider('Pattern size', ['ground', 'size'], { min: 0.2, max: 5, step: 0.01 }),
      slider('Variation', ['ground', 'drift'], { min: 0, max: 400, step: 0.5, title: 'A different pattern of streaks at each value.' }),
      slider('Calm at title', ['ground', 'calm'], { min: 0, max: 1, step: 0.01, title: 'How much the streaks fade behind the lockup\'s title.' }),
      heading('Finish'),
      slider('Dark corners', ['ground', 'vignette'], { min: 0, max: 0.6, step: 0.005 }),
      slider('Grain', ['ground', 'grain'], { min: 0, max: 0.06, step: 0.001 }),
    ],
    lockup: () => [
      el('p', { className: 'title' }, 'Lockup'),
      check('Gorgias logo', ['lockup', 'logo']),
      check('Title', ['lockup', 'title']),
      words('Title text', ['lockup', 'text'], 1),
      heading('Place'),
      slider('Across', ['lockup', 'x'], { min: -20, max: 120, step: 0.05, times: 100, title: 'The title\'s left edge, in percent of the width.' }),
      slider('Down', ['lockup', 'y'], { min: -20, max: 120, step: 0.05, times: 100, title: 'The title\'s baseline, in percent of the height.' }),
      slider('Size', ['lockup', 'scale'], { min: 0.2, max: 6, step: 0.005, title: '1 is the size in the 16:9 key visual.' }),
    ],
    text: (id) => {
      const index = state.scene.texts.findIndex((t) => t.id === id), at = ['texts', index];
      return [
        el('p', { className: 'title' }, 'Text'),
        words('Text', [...at, 'text'], 3),
        choice('Typeface', [...at, 'face'], FACES),
        segments([...at, 'align'], [['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]),
        heading('Place'),
        slider('Across', [...at, 'x'], { min: -20, max: 120, step: 0.05, times: 100, title: 'Percent of the width.' }),
        slider('Down', [...at, 'y'], { min: -20, max: 120, step: 0.05, times: 100, title: 'The first line\'s baseline, in percent of the height.' }),
        slider('Size', [...at, 'size'], { min: 0.3, max: 80, step: 0.05, title: '11.6 is the size of "Connect" in the 16:9 key visual.' }),
        slider('Turn', [...at, 'turn'], { min: -180, max: 180, step: 0.5 }),
        slider('Letter space', [...at, 'tracking'], { min: -0.1, max: 0.5, step: 0.001 }),
        slider('Line height', [...at, 'leading'], { min: 0.6, max: 2, step: 0.01 }),
        heading('Ink'),
        segments([...at, 'ink'], [['gradient', 'Key visual ink'], ['solid', 'One colour']]),
        el('label', { className: 'row wide' }, el('span', {}, 'Colour'), colour([...at, 'colour'], 'Text colour')),
        note('The colour applies to "One colour" only. The key visual ink follows the colour set.'),
        el('div', { className: 'buttons' }, action('Duplicate', () => duplicateText(id)), action('Delete', () => removeText(id))),
      ];
    },
    colours: () => {
      const scene = state.scene, base = S.SETS[scene.colours.set] || S.SETS.cobalt;
      return [
        el('p', { className: 'title' }, 'Colours'),
        setNote(),
        heading('In the glass'),
        el('div', { className: 'swatches' }, ...[0, 1, 2, 3, 4, 5].map((i) => customColour(['glass', i], `Glass colour ${i + 1}`))),
        note('The first three run through the outer square, the last three through the inner one.'),
        heading('Ground'),
        el('label', { className: 'row wide' }, el('span', {}, 'Tint'), customColour(['ground'], 'Ground tint')),
        heading('Amount'),
        slider('Saturation', ['colours', 'saturation'], { min: 0, max: 1.6, step: 0.01 }),
        customSlider('Colour split', 'split', { min: 0, max: 4, step: 0.05, title: 'How far red and blue come apart at the glass\'s edges.' }),
        customSlider('Colour held', 'vivid', { min: 0.3, max: 2, step: 0.01, title: 'How much colour the glass holds.' }),
        el('div', { className: 'buttons' }, action(`Back to ${base.name}`, () => { state.set(['colours'], { ...state.scene.colours, custom: null, saturation: 1 }); state.commit(); })),
      ];
    },
  };

  // Says which set is on show, and whether this layout has changed it.
  function setNote() {
    const line = note('');
    syncs.push((scene) => { const base = S.SETS[scene.colours.set] || S.SETS.cobalt; line.textContent = scene.colours.custom ? `Edited from ${base.name}.` : `${base.name}. ${base.note}`; });
    return line;
  }
  // The colour editor works on the layout's own copy of the set, made at the first edit.
  const ownSet = (scene) => { const set = S.setOf(scene); return { glass: [...set.glass], ground: set.ground, ink: [...set.ink], split: set.split, vivid: set.vivid || 1 }; };
  const withCustom = (change) => { const scene = state.scene; state.set(['colours'], { ...scene.colours, custom: change(ownSet(scene)) }); };
  function customColour(path, label) {
    const field = el('input', { type: 'color', ariaLabel: label, title: label });
    field.addEventListener('input', () => withCustom((set) => (path[0] === 'glass'
      ? { ...set, glass: set.glass.map((c, i) => (i === path[1] ? field.value.toUpperCase() : c)) } : { ...set, ground: field.value.toUpperCase() })));
    field.addEventListener('change', state.commit);
    syncs.push((scene) => { const set = S.setOf(scene); field.value = (path[0] === 'glass' ? set.glass[path[1]] : set.ground).toLowerCase(); });
    return field;
  }
  function customSlider(label, key, { min, max, step, title }) {
    const range = el('input', { type: 'range', min, max, step }), number = el('input', { type: 'number', min, max, step });
    const write = (value) => { if (Number.isFinite(value)) withCustom((set) => ({ ...set, [key]: value })); };
    range.addEventListener('input', () => write(Number(range.value)));
    number.addEventListener('input', () => { if (number.value !== '') write(Number(number.value)); });
    range.addEventListener('change', state.commit);
    number.addEventListener('change', state.commit);
    syncs.push((scene) => { const value = S.setOf(scene)[key] || 1; range.value = value; if (document.activeElement !== number) number.value = value; });
    return el('label', { className: 'row', title }, el('span', {}, label), range, number);
  }

  // ---------------------------------------------------------------- text items
  function addText() {
    const scene = state.scene, id = C.newId();
    state.setScene({ ...scene, texts: [...scene.texts, { ...state.TEXT, id, y: 0.5 + 0.06 * (scene.texts.length % 5) }] }, 'structure');
    state.commit();
    view.select(id);
    focusText();
  }
  function duplicateText(id) {
    const scene = state.scene, source = scene.texts.find((t) => t.id === id), next = C.newId();
    state.setScene({ ...scene, texts: [...scene.texts, { ...source, id: next, x: source.x + 0.02, y: source.y + 0.04 }] }, 'structure');
    state.commit();
    view.select(next);
  }
  function removeText(id) {
    const scene = state.scene;
    view.select('glass');
    state.setScene({ ...scene, texts: scene.texts.filter((t) => t.id !== id) }, 'structure');
    state.commit();
  }
  function focusText() {
    const field = inspector.querySelector('[data-text]');
    if (field) { field.focus(); field.select(); }
  }

  // ---------------------------------------------------------------- building the panels
  const TOOLS = [['move', 'Move', 'V'], ['turn', 'Turn', 'R'], ['focus', 'Sharp point', 'F']];
  function buildTools() {
    tools.replaceChildren(...(view.ui.selected === 'glass' ? TOOLS.map(([id, name, key]) => {
      const button = el('button', { type: 'button', title: `${name} (${key})` }, name);
      button.setAttribute('aria-pressed', String(view.ui.tool === id));
      button.addEventListener('click', () => view.select('glass', id));
      return button;
    }) : []));
  }
  function buildLayers() {
    const scene = state.scene;
    const rows = [
      ['glass', '3D shape', ['glass', 'visible']],
      ['cast', 'Shadow and light', ['cast', 'visible']],
      ...[...scene.texts].reverse().map((t) => [t.id, `Text: ${t.text.split('\n')[0].slice(0, 16) || 'empty'}`, ['texts', scene.texts.indexOf(t), 'visible']]),
      ['lockup', 'Lockup', ['lockup', 'visible']],
      ['ground', 'Background', ['ground', 'visible']],
    ];
    list.replaceChildren(...rows.map(([id, name, path]) => {
      const shown = Boolean(getIn(scene, path));
      const pickButton = el('button', { type: 'button', className: 'name' }, name);
      pickButton.addEventListener('click', () => view.select(id));
      const eye = el('button', { type: 'button', className: 'eye', title: shown ? 'Hide this layer' : 'Show this layer' }, shown ? 'Shown' : 'Hidden');
      eye.setAttribute('aria-pressed', String(shown));
      eye.addEventListener('click', () => { state.set(path, !shown); state.commit(); });
      const item = el('li', {}, pickButton, eye);
      if (view.ui.selected === id) item.setAttribute('aria-current', 'true');
      return item;
    }));
  }
  let builtFor = '';
  function buildInspector(force) {
    const id = view.ui.selected, kind = view.kindOf(id);
    const key = `${state.doc.format}:${id}:${kind === 'colours' ? state.scene.colours.set : ''}`;
    if (!force && key === builtFor) return;
    builtFor = key;
    syncs = [];
    const section = SECTIONS[kind];
    inspector.replaceChildren(...(section ? section(id) : []));
    sync();
  }
  function refresh(why) {
    buildLayers();
    buildTools();
    buildInspector(why === 'structure' || why === 'format');
    sync();
  }
  document.getElementById('add-text').addEventListener('click', addText);
  state.onChange(refresh);
  view.onSelect(() => refresh('select'));

  C.panel = { refresh, focusText, removeText };
})();
