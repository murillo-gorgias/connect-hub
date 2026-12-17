// Concept reveal v3: the palette switcher. Classic script, after palettes.js.
// A slim rail on the left edge: the original colours (Purple Coral, key 0), four sets and a custom one (keys 1 to 5).
// H hides the rail.
// The custom set opens a small drawer: six glass colours, the ground, saturation and colour split.
// The choice and the custom colours are kept in this browser (localStorage). #pal=prism opens on a set; #pal=v2 on Purple Coral.
(function () {
  'use strict';
  const PALS = window.REVEAL_PALETTES;
  if (!PALS) return;
  const { SETS, V2, show } = PALS;
  const STORE = 'connect-reveal-v3-palette';
  // Ultramarine was picked on 2026-12-17. While LOCKED names a set, the page always shows it, the rail stays
  // hidden and the number keys do nothing. Set LOCKED to null to bring the rail back.
  const LOCKED = 'ultramarine';

  const saved = (() => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } })();
  const hashPick = new URLSearchParams(location.hash.slice(1)).get('pal');
  const copyOf = (set) => ({ glass: [...set.glass], ground: set.ground, ink: [...set.ink], split: set.split, vivid: set.vivid, saturation: 1, base: set.id, edited: false });
  const state = {
    active: LOCKED || hashPick || saved.active || SETS[0].id,
    custom: saved.custom || copyOf(SETS[0]),
    hidden: false,
    lastSet: (SETS.find((x) => x.id === (LOCKED || hashPick || saved.active)) || SETS[0]).id,
  };
  const persist = () => { if (LOCKED) return; try { localStorage.setItem(STORE, JSON.stringify({ active: state.active, custom: state.custom })); } catch { /* private mode */ } };

  // ---------------------------------------------------------------- markup
  const el = (tag, attrs = {}, kids = []) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'text') node.textContent = v;
      else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v);
    }
    node.append(...kids);
    return node;
  };
  const gradient = (six) => `linear-gradient(160deg, ${six[0]}, ${six[1]} 30%, ${six[2]} 48%, ${six[3]} 64%, ${six[4]} 82%, ${six[5]})`;

  const panel = el('aside', { class: 'palettes', 'aria-label': 'Colour palettes' });
  const rail = el('div', { class: 'rail', role: 'radiogroup', 'aria-label': 'Palette' });
  const name = el('p', { class: 'palette-name', 'aria-live': 'polite' });
  // Key i picks button i: 0 is the original colours, 1 to 4 the sets, 5 the custom one.
  const buttons = [V2, ...SETS, { id: 'custom', name: 'Custom' }].map((set, i) => {
    const kind = set === V2 ? ' original' : set.id === 'custom' ? ' custom' : '';
    const button = el('button', {
      type: 'button', role: 'radio', class: `swatch${kind}`, 'data-id': set.id,
      'aria-label': `${i} ${set.name}`, onclick: () => pick(set.id, true),
    }, [el('span', { class: 'tip', text: `${i}  ${set.name}` })]);
    if (set.glass) button.style.setProperty('--g', gradient(set.glass));
    rail.append(button);
    return button;
  });

  // The custom drawer.
  const glassInputs = state.custom.glass.map((_, i) => el('input', { type: 'color', 'aria-label': `Glass colour ${i + 1}`, oninput: (e) => edit((c) => { c.glass[i] = e.target.value.toUpperCase(); }) }));
  const groundInput = el('input', { type: 'color', 'aria-label': 'Ground tint', oninput: (e) => edit((c) => { c.ground = e.target.value.toUpperCase(); }) });
  const slider = (label, min, max, stepSize, key, unit) => {
    const out = el('output');
    const input = el('input', { type: 'range', min, max, step: stepSize, 'aria-label': label, oninput: (e) => edit((c) => { c[key] = Number(e.target.value); }) });
    return { input, out, unit, row: el('label', { class: 'row' }, [el('span', { text: label }), input, out]) };
  };
  const saturation = slider('Saturation', 0.5, 1.6, 0.01, 'saturation', '×');
  const split = slider('Colour split', 0, 5, 0.05, 'split', '×');
  const resetButton = el('button', { type: 'button', class: 'text', onclick: resetCustom });
  const copyButton = el('button', { type: 'button', class: 'text', text: 'Copy values', onclick: copyValues });
  const drawer = el('div', { class: 'drawer', hidden: '' }, [
    el('p', { class: 'drawer-head' }, [el('span', { text: 'Custom' }), el('button', { type: 'button', class: 'close', 'aria-label': 'Close', text: '×', onclick: () => drawer.toggleAttribute('hidden', true) })]),
    el('p', { class: 'label', text: 'Glass · outer, then inner' }),
    el('div', { class: 'chips' }, [...glassInputs.slice(0, 3), el('i'), ...glassInputs.slice(3)]),
    el('label', { class: 'row' }, [el('span', { text: 'Ground' }), groundInput]),
    saturation.row,
    split.row,
    el('p', { class: 'drawer-foot' }, [
      resetButton,
      copyButton,
    ]),
  ]);
  panel.append(rail, name, drawer);
  document.body.append(panel);
  if (LOCKED) panel.style.display = 'none';

  // ---------------------------------------------------------------- behaviour
  const setById = (id) => (id === 'v2' ? V2 : SETS.find((s) => s.id === id));
  function syncDrawer() {
    const c = state.custom;
    glassInputs.forEach((input, i) => { input.value = c.glass[i].toLowerCase(); });
    groundInput.value = c.ground.toLowerCase();
    for (const s of [[saturation, c.saturation], [split, c.split]]) { s[0].input.value = s[1]; s[0].out.textContent = `${s[1].toFixed(2)}${s[0].unit}`; }
    buttons[buttons.length - 1].style.setProperty('--g', gradient(c.glass));
  }
  function pick(id, fromClick) {
    if (id === 'custom') {
      // Until it is edited, the custom set starts from the set on screen.
      if (!state.custom.edited && state.active !== 'custom') { state.custom = copyOf(setById(state.lastSet) || SETS[0]); syncDrawer(); }
      state.active = 'custom';
      show(state.custom, { saturation: state.custom.saturation });
      drawer.toggleAttribute('hidden', fromClick ? !drawer.hidden : false);
    } else {
      const set = setById(id) || SETS[0];
      state.active = set.id;
      if (set !== V2) state.lastSet = set.id;
      show(set);
      drawer.toggleAttribute('hidden', true);
    }
    const label = state.active === 'custom' ? 'Custom' : setById(state.active).name;
    name.textContent = label;
    name.title = state.active === 'custom' ? '' : setById(state.active).note;
    resetButton.textContent = `Reset to ${setById(state.lastSet).name}`;
    buttons.forEach((b) => b.setAttribute('aria-checked', String(b.dataset.id === state.active)));
    persist();
  }
  function edit(change) {
    change(state.custom);
    state.custom.edited = true;
    state.active = 'custom';
    show(state.custom, { saturation: state.custom.saturation, glide: false });
    syncDrawer();
    persist();
  }
  // Load the last set picked into the custom drawer.
  function resetCustom() {
    state.custom = copyOf(setById(state.lastSet) || SETS[0]);
    show(state.custom, { glide: true });
    syncDrawer();
    persist();
  }
  function copyValues() {
    const c = state.custom;
    const text = JSON.stringify({ glass: c.glass, ground: c.ground, ink: c.ink, saturation: c.saturation, split: c.split, vivid: c.vivid }, null, 2);
    const done = () => { copyButton.textContent = 'Copied'; setTimeout(() => { copyButton.textContent = 'Copy values'; }, 1400); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, () => fallback(text, done));
    else fallback(text, done);
  }
  function fallback(text, done) {
    const area = el('textarea', { style: 'position:fixed;opacity:0' });
    area.value = text;
    document.body.append(area);
    area.select();
    document.execCommand('copy');
    area.remove();
    done();
  }

  addEventListener('keydown', (event) => {
    if (LOCKED || event.target.closest && event.target.closest('input, textarea') || event.metaKey || event.ctrlKey || event.altKey) return;
    if (/^[0-9]$/.test(event.key) && Number(event.key) < buttons.length) pick(buttons[Number(event.key)].dataset.id, false);
    else if (event.key === 'h' || event.key === 'H') { state.hidden = !state.hidden; panel.classList.toggle('away', state.hidden); }
    else if (event.key === 'Escape') drawer.toggleAttribute('hidden', true);
  });

  syncDrawer();
  resetButton.textContent = `Reset to ${setById(state.lastSet).name}`;
  // The first frame shows the chosen colours at once; later changes glide.
  const first = state.active === 'custom' ? state.custom : setById(state.active) || SETS[0];
  show(first, { saturation: first.saturation || 1, glide: false });
  pick(state.active, false);
  drawer.toggleAttribute('hidden', true);
})();
