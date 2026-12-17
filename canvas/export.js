// Design canvas: export. Draws the layout at the chosen size, reads each layer back with its own transparency,
// and saves PNG files: one file directly, several as a zip.
// The PNG and zip writers are here because the page opens from disk and loads no libraries.
(function () {
  'use strict';
  const E = window.REVEAL_ENGINE, C = window.CANVAS, state = C.state, S = C.scene, view = C.view;
  const dialog = document.getElementById('export'), form = document.getElementById('export-form');
  const sizes = document.getElementById('export-sizes'), progress = document.getElementById('export-progress');
  const go = document.getElementById('export-go');
  const MAX_PIXELS = 26e6;      // the largest picture one export draws
  const SCALES = [1, 2, 3, 4];
  // The engine's layer numbers (shaders.js).
  const LAYER = { picture: 0, type: 1, cast: 2, castMultiply: 3, glass: 4 };

  // ---------------------------------------------------------------- bytes
  const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  function crc32(bytes, from = 0xffffffff) {
    let c = from;
    for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return c;
  }
  const be32 = (n) => new Uint8Array([n >>> 24, n >>> 16, n >>> 8, n]);
  async function deflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  function chunk(name, data) {
    const tag = new TextEncoder().encode(name);
    const crc = crc32(data, crc32(tag)) ^ 0xffffffff;
    return [be32(data.length), tag, data, be32(crc >>> 0)];
  }
  // rgba: plain colour and alpha, rows from the top. clear: keep the alpha; otherwise the file is opaque.
  async function png(rgba, width, height, clear) {
    const channels = clear ? 4 : 3, stride = width * channels;
    const lines = new Uint8Array((stride + 1) * height);
    // Each row is stored as its difference from the row above (PNG's "Up" filter), which packs smooth pictures well.
    for (let y = 0, o = 0; y < height; y++) {
      lines[o++] = 2;
      const row = y * width * 4, above = row - width * 4;
      for (let x = 0; x < width; x++) {
        for (let ch = 0; ch < channels; ch++) lines[o++] = rgba[row + x * 4 + ch] - (y ? rgba[above + x * 4 + ch] : 0);
      }
    }
    const header = new Uint8Array(13);
    header.set(be32(width), 0);
    header.set(be32(height), 4);
    header.set([8, clear ? 6 : 2, 0, 0, 0], 8);
    const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), ...chunk('IHDR', header), ...chunk('sRGB', new Uint8Array([0])), ...chunk('IDAT', await deflate(lines)), ...chunk('IEND', new Uint8Array(0))];
    return new Uint8Array(await new Blob(parts).arrayBuffer());
  }
  // A zip with the files stored as they are (PNG is already packed).
  function zip(files) {
    const encoder = new TextEncoder(), parts = [], directory = [];
    let offset = 0;
    const le = (values) => { const out = new Uint8Array(values.reduce((n, [, size]) => n + size, 0)); const dv = new DataView(out.buffer); let at = 0; for (const [value, size] of values) { if (size === 2) dv.setUint16(at, value, true); else dv.setUint32(at, value, true); at += size; } return out; };
    for (const { name, bytes } of files) {
      const label = encoder.encode(name), crc = (crc32(bytes) ^ 0xffffffff) >>> 0;
      const local = le([[0x04034b50, 4], [20, 2], [0x0800, 2], [0, 2], [0, 2], [0x21, 2], [crc, 4], [bytes.length, 4], [bytes.length, 4], [label.length, 2], [0, 2]]);
      directory.push(le([[0x02014b50, 4], [20, 2], [20, 2], [0x0800, 2], [0, 2], [0, 2], [0x21, 2], [crc, 4], [bytes.length, 4], [bytes.length, 4], [label.length, 2], [0, 2], [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]]), label);
      parts.push(local, label, bytes);
      offset += local.length + label.length + bytes.length;
    }
    const size = directory.reduce((n, part) => n + part.length, 0);
    const end = le([[0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [size, 4], [offset, 4], [0, 2]]);
    return new Blob([...parts, ...directory, end], { type: 'application/zip' });
  }
  function download(blob, name) {
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: name });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 20000);
  }

  // ---------------------------------------------------------------- one export
  const say = (text) => { progress.textContent = text; return new Promise((resolve) => setTimeout(resolve, 30)); };
  const SPREAD_MOST = 8;        // the whole shape's picture is at most this many times the format's width
  // How many times larger than the format a picture must be to hold the whole shape, blur included.
  // 1: the shape already sits inside the format.
  function spreadOf(scene, aspect) {
    const [l, t, r, b] = S.glassBox(scene, aspect);
    const reach = Math.max(Math.abs(2 * l - 1), Math.abs(2 * r - 1), Math.abs(2 * t - 1), Math.abs(2 * b - 1));
    const blur = scene.focus.strength > 0 ? (2 * scene.focus.most) / 1080 : 0;
    // The margin is set by the height; on a tall format the same margin is a larger share of the width.
    return reach <= 1 ? 1 : Math.min(SPREAD_MOST, reach + (blur + 0.04) * Math.max(1, 1 / aspect));
  }
  // The same camera and the same scene, seen on a picture kx times wider and ky times taller with the format in its
  // middle. Everything the engine measures against the frame shrinks by those, so nothing moves in space.
  // (kx and ky differ by a hair: the picture's size is rounded so the format sits on whole pixels.)
  const spreadShot = (shot, kx, ky) => ({
    ...shot, lens: shot.lens / ky, x: shot.x / kx, y: shot.y / ky, dof: shot.dof / ky, blurMax: shot.blurMax / ky,
    poolX: shot.poolX / kx, poolY: shot.poolY / ky, poolSize: shot.poolSize / ky,
    fieldX: shot.fieldX / ky, fieldY: shot.fieldY / ky, fieldSize: shot.fieldSize / ky, vignette: 0,
  });
  const inward = (share, k) => 0.5 + (share - 0.5) / k;
  const spreadType = (type, kx, ky) => ({
    spread: ky,
    lockup: type.lockup && { ...type.lockup, x: inward(type.lockup.x, kx), y: inward(type.lockup.y, ky), scale: type.lockup.scale / ky },
    texts: type.texts.map((t) => ({ ...t, x: inward(t.x, kx), y: inward(t.y, ky), size: t.size / ky })),
  });

  // want: { whole, ground, type, cast, glass, clip, grain, seesType, castMode, prefix, scale }.
  async function run(want) {
    const scene = state.scene, [fw, fh] = state.size;
    const width = fw * want.scale, height = fh * want.scale;
    const grain = want.grain ? scene.ground.grain : 0;
    const base = `${want.prefix || 'connect'}-${width}x${height}`;
    const files = [], notes = [];
    const add = async (label, bytes, clear, w = width, h = height) => { await say(`Saving ${label}…`); files.push({ name: `${base}-${label}.png`, bytes: await png(bytes, w, h, clear) }); };
    const glassStep = (label) => (part) => { progress.textContent = `Drawing ${label}: ${Math.round(part * 100)}%`; };
    await say('Getting the shape ready…');
    await E.loadForm(scene.glass.form);
    S.showColours(scene);
    const shot = S.shotOf(scene, width / height), clocks = S.clocksOf(scene), type = S.typeOf(scene);
    // With clipping off, a shape that reaches past the format is drawn on its own, larger picture.
    const spread = want.glass && !want.clip ? spreadOf(scene, width / height) : 1;
    const shapeInFrame = want.glass && spread === 1;
    let placement = null;
    try {
      E.setType(type);
      E.export.begin(shot, clocks, width, height);
      if (want.whole || (shapeInFrame && want.seesType)) {
        await E.export.glass(true, glassStep('the shape'));
        if (want.whole) await add('00-whole', E.export.read(LAYER.picture, shot.show, grain), false);
        if (shapeInFrame && want.seesType) await add('04-shape', E.export.read(LAYER.glass, [1, 1, 1, 1], grain), true);
      }
      if (shapeInFrame && !want.seesType) {
        await E.export.glass(false, glassStep('the shape without the text behind it'));
        await add('04-shape', E.export.read(LAYER.glass, [1, 1, 1, 1], grain), true);
      }
      if (want.ground) await add('01-background', E.export.read(LAYER.picture, [1, 0, 0, 0], grain), false);
      if (want.type) await add('02-text', E.export.read(LAYER.type, [1, 1, 1, 1], 0), true);
      if (want.cast) {
        const multiply = want.castMode === 'multiply';
        await add(multiply ? '03-shadow-and-light-multiply' : '03-shadow-and-light', E.export.read(multiply ? LAYER.castMultiply : LAYER.cast, [1, 1, 1, 1], 0), !multiply);
      }
      E.export.end();
      if (want.glass && spread > 1) {
        // The camera looks at a picture `spread` times the format, with the format in its middle. Only the part
        // that holds the shape (the window) is drawn and saved, so the file is tight round the shape.
        const [l, t, r, b] = S.glassBox(scene, width / height);
        const plan = (density) => {
          const frame = [Math.round(width * density), Math.round(height * density)];
          const picture = frame.map((side) => side + 2 * Math.ceil((side * (spread - 1)) / 2));
          const corner = [(picture[0] - frame[0]) / 2, (picture[1] - frame[1]) / 2];
          const pad = Math.ceil(frame[1] * (0.02 + (scene.focus.strength > 0 ? scene.focus.most / 1080 : 0)));
          const x0 = Math.max(0, Math.floor(corner[0] + l * frame[0] - pad)), y0 = Math.max(0, Math.floor(corner[1] + t * frame[1] - pad));
          const x1 = Math.min(picture[0], Math.ceil(corner[0] + r * frame[0] + pad)), y1 = Math.min(picture[1], Math.ceil(corner[1] + b * frame[1] + pad));
          return { density, frame, picture, corner, win: { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } };
        };
        // Fewer pixels only when the shape's own picture is past the size limits.
        const full = plan(1);
        const fit = Math.min(1, E.MAX_SIDE / Math.max(full.win.w, full.win.h), Math.sqrt(MAX_PIXELS / (full.win.w * full.win.h)), E.MAX_PICTURE / Math.max(...full.picture));
        const p = fit < 1 ? plan(fit) : full;
        const kx = p.picture[0] / p.frame[0], ky = p.picture[1] / p.frame[1];
        E.setType(spreadType(type, kx, ky));
        E.export.begin(spreadShot(shot, kx, ky), clocks, p.picture[0], p.picture[1], p.win);
        await E.export.glass(want.seesType, glassStep('the whole shape'));
        // Where it goes in Figma, in pixels of the exported frame.
        const at = { x: Math.round((p.win.x - p.corner[0]) / p.density), y: Math.round((p.win.y - p.corner[1]) / p.density), width: Math.round(p.win.w / p.density), height: Math.round(p.win.h / p.density) };
        await add(`04-shape-whole-x${at.x}-y${at.y}`, E.export.read(LAYER.glass, [1, 1, 1, 1], grain), true, p.win.w, p.win.h);
        placement = { ...at, drawnAt: [p.win.w, p.win.h] };
        notes.push(`The whole shape goes at X ${at.x}, Y ${at.y} in the ${width} x ${height} frame.${fit < 1 ? ` It was drawn at ${p.win.w} x ${p.win.h} px to stay within the size limit: set it to ${at.width} x ${at.height} px in Figma.` : ''}`);
      }
    } finally {
      E.export.end();
      view.draw(false);
    }
    files.sort((a, b) => a.name.localeCompare(b.name));
    if (files.length === 1) { download(new Blob([files[0].bytes], { type: 'image/png' }), files[0].name); return { files, notes }; }
    const layoutText = new TextEncoder().encode(JSON.stringify({ format: state.doc.format, size: [fw, fh], exported: [width, height], wholeShape: placement, layout: scene }, null, 2));
    download(zip([...files, { name: `${base}-layout.json`, bytes: layoutText }]), `${base}.zip`);
    return { files, notes };
  }

  // ---------------------------------------------------------------- the dialog
  let scale = 1;
  function listSizes() {
    const [fw, fh] = state.size;
    const fits = (k) => fw * k <= E.MAX_SIDE && fh * k <= E.MAX_SIDE && fw * fh * k * k <= MAX_PIXELS;
    if (!fits(scale)) scale = 1;
    sizes.replaceChildren(...SCALES.map((k) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.innerHTML = `${k}x<small>${fw * k} x ${fh * k} px${fits(k) ? '' : ', too large'}</small>`;
      button.disabled = !fits(k);
      button.setAttribute('aria-pressed', String(k === scale));
      button.addEventListener('click', () => { scale = k; listSizes(); });
      return button;
    }));
  }
  function open() {
    if (!form.prefix.value || form.prefix.dataset.auto === form.prefix.value) {
      form.prefix.value = `connect-${state.doc.format}`;
      form.prefix.dataset.auto = form.prefix.value;
    }
    progress.textContent = '';
    listSizes();
    dialog.showModal();
  }
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const want = {
      whole: form.whole.checked, ground: form.ground.checked, type: form.type.checked, cast: form.cast.checked, glass: form.glass.checked,
      clip: form.clip.checked, grain: form.grain.checked, seesType: form.seesType.checked, castMode: form.castMode.value,
      prefix: form.prefix.value.trim().replace(/[^\w.-]+/g, '-'), scale,
    };
    if (!(want.whole || want.ground || want.type || want.cast || want.glass)) { progress.textContent = 'Tick at least one thing to export.'; return; }
    go.disabled = true;
    try {
      const { files, notes } = await run(want);
      progress.textContent = [files.length === 1 ? `Saved ${files[0].name} to your downloads.` : `Saved ${files.length} PNG files as one zip in your downloads.`, ...notes].join(' ');
    } catch (error) {
      console.error('The export failed.', error);
      progress.textContent = `The export failed: ${error.message}`;
    } finally {
      go.disabled = false;
    }
  });
  document.getElementById('export-cancel').addEventListener('click', () => dialog.close());
  document.getElementById('open-export').addEventListener('click', open);

  C.exporter = { run, open, png, zip };
})();
