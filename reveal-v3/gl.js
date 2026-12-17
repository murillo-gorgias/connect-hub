// Glass lab (from round 63): small WebGL2 helpers. Classic script (the page opens from disk), sets window.GLLAB.
(function () {
  'use strict';

  const VERTEX = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() { vUv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      const numbered = source.split('\n').map((line, i) => `${i + 1}: ${line}`).join('\n');
      throw new Error(`Shader failed to compile:\n${log}\n${numbered}`);
    }
    return shader;
  }

  // Builds a program from one fragment shader and lists its uniforms by name.
  function program(gl, fragment) {
    const prog = gl.createProgram();
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERTEX));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;\nprecision highp sampler3D;\n' + fragment));
    gl.bindAttribLocation(prog, 0, 'aPos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('Program failed to link: ' + gl.getProgramInfoLog(prog));
    const uniforms = new Map();
    const count = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(prog, i);
      const name = info.name.replace(/\[0\]$/, '');
      uniforms.set(name, { location: gl.getUniformLocation(prog, info.name), type: info.type });
    }
    return { prog, uniforms };
  }

  // Sets every uniform the program uses from one values object. Textures take units in order.
  function use(gl, p, values) {
    gl.useProgram(p.prog);
    let unit = 0;
    for (const [name, u] of p.uniforms) {
      const v = values[name];
      if (v === undefined) throw new Error(`No value for uniform ${name}`);
      switch (u.type) {
        case gl.FLOAT: gl.uniform1f(u.location, v); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(u.location, v); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(u.location, v); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(u.location, v); break;
        case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.location, false, v); break;
        case gl.SAMPLER_2D:
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, v);
          gl.uniform1i(u.location, unit++);
          break;
        case gl.SAMPLER_3D:
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_3D, v);
          gl.uniform1i(u.location, unit++);
          break;
        default: throw new Error(`Uniform ${name} has a type this helper does not set`);
      }
    }
  }

  function quad(gl) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    return vao;
  }

  // A half-float colour buffer to draw into. With mips, call gl.generateMipmap after drawing.
  function target(gl, width, height, mips) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, width, height, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('This browser cannot draw into a half-float buffer');
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, tex, width, height, mips: Boolean(mips) };
  }

  function dispose(gl, t) {
    if (!t) return;
    gl.deleteFramebuffer(t.fbo);
    gl.deleteTexture(t.tex);
  }

  // 32-bit float to 16-bit half float, for textures that must filter smoothly on every GPU.
  const toHalf = (() => {
    const f32 = new Float32Array(1);
    const u32 = new Uint32Array(f32.buffer);
    return (value) => {
      f32[0] = value;
      const x = u32[0];
      const sign = (x >> 16) & 0x8000;
      const exponent = ((x >> 23) & 0xff) - 112;
      const mantissa = x & 0x7fffff;
      if (exponent <= 0) {
        if (exponent < -10) return sign;
        return sign | (((mantissa | 0x800000) >> (1 - exponent)) + 0x1000 >> 13);
      }
      if (exponent >= 31) return sign | 0x7c00;
      return sign | (exponent << 10) | ((mantissa + 0x1000) >> 13);
    };
  })();

  window.GLLAB = { program, use, quad, target, dispose, toHalf };
})();
