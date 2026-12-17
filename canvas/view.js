// Design canvas: the art board. It fits the format to the window, redraws when the layout changes, and turns
// pointer movement on the art into edits: move, resize, turn, pick the sharp point.
(function () {
  'use strict';
  const E = window.REVEAL_ENGINE, C = window.CANVAS, state = C.state, S = C.scene;
  const $ = (id) => document.getElementById(id);
  const desk = $('desk'), board = $('board'), overlay = $('overlay'), pick = $('pick'), handle = pick.querySelector('b');
  const sharp = $('sharp'), guideX = $('guide-x'), guideY = $('guide-y'), hint = $('hint'), status = $('status');

  const MARGIN = 64;            // desk left free round the board, in CSS pixels
  const MAX_RATIO = 2;          // device pixels per CSS pixel on the board, at most
  const SETTLE_MS = 220;        // after the last change, the rough drawing is replaced by the fine one
  const SNAP_PX = 6;
  const TURN_PER_PX = 0.4;      // degrees
  const HINTS = {
    'glass:move': 'Drag to move the shape. Scroll to resize it. Hold Option and drag to turn it. Drag the ring to move the sharp point.',
    'glass:turn': 'Drag to turn the shape. Hold Shift and drag sideways to roll it. Scroll to resize it.',
    'glass:focus': 'Click the part of the shape that should be sharp. One click sets it, then dragging moves the shape again. Esc cancels.',
    cast: 'Drag to move the shadow. Click the shape or a text to select it instead.',
    ground: 'Drag to slide the streaks of light. Scroll to resize them. Hold Option and drag to move the bright area.',
    lockup: 'Drag to move. Drag the corner or scroll to resize. Arrow keys nudge by one pixel.',
    text: 'Drag to move. Drag the corner or scroll to resize. Arrow keys nudge by one pixel.',
    colours: 'These colours apply to this format only.',
  };

  // ---------------------------------------------------------------- what is selected
  // selected: glass, cast, ground, lockup, colours, or a text item's id. tool: what dragging the glass does.
  const ui = { selected: 'glass', tool: 'move' };
  const uiListeners = [];
  const isText = (id) => state.scene.texts.some((t) => t.id === id);
  const kindOf = (id) => (isText(id) ? 'text' : id);
  function select(id, tool) {
    const next = { selected: id, tool: tool || (id === 'glass' ? ui.tool : 'move') };
    if (next.selected === ui.selected && next.tool === ui.tool) return;
    Object.assign(ui, next);
    for (const listener of uiListeners) listener();
    paintOverlay();
  }

  // ---------------------------------------------------------------- size and drawing
  const css = { width: 100, height: 100 };
  let pixels = [2, 2];
  function fit() {
    const [fw, fh] = state.size;
    const k = Math.min((desk.clientWidth - MARGIN * 2) / fw, (desk.clientHeight - MARGIN * 2) / fh);
    css.width = Math.max(40, Math.round(fw * k));
    css.height = Math.max(40, Math.round(fh * k));
    board.style.width = `${css.width}px`;
    board.style.height = `${css.height}px`;
    const ratio = Math.min(window.devicePixelRatio || 1, MAX_RATIO);
    pixels = [Math.round(css.width * ratio), Math.round(css.height * ratio)];
  }
  const aspect = () => pixels[0] / pixels[1];

  let queued = false, rough = false, settle = 0;
  function paint() {
    queued = false;
    const scene = state.scene;
    if (E.busy) return;
    if (!E.hasForm(scene.glass.form)) {
      say(`Loading the ${state.SHAPES[scene.glass.form].name} shape…`);
      E.loadForm(scene.glass.form).then(() => { say(''); draw(false); }, () => say('That shape could not load. The browser console has the details.'));
    }
    S.showColours(scene);
    E.setType(S.typeOf(scene));
    E.render(S.shotOf(scene, aspect()), S.clocksOf(scene), { width: pixels[0], height: pixels[1], draft: rough });
    paintOverlay();
  }
  // roughly: a fast, coarse drawing now and the fine one once the changes stop.
  function draw(roughly) {
    rough = Boolean(roughly);
    clearTimeout(settle);
    if (rough) settle = setTimeout(() => draw(false), SETTLE_MS);
    if (!queued) { queued = true; requestAnimationFrame(paint); }
  }
  function say(text) { status.textContent = text; status.hidden = !text; }

  // ---------------------------------------------------------------- the overlay: selection box, sharp point, guides
  const boxOf = (id) => E.boxes.find((box) => box.id === id);
  function paintOverlay() {
    const scene = state.scene, kind = kindOf(ui.selected);
    hint.textContent = HINTS[kind === 'glass' ? `glass:${ui.tool}` : kind] || '';
    overlay.dataset.cursor = kind === 'glass' ? ui.tool : kind === 'colours' ? '' : 'move';
    pick.hidden = true;
    sharp.hidden = true;
    if (kind === 'glass' && scene.glass.visible) {
      const [l, t, r, b] = S.glassBox(scene, aspect());
      place(pick, l * css.width, t * css.height, (r - l) * css.width, (b - t) * css.height, 0, 0, 0);
      pick.className = 'loose';
      handle.hidden = true;
      const cam = S.camera(scene, aspect());
      const [fx, fy] = S.toFrame(cam, S.toWorld(cam, [scene.focus.u, scene.focus.v, 0]));
      sharp.style.left = `${fx * css.width}px`;
      sharp.style.top = `${fy * css.height}px`;
      sharp.hidden = scene.focus.strength <= 0;
    }
    const box = kind === 'lockup' || kind === 'text' ? boxOf(ui.selected) : null;
    if (box) {
      const k = css.width / box.frame[0];
      place(pick, (box.x + box.left) * k, (box.y + box.top) * k, (box.right - box.left) * k, (box.bottom - box.top) * k, -box.left * k, -box.top * k, box.turn);
      pick.className = '';
      handle.hidden = false;
    }
  }
  function place(el, left, top, width, height, originX, originY, turn) {
    Object.assign(el.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px`, transformOrigin: `${originX}px ${originY}px`, transform: `rotate(${turn}deg)` });
    el.hidden = false;
  }

  // ---------------------------------------------------------------- what is under the pointer
  const pointOf = (event) => {
    const rect = overlay.getBoundingClientRect();
    return { px: event.clientX - rect.left, py: event.clientY - rect.top, fx: (event.clientX - rect.left) / rect.width, fy: (event.clientY - rect.top) / rect.height };
  };
  function insideBox(box, pt) {
    const k = css.width / box.frame[0], a = (-box.turn * Math.PI) / 180;
    const dx = pt.px / k - box.x, dy = pt.py / k - box.y;
    const x = dx * Math.cos(a) - dy * Math.sin(a), y = dx * Math.sin(a) + dy * Math.cos(a), pad = SNAP_PX / k;
    return x > box.left - pad && x < box.right + pad && y > box.top - pad && y < box.bottom + pad;
  }
  // Once the glass is selected, its whole box grabs it, so the openings in the symbol do not let go of it.
  function onGlass(pt) {
    if (!state.scene.glass.visible) return false;
    if (E.glassAt(pt.fx, pt.fy) > 0.05) return true;
    if (ui.selected !== 'glass') return false;
    const [l, t, r, b] = S.glassBox(state.scene, aspect());
    return pt.fx > l && pt.fx < r && pt.fy > t && pt.fy < b;
  }
  function under(pt) {
    const selectedBox = boxOf(ui.selected);
    if (selectedBox && insideBox(selectedBox, pt)) return ui.selected;
    if (onGlass(pt)) return 'glass';
    const hit = [...E.boxes].reverse().find((box) => insideBox(box, pt));
    if (hit) return hit.id;
    return ui.selected === 'cast' ? 'cast' : 'ground';
  }

  // ---------------------------------------------------------------- dragging
  // Every move is worked out from the layout as it was when the drag began, so a drag never drifts.
  const round = (value, digits = 4) => Number(value.toFixed(digits));
  const textIndex = (id) => state.scene.texts.findIndex((t) => t.id === id);
  let drag = null;
  function snapTo(value, target, pxPerUnit, free) {
    if (free || Math.abs(value - target) * pxPerUnit > SNAP_PX) return [value, false];
    return [target, true];
  }
  const DRAGS = {
    glass(d, dx, dy, event) {
      const g = d.scene.glass;
      if (d.mode === 'focus') {
        const uv = S.onPlane(S.camera(d.scene, aspect()), d.pt.fx + dx / css.width, d.pt.fy + dy / css.height);
        return uv ? { ...d.scene, focus: { ...d.scene.focus, u: round(Math.max(-2, Math.min(2, uv[0])), 3), v: round(Math.max(-2, Math.min(2, uv[1])), 3) } } : d.scene;
      }
      if (d.mode === 'turn') {
        if (event.shiftKey) return { ...d.scene, glass: { ...g, rz: round(g.rz - dx * TURN_PER_PX, 1) } };
        return { ...d.scene, glass: { ...g, ry: round(g.ry + dx * TURN_PER_PX, 1), rx: round(g.rx + dy * TURN_PER_PX, 1) } };
      }
      const [x, sx] = snapTo(g.x + (2 * dx) / css.width, 0, css.width / 2, event.metaKey);
      const [y, sy] = snapTo(g.y - (2 * dy) / css.height, 0, css.height / 2, event.metaKey);
      guides(sx, sy);
      return { ...d.scene, glass: { ...g, x: round(x), y: round(y) } };
    },
    cast(d, dx, dy) {
      const c = d.scene.cast, reach = S.shadowReach(d.scene, aspect());
      return { ...d.scene, cast: { ...c, lightX: round(c.lightX + dx / css.height / reach, 3), lightY: round(c.lightY - dy / css.height / reach, 3) } };
    },
    ground(d, dx, dy) {
      const b = d.scene.ground;
      if (d.alt) return { ...d.scene, ground: { ...b, poolX: round(b.poolX + (2 * dx) / css.width, 3), poolY: round(b.poolY - (2 * dy) / css.height, 3) } };
      return { ...d.scene, ground: { ...b, shiftX: round(b.shiftX + (2 * dx) / css.height, 3), shiftY: round(b.shiftY - (2 * dy) / css.height, 3) } };
    },
    type(d, dx, dy, event) {
      const item = d.item;
      if (d.mode === 'scale') {
        const k = Math.max(0.05, Math.hypot(d.pt.px + dx - d.anchor[0], d.pt.py + dy - d.anchor[1]) / Math.max(4, Math.hypot(d.pt.px - d.anchor[0], d.pt.py - d.anchor[1])));
        return withItem(d, d.key === 'lockup' ? { scale: round(item.scale * k, 3) } : { size: round(item.size * k, 2) });
      }
      // Snap the middle of the item's box to the middle of the frame.
      const [cx, sx] = snapTo(d.centre[0] + dx / css.width, 0.5, css.width, event.metaKey);
      const [cy, sy] = snapTo(d.centre[1] + dy / css.height, 0.5, css.height, event.metaKey);
      guides(sx, sy);
      return withItem(d, { x: round(item.x + cx - d.centre[0]), y: round(item.y + cy - d.centre[1]) });
    },
  };
  const withItem = (d, change) => (d.key === 'lockup'
    ? { ...d.scene, lockup: { ...d.item, ...change } }
    : { ...d.scene, texts: d.scene.texts.map((t) => (t.id === d.key ? { ...t, ...change } : t)) });
  function guides(x, y) { guideX.hidden = !x; guideY.hidden = !y; }

  overlay.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || E.busy) return;
    const pt = pointOf(event);
    const scaling = event.target === handle;
    // The sharp point is set by one click on the shape in "Sharp point" mode, or by dragging its ring in any mode.
    // A click anywhere else in that mode selects what is there, as usual.
    const focusing = event.target === sharp || (ui.selected === 'glass' && ui.tool === 'focus' && onGlass(pt));
    const id = scaling || focusing ? ui.selected : under(pt);
    if (id !== ui.selected) select(id);
    else if (ui.tool === 'focus' && !focusing) select('glass', 'move');
    const kind = kindOf(id), scene = state.scene;
    drag = { kind: kind === 'lockup' || kind === 'text' ? 'type' : kind, key: id, scene, pt, alt: event.altKey, mode: 'move' };
    if (kind === 'glass') drag.mode = focusing ? 'focus' : ui.tool === 'turn' || event.altKey ? 'turn' : 'move';
    if (drag.kind === 'type') {
      const box = boxOf(id);
      if (!box) { drag = null; return; }
      const k = css.width / box.frame[0], a = (box.turn * Math.PI) / 180;
      const mx = (box.left + box.right) / 2, my = (box.top + box.bottom) / 2;
      drag.item = kind === 'lockup' ? scene.lockup : scene.texts[textIndex(id)];
      drag.anchor = [box.x * k, box.y * k];
      drag.centre = [((box.x + mx * Math.cos(a) - my * Math.sin(a)) * k) / css.width, ((box.y + mx * Math.sin(a) + my * Math.cos(a)) * k) / css.height];
      if (scaling) drag.mode = 'scale';
    }
    overlay.setPointerCapture(event.pointerId);
    if (drag.mode === 'focus') moveDrag(event);
    event.preventDefault();
  });
  function moveDrag(event) {
    if (!drag) return;
    const pt = pointOf(event);
    const next = DRAGS[drag.kind] && DRAGS[drag.kind](drag, pt.px - drag.pt.px, pt.py - drag.pt.py, event);
    if (next && next !== state.scene) state.setScene(next);
  }
  overlay.addEventListener('pointermove', moveDrag);
  const endDrag = () => {
    if (!drag) return;
    const picked = drag.mode === 'focus';
    drag = null;
    guides(false, false);
    state.commit();
    // Picking is one click: dragging goes back to moving the shape.
    if (picked && ui.tool === 'focus') select('glass', 'move');
  };
  overlay.addEventListener('pointerup', endDrag);
  overlay.addEventListener('pointercancel', endDrag);
  overlay.addEventListener('dblclick', () => { if (kindOf(ui.selected) === 'text' || ui.selected === 'lockup') C.panel.focusText(); });

  // Scroll resizes what is selected.
  let wheelDone = 0;
  const RESIZE = {
    glass: (s, k) => ({ ...s, glass: { ...s.glass, size: round(Math.max(5, Math.min(600, s.glass.size * k)), 1) } }),
    lockup: (s, k) => ({ ...s, lockup: { ...s.lockup, scale: round(Math.max(0.1, Math.min(12, s.lockup.scale * k)), 3) } }),
    ground: (s, k) => ({ ...s, ground: { ...s.ground, size: round(Math.max(0.2, Math.min(5, s.ground.size * k)), 3) } }),
    text: (s, k) => ({ ...s, texts: s.texts.map((t) => (t.id === ui.selected ? { ...t, size: round(Math.max(0.3, Math.min(120, t.size * k)), 2) } : t)) }),
  };
  overlay.addEventListener('wheel', (event) => {
    event.preventDefault();
    const resize = RESIZE[kindOf(ui.selected)];
    if (!resize || E.busy) return;
    state.setScene(resize(state.scene, Math.exp(-event.deltaY * 0.002)));
    clearTimeout(wheelDone);
    wheelDone = setTimeout(state.commit, 400);
  }, { passive: false });

  // Arrow keys: one pixel of the format, ten with Shift.
  function nudge(dx, dy) {
    const [fw, fh] = state.size, kind = kindOf(ui.selected), s = state.scene;
    if (kind === 'glass') state.setScene({ ...s, glass: { ...s.glass, x: round(s.glass.x + (2 * dx) / fw), y: round(s.glass.y - (2 * dy) / fh) } });
    else if (kind === 'lockup') state.setScene({ ...s, lockup: { ...s.lockup, x: round(s.lockup.x + dx / fw), y: round(s.lockup.y + dy / fh) } });
    else if (kind === 'text') state.setScene({ ...s, texts: s.texts.map((t) => (t.id === ui.selected ? { ...t, x: round(t.x + dx / fw), y: round(t.y + dy / fh) } : t)) });
    else return false;
    clearTimeout(wheelDone);
    wheelDone = setTimeout(state.commit, 400);
    return true;
  }

  state.onChange((why) => {
    if (why === 'history') { draw(false); return; }
    if (why === 'format' || why === 'structure') {
      fit();
      if (!['glass', 'cast', 'ground', 'lockup', 'colours'].includes(ui.selected) && !isText(ui.selected)) select('glass');
      draw(false);
      return;
    }
    draw(true);
  });
  window.addEventListener('resize', () => { fit(); draw(false); });

  C.view = {
    ui, select, kindOf, nudge, fit, draw,
    onSelect(listener) { uiListeners.push(listener); },
    get pixels() { return pixels; },
  };
})();
