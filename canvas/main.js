// Design canvas: the top bar, the keyboard, and the start.
(function () {
  'use strict';
  const E = window.REVEAL_ENGINE, C = window.CANVAS, state = C.state, S = C.scene, view = C.view, panel = C.panel;
  const $ = (id) => document.getElementById(id);
  const format = $('format'), copyFrom = $('copy-from'), customBox = $('custom-size'), customW = $('custom-w'), customH = $('custom-h');
  const sizeNote = $('size-note'), sets = $('sets'), undo = $('undo'), redo = $('redo');
  const SET_ORDER = ['cobalt', 'prism', 'ultramarine', 'lagoon', 'v2'];

  // ---------------------------------------------------------------- the top bar
  const groups = [...new Set(state.FORMATS.map((f) => f.group))];
  format.replaceChildren(...groups.map((group) => {
    const box = Object.assign(document.createElement('optgroup'), { label: group });
    box.append(...state.FORMATS.filter((f) => f.group === group).map((f) => Object.assign(document.createElement('option'), { value: f.id, textContent: f.name })));
    return box;
  }));
  format.addEventListener('change', () => state.setFormat(format.value));
  const customSize = () => [customW, customH].map((field) => Math.max(64, Math.min(8192, Math.round(Number(field.value)) || 1600)));
  for (const field of [customW, customH]) field.addEventListener('change', () => state.setCustomSize(customSize()));
  copyFrom.addEventListener('change', () => { if (copyFrom.value) state.copyFrom(copyFrom.value); copyFrom.value = ''; });

  const setButtons = SET_ORDER.map((id) => {
    const set = S.SETS[id];
    const button = Object.assign(document.createElement('button'), { type: 'button', title: set.name });
    button.setAttribute('aria-label', `Colour set ${set.name}`);
    button.style.backgroundImage = `conic-gradient(${[...set.glass, set.glass[0]].join(', ')})`;
    button.addEventListener('click', () => { state.set(['colours'], { set: id, custom: null, saturation: 1 }); state.commit(); });
    return [id, button];
  });
  sets.append(...setButtons.map(([, button]) => button));
  $('edit-colours').addEventListener('click', () => view.select('colours'));
  // Ultramarine is locked (state.js LOCKED_SET): the swatches and "Edit colours" are hidden, not removed.
  if (state.LOCKED_SET) { sets.style.display = 'none'; $('edit-colours').style.display = 'none'; }
  undo.addEventListener('click', state.undo);
  redo.addEventListener('click', state.redo);
  $('start-over').addEventListener('click', () => { if (window.confirm(`Put "${state.format.name}" back to its starting layout? Undo brings your layout back.`)) state.resetScene(); });

  function refreshBar() {
    const [fw, fh] = state.size, scene = state.scene;
    format.value = state.doc.format;
    customBox.hidden = state.doc.format !== 'custom';
    if (document.activeElement !== customW) customW.value = state.doc.customSize[0];
    if (document.activeElement !== customH) customH.value = state.doc.customSize[1];
    sizeNote.textContent = state.doc.format === 'custom' ? 'px' : `${fw} x ${fh} px`;
    const others = state.FORMATS.filter((f) => f.id !== state.doc.format && state.doc.scenes[f.id]);
    copyFrom.replaceChildren(Object.assign(document.createElement('option'), { value: '', textContent: others.length ? 'Choose a format' : 'No other layout yet' }),
      ...others.map((f) => Object.assign(document.createElement('option'), { value: f.id, textContent: f.name })));
    copyFrom.disabled = !others.length;
    for (const [id, button] of setButtons) button.setAttribute('aria-pressed', String(scene.colours.set === id && !scene.colours.custom));
    undo.disabled = !state.canUndo;
    redo.disabled = !state.canRedo;
  }
  state.onChange(refreshBar);

  // ---------------------------------------------------------------- the layout as text
  const layoutDialog = $('layout-dialog'), layoutJson = $('layout-json'), layoutProblem = $('layout-problem');
  $('layout-text').addEventListener('click', () => { layoutJson.value = JSON.stringify(state.scene, null, 2); layoutProblem.textContent = ''; layoutDialog.showModal(); });
  $('layout-close').addEventListener('click', () => layoutDialog.close());
  $('layout-copy').addEventListener('click', async () => {
    layoutJson.select();
    try { await navigator.clipboard.writeText(layoutJson.value); layoutProblem.textContent = 'Copied.'; } catch (error) { layoutProblem.textContent = 'The text is selected. Press Cmd C to copy it.'; }
  });
  $('layout-apply').addEventListener('click', () => {
    try {
      const parsed = JSON.parse(layoutJson.value);
      const scene = parsed && parsed.layout ? parsed.layout : parsed;
      if (!scene || typeof scene !== 'object' || !scene.glass) throw new Error('This text is not a layout from the canvas.');
      state.pasteScene(scene);
      layoutDialog.close();
    } catch (error) {
      layoutProblem.textContent = error instanceof SyntaxError ? 'This text is not a complete layout. Copy it again from the canvas.' : error.message;
    }
  });

  // ---------------------------------------------------------------- the keyboard
  const typing = (target) => target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
  const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  const TOOL_KEYS = { v: 'move', r: 'turn', f: 'focus' };
  window.addEventListener('keydown', (event) => {
    if (document.querySelector('dialog[open]')) return;
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'z') {
      if (typing(event.target) && event.target.type !== 'range') return;
      event.preventDefault();
      if (event.shiftKey) state.redo(); else state.undo();
      return;
    }
    if (typing(event.target) && event.target.type !== 'range') { if (event.key === 'Escape') event.target.blur(); return; }
    if (event.key === 'Escape' && view.ui.tool === 'focus') { view.select('glass', 'move'); return; }
    if (event.metaKey || event.ctrlKey) return;
    if (ARROWS[event.key]) {
      const step = event.shiftKey ? 10 : 1;
      if (view.nudge(ARROWS[event.key][0] * step, ARROWS[event.key][1] * step)) event.preventDefault();
      return;
    }
    if (TOOL_KEYS[event.key.toLowerCase()]) { view.select('glass', TOOL_KEYS[event.key.toLowerCase()]); return; }
    if ((event.key === 'Backspace' || event.key === 'Delete') && view.kindOf(view.ui.selected) === 'text') { event.preventDefault(); panel.removeText(view.ui.selected); }
  });

  // ---------------------------------------------------------------- start
  E.ready.then(() => {
    view.fit();
    refreshBar();
    panel.refresh('structure');
    view.draw(false);
    document.documentElement.dataset.ready = 'true';
  }).catch((error) => { console.error('The canvas could not start.', error); });
})();
