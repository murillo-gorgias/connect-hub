// Design canvas: reveal v3's engine (by way of ../applications/studio/engine.js), changed to serve an editor.
// It draws one frame from a flat set of numbers (a "shot") and a list of type. It decides nothing about layout.
// What differs from the studio's engine is marked CANVAS:
//  - the size is given in pixels by the page, not read from the window
//  - the type is a lockup (logo and title) and any number of text items, each with a place, a size and a turn
//  - a rough, fast drawing while something is being dragged
//  - an export path: any size, the glass drawn in strips, each layer read back with its own transparency
//  - city models load one at a time, when first asked for
(function () {
  'use strict';
  const { program, use, quad, target, dispose, toHalf } = window.GLLAB;
  const LOOK = window.LOOK63, SHADERS = window.SHADERS_REVEAL, LOGO = window.GORGIAS_LOGO;
  const canvas = document.getElementById('stage');

  const OVERSCAN = 1.3;              // the field and light passes reach this far past the frame
  const LIGHT_SCALE = 0.5;
  // CANVAS: the most pixels each buffer may hold, by use. The glass is the slow one.
  const CAPS = {
    draft: { field: 0.5e6, light: 0.5e6, glass: 0.5e6 },
    preview: { field: 1.0e6, light: 1.2e6, glass: 2.6e6 },
    export: { field: 1.6e6, light: 4.0e6, glass: 12e6 },
  };
  const STRIP_PIXELS = 0.8e6;        // export: the glass is drawn this many pixels at a time
  const MAX_TYPE_PIXELS = 30e6;      // the type's sheets hold at most this many pixels (they are read by position, not by pixel)
  const SENSOR_HEIGHT = 24;          // mm: lens values are for a full-frame camera, measured on the frame's height
  const INK = { start: '#4D3A39', mid: '#625F80', end: '#39464D' };
  const LOGO_INK = '#2A2731';
  // The glass a shot's form can be: 0 the Gorgias symbol, 1 to 4 the city models.
  const FORMS = ['connect', 'sydney', 'new-york', 'los-angeles', 'london'];
  const MODEL_FLOW = { sydney: 1, 'new-york': 0, 'los-angeles': 1, london: 0 };
  const SLAB_NORMAL_STEP = 0.0045;
  // CANVAS: the faces a text item can use. track: the letter spacing each face starts with, in ems.
  const FACES = {
    deck: { font: (px) => `400 ${px}px "Feature Deck"`, track: -0.028 },
    'deck-italic': { font: (px) => `italic 400 ${px}px "Feature Deck"`, track: -0.028 },
    inter: { font: (px) => `400 ${px}px "Inter"`, track: 0 },
    'inter-semibold': { font: (px) => `600 ${px}px "Inter"`, track: 0 },
    mono: { font: (px) => `500 ${px}px "Red Hat Mono"`, track: 0.04 },
  };
  // The lockup, in units (1 unit is 1% of the width of the largest 16:9 frame that fits), as round 63 places it.
  const LOCKUP = { title: 11.6, logoWidth: 10.6, logoInset: 0.45, logoRise: 14.3 };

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
  // Object to world, rows first: Rz * Ry * Rx, with the turntable spin about the shape's own upright axis first.
  const rotation = (rx, ry, rz, spin) => mul(mul(mul(rotZ(rz), rotY(ry)), rotX(rx)), rotY(spin));
  const PALETTES = Object.fromEntries(Object.entries(LOOK.dye.palettes).map(([name, list]) => [name, list.flatMap(toLinear)]));

  function fail(message, error) {
    console.error(message, error || '');
    document.documentElement.dataset.problem = message;
  }

  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  if (!gl || !gl.getExtension('EXT_color_buffer_float')) {
    fail('This browser cannot draw the key visual (it needs WebGL 2 with float buffers).');
    window.REVEAL_ENGINE = { ready: Promise.reject(new Error('no WebGL 2')) };
    return;
  }
  const MAX_SIDE = Math.min(8192, gl.getParameter(gl.MAX_TEXTURE_SIZE));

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
    gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    return tex;
  }
  async function loadShape() {
    const file = window.LAB_SHAPES && window.LAB_SHAPES['connect-flat'];
    if (!file) throw new Error('shapes/connect-flat.js did not load');
    const bytes = await gunzip(file.data);
    const sdf = new Float32Array(bytes.buffer);
    const loaded = { texture: slabTexture(sdf, file.nx, file.ny, file.cell), origin: file.origin, extent: [file.nx * file.cell, file.ny * file.cell], bounds: file.bounds, cell: file.cell };
    delete window.LAB_SHAPES['connect-flat'];
    return loaded;
  }

  // ---------------------------------------------------------------- the four city models (3D glass)
  // Each file holds a 3D distance field: for each cell, the distance to the glass. A small worker unpacks it.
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
    if (!(window.LAB_SHAPES && window.LAB_SHAPES[key])) await loadScript(`../reveal-v3/shapes/${key}.js`);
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
  // CANVAS: a model loads when a layout first uses it. Loads run one after another: they share the worker.
  const loading = new Map();
  let queue = Promise.resolve();
  function loadForm(index) {
    const id = FORMS[index];
    if (!id || id === 'connect' || models.has(id)) return Promise.resolve();
    if (!loading.has(id)) {
      const job = queue.then(() => loadModel(id));
      queue = job.catch(() => {});
      loading.set(id, job);
      job.catch((error) => { loading.delete(id); console.error(`The ${id} shape could not load.`, error); });
    }
    return loading.get(id);
  }
  const empty3D = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, empty3D);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R16F, 1, 1, 1, 0, gl.RED, gl.FLOAT, new Float32Array([1]));

  // ---------------------------------------------------------------- the type, drawn when it or the size changes
  const typeCanvas = document.createElement('canvas');
  const textures = { colour: gl.createTexture(), title: gl.createTexture(), inked: gl.createTexture() };
  const layout = { unit: 1, titleSpan: [-1, 1], inkSpan: [-0.8, 0.8], quiet: [-0.48, 0.04, 0.62, 0.5], boxes: [] };
  let type = { lockup: null, texts: [] };
  let typeDrawn = '';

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
  // A fresh sheet the size of the frame. Coverage sheets are white on black, read from red.
  function sheet(width, height, coverage) {
    typeCanvas.width = width;
    typeCanvas.height = height;
    const ctx = typeCanvas.getContext('2d');
    if (coverage) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, height); ctx.fillStyle = '#fff'; }
    ctx.textBaseline = 'alphabetic';
    return ctx;
  }
  function setFace(ctx, face, px, tracking) {
    ctx.font = (FACES[face] || FACES.deck).font(px);
    ctx.letterSpacing = `${tracking * px}px`;
  }
  // One text item: where its lines go and the box round them. x and y are the anchor of the first line's baseline.
  function measureItem(ctx, item, width, height, u) {
    const px = item.size * u;
    setFace(ctx, item.face, px, item.tracking);
    const lines = String(item.text || '').split('\n');
    const widest = Math.max(1, ...lines.map((line) => ctx.measureText(line).width));
    const cap = ctx.measureText('H').actualBoundingBoxAscent, tail = ctx.measureText('g').actualBoundingBoxDescent;
    const left = item.align === 'center' ? -widest / 2 : item.align === 'right' ? -widest : 0;
    const leading = px * item.leading;
    return {
      px, lines, leading,
      box: { id: item.id, x: item.x * width, y: item.y * height, left, top: -cap, right: left + widest, bottom: (lines.length - 1) * leading + tail, turn: item.turn || 0 },
    };
  }
  function drawItem(ctx, item, measured) {
    setFace(ctx, item.face, measured.px, item.tracking);
    ctx.textAlign = item.align;
    ctx.save();
    ctx.translate(measured.box.x, measured.box.y);
    ctx.rotate(radians(measured.box.turn));
    measured.lines.forEach((line, j) => ctx.fillText(line, 0, j * measured.leading));
    ctx.restore();
    ctx.textAlign = 'left';
  }
  // The share of the frame's width a turned box covers, as -1 to 1.
  function spanOf(box, width) {
    const c = Math.cos(radians(box.turn)), s = Math.sin(radians(box.turn));
    const xs = [[box.left, box.top], [box.right, box.top], [box.left, box.bottom], [box.right, box.bottom]].map(([x, y]) => box.x + x * c - y * s);
    return [(Math.min(...xs) / width) * 2 - 1, (Math.max(...xs) / width) * 2 - 1];
  }
  function drawType(width, height) {
    const u = Math.min(width / 100, (height * 16) / 9 / 100);
    const lock = type.lockup, boxes = [];
    const texts = type.texts.map((item) => ({ item, measured: null }));
    layout.unit = u;

    // Sheet 1, in colour: the Gorgias logo and the text items with a colour of their own.
    let ctx = sheet(width, height, false);
    ctx.clearRect(0, 0, width, height);
    let lockBox = null;
    if (lock) {
      const lu = u * lock.scale, x = lock.x * width, y = lock.y * height;
      lockBox = { id: 'lockup', x, y, left: 0, top: 0, right: 0, bottom: 0, turn: 0 };
      if (lock.logo) {
        const scale = (LOCKUP.logoWidth * lu) / LOGO.viewBox[2];
        ctx.save();
        ctx.translate(x + LOCKUP.logoInset * lu, y - LOCKUP.logoRise * lu);
        ctx.scale(scale, scale);
        ctx.fillStyle = LOGO_INK;
        for (const d of LOGO.paths) ctx.fill(new Path2D(d));
        ctx.restore();
        lockBox.top = -LOCKUP.logoRise * lu;
        lockBox.right = (LOCKUP.logoInset + LOCKUP.logoWidth) * lu;
        lockBox.bottom = lockBox.top + LOGO.viewBox[3] * scale;
      }
    }
    for (const entry of texts) {
      entry.measured = measureItem(ctx, entry.item, width, height, u);
      if (entry.item.ink !== 'solid') continue;
      ctx.fillStyle = entry.item.colour;
      drawItem(ctx, entry.item, entry.measured);
    }
    upload(textures.colour, gl.SRGB8_ALPHA8, gl.RGBA);

    // Sheet 2: the lockup's title, in the ink that moves.
    ctx = sheet(width, height, true);
    if (lock && lock.title && lock.text) {
      const lu = u * lock.scale, size = LOCKUP.title * lu, x = lock.x * width, y = lock.y * height;
      setFace(ctx, 'deck', size, FACES.deck.track);
      ctx.fillText(lock.text, x, y);
      const titleWidth = ctx.measureText(lock.text).width;
      layout.titleSpan = [(x / width) * 2 - 1, ((x + titleWidth) / width) * 2 - 1];
      // spread: the picture is this many times the format (the export of a whole shape), so the calm zone shrinks with it.
      const calm = 0.5 / (type.spread || 1);
      layout.quiet = [((x + titleWidth / 2) / width) * 2 - 1, 1 - (2 * (y - 5.6 * lu)) / height, Math.max(calm, (titleWidth / width) * 1.6), calm];
      lockBox.right = Math.max(lockBox.right, titleWidth);
      lockBox.top = Math.min(lockBox.top, -ctx.measureText('H').actualBoundingBoxAscent);
      lockBox.bottom = Math.max(lockBox.bottom, ctx.measureText('g').actualBoundingBoxDescent * 0.35);
    }
    upload(textures.title, gl.R8, gl.RED);
    if (lockBox && lockBox.right > 0) boxes.push(lockBox);

    // Sheet 3: the text items printed in the same three-colour ink.
    ctx = sheet(width, height, true);
    let span = null;
    for (const { item, measured } of texts) {
      boxes.push(measured.box);
      if (item.ink === 'solid') continue;
      drawItem(ctx, item, measured);
      const s = spanOf(measured.box, width);
      span = span ? [Math.min(span[0], s[0]), Math.max(span[1], s[1])] : s;
    }
    layout.inkSpan = span || [-0.8, 0.8];
    upload(textures.inked, gl.R8, gl.RED);
    layout.boxes = boxes.map((box) => ({ ...box, frame: [width, height] }));
  }

  // ---------------------------------------------------------------- passes and buffers
  let passes;
  try {
    passes = { field: program(gl, SHADERS.canvasField), light: program(gl, SHADERS.light), glass: program(gl, SHADERS.glass), composite: program(gl, SHADERS.canvasComposite) };
  } catch (error) {
    fail('The canvas could not start. The browser console has the details.', error);
    window.REVEAL_ENGINE = { ready: Promise.reject(error) };
    return;
  }
  gl.bindVertexArray(quad(gl));
  gl.disable(gl.BLEND);
  gl.disable(gl.DEPTH_TEST);

  let fieldTarget = null, lightTarget = null, glassTarget = null;
  let allocated = '';
  const out = { width: 2, height: 2 };
  const values = { uTime: 0, uRes: [1, 1], uOut: [1, 1] };
  // Where each pass draws: [x, y, width, height] for gl.viewport. With a window, the picture is larger than the
  // buffers and shifted, so only the window's part of it is drawn and kept.
  const views = { glass: [0, 0, 2, 2], out: [0, 0, 2, 2], density: 1 };

  // CANVAS: buffers for a picture of this size. use: draft, preview or export (CAPS).
  // win: { x, y, w, h } in pixels from the picture's top left. Only that part of the glass is drawn (the export of
  // a whole shape: the picture is large, the shape covers a small part of it).
  function allocate(width, height, use_, win) {
    const key = `${width}x${height}:${use_}:${win ? [win.x, win.y, win.w, win.h].join(',') : ''}`;
    if (allocated !== key) {
      const caps = CAPS[use_], pixels = width * height;
      const scaled = (most, top) => { const k = Math.min(top, Math.sqrt(most / pixels)); return [Math.max(2, Math.round(width * k)), Math.max(2, Math.round(height * k))]; };
      dispose(gl, fieldTarget);
      dispose(gl, lightTarget);
      dispose(gl, glassTarget);
      fieldTarget = target(gl, ...scaled(caps.field, 0.6), true);
      lightTarget = target(gl, ...scaled(caps.light, LIGHT_SCALE), true);
      if (win) {
        // g: glass buffer pixels per picture pixel.
        const g = Math.min(1, Math.sqrt(caps.glass / (win.w * win.h)));
        glassTarget = target(gl, Math.max(2, Math.round(win.w * g)), Math.max(2, Math.round(win.h * g)), true);
        const whole = [Math.round(width * g), Math.round(height * g)];
        const corner = [Math.round(win.x * g), Math.round((height - win.y - win.h) * g)];
        views.glass = [-corner[0], -corner[1], whole[0], whole[1]];
        views.out = [-win.x, -win.y, width, height];
        views.density = g;
        values.uRes = whole;
        values.uWindow = [-corner[0] / glassTarget.width, -corner[1] / glassTarget.height, whole[0] / glassTarget.width, whole[1] / glassTarget.height];
      } else {
        glassTarget = target(gl, ...scaled(caps.glass, 1), true);
        views.glass = [0, 0, glassTarget.width, glassTarget.height];
        views.out = [0, 0, width, height];
        views.density = glassTarget.width / width;
        values.uRes = [glassTarget.width, glassTarget.height];
        values.uWindow = [0, 0, 1, 1];
      }
      allocated = key;
    }
    out.width = width;
    out.height = height;
    values.uGroundTex = fieldTarget.tex;
    values.uWallTex = lightTarget.tex;
    values.uGlassTex = glassTarget.tex;
    values.uOut = [width, height];
    const fit = Math.min(1, Math.sqrt(MAX_TYPE_PIXELS / (width * height)));
    const sheetSize = [Math.round(width * fit), Math.round(height * fit)];
    const wanted = `${sheetSize.join('x')}:${JSON.stringify(type)}`;
    if (typeDrawn !== wanted) { drawType(sheetSize[0], sheetSize[1]); typeDrawn = wanted; }
  }

  // ---------------------------------------------------------------- which shape the glass is
  // form: a position along FORMS. A model that has not loaded yet stands in as the symbol.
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
    const level = (cell) => (soft > 1e-4 ? Math.max(0, Math.log2(1 + soft / cell)) : 0);
    const lods = [level(shape.cell), a ? level(a.cell) : 0, b ? level(b.cell) : 0, 0];
    return { weights, a, b, lods, normalStep: normalStep + soft * 0.5, lo: lo.map((v) => v - pad), hi: hi.map((v) => v + pad) };
  }

  // ---------------------------------------------------------------- one shot to shader values
  let shape = null;
  function computeValues(p, clocks) {
    const L = LOOK, g = L.grounds.mist;
    // The colour set on show (../reveal-v3/palettes.js), in linear rgb. Without it, round 63's colours.
    const C = window.REVEAL_COLOURS || null;
    const ground = C ? C.ground : [g.light, g.mid, g.deep].flatMap(toLinear);
    const split = C ? C.split : 1;
    const vivid = C ? C.vivid : 1;
    const aspect = out.width / out.height;
    const tanHalf = Math.tan(radians(fovFromMm(p.lens)) / 2);
    // x and y place the glass's centre on screen (-1 to 1), whatever its distance.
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
      uFieldShift: [p.fieldX, p.fieldY, Math.max(0.05, p.fieldSize)],
      uQuiet: layout.quiet,
      uPool: [p.poolX, p.poolY, p.poolSize, OVERSCAN],
      uHalo: L.wall.halo,
      uLightDir: lightDir,
      uShadow: [p.shadow, L.wall.penumbraMin, L.wall.penumbraPerUnit, p.caustic],
      uSpill: p.spill,
      uGlass: [L.glass.ior, L.glass.dispersion * split, L.glass.milk, L.dye.inset],
      uGlassTint: L.glass.tint,
      uMilkColor: C ? C.milk : toLinear(L.glass.milkColor),
      uInk: [L.dye.absorb, p.glow * (0.6 + 0.4 * vivid), L.dye.feather],
      uFilm: [L.glass.film, L.glass.filmBands],
      uText: textures.colour, uTitle: textures.title,
      uTitleInk: C ? C.inkMid : toLinear(INK.mid),
      uTitleInkEnds: C ? [...C.inkStart, ...C.inkEnd] : [...toLinear(INK.start), ...toLinear(INK.end)],
      uTitleSpan: layout.titleSpan,
      uTitleFlow: [L.title.depth, L.title.along, L.title.across, L.title.speed],
      uTitleLight: [L.title.rich, L.title.light, 0, 1],
      uTitleRim: [towardLight[0] * rimPx, towardLight[1] * rimPx, L.title.rim, L.title.rimTint],
      uTitleHue: [L.title.hue, L.title.roam],
      // The lockup is fully written and sits where drawType put it.
      uLockup: [1, 1, 1.4, 0],
      uLockupShift: [0, 0, 0, 0],
      uWordSpan: layout.inkSpan,
      uWordA: textures.inked, uWordB: textures.inked,
      uWords: [1, 0, 0, 0],
      uWordZoom: [1, 1],
      uDof: [offset[2] - p.focusZ, p.dof, p.blurMax, views.density],
      uFinish: [p.grain, p.vignette, 0],
      uShow: p.show,
      uLayer: [0, 0, 0, 0],
    });
  }

  const NO_TYPE = { uLockup: [0, 0, 1.4, 0], uWords: [0, 0, 0, 0] };
  function drawField() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fieldTarget.fbo);
    gl.viewport(0, 0, fieldTarget.width, fieldTarget.height);
    use(gl, passes.field, values);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, fieldTarget.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  function drawLight() {
    gl.bindFramebuffer(gl.FRAMEBUFFER, lightTarget.fbo);
    gl.viewport(0, 0, lightTarget.width, lightTarget.height);
    use(gl, passes.light, values);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, lightTarget.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  function drawGlass(seesType) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, glassTarget.fbo);
    gl.viewport(...views.glass);
    use(gl, passes.glass, seesType ? values : { ...values, ...NO_TYPE });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindTexture(gl.TEXTURE_2D, glassTarget.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  function drawComposite(framebuffer) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.viewport(...views.out);
    use(gl, passes.composite, values);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ---------------------------------------------------------------- CANVAS: export
  let exporting = null;
  const pause = () => new Promise((resolve) => setTimeout(resolve, 0));
  // The glass in strips, so no single piece of work holds the graphics card for long.
  async function drawGlassInStrips(seesType, onProgress) {
    const { width, height } = glassTarget;
    const rows = Math.max(32, Math.floor(STRIP_PIXELS / width));
    const vals = seesType ? values : { ...values, ...NO_TYPE };
    for (let y = 0; y < height; y += rows) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, glassTarget.fbo);
      gl.viewport(...views.glass);
      use(gl, passes.glass, vals);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(0, y, width, Math.min(rows, height - y));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
      gl.finish();
      if (onProgress) onProgress(Math.min(1, (y + rows) / height));
      await pause();
    }
    gl.bindTexture(gl.TEXTURE_2D, glassTarget.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  const exportApi = {
    // Buffers at the export size, and the ground and the light the glass casts.
    // win: export only this part of the picture ({ x, y, w, h } in pixels from its top left).
    begin(shot, clocks, pictureWidth, pictureHeight, win) {
      allocate(pictureWidth, pictureHeight, 'export', win || null);
      computeValues(shot, clocks);
      drawField();
      drawLight();
      const width = win ? win.w : pictureWidth, height = win ? win.h : pictureHeight;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('This size is too large for the graphics card.');
      exporting = { tex, fbo, width, height };
    },
    // seesType false: the glass is drawn as if no type were printed behind it.
    glass: (seesType, onProgress) => drawGlassInStrips(seesType, onProgress),
    // One layer as bytes: red, green, blue, alpha, rows from the top. layer: see shaders.js. show: which layers are on.
    read(layer, show, grain) {
      const { fbo, width, height } = exporting;
      values.uLayer = [layer, 1, 0, 0];
      values.uShow = show;
      values.uFinish = [grain, values.uFinish[1], 0];
      drawComposite(fbo);
      const bytes = new Uint8Array(width * height * 4);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost()) throw new Error('The graphics card could not draw this size. Try a smaller scale.');
      return bytes;
    },
    end() {
      if (!exporting) return;
      gl.deleteFramebuffer(exporting.fbo);
      gl.deleteTexture(exporting.tex);
      exporting = null;
      allocated = '';
      typeDrawn = '';
    },
  };

  const ready = Promise.all([
    document.fonts.load('400 100px "Feature Deck"'),
    document.fonts.load('italic 400 100px "Feature Deck"'),
    document.fonts.load('500 20px "Red Hat Mono"'),
    document.fonts.load('400 20px "Inter"'),
    document.fonts.load('600 20px "Inter"'),
  ])
    .catch((error) => console.error('A font did not load; the type falls back to a system face.', error))
    .then(loadShape)
    .then((loaded) => { shape = loaded; })
    .catch((error) => { fail('The glass could not load. The browser console has the details.', error); throw error; });

  window.REVEAL_ENGINE = {
    ready, FORMS, FACES, PALETTES, MAX_SIDE, MAX_PICTURE: Math.min(16000, gl.getParameter(gl.MAX_VIEWPORT_DIMS)[0]), GAP: LOOK.wall.gap,
    toLinear, rotation, fovFromMm, loadForm,
    hasForm: (index) => FORMS[index] === 'connect' || models.has(FORMS[index]),
    // The box round a shape, in its own space: [x0, y0, z0, x1, y1, z1].
    boundsOf(index, depth) {
      const model = models.get(FORMS[index]);
      if (model) return model.bounds;
      const half = LOOK.profile.halfDepth * depth, b = shape ? shape.bounds : [-1, -1, 1, 1];
      return [b[0], b[1], -half, b[2], b[3], half];
    },
    // The type to print: { lockup: { logo, title, text, x, y, scale } or null, texts: [...] }.
    setType(next) { type = next; },
    // Where each piece of type landed at the last drawing, in pixels of that frame.
    get boxes() { return layout.boxes; },
    get busy() { return Boolean(exporting); },
    // Draws one frame on the page's canvas. draft: rough and fast, for while something moves.
    render(shot, clocks, { width, height, draft }) {
      if (!shape || exporting) return;
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; }
      allocate(width, height, draft ? 'draft' : 'preview');
      computeValues(shot, clocks);
      drawField();
      drawLight();
      drawGlass(true);
      drawComposite(null);
    },
    // How solid the glass is at a point of the last frame (x, y from the top left, 0 to 1).
    glassAt(x, y) {
      if (!glassTarget || exporting) return 0;
      const px = new Float32Array(4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, glassTarget.fbo);
      gl.readPixels(Math.min(glassTarget.width - 1, Math.floor(x * glassTarget.width)), Math.min(glassTarget.height - 1, Math.floor((1 - y) * glassTarget.height)), 1, 1, gl.RGBA, gl.FLOAT, px);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return px[3];
    },
    export: exportApi,
  };
})();
