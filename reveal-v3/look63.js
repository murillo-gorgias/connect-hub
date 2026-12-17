// Round 63 "Current", second pass: every setting for the key visual. Classic script, sets window.LOOK63.
// World units: the symbol spans about 1.97 x 2.15. Colours are sRGB hex.
// Lengths in a layout's "text" are in cqw: 1 cqw is 1% of the frame width.
(function () {
  'use strict';

  const INK = '#1B1A19';
  const QUIET = '#5F5C59';
  const CORAL = '#FB6B4B';
  const RULE = 'rgba(27, 26, 25, 0.16)';
  const STAR = '✳';
  const GHOST = 'rgba(146, 150, 214, 0.17)';   // the large quiet word behind the glass

  // Where the roadshow stops in 2027 (README, "The brief").
  const CITIES = 'Sydney  Apr 22      New York  May 6      Los Angeles  May 13      London  May 27';

  const grounds = {
    // Pale lilac: warm near-paper light behind the title, sinking to periwinkle where the glass sits.
    mist: { light: '#F6F3F4', mid: '#E6E4EF', deep: '#CDCEE8', room: '#A4A8CC' },
    // Brand paper, with a warm falloff.
    paper: { light: '#FCFAF8', mid: '#F1ECE8', deep: '#E2D8D4', room: '#A99C98' },
  };

  window.LOOK63 = {
    // Cross-section of a bar: half its depth, the radius of its edges, and how far the faces swell.
    profile: { halfDepth: 0.098, round: 0.032, bulge: 0.009 },
    glass: {
      ior: 1.47,
      dispersion: 0.03,          // how far red and blue split when light leaves the glass
      milk: 0.04,                // haze per unit of path inside the glass
      milkColor: '#F4F2F8',
      tint: [0.55, 0.38, 0.2],   // what the clear glass absorbs per unit of path (red most): a faint cool body
      film: 0.3,                 // thin film on the surface: how much its reflections shift hue with the angle
      filmBands: 1.6,
    },
    // The colour inside the glass.
    dye: {
      // Six colours per palette: the first three run through the outer square, the last three through the inner one.
      palettes: {
        connect: ['#58AEF5', '#7C86F7', '#D78BF3', '#F78DB4', '#FB6B4B', '#FFB55E'],
        // City colourways. The agent's proposal, for the city layer asked about on 2026-12-10.
        sydney: ['#33C4D6', '#4C9CF6', '#8C8DF6', '#FFC267', '#FF8E57', '#FFDA8C'],
        newyork: ['#6E7BF7', '#5560E6', '#B48CF5', '#F78DB4', '#FB6B4B', '#FF9A7A'],
        losangeles: ['#F58CBB', '#E79BF3', '#B79BF6', '#FFB55E', '#FF8658', '#FFD08A'],
        london: ['#62CDB4', '#6BB7EA', '#8D9BF0', '#C7A2F3', '#F3A3C2', '#FFB7A1'],
      },
      inset: 0.03,               // clear glass kept between the colour and the surface
      feather: 0.05,
      coverage: 0.48,            // share of the glass that holds colour
      zoneScale: 1.05,           // size of the colour zones (higher is smaller)
      contrast: 0.9,             // how strongly the ribbons stand out from the soft wash
      zoneRadius: 0.62,          // warm inside this radius (the inner square), cool outside
      absorb: 16,
      glow: 1.5,
      along: 1.15,               // ribbon scale along a bar (lower is longer)
      across: 6.2,               // ribbon scale across a bar
      depth: 2.6,
      speed: 0.044,              // world units per second along the bars
      curl: [0.11, 0.05],        // how far the ribbons fold over, along and across a bar
      hueSplit: 0.16,            // how far neighbouring ribbons differ in hue
    },
    // The studio the glass reflects: a large soft key, thin strips, a rim and a slow moving line of light.
    lights: { key: 0.55, strips: 3.2, rim: 3.0, sweep: 2.2 },
    env: { sky: '#D9D9EC', floor: '#BDBEDA', flag: '#9093BE' },
    // What the glass casts on the ground behind it.
    wall: {
      gap: 0.7,                  // distance from the symbol to the ground behind it
      lightDir: [0.34, -0.5, -1.0],
      shadow: 0.2,
      penumbraMin: 0.02,
      penumbraPerUnit: 0.085,
      caustic: 0.075,            // light the bars focus into the middle of their own shadow
      spill: 0.6,                // how much colour the glass casts on the ground
      halo: 0.75,                // wide soft version of the above
    },
    dof: { focus: 0.0, perUnit: 6.0, max: 11.0 },   // blur in pixels at 1080 high, per unit of depth from focus
    finish: { grain: 0.016, vignette: 0.05 },
    // The ground's own detail (new in round 63).
    field: {
      angle: 22,                 // degrees: the direction the washes and veils run, anticlockwise from level
      fan: 0.1,                  // how much that direction turns across the frame (radians per half frame height)
      // Washes: wide, slow drifts of pale colour. Each tint is the ground mixed toward one palette colour.
      wash: {
        amount: 0.4,
        tints: [[1, 0.2], [3, 0.16], [2, 0.16]],   // [palette colour, how far toward it]: cool, warm, between
        along: 0.3,              // scale along the flow (lower is longer)
        across: 0.62,
        speed: 0.02,
      },
      // Veils: soft streaks of light, as if it reached the ground through a wavy pane of glass.
      veil: {
        amount: 0.12,            // how strongly the streaks show
        fold: 0.8,               // how sharply the pane focuses light (near 1 the streaks become thin lines)
        split: 0.016,            // how far red and blue land apart
        fringe: 0.7,             // how much of that colour the edges of the streaks keep
        along: 0.26,
        across: 1.15,
        fine: 0.35,              // share of fine lines inside the streaks
        wander: 0.45,            // how far the streaks bend as they cross the frame
        calm: 0.7,               // how much they fade in a layout's quiet zone, behind the lockup
        speed: 0.03,
      },
    },
    // The title's ink (new in round 63). Not flat: deep colour drifts through it.
    title: {
      depth: 0.13,               // how much colour shows inside the ink
      rich: 1.5,                 // how deep the colours are (higher is darker and more saturated)
      hue: 0.3,                  // where on the palette the colour sits (0 is the first colour, 1 the last)
      roam: 0.26,                // how far it roams from there
      along: 0.95,               // scale of the colour along the word (lower is longer)
      across: 1.7,
      speed: 0.035,
      light: 0.65,               // how much the veils of light lift the colour where they cross a letter
      rim: 0.07,                 // the thin lit line on the edges that face the light
      rimWidth: 1.3,             // in pixels at 1080 high
      rimTint: 0.55,             // how much of the palette the lit line takes
    },
    motion: { swayX: 2.6, swayY: 5.0, swayZ: 1.4, drift: 0.03, period: 34 },
    grounds,

    layouts: {
      // The 16:9 key visual.
      kv: {
        aspect: [16, 9],
        ground: 'mist',
        pool: [-0.42, 0.34, 1.25],                       // centre (screen units, -1 to 1) and radius of the light pool
        quiet: [-0.48, 0.04, 0.62, 0.5],                 // centre and radii of the zone the veils leave calm, behind the lockup
        camera: { fov: 24, distance: 4.45 },
        pose: { rot: [-13, 27, 19], offset: [1.12, -0.2, 0] },
        text: [
          { kind: 'rule', x: 6.3, x2: 93.7, y: 7.9, weight: 0.052, color: RULE },
          { kind: 'rule', x: 6.3, x2: 93.7, y: 48.4, weight: 0.052, color: RULE },
          { kind: 'mono', x: 6.3, y: 6.1, size: 0.72, parts: [[STAR, CORAL], ['  2027', QUIET]] },
          { kind: 'mono', x: 6.3, y: 51.0, size: 0.72, parts: [[CITIES, QUIET]] },
          { kind: 'logo', x: 6.3, y: 20.3, w: 10.6, color: INK },
          { kind: 'title', text: 'Connect', x: 5.85, y: 34.6, size: 11.6, tracking: -0.028, color: INK },
        ],
      },
      // The symbol alone, whole.
      icon: {
        aspect: [1, 1],
        ground: 'mist',
        pool: [-0.3, 0.3, 1.3],
        camera: { fov: 24, distance: 6.6 },
        pose: { rot: [-13, 27, 19], offset: [0.0, 0.0, 0] },
        text: [],
      },
      // A 3:1 strip: stage backdrop, web banner.
      banner: {
        aspect: [3, 1],
        ground: 'mist',
        pool: [-0.5, 0.3, 1.3],
        quiet: [-0.66, 0.04, 0.45, 0.6],
        camera: { fov: 24, distance: 3.95 },
        pose: { rot: [-13, 27, 19], offset: [1.42, -0.16, 0] },
        text: [
          { kind: 'rule', x: 3.6, x2: 96.4, y: 4.6, weight: 0.03, color: RULE },
          { kind: 'rule', x: 3.6, x2: 96.4, y: 28.6, weight: 0.03, color: RULE },
          { kind: 'mono', x: 3.6, y: 3.5, size: 0.44, parts: [[STAR, CORAL], ['  2027', QUIET]] },
          { kind: 'mono', x: 3.6, y: 30.3, size: 0.44, parts: [[CITIES, QUIET]] },
          { kind: 'logo', x: 3.6, y: 10.4, w: 6.7, color: INK },
          { kind: 'title', text: 'Connect', x: 3.32, y: 21.5, size: 7.5, tracking: -0.028, color: INK },
        ],
      },
      // A 4:5 post or poster. The frame is 125 cqw high.
      social: {
        aspect: [4, 5],
        ground: 'mist',
        pool: [-0.3, -0.45, 1.35],
        quiet: [-0.33, -0.52, 0.7, 0.34],
        camera: { fov: 24, distance: 5.5 },
        pose: { rot: [-13, 27, 19], offset: [0.52, 0.8, 0] },
        text: [
          { kind: 'rule', x: 7.4, x2: 92.6, y: 11.2, weight: 0.093, color: RULE },
          { kind: 'rule', x: 7.4, x2: 92.6, y: 111.6, weight: 0.093, color: RULE },
          { kind: 'mono', x: 7.4, y: 8.6, size: 1.3, parts: [[STAR, CORAL], ['  2027', QUIET]] },
          { kind: 'mono', x: 7.4, y: 116.6, size: 1.3, parts: [['Sydney    New York    Los Angeles    London', QUIET]] },
          { kind: 'logo', x: 7.4, y: 81.6, w: 19.5, color: INK },
          { kind: 'title', text: 'Connect', x: 6.6, y: 105.4, size: 21.4, tracking: -0.028, color: INK },
        ],
      },
      // The artwork for an attendee badge: the glass, with the upper left kept clear for the lockup. Type is set in the page.
      badge: {
        aspect: [12, 11],
        ground: 'mist',
        pool: [-0.45, 0.45, 1.3],
        quiet: [-0.4, 0.45, 0.6, 0.42],
        camera: { fov: 24, distance: 5.7 },
        pose: { rot: [-13, 27, 19], offset: [0.8, -0.72, 0] },
        text: [],
      },
      // The symbol above the lockup, centred, for print on a bag. Use with flat=FFFFFF.
      mark: {
        aspect: [4, 5],
        ground: 'paper',
        pool: [0, 0.3, 1.4],
        camera: { fov: 24, distance: 7.6 },
        pose: { rot: [-13, 27, 19], offset: [0.02, 0.36, 0] },
        text: [
          { kind: 'logo', x: 38.5, y: 91.5, w: 23, color: INK },
          { kind: 'title', text: 'Connect', x: 50, y: 113.5, size: 19, tracking: -0.028, align: 'center', color: INK },
        ],
      },
    },
  };
})();
