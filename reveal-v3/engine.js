// Concept reveal v3 (v2 plus a choice of colour sets, palettes.js): the glass lab's key visual engine, trimmed for a full-screen page. Classic script; the page opens from disk.
// It draws one frame from a flat set of numbers (a "shot", see story.js). It does not decide anything about motion.
// v2: the glass can be the Gorgias symbol (flat icon) or one of the four city models (the lab's 3D models), and
// halfway between two of them. The shot's "form" says which: 0 the symbol, 1 to 4 the cities, 5 the symbol again.
// Fixed settings come from round 63 (look63.js, layout "kv") and the lab's cleaner key visual (three-colour ink).
(function () {
  'use strict';
  const { program, use, quad, target, dispose, toHalf } = window.GLLAB;
  const LOOK = window.LOOK63, SHADERS = window.SHADERS_REVEAL, LOGO = window.GORGIAS_LOGO;
  const canvas = document.getElementById('stage');

  const OVERSCAN = 1.3;              // the field and light passes reach this far past the frame
  const LIGHT_SCALE = 0.5;
  const MAX_FIELD_PIXELS = 0.75e6;
  const MAX_GLASS_PIXELS = 1.7e6;
  const MAX_RATIO = 2;               // device pixels per CSS pixel, at most (the glass itself is capped by MAX_GLASS_PIXELS)
  const SENSOR_HEIGHT = 24;          // mm: lens values are for a full-frame camera, measured on the frame's height
  const KV_CENTRE = 28.125;          // the 16:9 key visual is 56.25 cqw high: its middle, in cqw
  const INK = { start: '#4D3A39', mid: '#625F80', end: '#39464D' };   // the lab's lighter three-colour ink (Figma 450:8)
  const WORD_LEAD = -0.028;          // Feature Deck tracking, as in the key visual
  const WORDS = ['Sydney', 'New York', 'Los Angeles', 'London'];
  // The glass, in story order. A shot's form is a position along this list (1.5: halfway from Sydney to New York).
  const FORMS = ['connect', 'sydney', 'new-york', 'los-angeles', 'london', 'connect'];
  // Which way the colour runs inside each model (1 sideways, 0 upright), as in the lab.
  const MODEL_FLOW = { sydney: 1, 'new-york': 0, 'los-angeles': 1, london: 0 };
  const SLAB_NORMAL_STEP = 0.0045;
  // Phones: a screen narrower than this (width over height) gets the portrait layout.
  const PORTRAIT_ASPECT = 0.8;
  // On a tall screen the camera sees more height, so the glass keeps about this share of the width (see computeValues).
  const PORTRAIT_FIT = 0.74;
  const PORTRAIT_MAX_RATIO = 1.6;   // phones draw at most 1.6 device pixels per CSS pixel
  const PORTRAIT = { margin: 0.07, baseline: 0.715 };   // the lockup on a phone: side margin (share of width), title baseline (share of height)
  // The screen in CSS pixels. The canvas is 100lvh high, so a phone's toolbar sliding away does not resize it.
  const screenSize = () => [canvas.clientWidth || window.innerWidth, canvas.clientHeight || window.innerHeight];
  const isPortrait = (width, height) => width / height < PORTRAIT_ASPECT;

  // ---------------------------------------------------------------- colour and maths
  const toLinear = (hex) => {
    const n = parseInt(hex.replace('#', ''), 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
      const c = v / 255;
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    });
  };
  const radians = (degrees) => (degrees * Math.PI) / 180;
  const normalize = (v) => { const length = Math.hypot(...v) || 1; return v.map((x) => x / length); };
  const mix3 = (a, b, k) => a.map((value, i) => value + (b[i] - value) * k);
  const fovFromMm = (mm) => (360 / Math.PI) * Math.atan(SENSOR_HEIGHT / 2 / mm);
  const mul = (a, b) => {
    const o = new Array(9);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c];
    return o;
  };
  const rotX = (d) => { const c = Math.cos(radians(d)), s = Math.sin(radians(d)); return [1, 0, 0, 0, c, -s, 0, s, c]; };
  const rotY = (d) => { const c = Math.cos(radians(d)), s = Math.sin(radians(d)); return [c, 0, s, 0, 1, 0, -s, 0, c]; };
  const rotZ = (d) => { const c = Math.cos(radians(d)), s = Math.sin(radians(d)); return [c, -s, 0, s, c, 0, 0, 0, 1]; };
  // Object to world: Rz * Ry * Rx (as round 63), with the turntable spin about the shape's own upright axis first.
  const rotation = (rx, ry, rz, spin) => mul(mul(mul(rotZ(rz), rotY(ry)), rotX(rx)), rotY(spin));
  const PALETTES = Object.fromEntries(Object.entries(LOOK.dye.palettes).map(([name, list]) => [name, list.flatMap(toLinear)]));

  function fail(message, error) {
    console.error(message, error || '');
    document.documentElement.dataset.problem = message;
    const note = document.createElement('p');
    note.className = 'problem';
    note.textContent = message;
    document.body.append(note);
  }

  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) {
    fail('This browser cannot draw the key visual (it needs WebGL 2 with float buffers).');
    window.REVEAL_ENGINE = { ready: Promise.reject(new Error('no WebGL 2')) };
    return;
  }

  // ---------------------------------------------------------------- the shape (the Gorgias symbol as a flat icon)
  async function gunzip(b64) {
    const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  function boxBlur(source, nx, ny, radius) {
    const pass = (input, stride, count, lines, lineStride) => {
      const output = new Float32Array(input.length);
      for (let line = 0; line < lines; line++) {
        const base = line * lineStride;
        let sum = 0;
        for (let i = -radius; i <= radius; i++) sum += input[base + Math.min(Math.max(i, 0), count - 1) * stride];
        for (let i = 0; i < count; i++) {
          output[base + i * stride] = sum / (2 * radius + 1);
          sum += input[base + Math.min(i + radius + 1, count - 1) * stride] - input[base + Math.max(i - radius, 0) * stride];
        }
      }
      return output;
    };
    return pass(pass(source, 1, nx, ny, nx), nx, ny, nx, 1);
  }
  // The distance field, and which way each bar runs (from the field's slope), as in round 63.
  function slabTexture(sdf, nx, ny, cell) {
    const acrossX = new Float32Array(nx * ny), acrossY = new Float32Array(nx * ny);
    for (let y = 1; y < ny - 1; y++) {
      for (let x = 1; x < nx - 1; x++) {
        const i = y * nx + x;
        const dx = sdf[i + 1] - sdf[i - 1], dy = sdf[i + nx] - sdf[i - nx];
        acrossX[i] = dx * dx;
        acrossY[i] = dy * dy;
      }
    }
    const radius = Math.round(0.06 / cell);
    const bx = boxBlur(boxBlur(acrossX, nx, ny, radius), nx, ny, radius);
    const by = boxBlur(boxBlur(acrossY, nx, ny, radius), nx, ny, radius);
    const data = new Uint16Array(nx * ny * 2);
    for (let i = 0; i < nx * ny; i++) {
      data[i * 2] = toHalf(sdf[i]);
      data[i * 2 + 1] = toHalf(by[i] / (bx[i] + by[i] + 1e-9));
    }
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, nx, ny, 0, gl.RG, gl.HALF_FLOAT, data);
    // Blurred copies (mipmaps): while the glass changes shape, it reads a softer symbol.
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return tex;
  }
  async function loadShape() {
    const file = window.LAB_SHAPES && window.LAB_SHAPES['connect-flat'];
    if (!file) throw new Error('shapes/connect-flat.js did not load');
    const bytes = await gunzip(file.data);
    const sdf = new Float32Array(bytes.buffer);
    const shape = { texture: slabTexture(sdf, file.nx, file.ny, file.cell), origin: file.origin, extent: [file.nx * file.cell, file.ny * file.cell], bounds: file.bounds, cell: file.cell };
    delete window.LAB_SHAPES['connect-flat'];
    return shape;
  }

  // ---------------------------------------------------------------- the four city models (3D glass), loaded after the opening
  // Each file holds a 3D distance field: for each cell, the distance to the glass. 16-bit files store each cell's change
  // from the one before it, low bytes first, then high bytes, gzipped (as the lab's distances16). A small worker unpacks
  // them, so the page keeps moving while they load.
  const models = new Map();
  const DECODER = `onmessage = async (event) => {
    const { id, b64, count, step } = event.data;
    const text = atob(b64);
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    const raw = new Uint8Array(await new Response(stream).arrayBuffer());
    const out = new Float32Array(count);
    let value = 0;
    for (let i = 0; i < count; i++) {
      value = (value + (raw[i] | (raw[count + i] << 8))) & 0xffff;
      out[i] = (value >= 32768 ? value - 65536 : value) * step;
    }
    postMessage({ id, data: out }, [out.buffer]);
  };`;
  let decoder = null;
  function decode(id, file) {
    const count = file.nx * file.ny * file.nz;
    try {
      decoder = decoder || new Worker(URL.createObjectURL(new Blob([DECODER], { type: 'text/javascript' })));
    } catch (error) {
      decoder = null;
    }
    if (!decoder) return decodeHere(file, count);
    return new Promise((resolve, reject) => {
      const done = (event) => {
        if (event.data.id !== id) return;
        decoder.removeEventListener('message', done);
        resolve(event.data.data);
      };
      decoder.addEventListener('message', done);
      decoder.addEventListener('error', reject, { once: true });
      decoder.postMessage({ id, b64: file.data, count, step: file.step });
    });
  }
  // The same unpacking on the page itself, if the browser refuses the worker.
  async function decodeHere(file, count) {
    const raw = await gunzip(file.data);
    const out = new Float32Array(count);
    let value = 0;
    for (let i = 0; i < count; i++) {
      value = (value + (raw[i] | (raw[count + i] << 8))) & 0xffff;
      out[i] = (value >= 32768 ? value - 65536 : value) * file.step;
    }
    return out;
  }
  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const el = document.createElement('script');
      el.src = src;
      el.onload = resolve;
      el.onerror = () => reject(new Error(`Could not load ${src}`));
      document.head.append(el);
    });
  }
  async function loadModel(id) {
    const key = `${id}-model`;
    if (!(window.LAB_SHAPES && window.LAB_SHAPES[key])) await loadScript(`shapes/${key}.js`);
    const file = window.LAB_SHAPES[key];
    const data = await decode(id, file);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, tex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.R16F, file.nx, file.ny, file.nz, 0, gl.RED, gl.FLOAT, data);
    gl.generateMipmap(gl.TEXTURE_3D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_3D, k, v);
    delete window.LAB_SHAPES[key];
    models.set(id, {
      texture: tex, origin: file.origin, extent: [file.nx * file.cell, file.ny * file.cell, file.nz * file.cell], bounds: file.bounds,
      normalStep: Math.max(SLAB_NORMAL_STEP, file.cell * 0.9), flow: MODEL_FLOW[id], cell: file.cell,
    });
  }
  let modelsLoading = null;
  // One at a time, in story order, so Sydney is ready first.
  function loadModels() {
    if (!modelsLoading) {
      modelsLoading = (async () => {
        for (const id of ['sydney', 'new-york', 'los-angeles', 'london']) await loadModel(id);
        if (decoder) decoder.terminate();
      })().catch((error) => { console.error('A city model could not load; the glass stays the Gorgias symbol.', error); });
    }
    return modelsLoading;
  }
  // Placeholder, so the model samplers always have something bound.
  const empty3D = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, empty3D);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R16F, 1, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([1]));

  // ---------------------------------------------------------------- the type, drawn once per size
  const typeCanvas = document.createElement('canvas');
  const textures = { logo: gl.createTexture(), title: gl.createTexture(), words: WORDS.map(() => gl.createTexture()), blank: gl.createTexture() };
  const layout = { unit: 1, titleSpan: [-1, 1], quiet: [-0.48, 0.04, 0.62, 0.5], css: {} };

  function upload(texture, internal, format) {
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, internal !== gl.R8);
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, format, gl.UNSIGNED_BYTE, typeCanvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }
  // Coverage layers are white on black, read from red.
  function coverageCanvas(width, height) {
    typeCanvas.width = width;
    typeCanvas.height = height;
    const ctx = typeCanvas.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'alphabetic';
    return ctx;
  }
  function drawType(width, height) {
    const ratio = width / screenSize()[0];
    const portrait = isPortrait(width, height);
    // The lockup keeps its 16:9 proportions: one unit is 1% of the width of the largest 16:9 frame that fits.
    // Round 63 places it in those units: logo at x 6.3, top 20.3, width 10.6; "Connect" at x 5.85, baseline 34.6, 11.6 high.
    let u = Math.min(width / 100, (height * 16) / 9 / 100);
    let logoLeft = 6.3 * u;
    let baseline = height / 2 + (34.6 - KV_CENTRE) * u;
    let ctx = typeCanvas.getContext('2d');
    if (portrait) {
      // A phone: "Connect" spans the width between the margins, low on the screen, with the glass above it.
      ctx.font = '400 100px "Feature Deck"';
      ctx.letterSpacing = `${WORD_LEAD * 100}px`;
      const perPx = ctx.measureText('Connect').width / 100;
      u = (width * (1 - 2 * PORTRAIT.margin)) / perPx / 11.6;
      logoLeft = width * PORTRAIT.margin + 0.45 * u;
      baseline = height * PORTRAIT.baseline;
    }
    const titleLeft = logoLeft - 0.45 * u;
    const logoTop = baseline - 14.3 * u;
    layout.unit = u;

    // The Gorgias logo.
    typeCanvas.width = width;
    typeCanvas.height = height;
    ctx = typeCanvas.getContext('2d');
    ctx.clearRect(0, 0, width, height);
    const scale = (10.6 * u) / LOGO.viewBox[2];
    ctx.save();
    ctx.translate(logoLeft, logoTop);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#2A2731';
    for (const d of LOGO.paths) ctx.fill(new Path2D(d));
    ctx.restore();
    upload(textures.logo, gl.SRGB8_ALPHA8, gl.RGBA);

    // "Connect".
    ctx = coverageCanvas(width, height);
    const size = 11.6 * u;
    ctx.font = `400 ${size}px "Feature Deck"`;
    ctx.letterSpacing = `${WORD_LEAD * size}px`;
    ctx.fillText('Connect', titleLeft, baseline);
    const titleWidth = ctx.measureText('Connect').width;
    layout.titleSpan = [(titleLeft / width) * 2 - 1, ((titleLeft + titleWidth) / width) * 2 - 1];
    upload(textures.title, gl.R8, gl.RED);
    const middle = (titleLeft + titleWidth / 2) / width;
    layout.quiet = [middle * 2 - 1, 1 - (2 * (baseline - 5.6 * u)) / height, Math.max(0.5, (titleWidth / width) * 1.6), portrait ? 0.32 : 0.5];
    layout.css = {
      left: titleLeft / ratio, logoLeft: logoLeft / ratio, baseline: baseline / ratio, logoTop: logoTop / ratio,
      titleRight: (titleLeft + titleWidth) / ratio, unit: u / ratio, portrait,
    };

    // One large word per city, centred, as wide as it can be within the frame.
    // On a phone a two-word name takes two lines, so it can stay large.
    WORDS.forEach((word, i) => {
      ctx = coverageCanvas(width, height);
      const lines = portrait ? word.split(' ') : [word];
      const fit = portrait ? 0.9 : 0.82;
      let px = portrait ? Math.min(height * 0.2, width * 0.42) : height * 0.36;
      ctx.font = `400 ${px}px "Feature Deck"`;
      ctx.letterSpacing = `${WORD_LEAD * px}px`;
      const measured = Math.max(...lines.map((line) => ctx.measureText(line).width));
      if (measured > width * fit) {
        px *= (width * fit) / measured;
        ctx.font = `400 ${px}px "Feature Deck"`;
        ctx.letterSpacing = `${WORD_LEAD * px}px`;
      }
      ctx.textAlign = 'center';
      const leading = px * 0.92;
      lines.forEach((line, j) => {
        ctx.fillText(line, width / 2, height / 2 + px * 0.34 + (j - (lines.length - 1) / 2) * leading);
      });
      upload(textures.words[i], gl.R8, gl.RED);
    });

    coverageCanvas(4, 4);
    upload(textures.blank, gl.R8, gl.RED);
  }

  // ---------------------------------------------------------------- passes and buffers
  let passes;
  try {
    passes = { field: program(gl, SHADERS.field), light: program(gl, SHADERS.light), glass: program(gl, SHADERS.glass), composite: program(gl, SHADERS.composite) };
  } catch (error) {
    fail('The page could not start. The browser console has the details.', error);
    window.REVEAL_ENGINE = { ready: Promise.reject(error) };
    return;
  }
  gl.bindVertexArray(quad(gl));
  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);

  let fieldTarget = null, lightTarget = null, glassTarget = null;
  let quality = 1;
  let fieldAge = 0;
  const values = { uTime: 0, uRes: [1, 1], uOut: [1, 1] };

  function resize() {
    const [cssWidth, cssHeight] = screenSize();
    const most = isPortrait(cssWidth, cssHeight) ? PORTRAIT_MAX_RATIO : MAX_RATIO;
    const ratio = Math.min(window.devicePixelRatio || 1, most) * quality;
    const width = Math.max(2, Math.round(cssWidth * ratio));
    const height = Math.max(2, Math.round(cssHeight * ratio));
    if (canvas.width === width && canvas.height === height && fieldTarget) return false;
    canvas.width = width;
    canvas.height = height;
    dispose(gl, fieldTarget);
    dispose(gl, lightTarget);
    dispose(gl, glassTarget);
    const fieldScale = Math.min(0.6, Math.sqrt(MAX_FIELD_PIXELS / (width * height)));
    const glassScale = Math.min(1, Math.sqrt(MAX_GLASS_PIXELS / (width * height)));
    fieldTarget = target(gl, Math.round(width * fieldScale), Math.round(height * fieldScale), true);
    lightTarget = target(gl, Math.round(width * LIGHT_SCALE), Math.round(height * LIGHT_SCALE), true);
    glassTarget = target(gl, Math.round(width * glassScale), Math.round(height * glassScale), true);
    values.uGroundTex = fieldTarget.tex;
    values.uWallTex = lightTarget.tex;
    values.uGlassTex = glassTarget.tex;
    values.uRes = [glassTarget.width, glassTarget.height];
    values.uOut = [width, height];
    drawType(width, height);
    fieldAge = 0;
    return true;
  }

  // ---------------------------------------------------------------- which shape the glass is
  // form: a position along FORMS. Returns the weights of the symbol and of model slots A and B, the models in those
  // slots, and a box round everything the glass can be (in object space). A model that has not loaded yet stands in
  // as the symbol.
  // soft: how far each shape is blurred, in world units.
  function morphAt(form, melt, soft, slabHalfDepth) {
    const at = Math.max(0, Math.min(FORMS.length - 1, form));
    const from = Math.floor(at), to = Math.min(FORMS.length - 1, from + 1), k = at - from;
    const parts = [[FORMS[from], 1 - k], [FORMS[to], k]].filter(([, w]) => w > 1e-4);
    const weights = [0, 0, 0];
    let a = null, b = null, normalStep = 0;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const grow = (l, h) => { for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], l[i]); hi[i] = Math.max(hi[i], h[i]); } };
    for (const [id, w] of parts) {
      const model = models.get(id);
      if (!model) {
        weights[0] += w;
        normalStep += w * SLAB_NORMAL_STEP;
        const sb = shape.bounds;
        grow([sb[0], sb[1], -slabHalfDepth], [sb[2], sb[3], slabHalfDepth]);
        continue;
      }
      if (!a || a === model) { a = model; weights[1] += w; } else { b = model; weights[2] += w; }
      normalStep += w * model.normalStep;
      grow(model.bounds.slice(0, 3), model.bounds.slice(3));
    }
    const pad = 0.02 + Math.max(0, melt) + soft;
    // A level of the blurred copies: each level halves the detail, starting from one cell.
    const level = (cell) => (soft > 1e-4 ? Math.max(0, Math.log2(1 + soft / cell)) : 0);
    const lods = [level(shape.cell), a ? level(a.cell) : 0, b ? level(b.cell) : 0, 0];
    return { weights, a, b, lods, normalStep: normalStep + soft * 0.5, lo: lo.map((v) => v - pad), hi: hi.map((v) => v + pad) };
  }

  // ---------------------------------------------------------------- one shot to shader values
  let shape = null;
  function computeValues(p, clocks) {
    const L = LOOK, g = L.grounds.mist;
    // v3: the colour set chosen in the palette panel (palettes.js), in linear rgb. Without it, round 63's colours.
    const C = window.REVEAL_COLOURS || null;
    const ground = C ? C.ground : [g.light, g.mid, g.deep].flatMap(toLinear);
    const split = C ? C.split : 1;
    const vivid = C ? C.vivid : 1;   // how much colour the glass holds, against the set's own amount
    const aspect = canvas.width / canvas.height;
    // A tall screen sees more height rather than less width, so the glass keeps its size against the width.
    const tanHalf = Math.tan(radians(fovFromMm(p.lens)) / 2) * Math.max(1, PORTRAIT_FIT / aspect);
    // x and y place the symbol's centre on screen (-1 to 1), whatever its distance.
    const fromCamera = p.dist - p.z;
    const offset = [p.x * fromCamera * tanHalf * aspect, p.y * fromCamera * tanHalf, p.z];
    const halfDepth = L.profile.halfDepth * p.depth;
    const round = Math.min(L.profile.round, halfDepth * 0.9);
    const bulge = L.profile.bulge * p.depth;
    const morph = morphAt(p.form, p.melt, Math.max(0, p.soft), halfDepth + bulge + 0.012);
    const pal = p.pal;
    const colour = (i) => pal.slice(i * 3, i * 3 + 3);
    const groundMid = ground.slice(3, 6);
    const lightDir = normalize([L.wall.lightDir[0] + p.lightX, L.wall.lightDir[1] + p.lightY, L.wall.lightDir[2]]);
    const towardLight = normalize([-lightDir[0], -lightDir[1]]);
    // The title's rim scales with the title (a 1080-high 16:9 frame has 19.2 px to a unit).
    const rimPx = (L.title.rimWidth * layout.unit) / 19.2;
    Object.assign(values, {
      uTime: clocks.time,
      uClock: [clocks.dye, clocks.field, clocks.ink, clocks.sweep],
      uShape: shape.texture, uSdfOrigin: shape.origin, uSdfExtent: shape.extent,
      uVolA: morph.a ? morph.a.texture : empty3D, uVolAOrigin: morph.a ? morph.a.origin : [0, 0, 0], uVolAExtent: morph.a ? morph.a.extent : [1, 1, 1],
      uVolB: morph.b ? morph.b.texture : empty3D, uVolBOrigin: morph.b ? morph.b.origin : [0, 0, 0], uVolBExtent: morph.b ? morph.b.extent : [1, 1, 1],
      uMorph: [...morph.weights, Math.max(0, p.melt)],
      uMorphLod: morph.lods,
      uMorphFlow: [morph.a ? morph.a.flow : 0, morph.b ? morph.b.flow : 0, morph.normalStep, 0],
      uProfile: [halfDepth, round, bulge],
      uBoxLo: morph.lo, uBoxHi: morph.hi,
      uRotT: rotation(p.rx, p.ry, p.rz, p.spin),
      uOffset: offset,
      uCam: [p.dist, tanHalf, aspect, L.wall.gap],
      uPal: pal,
      uFlow: [L.dye.along, L.dye.across, L.dye.depth],
      uDye: [Math.min(1, p.coverage * vivid), L.dye.contrast, L.dye.zoneRadius, L.dye.zoneScale],
      uCurl: L.dye.curl,
      uHueSplit: L.dye.hueSplit,
      uEnvSky: C ? C.sky : toLinear(L.env.sky), uEnvFloor: C ? C.floor : toLinear(L.env.floor), uEnvFlag: C ? C.flag : toLinear(L.env.flag),
      uLights: [L.lights.key, L.lights.strips, L.lights.rim, p.sweep],
      uKeyDir: [0.5 + p.keyX, 0.62 + p.keyY, 0.6],
      uGround: ground,
      uRoom: C ? C.room : toLinear(g.room),
      uWash: L.field.wash.tints.map(([index, toward]) => mix3(groundMid, colour(index), toward)).flat(),
      uWashShape: [p.wash, L.field.wash.along, L.field.wash.across, L.field.wash.speed],
      uVeil: [p.veil, p.fold, L.field.veil.split * split, L.field.veil.speed],
      uVeilShape: [L.field.veil.along, L.field.veil.across, L.field.veil.fine, L.field.veil.wander],
      uFieldFlow: [radians(p.angle), L.field.fan, p.calm, L.field.veil.fringe],
      uQuiet: [layout.quiet[0] + p.lockX, layout.quiet[1], layout.quiet[2], layout.quiet[3]],
      uPool: [p.poolX, p.poolY, 1.25, OVERSCAN],
      uHalo: L.wall.halo,
      uLightDir: lightDir,
      uShadow: [p.shadow, L.wall.penumbraMin, L.wall.penumbraPerUnit, p.caustic],
      uSpill: L.wall.spill,
      uGlass: [L.glass.ior, L.glass.dispersion * split, L.glass.milk, L.dye.inset],
      uGlassTint: L.glass.tint,
      uMilkColor: C ? C.milk : toLinear(L.glass.milkColor),
      uInk: [L.dye.absorb, p.glow * (0.6 + 0.4 * vivid), L.dye.feather],
      uFilm: [L.glass.film, L.glass.filmBands],
      uText: textures.logo, uTitle: textures.title,
      uTitleInk: C ? C.inkMid : toLinear(INK.mid),
      uTitleInkEnds: C ? [...C.inkStart, ...C.inkEnd] : [...toLinear(INK.start), ...toLinear(INK.end)],
      uTitleSpan: layout.titleSpan,
      uTitleFlow: [L.title.depth, L.title.along, L.title.across, L.title.speed],
      uTitleLight: [L.title.rich, L.title.light, 0, 1],
      uTitleRim: [towardLight[0] * rimPx, towardLight[1] * rimPx, L.title.rim, L.title.rimTint],
      uTitleHue: [L.title.hue, L.title.roam],
      uLockup: [p.logo, p.title, p.reveal, p.writeGlow],
      uLockupShift: [p.lockX, p.lockY, p.logoY, 0],
      uWordSpan: [-0.8, 0.8],
      uDof: [offset[2] - p.focusZ, p.dof, p.blurMax, glassTarget.width / canvas.width],
      uFinish: [L.finish.grain, p.vignette, 0],
      uFade: [...toLinear('#FBFAFB'), p.fade],
    });
    // The chapter words: word is a position along the list (1.5 is halfway from the second city to the third).
    const at = Math.max(0, Math.min(WORDS.length - 1, p.word));
    const from = Math.floor(at), to = Math.min(WORDS.length - 1, from + 1), k = at - from;
    // One word at a time: the old name drifts toward the camera, blurs and fades in the first half of the turn;
    // the new one arrives from behind, out of focus, in the second half.
    const step = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    const leaving = step(0, 0.5, k), arriving = step(0.5, 1, k);
    values.uWordA = textures.words[from];
    values.uWordB = textures.words[to];
    values.uWords = [p.words * (1 - leaving), to === from ? 0 : p.words * arriving, leaving * 5, (1 - arriving) * 5];
    values.uWordZoom = [1 + 0.1 * leaving, 1 - 0.08 * (1 - arriving)];
  }

  function draw() {
    if (fieldAge === 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fieldTarget.fbo);
      gl.viewport(0, 0, fieldTarget.width, fieldTarget.height);
      use(gl, passes.field, values);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindTexture(gl.TEXTURE_2D, fieldTarget.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    fieldAge = (fieldAge + 1) % 2;

    gl.bindFramebuffer(gl.FRAMEBUFFER, lightTarget.fbo);
    gl.viewport(0, 0, lightTarget.width, lightTarget.height);
    use(gl, passes.light, values);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, lightTarget.tex);
    gl.generateMipmap(gl.TEXTURE_2D);

    gl.bindFramebuffer(gl.FRAMEBUFFER, glassTarget.fbo);
    gl.viewport(0, 0, glassTarget.width, glassTarget.height);
    use(gl, passes.glass, values);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, glassTarget.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.viewport(0, 0, canvas.width, canvas.height);
    use(gl, passes.composite, values);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  const ready = Promise.all([
    document.fonts.load('400 100px "Feature Deck"'),
    document.fonts.load('500 20px "Red Hat Mono"'),
    document.fonts.load('400 20px "Inter"'),
  ])
    .catch((error) => console.error('A font did not load; the type falls back to a system face.', error))
    .then(loadShape)
    .then((loaded) => { shape = loaded; resize(); })
    .catch((error) => { fail('The glass could not load. The browser console has the details.', error); throw error; });

  window.REVEAL_ENGINE = {
    ready,
    WORDS,
    FORMS,
    PALETTES,
    loadModels,
    get modelsLoaded() { return models.size; },
    toLinear,
    get layout() { return layout.css; },
    get size() { return [canvas.width, canvas.height]; },
    get portrait() { const [w, h] = screenSize(); return isPortrait(w, h); },
    get screenHeight() { return screenSize()[1]; },
    get quality() { return quality; },
    // Lower or raise the drawing resolution (0.5 to 1 of the screen's), for slower machines.
    setQuality(next) {
      const clamped = Math.max(0.5, Math.min(1, Math.round(next * 20) / 20));
      if (clamped === quality) return false;
      quality = clamped;
      resize();
      return true;
    },
    // Draws one frame. Returns true when the size changed (the type was redrawn).
    render(shot, clocks) {
      if (!shape) return false;
      const resized = resize();
      computeValues(shot, clocks);
      draw();
      return resized;
    },
  };
})();
