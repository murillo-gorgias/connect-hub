// Design canvas: a layout turned into what the engine draws (a shot, clocks, type), and the geometry the
// pointer needs: where a point of the glass lands on screen, and which point of the glass a click touches.
(function () {
  'use strict';
  const E = window.REVEAL_ENGINE, P = window.REVEAL_PALETTES;
  const HERO = { dist: 4.45, lens: 56.45 };   // size 100 is the key visual's glass
  const WHITE = { ground: ['#FFFFFF', '#FFFFFF', '#FDFDFE'], room: '#C9CCDA' };   // print on fabric (applications/studio/jobs.js)
  const SETS = Object.fromEntries([...P.SETS, P.V2].map((set) => [set.id, set]));
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const tanHalfOf = (lens) => Math.tan(radians(E.fovFromMm(lens)) / 2);

  // The colour set a layout uses: one of reveal v3's, or the layout's own edited copy.
  // While a set is locked (state.js LOCKED_SET), every layout uses it, even one pasted in as text.
  const setOf = (scene) => (window.CANVAS.state.LOCKED_SET && SETS[window.CANVAS.state.LOCKED_SET]) || scene.colours.custom || SETS[scene.colours.set] || SETS.cobalt;
  let coloursShown = null, whiteShown = null;
  function showColours(scene) {
    if (coloursShown === scene.colours && whiteShown === scene.ground.white) return;
    P.show(setOf(scene), { glide: false, saturation: window.CANVAS.state.LOCKED_SET ? 1 : scene.colours.saturation });
    if (scene.ground.white) {
      window.REVEAL_COLOURS = { ...window.REVEAL_COLOURS, ground: WHITE.ground.flatMap(E.toLinear), room: E.toLinear(WHITE.room) };
    }
    coloursShown = scene.colours;
    whiteShown = scene.ground.white;
  }

  // The camera and the glass in world space. Size stays the same on screen when the lens or the lift changes.
  function camera(scene, aspect) {
    const g = scene.glass;
    const tanHalf = tanHalfOf(g.lens);
    const fromCamera = HERO.dist * (tanHalfOf(HERO.lens) / tanHalf) * (100 / Math.max(1, g.size));
    const dist = fromCamera + g.lift;
    const offset = [g.x * fromCamera * tanHalf * aspect, g.y * fromCamera * tanHalf, g.lift];
    return { dist, tanHalf, aspect, offset, turn: E.rotation(g.rx, g.ry, g.rz, g.spin) };
  }
  // A point in the shape's own space to world space.
  const toWorld = (cam, p) => [0, 1, 2].map((r) => cam.offset[r] + cam.turn[r * 3] * p[0] + cam.turn[r * 3 + 1] * p[1] + cam.turn[r * 3 + 2] * p[2]);
  // World space to the frame: x and y from the top left, 0 to 1.
  function toFrame(cam, w) {
    const reach = (cam.dist - w[2]) * cam.tanHalf;
    return [0.5 + w[0] / (reach * cam.aspect) / 2, 0.5 - w[1] / reach / 2];
  }
  // The point of the shape's flat plane under a point of the frame, as [u, v] in the shape's own space.
  function onPlane(cam, fx, fy) {
    const ray = [(fx * 2 - 1) * cam.aspect * cam.tanHalf, (1 - fy * 2) * cam.tanHalf, -1];
    const facing = [cam.turn[2], cam.turn[5], cam.turn[8]];
    const from = [0, 0, cam.dist];
    const denom = ray[0] * facing[0] + ray[1] * facing[1] + ray[2] * facing[2];
    if (Math.abs(denom) < 1e-4) return null;
    const along = [0, 1, 2].reduce((sum, i) => sum + (cam.offset[i] - from[i]) * facing[i], 0) / denom;
    if (along <= 0) return null;
    const rel = [0, 1, 2].map((i) => from[i] + ray[i] * along - cam.offset[i]);
    return [0, 1].map((c) => cam.turn[c] * rel[0] + cam.turn[3 + c] * rel[1] + cam.turn[6 + c] * rel[2]);
  }
  // The box round the glass on screen, from the corners of its box in space: [left, top, right, bottom], 0 to 1.
  function glassBox(scene, aspect) {
    const cam = camera(scene, aspect), b = E.boundsOf(scene.glass.form, scene.glass.depth);
    const xs = [], ys = [];
    for (const x of [b[0], b[3]]) for (const y of [b[1], b[4]]) for (const z of [b[2], b[5]]) {
      const [fx, fy] = toFrame(cam, toWorld(cam, [x, y, z]));
      xs.push(fx);
      ys.push(fy);
    }
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  }

  // hide: layers left out whatever the layout says (the export draws some layers alone).
  function shotOf(scene, aspect) {
    const g = scene.glass, f = scene.focus, c = scene.cast, b = scene.ground;
    const cam = camera(scene, aspect);
    const sharp = toWorld(cam, [f.u, f.v, 0]);
    const lit = c.visible ? 1 : 0;
    return {
      dist: cam.dist, lens: g.lens, rx: g.rx, ry: g.ry, rz: g.rz, spin: g.spin, x: g.x, y: g.y, z: g.lift, depth: g.depth,
      focusZ: sharp[2], dof: f.strength, blurMax: f.most,
      form: E.hasForm(g.form) ? g.form : 0, melt: 0, soft: 0,
      coverage: g.coverage, glow: g.glow, sweep: g.sweep, pal: E.PALETTES[g.pal] || E.PALETTES.connect,
      shadow: c.shadow * lit, caustic: c.caustic * lit, spill: c.spill * lit, lightX: c.lightX, lightY: c.lightY, keyX: 0, keyY: 0,
      veil: b.veil, fold: b.fold, wash: b.wash, angle: b.angle, calm: scene.lockup.visible && scene.lockup.title ? b.calm : 0,
      poolX: b.poolX, poolY: b.poolY, poolSize: b.poolSize, fieldX: b.shiftX, fieldY: b.shiftY, fieldSize: b.size,
      vignette: b.vignette, grain: b.grain,
      show: [b.visible ? 1 : 0, 1, 1, g.visible ? 1 : 0],
    };
  }
  const clocksOf = (scene) => ({ time: 40, dye: scene.glass.flow, field: scene.ground.drift, ink: 40, sweep: scene.glass.sweepAt });
  function typeOf(scene) {
    const l = scene.lockup;
    return {
      lockup: l.visible && (l.logo || l.title) ? { logo: l.logo, title: l.title, text: l.text, x: l.x, y: l.y, scale: l.scale } : null,
      texts: scene.texts.filter((t) => t.visible && t.text.trim()).map((t) => ({
        id: t.id, text: t.text, face: t.face, size: t.size, x: t.x, y: t.y, align: t.align, turn: t.turn, tracking: t.tracking, leading: t.leading, ink: t.ink, colour: t.colour,
      })),
    };
  }
  // How far the pointer must travel for the shadow to follow it: frame heights of shadow per unit of light direction.
  const shadowReach = (scene, aspect) => { const cam = camera(scene, aspect); return E.GAP / ((cam.dist + E.GAP) * cam.tanHalf) / 2; };

  window.CANVAS.scene = { SETS, setOf, showColours, camera, toWorld, toFrame, onPlane, glassBox, shotOf, clocksOf, typeOf, shadowReach };
  window.CANVAS.newId = () => `t${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
})();
