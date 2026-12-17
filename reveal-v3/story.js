// Concept reveal v2: the film. v2 turns the glass into each city's 3D model in chapter 02, and back into the symbol as 03 Apply begins.
// Concept reveal: the film. A shot is a full set of numbers for engine.js. The page scroll moves the camera from
// shot to shot; a timed opening (the reveal) plays once on load, on top of the first shot.
// For checking frames: #at=2.6 holds the scroll position (in screen heights) and skips the opening,
// #intro=3.2 holds the opening at that second, #still stops the clocks.
(function () {
  'use strict';
  const E = window.REVEAL_ENGINE;
  if (!E || !E.render) return;
  const LOOK = window.LOOK63;
  const PAL = E.PALETTES;
  const root = document.documentElement;

  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const smoothstep = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const EASES = {
    inOut: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
    out: (x) => 1 - Math.pow(1 - x, 4),
    out3: (x) => 1 - Math.pow(1 - x, 3),
    linear: (x) => x,
  };
  const HOLD = 0.1;            // each shot holds still for this share of the scroll on either side of it
  const LEAN = 3.2;            // degrees the glass leans toward the pointer
  const SCROLL_EASE = 5.5;     // how quickly the camera catches up with the scroll (per second)

  // ---------------------------------------------------------------- the shots
  // x, y: the symbol's centre on screen (-1 to 1). z: toward the camera. focusZ: where the focus sits (0: the resting plane).
  // depth: thickness of the glass (1 as in the key visual). word: which city is printed on the ground (0 to 3).
  const HERO_BASE = {
    dist: 4.45, lens: 56.45, rx: -13, ry: 27, rz: 19, spin: 0, x: 0.667, y: -0.211, z: 0, focusZ: 0, depth: 1,
    coverage: 0.48, glow: 1.5, dyeRate: 1, pal: PAL.connect,
    veil: 0.12, fold: 0.8, wash: 0.4, angle: 22, calm: 0.7,
    shadow: 0.2, caustic: 0.075, dof: 6, blurMax: 11, sweep: 2.2,
    logo: 1, title: 1, reveal: 1.4, writeGlow: 1, lockX: 0, lockY: 0, logoY: 0,
    words: 0, word: 0, fade: 0, vignette: 0.05, poolX: -0.42, poolY: 0.34,
    lightX: 0, lightY: 0, keyX: 0, keyY: 0,
    form: 0, melt: 0, soft: 0,
  };
  // Phones (engine.js decides: a screen narrower than 4:5). The glass sits above the lockup, centred, and the copy
  // runs below it, so each shot moves the glass up the screen rather than to one side.
  const PORTRAIT = {
    hero: { dist: 7.6, x: 0.02, y: 0.4, poolX: 0, poolY: 0.55 },
    glass: { dist: 6.4, z: 1.4, focusZ: 1.4, x: 0.04, y: 0.45, poolX: 0, poolY: 0.5 },
    city: { y: 0.14 },
    apply: { dist: 6.4, x: 0.75, y: 1.0 },
    introFrom: { x: 0.0, y: 0.62 },
  };
  let HERO, SHOTS, INTRO, builtFor = null;
  const shot = (over) => ({ ...HERO, ...over });
  const CITY_PALETTES = ['sydney', 'newyork', 'losangeles', 'london'];
  // Each city's model, as it rests over its name: its angle and where it sits. The towers stand upright, turned a little.
  const CITY_POSE = [
    { rx: 12, ry: 30, rz: 0, y: 0.02, dist: 7.4 },    // Sydney: the shells, seen a little from above
    { rx: 5, ry: 22, rz: 3, y: 0.09, dist: 7.8 },     // New York
    { rx: -4, ry: 24, rz: 4, y: 0.09, dist: 7.8 },    // Los Angeles
    { rx: -2, ry: 18, rz: 5, y: 0.09, dist: 7.8 },    // London
  ];
  // form: which shape the glass is (engine.js FORMS: 0 the symbol, 1 to 4 the cities, 5 the symbol again).
  // The glass makes one full turn on its way to each city.
  const city = (k, lift = 0) => shot({
    dist: CITY_POSE[k].dist, x: 0, y: CITY_POSE[k].y + lift, z: 0, focusZ: 0, rx: CITY_POSE[k].rx, ry: CITY_POSE[k].ry, rz: CITY_POSE[k].rz,
    spin: 360 * (k + 1), form: k + 1,
    coverage: 0.56, glow: 1.7, pal: PAL[CITY_PALETTES[k]], logo: 0, title: 0, lockX: -0.06, words: 1, word: k,
    veil: 0.1, wash: 0.46, calm: 0, poolX: 0, poolY: 0.3, dof: 4,
  });
  // While the glass changes shape it softens like hot glass: its detail melts away (soft: a blur, in world units),
  // it swells a little (melt, in world units), and the focus slips off it (pull, in world units of focus).
  // Keep melt below 0.12: the models store distances only up to 0.16 from their surface.
  // Its colour lifts and runs faster while it is soft, then settles (lift: coverage added; stir: speed added).
  const MELT = 0.04;
  const SOFT = 0.1;
  const PULL = 1.2;
  const LIFT = 0.16;
  const STIR = 2.5;
  // The part of each move between two cities where the glass changes, as in the city names.
  const CHANGE = { form: [0.22, 0.78] };

  // The shots and the opening for one layout. Rebuilt when the screen crosses between wide and tall.
  function build(portrait) {
    builtFor = portrait;
    const P = portrait ? PORTRAIT : {};
    HERO = { ...HERO_BASE, ...P.hero };
    const lift = portrait ? PORTRAIT.city.y : 0;
    const from = portrait ? PORTRAIT.introFrom : { x: 0.05, y: 0.3 };
    // at: the scroll position, in screen heights, where the shot is reached. chapter: the label in the top bar.
    SHOTS = [
      { name: 'hero', at: 0, chapter: 0, values: HERO },
      // 01 The day: the glass glides over "Connect", bending it, and comes close.
      { name: 'glass', at: 1.4, chapter: 1, values: shot({
        x: -0.52, y: 0.06, z: 1.7, focusZ: 1.7, rx: -21, ry: 41, rz: 34,
        coverage: 0.62, glow: 1.9, logo: 0, title: 0, lockX: -0.06,
        dof: 9, blurMax: 18, veil: 0.1, wash: 0.46, calm: 0.3, poolX: 0.25, poolY: 0.2,
        ...P.glass,
      }), timing: { logo: [0.1, 0.45], title: [0.52, 0.94], calm: [0.3, 1] } },
      // 02 Four cities: the camera pulls back; the glass turns once per city over the city's name, in the city's colours.
      { name: 'city-0', at: 2.6, chapter: 2, values: city(0, lift), timing: { words: [0.4, 1], form: [0.3, 0.85] } },
      { name: 'city-1', at: 3.5, chapter: 2, values: city(1, lift), timing: CHANGE },
      { name: 'city-2', at: 4.4, chapter: 2, values: city(2, lift), timing: CHANGE },
      { name: 'city-3', at: 5.3, chapter: 2, values: city(3, lift), timing: CHANGE },
      // 03 Apply: first, in place, London melts back into the Gorgias symbol as its name leaves and the colours return
      // to Connect's. Then the glass drifts out of focus to the corner and the waves take the screen.
      { name: 'apply', at: 6.8, chapter: 3, values: shot({
        dist: 4.45, x: 1.2, y: 0.95, z: 1.25, focusZ: 0, rx: 18, ry: -28, rz: 52, spin: 1850, form: 5,
        coverage: 0.72, glow: 2.0, logo: 0, title: 0, reveal: -0.12, lockX: -0.06, words: 0, word: 3,
        veil: 0.42, fold: 0.93, wash: 0.72, angle: 34, calm: 0, dof: 30, blurMax: 46, poolX: -0.25, poolY: 0,
        ...P.apply,
      }), timing: {
        words: [0, 0.3], form: [0.06, 0.46], spin: [0, 0.62], pal: [0.04, 0.5],
        dist: [0.42, 1], x: [0.42, 1], y: [0.42, 1], z: [0.42, 1], rx: [0.3, 1], ry: [0.3, 1], rz: [0.3, 1],
        dof: [0.42, 1], blurMax: [0.42, 1], veil: [0.35, 1], fold: [0.35, 1], wash: [0.35, 1], angle: [0.35, 1],
      } },
      // The close: one more turn, back to the key visual, and the light writes "Connect" again.
      { name: 'outro', at: 8.0, chapter: 4, values: shot({ spin: 2160, form: 5 }),
        timing: { logo: [0.45, 0.8], title: [0.48, 0.55], reveal: [0.5, 1], veil: [0, 0.6], fold: [0, 0.6] } },
    ];

    // ---------------------------------------------------------------- the opening, in seconds
    // Light arrives first. The glass falls into focus from right in front of the camera, turning into its pose,
    // while its colour rushes in and calms. Then the light writes "Connect".
    INTRO = {
      length: 6.8,
      tracks: {
        fade: [[0, 1], [1.6, 0]],
        wash: [[0, 0.05], [2.6, 0.4]],
        veil: [[0, 0], [1.5, 0.3], [4.6, 0.12]],
        fold: [[0, 0.9], [4.6, 0.8]],
        z: [[0.15, 3.1], [4.0, 0, 'out3']],
        x: [[0.15, from.x], [4.0, HERO.x, 'out3']],
        y: [[0.15, from.y], [4.0, HERO.y, 'out3']],
        rx: [[0.15, 36], [4.3, -13, 'out3']],
        ry: [[0.15, -56], [4.3, 27, 'out3']],
        rz: [[0.15, 74], [4.3, 19, 'out3']],
        dof: [[0, 24], [3.4, 24], [4.4, 6]],
        blurMax: [[0, 90], [4.0, 11]],
        coverage: [[0, 0.04], [2.2, 0.82], [5.2, 0.48]],
        dyeRate: [[0, 12], [5.2, 1]],
        glow: [[0, 3.4], [4.6, 1.5]],
        shadow: [[0, 0.04], [3.0, 0.2]],
        caustic: [[0, 0.2], [3.8, 0.075]],
        sweep: [[0, 0], [3.0, 2.2]],
        logo: [[3.0, 0], [4.3, 1]],
        logoY: [[3.0, -0.04], [4.6, 0, 'out']],
        title: [[3.2, 0], [3.35, 1]],
        reveal: [[3.3, -0.12], [5.7, 1.4]],
      },
    };
  }
  build(E.portrait);

  function track(stops, t) {
    if (t <= stops[0][0]) return stops[0][1];
    for (let i = 1; i < stops.length; i++) {
      const [t1, v1, ease = 'inOut'] = stops[i];
      const [t0, v0] = stops[i - 1];
      if (t <= t1) return v0 + (v1 - v0) * EASES[ease]((t - t0) / (t1 - t0));
    }
    return stops[stops.length - 1][1];
  }
  // Between two shots. k is how far along (0 to 1); timing gives some settings their own part of the way.
  function blend(a, b, k, timing) {
    const result = {};
    for (const key of Object.keys(a)) {
      const win = timing && timing[key];
      const t = EASES.inOut(win ? clamp01((k - win[0]) / (win[1] - win[0])) : k);
      const va = a[key], vb = b[key];
      result[key] = Array.isArray(va) ? va.map((v, j) => v + (vb[j] - v) * t) : va + (vb - va) * t;
    }
    return result;
  }
  // The shot at a scroll position, and where that is along the list of shots (1.5: halfway from the second to the third).
  function shotAt(pos) {
    let i = 0;
    while (i < SHOTS.length - 2 && pos > SHOTS[i + 1].at) i++;
    const a = SHOTS[i], b = SHOTS[i + 1];
    const k = clamp01((pos - a.at) / (b.at - a.at));
    const held = clamp01((k - HOLD) / (1 - 2 * HOLD));
    return { values: blend(a.values, b.values, held, b.timing), index: i + k };
  }

  // ---------------------------------------------------------------- the copy
  for (const heading of document.querySelectorAll('[data-words]')) {
    const words = heading.textContent.trim().split(/\s+/);
    heading.textContent = '';
    const spread = 0.26 / words.length;
    words.forEach((word, i) => {
      const outer = document.createElement('span');
      const inner = document.createElement('span');
      outer.className = 'word';
      inner.textContent = word;
      inner.style.setProperty('--d', (0.04 + i * spread).toFixed(3));
      outer.append(inner);
      heading.append(outer, ' ');
    });
  }
  const blocks = [...document.querySelectorAll('.block')].map((el) => ({ el, index: SHOTS.findIndex((s) => s.name === el.dataset.at), v: -1 }));
  const chapters = [...document.querySelectorAll('.chapter span')];
  const progress = document.querySelector('.progress');
  const ticks = [...progress.querySelectorAll('i')];
  let chapterOn = -1, tickOn = -1, progressV = -1;

  function updateCopy(index, heroGate) {
    for (const b of blocks) {
      let v = 1 - smoothstep(0.14, 0.46, Math.abs(index - b.index));
      if (b.index === 0) v *= heroGate;
      if (Math.abs(v - b.v) < 0.001) continue;
      b.v = v;
      b.el.style.setProperty('--v', v.toFixed(4));
      b.el.classList.toggle('on', v > 0.001);
      b.el.classList.toggle('live', v > 0.6);
    }
    const chapter = heroGate < 1 && index < 0.5 ? 0 : SHOTS[Math.min(SHOTS.length - 1, Math.round(index))].chapter;
    if (chapter !== chapterOn) {
      chapterOn = chapter;
      chapters.forEach((el) => el.classList.toggle('on', Number(el.dataset.chapter) === chapter));
      root.dataset.chapter = String(chapter);
    }
    const pv = smoothstep(1.55, 1.9, index) * (1 - smoothstep(5.1, 5.45, index));
    if (Math.abs(pv - progressV) > 0.001) { progressV = pv; progress.style.setProperty('--v', pv.toFixed(4)); }
    const tick = Math.max(0, Math.min(3, Math.round(index - 2)));
    if (tick !== tickOn) { tickOn = tick; ticks.forEach((el, i) => el.classList.toggle('on', i === tick)); }
  }
  function placeCopy() {
    const css = E.layout;
    if (!css || css.left === undefined) return;
    root.style.setProperty('--lock-left', `${css.logoLeft.toFixed(1)}px`);
    root.style.setProperty('--lock-base', `${css.baseline.toFixed(1)}px`);
  }

  // ---------------------------------------------------------------- input
  const params = new URLSearchParams(location.hash.slice(1));
  const heldAt = params.has('at') ? Number(params.get('at')) : null;
  const heldIntro = params.has('intro') ? Number(params.get('intro')) : null;
  const still = params.has('still');

  const pointer = { x: 0, y: 0, tx: 0, ty: 0, nudge: 0, lastX: null };
  addEventListener('pointermove', (event) => {
    const x = (event.clientX / innerWidth) * 2 - 1;
    pointer.tx = x;
    pointer.ty = (event.clientY / innerHeight) * 2 - 1;
    if (pointer.lastX !== null) pointer.nudge += (x - pointer.lastX) * 1.3;
    pointer.lastX = x;
  });
  document.addEventListener('pointerleave', () => { pointer.tx = 0; pointer.ty = 0; pointer.lastX = null; });

  for (const link of document.querySelectorAll('a[href="#apply"]')) {
    link.addEventListener('click', (event) => {
      event.preventDefault();
      scrollTo({ top: SHOTS.find((x) => x.name === 'apply').at * E.screenHeight, behavior: 'smooth' });
    });
  }
  document.querySelector('.replay').addEventListener('click', () => {
    scrollTo({ top: 0, behavior: 'instant' });
    smooth.pos = 0;
    intro.time = 0;
    intro.rate = 1;
    intro.done = false;
    root.dataset.stage = 'intro';
  });

  // ---------------------------------------------------------------- the loop
  history.scrollRestoration = 'manual';
  root.style.setProperty('--track', String((SHOTS[SHOTS.length - 1].at + 1) * 100));
  if (heldAt !== null) scrollTo(0, heldAt * E.screenHeight);
  else scrollTo(0, 0);

  const clocks = { time: 0, dye: 40 * LOOK.dye.speed, field: 40, ink: 40, sweep: 40 * 0.2094 };
  const smooth = { pos: heldAt || 0, last: heldAt || 0, speed: 0 };
  const intro = { time: heldIntro !== null ? heldIntro : 0, rate: 1, done: heldAt !== null, warm: 0 };
  const perf = { sum: 0, frames: 0, since: 0, lastDrop: -1e9, from: 0 };
  let last = performance.now();

  function frame(now) {
    const raw = Math.min((now - last) / 1000, 0.1);
    last = now;
    const dt = still ? 0 : raw;

    // Scroll: the camera follows with a little weight, so wheel steps become one smooth move.
    if (E.portrait !== builtFor) build(E.portrait);
    const target = heldAt !== null ? heldAt : scrollY / E.screenHeight;
    smooth.pos += (target - smooth.pos) * (heldAt !== null ? 1 : 1 - Math.exp(-raw * SCROLL_EASE));
    const velocity = (smooth.pos - smooth.last) / Math.max(raw, 1e-3);
    smooth.last = smooth.pos;
    smooth.speed += (Math.abs(velocity) - smooth.speed) * (1 - Math.exp(-raw * 4));

    // The opening runs once the first frames are on screen (so shader set-up does not eat its start).
    if (!intro.done && heldIntro === null && intro.warm > 2) {
      if (scrollY > 4) intro.rate = Math.min(4, intro.rate + raw * 6);
      intro.time += raw * intro.rate;
      if (intro.time >= INTRO.length) { intro.done = true; root.dataset.stage = 'live'; E.loadModels(); }
    }
    intro.warm++;

    const s = shotAt(smooth.pos);
    const v = s.values;
    // Halfway between two shapes the glass is at its softest.
    const between = Math.sin(Math.PI * (v.form - Math.floor(v.form)));
    v.melt = MELT * between;
    v.soft = SOFT * between;
    v.focusZ += PULL * between;
    v.coverage += LIFT * between;
    v.glow += 0.4 * between;
    v.dyeRate *= 1 + STIR * between;
    if (!intro.done) for (const [key, stops] of Object.entries(INTRO.tracks)) v[key] += track(stops, intro.time) - HERO[key];

    // The hand: the glass leans toward it, the light moves with it, glints run along the bevels as it moves.
    const follow = 1 - Math.exp(-raw * 2.5);
    pointer.x += (pointer.tx - pointer.x) * follow;
    pointer.y += (pointer.ty - pointer.y) * follow;
    v.rx += pointer.y * LEAN;
    v.ry += pointer.x * LEAN;
    // The key visual's own slow sway (round 63: one cycle every 34 seconds).
    const m = LOOK.motion, a = (2 * Math.PI * clocks.time) / m.period;
    v.rx += m.swayX * Math.sin(a + 0.9);
    v.ry += m.swayY * Math.sin(a);
    v.rz += m.swayZ * Math.sin(a + 2.1);
    v.x += m.drift * 0.6 * Math.sin(a + 0.5);
    v.y += m.drift * 1.4 * Math.cos(a * 2 + 0.3);
    v.lightX = pointer.x * 0.32;
    v.lightY = -pointer.y * 0.26;
    v.keyX = pointer.x * 0.4;
    v.keyY = -pointer.y * 0.3;
    const nudge = pointer.nudge * (1 - Math.exp(-raw * 6));
    pointer.nudge -= nudge;

    // Scrolling stirs the colour: the faster the scroll, the faster the dye and the waves run.
    const surge = Math.min(5, smooth.speed * 3.5);
    clocks.time += dt;
    clocks.dye += dt * LOOK.dye.speed * Math.max(0, v.dyeRate) * (1 + surge);
    clocks.field += dt * (1 + Math.min(3, smooth.speed * 2.5));
    clocks.ink += dt;
    clocks.sweep += dt * 0.2094 + (still ? 0 : nudge);

    if (window.REVEAL_OVERRIDE) Object.assign(v, window.REVEAL_OVERRIDE);   // for tuning from the console
    for (const key of ['coverage', 'logo', 'title', 'words', 'fade']) v[key] = clamp01(v[key]);
    v.blurMax = Math.max(0, v.blurMax);
    v.dof = Math.max(0, v.dof);

    if (E.render(v, clocks)) placeCopy();
    if (intro.warm === 2 && root.dataset.stage === 'loading') root.dataset.stage = intro.done ? 'live' : 'intro';
    const heroGate = intro.done ? 1 : smoothstep(INTRO.length - 1.6, INTRO.length - 0.2, intro.time);
    updateCopy(s.index, heroGate);

    // Slower machines draw at a lower resolution rather than stutter.
    if (heldAt === null && heldIntro === null && now - perf.from > 2500) {
      perf.sum += raw;
      perf.frames++;
      if (now - perf.since > 1500) {
        const average = (perf.sum / perf.frames) * 1000;
        if (average > 27 && E.quality > 0.5) { E.setQuality(E.quality - 0.1); perf.lastDrop = now; placeCopy(); }
        else if (average < 13 && now - perf.lastDrop > 8000 && E.quality < 1) { E.setQuality(E.quality + 0.05); placeCopy(); }
        perf.sum = 0;
        perf.frames = 0;
        perf.since = now;
      }
    }
    requestAnimationFrame(frame);
  }

  E.ready.then(() => {
    placeCopy();
    if (intro.done) E.loadModels();
    perf.from = performance.now();
    last = performance.now();
    requestAnimationFrame(frame);
    root.dataset.ready = '1';
  }).catch(() => {});

  window.REVEAL = { get SHOTS() { return SHOTS; }, get INTRO() { return INTRO; }, get position() { return smooth.pos; }, get intro() { return intro; }, clocks };
})();
