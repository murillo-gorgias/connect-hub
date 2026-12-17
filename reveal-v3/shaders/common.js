// Concept reveal v2: GLSL shared by the passes. From the first reveal (../reveal/shaders/common.js), which came from
// the glass lab (lab/shaders/common.js, commit b43e8df). Changed from the lab:
//  - the glass is a blend of the flat Gorgias symbol and up to two city models (the lab's 3D models), so one shape
//    can flow into the next; no export views
//  - clocks instead of time x speed, so the page can speed the colour up and slow it down without a jump
//  - the type (logo, "Connect", the city words) sits on the ground, so the glass bends it
//  - a light that writes the title in, and a key light the pointer can move
// Spaces: world has the camera at (0, 0, distance) looking down -z; the ground is the plane z = -gap.
// "ndc" is a screen position from -1 to 1 (y up).
(function () {
  'use strict';
  const S = (window.SHADERS_REVEAL = window.SHADERS_REVEAL || {});

  S.shape = /* glsl */`
uniform sampler2D uShape;     // the Gorgias symbol, flat. r: distance to the edge of the bars (negative inside). g: 1 in horizontal bars, 0 in vertical ones
uniform vec2 uSdfOrigin, uSdfExtent;
uniform sampler3D uVolA, uVolB; // up to two city models, as 3D distance fields in world units
uniform vec3 uVolAOrigin, uVolAExtent, uVolBOrigin, uVolBExtent;
uniform vec4 uMorph;          // how much of the glass is the symbol, model A and model B (they add up to 1); how far it swells while it changes
uniform vec4 uMorphLod;       // how soft each shape is read while the glass changes: a level of the symbol's, model A's and model B's blurred copies
uniform vec4 uMorphFlow;      // colour direction in model A and in model B (1 sideways, 0 upright); normal step; unused
uniform vec3 uProfile;        // half depth, edge radius, swell of the faces
uniform vec4 uClock;          // seconds on four clocks: colour in the glass, ground, ink, the turning light
uniform float uTime;          // plain seconds, for the grain
uniform mat3 uRotT;           // world to object rotation
uniform vec3 uOffset;         // the symbol's centre in world space
uniform vec4 uCam;            // distance, tan(half fov), aspect, gap to the ground

// Every read names its level: the shapes have blurred copies (mipmaps), and an automatic pick would blur at random.
vec2 shape(vec2 p) {
  vec2 uv = (p - uSdfOrigin) / uSdfExtent;
  vec2 q = clamp(uv, 0.0, 1.0);
  vec2 s = textureLod(uShape, q, uMorphLod.x).rg;
  s.x += length((uv - q) * uSdfExtent);
  return s;
}
// The 2D outline pushed out to a slab with rounded edges. The faces swell a little, like cast glass.
float slab(float d2, float z) {
  float hd = uProfile.x + uProfile.z * smoothstep(0.0, 0.09, -d2);
  vec2 w = vec2(d2, abs(z) - hd) + uProfile.y;
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - uProfile.y;
}
float volume(sampler3D vol, vec3 origin, vec3 extent, vec3 p, float lod) {
  vec3 uv = (p - origin) / extent;
  vec3 q = clamp(uv, 0.0, 1.0);
  return textureLod(vol, q, lod).r + length((uv - q) * extent);
}
// A model's distance read through a smooth curve across neighbouring cells (a cubic B-spline, in eight reads).
// Plain reads change direction at every cell wall, which shows as speckle where glass bends light hardest.
float bspline(sampler3D vol, vec3 q) {
  vec3 size = vec3(textureSize(vol, 0));
  vec3 c = q * size - 0.5;
  vec3 f = fract(c);
  c -= f;
  vec3 f2 = f * f, f3 = f2 * f;
  vec3 w0 = (1.0 - 3.0 * f + 3.0 * f2 - f3) / 6.0, w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec3 w2 = (1.0 + 3.0 * f + 3.0 * f2 - 3.0 * f3) / 6.0, w3 = f3 / 6.0;
  vec3 g0 = w0 + w1, g1 = w2 + w3;
  vec3 h0 = (c - 0.5 + w1 / g0) / size, h1 = (c + 1.5 + w3 / g1) / size;
  float lo = mix(mix(textureLod(vol, vec3(h1.x, h1.y, h0.z), 0.0).r, textureLod(vol, vec3(h0.x, h1.y, h0.z), 0.0).r, g0.x),
                 mix(textureLod(vol, vec3(h1.x, h0.y, h0.z), 0.0).r, textureLod(vol, vec3(h0.x, h0.y, h0.z), 0.0).r, g0.x), g0.y);
  float hi = mix(mix(textureLod(vol, vec3(h1.x, h1.y, h1.z), 0.0).r, textureLod(vol, vec3(h0.x, h1.y, h1.z), 0.0).r, g0.x),
                 mix(textureLod(vol, vec3(h1.x, h0.y, h1.z), 0.0).r, textureLod(vol, vec3(h0.x, h0.y, h1.z), 0.0).r, g0.x), g0.y);
  return mix(hi, lo, g0.z);
}
// Sharp, the smooth curve; while the glass changes, the blurred copy takes over.
float volumeSmooth(sampler3D vol, vec3 origin, vec3 extent, vec3 p, float lod) {
  vec3 uv = (p - origin) / extent;
  vec3 q = clamp(uv, 0.0, 1.0);
  float outside = length((uv - q) * extent);
  if (lod >= 1.0) return textureLod(vol, q, lod).r + outside;
  float d = bspline(vol, q);
  if (lod > 0.0) d = mix(d, textureLod(vol, q, lod).r, lod);
  return d + outside;
}
// The glass: a blend of the symbol's and the models' distances. A blend of distances is a shape halfway between them.
float sdGlass(vec3 p) {
  float d = 0.0;
  if (uMorph.x > 0.0) d += uMorph.x * slab(shape(p.xy).x, p.z);
  if (uMorph.y > 0.0) d += uMorph.y * volume(uVolA, uVolAOrigin, uVolAExtent, p, uMorphLod.y);
  if (uMorph.z > 0.0) d += uMorph.z * volume(uVolB, uVolBOrigin, uVolBExtent, p, uMorphLod.z);
  return d - uMorph.w;
}
// Used only to find which way the surface faces.
float sdFacing(vec3 p) {
  float d = 0.0;
  if (uMorph.x > 0.0) d += uMorph.x * slab(shape(p.xy).x, p.z);
  if (uMorph.y > 0.0) d += uMorph.y * volumeSmooth(uVolA, uVolAOrigin, uVolAExtent, p, uMorphLod.y);
  if (uMorph.z > 0.0) d += uMorph.z * volumeSmooth(uVolB, uVolBOrigin, uVolBExtent, p, uMorphLod.z);
  return d - uMorph.w;
}
// Which way the colour runs: along the bars of the symbol, or one direction per model.
float flowAxis(vec3 p) {
  float f = uMorph.y * uMorphFlow.x + uMorph.z * uMorphFlow.y;
  if (uMorph.x > 0.0) f += uMorph.x * shape(p.xy).y;
  return f;
}
vec3 normalAt(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  float e = uMorphFlow.z;
  return normalize(k.xyy * sdFacing(p + k.xyy * e) + k.yyx * sdFacing(p + k.yyx * e) +
                   k.yxy * sdFacing(p + k.yxy * e) + k.xxx * sdFacing(p + k.xxx * e));
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
vec3 toSrgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
`;

  // Simplex noise by Ian McEwan, Ashima Arts (MIT licence).
  S.noise = /* glsl */`
vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec4 permute(vec4 x) { return mod289(((x * 34.0) + 10.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0); const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy)); vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz); vec3 l = 1.0 - g; vec3 i1 = min(g.xyz, l.zxy); vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx; vec3 x2 = x0 - i2 + C.yyy; vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 0.142857142857; vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z); vec4 x_ = floor(j * ns.z); vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy; vec4 y = y_ * ns.x + ns.yyyy; vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy); vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0; vec4 s1 = floor(b1) * 2.0 + 1.0; vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy; vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x); vec3 p1 = vec3(a0.zw, h.y); vec3 p2 = vec3(a1.xy, h.z); vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0); m = m * m;
  return 105.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
`;

  // The colour inside the glass. Ribbons of dye run along each bar, clockwise round both squares,
  // and wander from side to side as they go. Warm colour sits in the inner square, cool in the outer one.
  S.dye = /* glsl */`
uniform vec3 uPal[6];
uniform vec3 uFlow;           // scale along a bar, across it, through its depth
uniform vec4 uDye;            // coverage, ribbon contrast, warm zone radius, zone scale
uniform vec2 uCurl;           // how far the ribbons fold, along and across a bar
uniform float uHueSplit;      // how far neighbouring ribbons differ in hue

vec3 palette(float h) {
  h = clamp(h, 0.0, 1.0) * 5.0;
  vec3 c = mix(uPal[0], uPal[1], smoothstep(0.0, 1.0, h));
  c = mix(c, uPal[2], smoothstep(1.0, 2.0, h));
  c = mix(c, uPal[3], smoothstep(2.0, 3.0, h));
  c = mix(c, uPal[4], smoothstep(3.0, 4.0, h));
  return mix(c, uPal[5], smoothstep(4.0, 5.0, h));
}
float ribbons(vec3 q, float t, float detail) {
  float n = snoise(q + vec3(0.0, 0.0, t * 1.9));
  if (detail > 0.5) n = n * 0.66 + 0.34 * snoise(q * vec3(2.1, 2.9, 1.6) + vec3(5.2, 1.3, -t * 2.6));
  return n;
}
vec2 curl(float u, float v, float z, float t) {
  return vec2(snoise(vec3(u * 1.7, v * 3.4, z * 1.5 + t * 1.3)), snoise(vec3(u * 1.7 + 31.0, v * 3.4 - 17.0, z * 1.5 - t * 1.3)));
}
// x: object space. wH: 1 in horizontal bars, 0 in vertical ones. Returns the dye's colour and amount.
vec4 dye(vec3 x, float wH, float detail) {
  float t = uClock.x;
  float dirH = mix(-1.0, 1.0, smoothstep(-0.14, 0.14, x.y - 0.1));
  float dirV = mix(1.0, -1.0, smoothstep(-0.14, 0.14, x.x));
  float n = 0.0;
  if (wH > 0.01) {
    float u = x.x - dirH * t;
    vec2 c = curl(u, x.y, x.z, t) * uCurl;
    n += wH * ribbons(vec3((u + c.x) * uFlow.x, (x.y + c.y) * uFlow.y, x.z * uFlow.z), t, detail);
  }
  if (wH < 0.99) {
    float u = x.y - dirV * t;
    vec2 c = curl(u + 5.0, x.x, x.z, t) * uCurl;
    n += (1.0 - wH) * ribbons(vec3((u + c.x) * uFlow.x, (x.x + c.y) * uFlow.y, x.z * uFlow.z + 3.3), t, detail);
  }
  float wash = snoise(vec3(x.xy * uDye.w + vec2(t * 0.9, -t * 0.7), x.z * 0.8 + t * 1.1) + 11.0);
  float edge = mix(0.6, -0.6, uDye.x);
  float zone = smoothstep(edge - 0.3, edge + 0.3, wash);
  float amount = zone * mix(1.0 - uDye.y, 1.0, smoothstep(-0.18, 0.42, n));
  float r = length(x.xy - vec2(0.0, 0.094));
  float warm = smoothstep(uDye.z + 0.36, uDye.z - 0.24, r);
  float hue = mix(0.15, 0.74, warm) + 0.27 * snoise(vec3(x.xy * 0.55, t * 1.5) + 23.0) + uHueSplit * n;
  return vec4(palette(hue), amount);
}
`;

  // The studio the glass reflects. The key light follows the pointer a little; the thin turning line
  // runs on its own clock, which the pointer also nudges, so glints travel along the bevels as the hand moves.
  S.env = /* glsl */`
uniform vec3 uEnvSky, uEnvFloor, uEnvFlag;
uniform vec4 uLights;         // key, strips, rim, sweep
uniform vec3 uKeyDir;         // where the key light sits

float softbox(vec3 d, vec3 at, float size, float edge) { return smoothstep(cos(size + edge), cos(size), dot(d, normalize(at))); }
float band(float x, float lo, float hi, float edge) { return smoothstep(lo - edge, lo, x) * (1.0 - smoothstep(hi, hi + edge, x)); }
vec3 env(vec3 d, float soft) {
  vec3 c = mix(uEnvFloor, uEnvSky, smoothstep(-0.7, 0.6, d.y));
  c = mix(c, uEnvFlag, smoothstep(0.4, 0.95, abs(d.x)) * 0.85);
  float front = smoothstep(-0.25, 0.3, d.z);
  float e = 0.03 + 0.16 * soft, dim = 1.0 - 0.55 * soft;
  c += uLights.x * softbox(d, uKeyDir, 0.3, 0.42);
  c += uLights.y * dim * band(d.y, 0.7, 0.78, e) * band(d.x, -0.7, 0.5, 0.25) * front;
  c += uLights.y * dim * 0.85 * band(d.x, -0.86, -0.79, e) * band(d.y, -0.45, 0.6, 0.25) * front;
  c += uLights.y * dim * 0.5 * band(d.y, -0.82, -0.7, e + 0.02) * front;
  c += uLights.z * dim * softbox(d, vec3(0.8, 0.3, -0.5), 0.16, 0.08 + 0.2 * soft);
  float a = uClock.w;
  vec3 turn = normalize(vec3(cos(a), 0.32, sin(a)));
  c += uLights.w * (1.0 - soft) * (1.0 - smoothstep(0.0, 0.022, abs(dot(d, turn)))) * smoothstep(-0.2, 0.5, d.y + d.z);
  return c;
}
`;

  // The ground behind the glass: the field pass's picture of it, and the light and shadow the glass casts.
  S.ground = /* glsl */`
uniform sampler2D uWallTex;   // what the glass casts, as a multiplier (drawn by the light pass)
uniform sampler2D uGroundTex; // the ground alone (drawn by the field pass). Alpha: the veils' light
uniform vec3 uRoom;
uniform vec4 uPool;           // centre of the light pool, its radius, and how far the field and light passes reach past the frame
uniform float uHalo;

vec3 paper(vec2 ndc, float lod) {
  vec3 c = textureLod(uGroundTex, ndc / (2.0 * uPool.w) + 0.5, lod).rgb;
  return mix(c, uRoom, smoothstep(1.0, 2.1, max(abs(ndc.x), abs(ndc.y))));
}
vec3 thrown(vec2 ndc, float lod) {
  vec2 uv = ndc / (2.0 * uPool.w) + 0.5;
  vec2 e = smoothstep(vec2(0.0), vec2(0.04), uv) * smoothstep(vec2(0.0), vec2(0.04), 1.0 - uv);
  return mix(vec3(1.0), textureLod(uWallTex, uv, lod).rgb, e.x * e.y);
}
vec3 thrownWithHalo(vec2 ndc, float lod) {
  return thrown(ndc, lod) * mix(vec3(1.0), thrown(ndc, 4.5), uHalo);
}
vec4 layerAt(sampler2D layer, vec2 ndc, float lod) {
  vec2 uv = ndc * 0.5 + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
  return textureLod(layer, uv, lod);
}
`;

  // The type, printed on the ground: the Gorgias logo, "Connect", and one large word per chapter (the cities).
  // The glass pass reads it too, so the glass bends the letters it crosses.
  S.type = /* glsl */`
uniform sampler2D uText;      // the logo, in its own colour. Premultiplied
uniform sampler2D uTitle;     // "Connect", as coverage in red
uniform sampler2D uWordA;     // the chapter word leaving, as coverage in red
uniform sampler2D uWordB;     // the chapter word arriving
uniform vec3 uTitleInk;       // the ink at the middle of a word
uniform vec3 uTitleInkEnds[2];
uniform vec2 uTitleSpan;      // where "Connect" starts and ends across the frame, -1 to 1
uniform vec4 uTitleFlow;      // colour inside the ink: amount, scale along, scale across, speed
uniform vec4 uTitleLight;     // how deep the colours are, how much the veils lift them
uniform vec4 uTitleRim;       // toward the light, in pixels (x, y); strength of the lit edge; how much of the palette it takes
uniform vec2 uTitleHue;
uniform vec2 uOut;            // output size in pixels
uniform vec4 uLockup;         // logo opacity, title opacity, where the writing light is along the word (0 to 1), how bright it is
uniform vec4 uLockupShift;    // the lockup's shift (ndc x, y), the logo's own rise
uniform vec4 uWords;          // word A opacity, word B opacity, word A blur (mip level), word B blur
uniform vec2 uWordZoom;       // word A and word B scale about the centre
uniform vec2 uWordSpan;       // where the chapter words start and end, for the ink gradient

vec3 inkGradient(vec2 ndc, vec2 span) {
  float across = clamp((ndc.x - span.x) / max(span.y - span.x, 1e-4), 0.0, 1.0);
  return across < 0.5 ? mix(uTitleInkEnds[0], uTitleInk, across * 2.0) : mix(uTitleInk, uTitleInkEnds[1], across * 2.0 - 1.0);
}
// The ink with its slow current of deep colour. tone, amount and lifted come back for the lit edge.
vec3 inkAt(vec2 ndc, vec2 span, out vec3 tone, out float amount, out float lifted) {
  vec3 ink = inkGradient(ndc, span);
  vec2 p = ndc * vec2(uCam.z, 1.0);
  float t = uClock.z * uTitleFlow.w;
  vec2 q = p * uTitleFlow.yz;
  float bend = snoise(vec3(q * 0.6 + 7.0, t * 0.7));
  float n = snoise(vec3(q.x - t, q.y + 0.35 * bend, t * 0.5));
  float n2 = snoise(vec3(q.x * 2.3 - t * 1.7 + 9.0, q.y * 2.1 - 0.2 * bend, t * 0.9));
  amount = smoothstep(-0.3, 0.85, 0.72 * n + 0.28 * n2);
  float hue = uTitleHue.x + uTitleHue.y * snoise(vec3(q * 0.45 + 40.0, t * 0.6)) + 0.1 * n2;
  tone = palette(hue);
  vec3 deep = pow(tone, vec3(uTitleLight.x));
  float veil = textureLod(uGroundTex, ndc / (2.0 * uPool.w) + 0.5, 0.0).a;
  lifted = uTitleLight.y * smoothstep(1.0, 2.4, veil);
  return ink + deep * uTitleFlow.x * (amount + lifted * (0.35 + amount));
}
// The light that writes "Connect" in. x: how much is written here. y: the bright front. z: how fresh the ink is.
vec3 writing(vec2 ndc) {
  float across = (ndc.x - uTitleSpan.x) / max(uTitleSpan.y - uTitleSpan.x, 1e-4);
  float wobble = 0.03 * snoise(vec3(ndc * vec2(uCam.z, 1.0) * vec2(2.0, 7.0), uClock.z * 0.6));
  float d = across + wobble - uLockup.z;
  float written = 1.0 - smoothstep(-0.06, 0.012, d);
  float front = exp(-d * d / 0.0028) * uLockup.w;
  float fresh = smoothstep(-0.34, 0.0, d) * uLockup.w;
  return vec3(written, front, fresh);
}
float wordCoverage(vec2 ndc, float lodShift) {
  float a = uWords.x > 0.001 ? layerAt(uWordA, ndc / uWordZoom.x, uWords.z + lodShift).r * uWords.x : 0.0;
  float b = uWords.y > 0.001 ? layerAt(uWordB, ndc / uWordZoom.y, uWords.w + lodShift).r * uWords.y : 0.0;
  return 1.0 - (1.0 - a) * (1.0 - b);
}
// The type over the ground colour c. full: 1 for the camera's own view (moving ink, lit edges, the writing light),
// 0 for what the glass sees through itself, where plain ink is enough.
vec3 typeOver(vec3 c, vec2 ndc, float lod, float full) {
  vec2 lock = ndc - uLockupShift.xy;
  if (uLockup.x > 0.001) {
    vec4 logo = layerAt(uText, lock - vec2(0.0, uLockupShift.z), lod) * uLockup.x;
    c = c * (1.0 - logo.a) + logo.rgb;
  }
  if (uLockup.y > 0.001) {
    float cover = layerAt(uTitle, lock, lod).r;
    if (cover > 0.001) {
      vec3 w = writing(lock);
      float a = cover * uLockup.y * w.x;
      vec3 ink;
      if (full > 0.5) {
        vec3 tone; float amount, lifted;
        ink = inkAt(lock, uTitleSpan, tone, amount, lifted);
        vec2 uv = lock * 0.5 + 0.5, step_ = uTitleRim.xy / uOut;
        float edge = 1.0 - 0.5 * (texture(uTitle, uv + step_).r + texture(uTitle, uv + 2.0 * step_).r);
        ink += mix(vec3(0.75), tone, uTitleRim.w) * uTitleRim.z * edge * (0.3 + 0.4 * amount + lifted);
        // Fresh ink is still full of the light that wrote it: bright palette colour, deepening as it dries.
        vec3 bright = mix(tone, vec3(1.0), 0.35);
        ink = mix(ink, bright, 0.75 * w.z);
      } else {
        ink = inkGradient(lock, uTitleSpan);
      }
      c = mix(c, ink, a);
      if (full > 0.5) c += palette(0.25 + 0.5 * clamp((lock.x - uTitleSpan.x) / (uTitleSpan.y - uTitleSpan.x), 0.0, 1.0)) * cover * uLockup.y * w.y * 1.1;
    }
  }
  if (uWords.x + uWords.y > 0.001) {
    float cover = wordCoverage(ndc, lod);
    if (cover > 0.001) {
      vec3 ink;
      if (full > 0.5) { vec3 tone; float amount, lifted; ink = inkAt(ndc, uWordSpan, tone, amount, lifted); }
      else ink = inkGradient(ndc, uWordSpan);
      c = mix(c, ink, cover);
    }
  }
  return c;
}
// The ground as the glass sees it, type included.
vec3 groundBehind(vec2 ndc, float lod) {
  return typeOver(paper(ndc, lod), ndc, lod, 0.0) * thrownWithHalo(ndc, lod);
}
// The ground as the camera sees it.
vec3 groundAt(vec2 ndc) {
  return typeOver(paper(ndc, 0.0), ndc, 0.0, 1.0) * thrownWithHalo(ndc, 0.0);
}
`;
})();
