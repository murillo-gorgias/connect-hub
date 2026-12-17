// Concept reveal v2: the four passes, in the order they run. From the first reveal, which came from the glass lab
// (lab/shaders/passes.js, commit b43e8df). The light pass marches through a model, as the lab's does.
//   1. field:     the ground alone: its pale gradient, slow washes of colour and soft veils of light (the waves)
//   2. light:     what the glass casts on the ground (shadow, focused light, colour), as a multiplier
//   3. glass:     the symbol itself, traced through the glass. It bends the ground and the type behind it
//   4. composite: ground + type + glass, with focus blur, grain and the fade from white at the start
(function () {
  'use strict';
  const S = window.SHADERS_REVEAL;

  S.field = S.shape + S.noise + /* glsl */`
uniform vec3 uGround[3];      // light, mid, deep
uniform vec4 uPool;
uniform vec3 uWash[3];        // colours the ground drifts toward
uniform vec4 uWashShape;      // amount, scale along the flow, scale across it, speed
uniform vec4 uVeil;           // amount, fold strength, colour split, speed
uniform vec4 uVeilShape;      // scale along, scale across, share of fine lines, how far the veils wander
uniform vec4 uFieldFlow;      // angle of the flow; fan; how much the veils fade in the quiet zone; colour kept at their edges
uniform vec4 uQuiet;          // the quiet zone behind the lockup: centre and radii, in screen units
in vec2 vUv;
out vec4 fragColor;

float broadSlope(vec2 q, float t) {
  const float e = 0.03;
  vec3 a = vec3(q.x * uVeilShape.x - t, q.y * uVeilShape.y, t * 0.6);
  vec3 b = vec3(q.x * uVeilShape.x * 1.9 + 3.1, q.y * uVeilShape.y * 2.3 + t * 0.4, 5.0 - t * 0.8);
  float d = snoise(a + vec3(0.0, e * uVeilShape.y, 0.0)) - snoise(a - vec3(0.0, e * uVeilShape.y, 0.0));
  d += 0.45 * (snoise(b + vec3(0.0, e * uVeilShape.y * 2.3, 0.0)) - snoise(b - vec3(0.0, e * uVeilShape.y * 2.3, 0.0)));
  return d / (2.0 * e * uVeilShape.y * 3.0);
}
float fineSlope(vec2 q, float t) {
  const float e = 0.004;
  float f = uVeilShape.y * 8.5;
  vec3 a = vec3(q.x * uVeilShape.x * 0.7 + t * 0.5, q.y * f, t * 0.4 + 2.0);
  float d = snoise(a + vec3(0.0, e * f, 0.0)) - snoise(a - vec3(0.0, e * f, 0.0));
  return d / (2.0 * e * f * 3.0);
}
float gathered(vec2 q, float t, float fine) {
  float fold = uVeil.y * (broadSlope(q, t) + fine * fineSlope(q, t));
  return inversesqrt((1.0 + fold) * (1.0 + fold) + 0.05);
}

void main() {
  vec2 ndc = (vUv * 2.0 - 1.0) * uPool.w;
  vec2 p = ndc * vec2(uCam.z, 1.0);
  float k = length((ndc - uPool.xy) * vec2(1.0, 0.72)) / uPool.z;
  vec3 c = mix(uGround[0], uGround[1], smoothstep(0.1, 0.85, k));
  c = mix(c, uGround[2], smoothstep(0.7, 1.5, k));

  vec2 level = vec2(cos(uFieldFlow.x), sin(uFieldFlow.x));
  float turned = uFieldFlow.x + uFieldFlow.y * dot(p, vec2(-level.y, level.x));
  vec2 dir = vec2(cos(turned), sin(turned));
  vec2 q = vec2(dot(p, dir), dot(p, vec2(-dir.y, dir.x)));

  float tw = uClock.y * uWashShape.w;
  vec2 w = q * uWashShape.yz;
  float sway = snoise(vec3(w * 0.7 + 13.0, tw * 0.8));
  float cool = smoothstep(-0.35, 0.85, snoise(vec3(w.x - tw, w.y + 0.45 * sway, tw * 0.7)));
  float warm = smoothstep(-0.2, 0.9, snoise(vec3(w.x * 0.8 + tw * 0.6 + 21.0, w.y * 1.25 - 0.4 * sway + 8.0, tw * 0.9)));
  float third = smoothstep(0.0, 0.9, snoise(vec3(w.x * 1.3 - tw * 0.8 + 47.0, w.y * 1.6 + 0.3 * sway - 15.0, tw * 1.1)));
  c = mix(c, uWash[0], uWashShape.x * cool);
  c = mix(c, uWash[1], uWashShape.x * warm * (1.0 - 0.5 * cool));
  c = mix(c, uWash[2], uWashShape.x * 0.7 * third);

  float lit = 1.0;
  if (uVeil.x > 0.0) {
    float tv = uClock.y * uVeil.w;
    vec2 v = q;
    v.y += uVeilShape.w * snoise(vec3(q.x * 0.3 + 31.0, q.y * 0.24, tv * 0.5));
    float fine = uVeilShape.z * smoothstep(-0.1, 0.7, snoise(vec3(v.x * uVeilShape.x * 0.6 - tv * 0.3, v.y * uVeilShape.y * 0.9 + 4.0, tv * 0.3)));
    float red = gathered(v - vec2(0.0, uVeil.z), tv, fine), blue = gathered(v + vec2(0.0, uVeil.z), tv, fine);
    vec3 light = vec3(red, 0.5 * (red + blue), blue);
    float calm = mix(1.0 - uFieldFlow.z, 1.0, smoothstep(0.55, 1.7, length((ndc - uQuiet.xy) / uQuiet.zw)));
    lit = light.g;
    c *= pow(mix(vec3(lit), light, uFieldFlow.w), vec3(uVeil.x * calm));
  }
  fragColor = vec4(c, lit);
}
`;

  S.light = S.shape + S.noise + S.dye + /* glsl */`
uniform vec4 uPool;
uniform vec3 uBoxLo, uBoxHi;  // the shape's bounding box, in object space
uniform vec3 uLightDir;       // world direction the light travels
uniform vec4 uShadow;         // strength, sharpest penumbra, penumbra gained per unit of distance, focused light
uniform float uSpill;
in vec2 vUv;
out vec4 fragColor;

void main() {
  vec2 ndc = (vUv * 2.0 - 1.0) * uPool.w;
  vec3 onGround = vec3(ndc * vec2(uCam.z, 1.0) * uCam.y * (uCam.x + uCam.w), -uCam.w);
  vec3 g = uRotT * (onGround - uOffset), l = uRotT * uLightDir;
  float reach;
  vec3 p;
  vec2 s;
  if (uMorph.x > 0.999) {
    // The flat symbol: walk from the ground toward the light until the symbol's own plane.
    reach = g.z / l.z;
    p = g - l * reach;
    s = shape(p.xy);
  } else {
    // A model has depth: march toward the light and keep the point where the ray passes closest to the glass.
    vec3 toward = -l;
    vec3 t0 = (uBoxLo - g) / toward, t1 = (uBoxHi - g) / toward;
    float near = max(max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z)), 0.0);
    float far = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z));
    float best = 1e3, at = near, t = near;
    if (near < far) {
      for (int i = 0; i < 40; i++) {
        float d = sdGlass(g + toward * t);
        if (d < best) { best = d; at = t; }
        t += max(d * 0.9, 0.012);
        if (t > far) break;
      }
    }
    reach = at;
    p = g + toward * at;
    s = vec2(best, flowAxis(p));
  }
  float pen = uShadow.y + max(reach, 0.0) * uShadow.z;
  float covered = 1.0 - smoothstep(-pen, pen, s.x);
  float middle = smoothstep(-0.015, -0.085, s.x);
  float shade = covered * (1.0 - 0.8 * middle);
  vec3 m = vec3(1.0 - uShadow.x * shade);
  if (covered > 0.002) {
    vec4 dy = dye(p, s.y, 0.0);
    m *= mix(vec3(1.0), mix(vec3(1.0), dy.rgb, 0.85), covered * dy.a * uSpill);
    m += uShadow.w * middle * covered * mix(vec3(1.0), dy.rgb, dy.a * 0.6);
  }
  fragColor = vec4(m, 1.0);
}
`;

  S.glass = S.shape + S.noise + S.dye + S.env + S.ground + S.type + /* glsl */`
uniform vec2 uRes;            // this buffer's size in pixels
uniform vec3 uBoxLo, uBoxHi;  // the shape's bounding box, in object space
uniform vec4 uGlass;          // index of refraction, dispersion, haze, clear shell before the dye starts
uniform vec3 uGlassTint, uMilkColor;
uniform vec3 uInk;            // how much the dye absorbs, how much it glows, how softly it starts
uniform vec2 uFilm;           // strength and band count of the thin film on the surface
in vec2 vUv;
out vec4 fragColor;

vec3 seen(vec3 from, vec3 d) {
  vec3 e = env(d, 1.0);
  if (d.z > -0.02) return e;
  vec3 hit = from + d * ((-uCam.w - from.z) / d.z);
  vec2 ndc = hit.xy / ((uCam.x + uCam.w) * uCam.y * vec2(uCam.z, 1.0));
  return mix(e, groundBehind(ndc, 1.0), smoothstep(0.02, 0.22, -d.z));
}

vec3 shade(vec3 ro, vec3 rd, float t) {
  mat3 toWorld = transpose(uRotT);
  vec3 p = ro + rd * t, n = normalAt(p);
  float cosIn = clamp(-dot(rd, n), 0.0, 1.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - cosIn, 5.0);
  float footprint = t * uCam.y * 2.0 / uRes.y;
  vec3 tx = normalize(abs(n.z) < 0.9 ? cross(n, vec3(0.0, 0.0, 1.0)) : cross(n, vec3(1.0, 0.0, 0.0)));
  vec3 ty = cross(n, tx);
  float turn = max(length(normalAt(p + tx * footprint * 1.5) - n), length(normalAt(p + ty * footprint * 1.5) - n)) / 1.5;
  vec3 mirrored = env(toWorld * reflect(rd, n), clamp(turn * 9.0, 0.0, 1.0));
  vec3 film = 0.5 + 0.5 * cos(6.2831853 * (uFilm.y * cosIn + vec3(0.0, 0.33, 0.67)));
  mirrored *= mix(vec3(1.0), film * 1.25, uFilm.x);

  vec3 dir = refract(rd, n, 1.0 / uGlass.x);
  vec3 pos = p - n * 0.004;
  vec3 absorbed = vec3(0.0), glow = vec3(0.0);
  vec3 out_ = n;
  float path = 0.0, bounces = 0.0;
  float jitter = ign(gl_FragCoord.xy);
  for (int bounce = 0; bounce < 3; bounce++) {
    float len = 0.0;
    for (int i = 0; i < 30; i++) {
      float d = -sdGlass(pos + dir * len);
      if (d < 0.0008 && len > 0.006) break;
      len += max(d, 0.004);
    }
    int steps = bounce == 0 ? 9 : 4;
    float dt = len / float(steps);
    for (int i = 0; i < steps; i++) {
      vec3 x = pos + dir * (float(i) + jitter) * dt;
      float core = smoothstep(uGlass.w, uGlass.w + uInk.z, -sdGlass(x));
      if (core > 0.001) {
        vec4 dy = dye(x, flowAxis(x), 1.0);
        absorbed += (1.0 - dy.rgb) * core * dy.a * dt;
        glow += dy.rgb * core * dy.a * dt;
      }
    }
    path += len;
    pos += dir * len;
    out_ = normalAt(pos);
    vec3 leaving = refract(dir, -out_, uGlass.x);
    if (dot(leaving, leaving) > 1e-4 || bounce == 2) break;
    dir = reflect(dir, -out_);
    pos -= out_ * 0.004;
    bounces += 1.0;
  }

  vec3 from = toWorld * pos + uOffset;
  vec3 through = vec3(0.0);
  for (int k = 0; k < 3; k++) {
    vec3 leaving = refract(dir, -out_, uGlass.x + (float(k) - 1.0) * uGlass.y);
    if (dot(leaving, leaving) < 1e-4) leaving = reflect(dir, -out_);
    through[k] = seen(from, toWorld * leaving)[k];
  }
  float cosOut = clamp(dot(dir, out_), 0.0, 1.0);
  float inner = 0.04 + 0.96 * pow(1.0 - cosOut, 5.0);
  through = mix(through, env(toWorld * reflect(dir, -out_), 1.0), inner * 0.5);

  vec3 body = through * exp(-absorbed * uInk.x) * exp(-uGlassTint * path);
  body = mix(body, uMilkColor, 1.0 - exp(-uGlass.z * path * (1.0 + 5.0 * bounces)));
  body += glow * uInk.y;
  vec3 c = mix(body, mirrored, fresnel);
  vec3 over = max(c - 0.82, 0.0);
  return min(c, 0.82) + 0.2 * (1.0 - exp(-over / 0.2));
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 roW = vec3(0.0, 0.0, uCam.x);
  vec3 rdW = normalize(vec3(ndc * vec2(uCam.z, 1.0) * uCam.y, -1.0));
  vec3 ro = uRotT * (roW - uOffset), rd = uRotT * rdW;
  vec3 t0 = (uBoxLo - ro) / rd, t1 = (uBoxHi - ro) / rd;
  float tNear = max(max(min(t0.x, t1.x), min(t0.y, t1.y)), min(t0.z, t1.z));
  float tFar = min(min(max(t0.x, t1.x), max(t0.y, t1.y)), max(t0.z, t1.z));
  fragColor = vec4(0.0);
  if (tNear > tFar || tFar < 0.0) return;

  float t = max(tNear, 0.0), closest = 1e9, tClosest = t;
  bool hit = false;
  for (int i = 0; i < 110; i++) {
    float d = sdGlass(ro + rd * t);
    if (d < closest) { closest = d; tClosest = t; }
    if (d < 0.0005) { hit = true; break; }
    t += d * 0.92;
    if (t > tFar) break;
  }
  float pixel = tClosest * uCam.y * 2.0 / uRes.y;
  float alpha = hit ? 1.0 : 1.0 - smoothstep(0.0, pixel * 1.3, closest);
  if (alpha <= 0.002) return;
  fragColor = vec4(shade(ro, rd, hit ? t : tClosest) * alpha, alpha);
}
`;

  S.composite = S.shape + S.noise + S.dye + S.ground + S.type + /* glsl */`
uniform sampler2D uGlassTex;
uniform vec4 uDof;            // focus shift, blur per unit of depth, most blur (pixels at 1080 high), glass buffer size over output size
uniform vec3 uFinish;         // grain, vignette, unused
uniform vec4 uFade;           // a flat colour over everything (linear rgb) and how much of it
in vec2 vUv;
out vec4 fragColor;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

// The glass at this pixel, blurred by focus. blur is in output pixels. Wide blurs read a smaller copy of the glass,
// so forty samples still make a smooth disc.
vec4 focused(sampler2D tex, float blur) {
  // An explicit level: inside a branch the GPU cannot tell which copy to read, and picked a blurred one
  // along the edge of the branch, drawing a line across the screen.
  if (blur < 0.6) return textureLod(tex, vUv, 0.0);
  // No glass anywhere near this pixel (a 32x smaller copy is empty here): nothing to blur.
  if (blur < 14.0 && textureLod(tex, vUv, 5.0).a < 1e-4) return vec4(0.0);
  float lod = max(0.0, log2(blur * uDof.w / 5.0));
  float turn = ign(gl_FragCoord.xy) * 6.2831853;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 40; i++) {
    float r = sqrt((float(i) + 0.5) / 40.0);
    float a = float(i) * 2.39996323 + turn;
    sum += textureLod(tex, vUv + vec2(cos(a), sin(a)) * r * blur / uOut, lod);
  }
  return sum / 40.0;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec3 roW = vec3(0.0, 0.0, uCam.x);
  vec3 rdW = normalize(vec3(ndc * vec2(uCam.z, 1.0) * uCam.y, -1.0));
  vec3 facing = vec3(uRotT[0].z, uRotT[1].z, uRotT[2].z);
  // Where this pixel's ray meets the symbol's plane. Rays that run along the plane (or meet it behind the camera)
  // count as far: dividing by almost zero there drew a dashed line across the whole screen.
  float denom = dot(rdW, facing);
  float along = abs(denom) > 1e-4 ? dot(uOffset - roW, facing) / denom : -1.0;
  float depth = along > 0.0 ? clamp(-rdW.z * along, 0.2, uCam.x * 3.0) : uCam.x * 3.0;
  float focus = uCam.x - uOffset.z + uDof.x;
  float blur = clamp(abs(depth - focus) * uDof.y, 0.0, uDof.z) * uOut.y / 1080.0;
  vec4 g = focused(uGlassTex, blur);
  float grain = (hash(gl_FragCoord.xy + floor(uTime * 12.0) * 7.31) - 0.5) * uFinish.x;

  vec3 c = groundAt(ndc);
  c = c * (1.0 - g.a) + g.rgb;
  c *= 1.0 - uFinish.y * smoothstep(0.6, 1.5, length(ndc * vec2(0.9, 1.0)));
  c = mix(c, uFade.rgb, uFade.a);
  fragColor = vec4(toSrgb(clamp(c, 0.0, 1.0)) + grain, 1.0);
}
`;
})();
