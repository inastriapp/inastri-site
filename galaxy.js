/*
 * inAstri animated star field – vanilla port of the app's web backdrop
 * (inastri/components/layout/Galaxy.tsx, configured as in
 * components/layout/LoopBackground.web.tsx). Dependency-free WebGL2.
 *
 * - Draws a fixed full-screen <canvas class="galaxy"> behind the page.
 * - Plays the warp-in intro once per browser session (like the app, which
 *   plays it once per load of the single-page app); later pages continue the
 *   flight where the previous page left it.
 * - prefers-reduced-motion: one static frame, no intro, no click warp.
 * - Pauses while the tab is hidden.
 * - No WebGL2: nothing is added and the CSS background in style.css shows.
 * - A click/tap on empty space (not a link or button) warps the stars.
 *
 * Colors are the app tokens (theme/tokens.ts): galaxyStarViolet / Purple /
 * Indigo, galaxyOverlay, background. Keep them in sync.
 */
(function () {
  'use strict';

  var MAX_LAYERS = 8;
  var MAX_COLORS = 4;
  var INTRO_SECONDS = 2.2;
  var STATE_KEY = 'inastri-galaxy';

  // LoopBackground.web.tsx props (Galaxy defaults for the rest).
  var S = {
    focal: [0.5, 0.5],
    rotation: [1, 0],
    starSpeed: 2.2,
    density: 3,
    hueShift: 157,
    speed: 0.25,
    glowIntensity: 0.2,
    flareIntensity: 0,
    saturation: 0,
    twinkleIntensity: 0,
    rotationSpeed: 0,
    starSize: 1.1,
    layers: 8,
    clickWarp: true,
    opacity: 1,
    overlayOpacity: 0.35,
    // colors.galaxyStarViolet / galaxyStarPurple / galaxyStarIndigo
    palette: ['#A855F7', '#7C3AED', '#6366F1'],
    // colors.galaxyOverlay
    overlay: '#240A34',
    // colors.background
    field: '#110e16',
  };

  var CONTROL =
    'button, a, input, textarea, select, label, video, summary, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="switch"], [role="checkbox"], [role="radio"], [role="slider"]';

  var VERTEX = [
    '#version 300 es',
    'in vec2 aPosition;',
    'void main() {',
    '  gl_Position = vec4(aPosition, 0.0, 1.0);',
    '}',
  ].join('\n');

  var FRAGMENT = [
    '#version 300 es',
    'precision highp float;',
    'precision highp int;',
    'uniform float uTime;',
    'uniform vec2 uResolution;',
    'uniform vec2 uFocal;',
    'uniform vec2 uRotation;',
    'uniform float uGloss;',
    'uniform float uDepth;',
    'uniform float uDensity;',
    'uniform float uHueShift;',
    'uniform float uSpeed;',
    'uniform float uStarGlow;',
    'uniform float uFlareGain;',
    'uniform float uSquash;',
    'uniform float uSaturation;',
    'uniform float uTwinkleIntensity;',
    'uniform float uRotationAngle;',
    'uniform int uLayers;',
    'uniform vec3 uColors[' + MAX_COLORS + '];',
    'uniform int uColorCount;',
    'uniform float uWarp;',
    'uniform float uReveal;',
    'uniform float uOpacity;',
    'uniform vec3 uOverlay;',
    'uniform float uOverlayOpacity;',
    'uniform vec3 uField;',
    'out vec4 outColor;',
    '',
    '#define MAT45 mat2(0.7071, -0.7071, 0.7071, 0.7071)',
    '#define PERIOD 3.0',
    '',
    'float Hash21(vec2 p) {',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',
    'float tri(float x) { return abs(fract(x) * 2.0 - 1.0); }',
    'float tris(float x) {',
    '  float t = fract(x);',
    '  return 1.0 - smoothstep(0.0, 1.0, abs(2.0 * t - 1.0));',
    '}',
    'float trisn(float x) {',
    '  float t = fract(x);',
    '  return 2.0 * (1.0 - smoothstep(0.0, 1.0, abs(2.0 * t - 1.0))) - 1.0;',
    '}',
    '',
    'float Star(vec2 uv, float flare, vec2 radial, float invReach) {',
    '#ifdef WARP',
    '  float along = dot(uv, radial);',
    '  float d = sqrt(max(dot(uv, uv) - uSquash * along * along, 0.0));',
    '#else',
    '  float d = length(uv);',
    '#endif',
    '  float m = uStarGlow / d;',
    '  float rays = smoothstep(0.0, 1.0, 1.0 - abs(uv.x * uv.y * 1000.0));',
    '  m += rays * flare * uFlareGain;',
    '  uv *= MAT45;',
    '  rays = smoothstep(0.0, 1.0, 1.0 - abs(uv.x * uv.y * 1000.0));',
    '  m += rays * 0.3 * flare * uFlareGain;',
    '  m *= smoothstep(1.0, 0.2, d * invReach);',
    '#ifdef WARP',
    '  m *= mix(1.0, smoothstep(1.0, 0.55, length(uv) * invReach), min(uWarp * 4.0, 1.0));',
    '#endif',
    '  return m;',
    '}',
    '',
    'vec3 StarLayer(vec2 uv, vec2 radial) {',
    '  vec3 col = vec3(0.0);',
    '  vec2 gv = fract(uv) - 0.5;',
    '  vec2 id = floor(uv);',
    '  for (int y = -1; y <= 1; y++) {',
    '    for (int x = -1; x <= 1; x++) {',
    '      vec2 offset = vec2(float(x), float(y));',
    '      vec2 si = id + offset;',
    '      float seed = Hash21(si);',
    '      float size = fract(seed * 345.32);',
    '      float glossLocal = tri(uGloss / (PERIOD * seed + 1.0));',
    '      float flareSize = smoothstep(0.9, 1.0, size) * glossLocal;',
    '      float pick = Hash21(si + 7.0) * float(uColorCount);',
    '      vec3 base = uColors[int(min(floor(pick), float(uColorCount - 1)))];',
    '      vec2 pad = vec2(tris(seed * 34.0 + uTime * uSpeed / 10.0), tris(seed * 38.0 + uTime * uSpeed / 30.0)) - 0.5;',
    '      float star = Star(gv - offset - pad, flareSize, radial, 1.0);',
    '      float twinkle = trisn(uTime * uSpeed + seed * 6.2831) * 0.5 + 1.0;',
    '      twinkle = mix(1.0, twinkle, uTwinkleIntensity);',
    '      col += star * twinkle * size * base;',
    '    }',
    '  }',
    '  return col;',
    '}',
    '',
    'void main() {',
    '  vec2 focalPx = uFocal * uResolution;',
    '  vec2 uv = (gl_FragCoord.xy - focalPx) / uResolution.y;',
    '  vec2 radial = length(uv) > 0.0001 ? normalize(uv) : vec2(1.0, 0.0);',
    '  float angle = uRotationAngle;',
    '  mat2 spin = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));',
    '  mat2 turn = mat2(uRotation.x, -uRotation.y, uRotation.y, uRotation.x);',
    '  uv = turn * (spin * uv);',
    '  radial = turn * (spin * radial);',
    '',
    '  vec3 col = vec3(0.0);',
    '  float layers = float(uLayers);',
    '  for (int k = 0; k < ' + MAX_LAYERS + '; k++) {',
    '    if (k >= uLayers) break;',
    '    float i = float(k) / layers;',
    '    float depth = fract(i + uDepth);',
    '    float scale = mix(20.0 * uDensity, 0.5 * uDensity, depth);',
    '    float fade = depth * smoothstep(1.0, 0.9, depth);',
    '    vec2 offset = vec2(i * 453.32);',
    '    col += StarLayer(uv * scale + offset, radial) * fade;',
    '  }',
    '  col *= uReveal;',
    '',
    // Transparent dark mode, then the screen overlay over the page color.
    '  float alpha = min(smoothstep(0.0, 0.3, length(col)), 1.0) * uOpacity;',
    '  vec4 stars = vec4(col * alpha, alpha);',
    '  vec3 field = stars.rgb + uField * (1.0 - stars.a);',
    '  vec3 screened = 1.0 - (1.0 - field) * (1.0 - uOverlay);',
    '  outColor = vec4(mix(field, screened, clamp(uOverlayOpacity, 0.0, 1.0)), 1.0);',
    '}',
  ].join('\n');

  var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function hex(value) {
    var n = parseInt(value.replace('#', ''), 16);
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function pressedControl(event) {
    var node = event.target;
    if (!(node instanceof Element)) return false;
    if (node.closest(CONTROL)) return true;
    while (node instanceof HTMLElement) {
      if (getComputedStyle(node).cursor === 'pointer') return true;
      node = node.parentElement;
    }
    return false;
  }

  function readSaved() {
    try {
      var raw = window.sessionStorage.getItem(STATE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      return null;
    }
  }

  function save(state) {
    try {
      window.sessionStorage.setItem(
        STATE_KEY,
        JSON.stringify({ time: state.time, gloss: state.gloss, depth: state.depth % 1, angle: state.angle })
      );
    } catch (e) {
      /* storage blocked – the next page simply starts fresh */
    }
  }

  function init() {
    var canvas = document.createElement('canvas');
    canvas.className = 'galaxy';
    canvas.setAttribute('aria-hidden', 'true');

    var gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
    });
    if (!gl) return;

    function build(warp) {
      var program = gl.createProgram();
      var vertex = gl.createShader(gl.VERTEX_SHADER);
      var fragment = gl.createShader(gl.FRAGMENT_SHADER);
      if (!program || !vertex || !fragment) return null;
      gl.shaderSource(vertex, VERTEX);
      gl.shaderSource(fragment, FRAGMENT.replace('\n', '\n' + (warp ? '#define WARP\n' : '')));
      gl.compileShader(vertex);
      gl.compileShader(fragment);
      gl.attachShader(program, vertex);
      gl.attachShader(program, fragment);
      gl.bindAttribLocation(program, 0, 'aPosition');
      gl.linkProgram(program);
      gl.deleteShader(vertex);
      gl.deleteShader(fragment);
      return { program: program, linked: null, done: false };
    }

    function finish(entry) {
      if (!gl.getProgramParameter(entry.program, gl.LINK_STATUS)) return null;
      var uniforms = {};
      var count = gl.getProgramParameter(entry.program, gl.ACTIVE_UNIFORMS);
      for (var i = 0; i < count; i++) {
        var info = gl.getActiveUniform(entry.program, i);
        if (info) uniforms[info.name.replace('[0]', '')] = gl.getUniformLocation(entry.program, info.name);
      }
      return { program: entry.program, u: uniforms };
    }

    var parallel = gl.getExtension('KHR_parallel_shader_compile');
    var programs = [build(false), null];
    function variant(warp, wait) {
      var key = warp ? 1 : 0;
      if (!programs[key]) programs[key] = build(warp);
      var entry = programs[key];
      if (!entry) return null;
      if (!entry.done) {
        if (!wait && parallel && !gl.getProgramParameter(entry.program, parallel.COMPLETION_STATUS_KHR)) return null;
        entry.linked = finish(entry);
        entry.done = true;
      }
      return entry.linked;
    }

    if (!variant(false, true)) return;

    var buffer = gl.createBuffer();
    var vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    var colors = new Float32Array(MAX_COLORS * 3);
    S.palette.forEach(function (value, index) {
      colors.set(hex(value), index * 3);
    });
    var overlay = hex(S.overlay);
    var fieldColor = hex(S.field);

    var saved = readSaved();
    var playIntro = !reduce && !saved;
    var state = {
      time: saved ? saved.time || 0 : 0,
      gloss: saved ? saved.gloss || 0 : 0,
      depth: saved ? saved.depth || 0 : 0,
      angle: saved ? saved.angle || 0 : 0,
      boost: 0,
      reveal: playIntro ? 0 : 1,
    };
    var raf = 0;
    var last = 0;

    function render() {
      var base = variant(false, true);
      if (!base) return;
      var program = (state.boost > 0 ? variant(true, false) : null) || base;
      var u = program.u;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.useProgram(program.program);
      gl.bindVertexArray(vao);
      gl.uniform1f(u.uTime, state.time);
      gl.uniform2f(u.uResolution, canvas.width, canvas.height);
      gl.uniform2f(u.uFocal, S.focal[0], S.focal[1]);
      gl.uniform2f(u.uRotation, S.rotation[0], S.rotation[1]);
      gl.uniform1f(u.uGloss, state.gloss);
      gl.uniform1f(u.uDepth, state.depth);
      gl.uniform1f(u.uDensity, S.density);
      gl.uniform1f(u.uHueShift, S.hueShift);
      gl.uniform1f(u.uSpeed, S.speed);
      var stretch = 1 + state.boost * 5;
      gl.uniform1f(u.uStarGlow, (0.05 * S.glowIntensity * S.starSize) / Math.pow(stretch, 0.6));
      gl.uniform1f(u.uFlareGain, S.glowIntensity * S.flareIntensity);
      gl.uniform1f(u.uSquash, 1 - 1 / (stretch * stretch));
      gl.uniform1f(u.uSaturation, S.saturation);
      gl.uniform1f(u.uTwinkleIntensity, S.twinkleIntensity);
      gl.uniform1f(u.uRotationAngle, state.angle);
      gl.uniform1i(u.uLayers, S.layers);
      gl.uniform3fv(u.uColors, colors);
      gl.uniform1i(u.uColorCount, S.palette.length);
      gl.uniform1f(u.uWarp, state.boost);
      var fade = Math.min(1, state.reveal / 0.35);
      gl.uniform1f(u.uReveal, fade * fade * (3 - 2 * fade));
      gl.uniform1f(u.uOpacity, S.opacity);
      gl.uniform3fv(u.uOverlay, overlay);
      gl.uniform1f(u.uOverlayOpacity, S.overlayOpacity);
      gl.uniform3fv(u.uField, fieldColor);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function frame(now) {
      raf = 0;
      if (document.hidden) return;
      var dt = last ? clamp((now - last) / 1000, 0.0005, 0.05) : 1 / 60;
      last = now;
      var motion = reduce ? 0 : 1;
      if (playIntro && state.reveal < 1) {
        state.reveal = Math.min(1, state.reveal + dt / INTRO_SECONDS);
        state.boost = Math.max(state.boost, Math.pow(1 - state.reveal, 2) * 1.4);
      } else {
        state.reveal = 1;
      }
      var flight = S.starSpeed / 10;
      state.time += dt * motion;
      state.gloss += dt * flight * motion;
      state.depth += dt * flight * S.speed * motion * (1 + state.boost * 14);
      state.angle += dt * S.rotationSpeed * motion;
      state.boost *= Math.exp(-dt * 1.3);
      if (state.boost < 0.001) state.boost = 0;

      render();
      if (motion > 0 || state.boost > 0 || state.reveal < 1) raf = requestAnimationFrame(frame);
      else last = 0;
    }

    function wake() {
      if (!raf && !document.hidden) raf = requestAnimationFrame(frame);
    }

    function resize() {
      var width = Math.max(1, window.innerWidth);
      var height = Math.max(1, window.innerHeight);
      var ratio = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * ratio));
      canvas.height = Math.max(1, Math.round(height * ratio));
      render();
      wake();
    }

    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('visibilitychange', function () {
      last = 0;
      if (document.hidden) save(state);
      wake();
    });
    window.addEventListener('pagehide', function () {
      save(state);
    });
    window.addEventListener(
      'pointerdown',
      function (event) {
        if (!S.clickWarp || reduce || pressedControl(event)) return;
        state.boost = Math.min(1.6, state.boost + 1);
        wake();
      },
      { passive: true }
    );
    canvas.addEventListener('webglcontextlost', function (event) {
      event.preventDefault();
      cancelAnimationFrame(raf);
      raf = 0;
      canvas.remove();
      document.documentElement.classList.remove('has-galaxy');
    });

    document.body.insertBefore(canvas, document.body.firstChild);
    document.documentElement.classList.add('has-galaxy');
    resize();
    // Compile the warp variant in the background for intro and clicks.
    if (S.clickWarp || playIntro) variant(true, false);
    if (!saved) save(state);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
