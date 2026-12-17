// Design canvas: the two passes that differ from reveal v3 (../reveal-v3/shaders/passes.js). Classic script, after it.
//   field:     as reveal v3, plus a shift and a size for the washes and the streaks of light (uFieldShift)
//   composite: as reveal v3, plus layers that can be hidden (uShow) and drawn alone with their own transparency (uLayer)
// The light and glass passes are reveal v3's, unchanged.
(function () {
  'use strict';
  const S = window.SHADERS_REVEAL;

  S.canvasField = S.shape + S.noise + /* glsl */`
uniform vec3 uGround[3];      // light, mid, deep
uniform vec4 uPool;
uniform vec3 uWash[3];        // colours the ground drifts toward
uniform vec4 uWashShape;      // amount, scale along the flow, scale across it, speed
uniform vec4 uVeil;           // amount, fold strength, colour split, speed
uniform vec4 uVeilShape;      // scale along, scale across, share of fine lines, how far the veils wander
uniform vec4 uFieldFlow;      // angle of the flow; fan; how much the veils fade in the quiet zone; colour kept at their edges
uniform vec4 uQuiet;          // the quiet zone behind the lockup: centre and radii, in screen units
uniform vec3 uFieldShift;     // CANVAS: the pattern's shift (x, y, in half frame heights) and its size (1 is reveal v3's)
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
  float k = length((ndc - uPool.xy) * vec2(1.0, 0.72)) / uPool.z;
  vec3 c = mix(uGround[0], uGround[1], smoothstep(0.1, 0.85, k));
  c = mix(c, uGround[2], smoothstep(0.7, 1.5, k));

  vec2 p = (ndc * vec2(uCam.z, 1.0) - uFieldShift.xy) / uFieldShift.z;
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

  // uLayer.x picks what is drawn:
  //   0  the picture, with the layers uShow leaves on
  //   1  the type alone, on a clear ground
  //   2  what the glass casts (shadow, focused light, colour) as a clear layer, exact over this background and type
  //   3  the same as a white layer to set to Multiply
  //   4  the glass alone, on a clear ground
  // Layers 1, 2 and 4 come out with plain (not premultiplied) colour, as a PNG stores it.
  S.canvasComposite = S.shape + S.noise + S.dye + S.ground + S.type + /* glsl */`
uniform sampler2D uGlassTex;
uniform vec4 uDof;            // focus shift, blur per unit of depth, most blur (pixels at 1080 high), glass buffer size over output size
uniform vec3 uFinish;         // grain, vignette, unused
uniform vec4 uShow;           // CANVAS: 1 to draw the background, the type, what the glass casts, the glass
uniform vec4 uLayer;          // CANVAS: which layer (see above); 1 to draw upside down (so a read-back starts at the top row)
uniform vec4 uWindow;         // CANVAS: where the glass buffer sits in the picture: offset (x, y) and scale (x, y). 0, 0, 1, 1: all of it
in vec2 vUv;
out vec4 fragColor;

vec2 at;                      // this pixel, 0 to 1, y up

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

vec4 focused(sampler2D tex, float blur) {
  vec2 g = at * uWindow.zw + uWindow.xy;
  if (blur < 0.6) return textureLod(tex, g, 0.0);
  if (blur < 14.0 && textureLod(tex, g, 5.0).a < 1e-4) return vec4(0.0);
  float lod = max(0.0, log2(blur * uDof.w / 5.0));
  float turn = ign(gl_FragCoord.xy) * 6.2831853;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < 40; i++) {
    float r = sqrt((float(i) + 0.5) / 40.0);
    float a = float(i) * 2.39996323 + turn;
    sum += textureLod(tex, g + vec2(cos(a), sin(a)) * r * blur / uOut * uWindow.zw, lod);
  }
  return sum / 40.0;
}

void main() {
  at = uLayer.y > 0.5 ? vec2(vUv.x, 1.0 - vUv.y) : vUv;
  vec2 ndc = at * 2.0 - 1.0;
  int layer = int(uLayer.x + 0.5);
  float vignette = 1.0 - uFinish.y * smoothstep(0.6, 1.5, length(ndc * vec2(0.9, 1.0)));
  float dither = (hash(gl_FragCoord.xy * 1.37 + 3.1) - 0.5) / 255.0;
  float grain = (hash(gl_FragCoord.xy + floor(uTime * 12.0) * 7.31) - 0.5) * uFinish.x + dither;
  vec3 ground = uShow.x > 0.5 ? paper(ndc, 0.0) : vec3(1.0);

  if (layer == 1) {
    // Over black and over white: the difference is how much of the ground the type lets through.
    vec3 onBlack = typeOver(vec3(0.0), ndc, 0.0, 1.0), onWhite = typeOver(vec3(1.0), ndc, 0.0, 1.0);
    float a = clamp(1.0 - dot(onWhite - onBlack, vec3(1.0 / 3.0)), 0.0, 1.0);
    vec3 c = a > 1e-4 ? onBlack / a : vec3(0.0);
    // Design tools blend in sRGB, the engine in linear light. Pick the opacity that gives the engine's edge there,
    // over this background.
    vec3 under = toSrgb(clamp(ground * vignette, 0.0, 1.0)), ink = toSrgb(clamp(c * vignette, 0.0, 1.0));
    vec3 seen = toSrgb(clamp(mix(ground, c, a) * vignette, 0.0, 1.0)), span = ink - under;
    float fitted = dot(span, span) > 1e-4 ? clamp(dot(seen - under, span) / dot(span, span), 0.0, 1.0) : a;
    fragColor = vec4(ink, fitted);
    return;
  }
  if (layer == 2 || layer == 3) {
    vec3 cast_ = thrownWithHalo(ndc, 0.0);
    if (layer == 3) { fragColor = vec4(toSrgb(clamp(cast_, 0.0, 1.0)) + dither, 1.0); return; }
    // The least opaque colour that, laid over the background and the type, gives them with the shadow and light on.
    vec3 lit = typeOver(ground, ndc, 0.0, 1.0);
    vec3 under = toSrgb(clamp(lit * vignette, 0.0, 1.0)), over = toSrgb(clamp(lit * cast_ * vignette, 0.0, 1.0));
    vec3 need = max(1.0 - over / max(under, 1e-3), (over - under) / max(1.0 - under, 1e-3));
    float a = clamp(max(max(need.r, need.g), need.b), 0.0, 1.0);
    vec3 c = a > 1e-4 ? clamp((over - under * (1.0 - a)) / a, 0.0, 1.0) : vec3(0.0);
    fragColor = vec4(c, a > 1e-4 ? clamp(a + dither, 0.0, 1.0) : 0.0);
    return;
  }

  // Where this pixel's ray meets the glass's own plane decides how far out of focus it is (as reveal v3).
  vec3 roW = vec3(0.0, 0.0, uCam.x);
  vec3 rdW = normalize(vec3(ndc * vec2(uCam.z, 1.0) * uCam.y, -1.0));
  vec3 facing = vec3(uRotT[0].z, uRotT[1].z, uRotT[2].z);
  float denom = dot(rdW, facing);
  float along = abs(denom) > 1e-4 ? dot(uOffset - roW, facing) / denom : -1.0;
  float depth = along > 0.0 ? clamp(-rdW.z * along, 0.2, uCam.x * 3.0) : uCam.x * 3.0;
  float focus = uCam.x - uOffset.z + uDof.x;
  float blur = clamp(abs(depth - focus) * uDof.y, 0.0, uDof.z) * uOut.y / 1080.0;
  vec4 g = focused(uGlassTex, blur) * uShow.w;

  if (layer == 4) {
    vec3 c = g.a > 1e-4 ? g.rgb / g.a : vec3(0.0);
    fragColor = vec4(toSrgb(clamp(c * vignette, 0.0, 1.0)) + grain * step(0.5, g.a), g.a);
    return;
  }
  vec3 c = ground;
  if (uShow.y > 0.5) c = typeOver(c, ndc, 0.0, 1.0);
  if (uShow.z > 0.5) c *= thrownWithHalo(ndc, 0.0);
  c = c * (1.0 - g.a) + g.rgb;
  c *= vignette;
  fragColor = vec4(toSrgb(clamp(c, 0.0, 1.0)) + grain, 1.0);
}
`;
})();
