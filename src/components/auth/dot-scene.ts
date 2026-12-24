/**
 * The moving dot picture on the signed-out pages: a chat bubble that turns
 * into a parcel, then a dallah (Arabic coffee pot), and round again.
 *
 * Two WebGL passes. The first ray-marches the 3D shape at one pixel per dot,
 * so it only shades some 25,000 points however large the screen is. The
 * second draws each of those pixels as a dot whose size is its brightness.
 */

export const SCENE_COUNT = 3;
const SCENE_SECONDS = 7;
const MORPH_SECONDS = 1.7;
/** Distance between dots, in CSS pixels. */
const CELL = 5;

const VERTEX = `
attribute vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }`;

const SHAPE = `
precision highp float;
uniform vec2 uGrid;     // size in dots
uniform vec2 uCenter;   // where the shape sits, in dots from bottom left
uniform float uUnit;    // dots per world unit
uniform float uTime;
uniform vec3 uFrom;     // which shape we come from (one-hot)
uniform vec3 uTo;       // which shape we go to (one-hot)
uniform float uMorph;   // 0..1
uniform vec2 uTilt;     // pointer, -1..1

mat2 rot(float a) { float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }
float smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float box(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}
float ellipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r), k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / k1;
}
// Upright cone section: radius r1 at y=-h, r2 at y=h.
float cone(vec3 p, float h, float r1, float r2) {
  vec2 q = vec2(length(p.xz), p.y);
  vec2 k1 = vec2(r2, h), k2 = vec2(r2 - r1, 2.0 * h);
  vec2 ca = vec2(q.x - min(q.x, q.y < 0.0 ? r1 : r2), abs(q.y) - h);
  vec2 cb = q - k1 + k2 * clamp(dot(k1 - q, k2) / dot(k2, k2), 0.0, 1.0);
  float s = (cb.x < 0.0 && ca.y < 0.0) ? -1.0 : 1.0;
  return s * sqrt(min(dot(ca, ca), dot(cb, cb)));
}
float limb(vec3 p, vec3 a, vec3 b, float ra, float rb) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - mix(ra, rb, h);
}

// Each shape returns (distance, brightness, tint).
vec3 pick(vec3 a, vec3 b) { return a.x < b.x ? a : b; }

vec3 bubble(vec3 p) {
  float yaw = sin(uTime * 0.7) * 0.55 + uTilt.x * 0.5;
  p.y -= sin(uTime * 1.3) * 0.04;
  p.yz *= rot(-0.12 + uTilt.y * 0.35);
  p.xz *= rot(yaw);
  float body = box(p - vec3(0.0, 0.1, 0.0), vec3(1.0, 0.68, 0.24), 0.22);
  float tail = limb(p, vec3(-0.5, -0.35, 0.0), vec3(-0.88, -0.86, 0.0), 0.24, 0.03);
  vec3 r = vec3(smin(body, tail, 0.12), 0.8, 0.0);
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    float hop = max(0.0, sin(uTime * 4.2 - f * 0.85)) * 0.13;
    r = pick(r, vec3(length(p - vec3((f - 1.0) * 0.46, 0.06 + hop, 0.27)) - 0.145, 1.5, 1.0));
  }
  return r;
}

vec3 parcel(vec3 p) {
  p.y -= sin(uTime * 1.1) * 0.05;
  p.yz *= rot(-0.5 + uTilt.y * 0.35);
  p.xz *= rot(uTime * 0.45 + uTilt.x * 0.6);
  float d = box(p, vec3(0.74, 0.6, 0.74), 0.05);
  // Tape running over the top and down two sides, and an address label.
  float tape = step(abs(p.x), 0.15) * step(0.02, p.y + 0.12);
  float label = step(abs(p.z), 0.3) * step(abs(p.y + 0.18), 0.2) * step(0.7, p.x);
  float mark = max(tape, label);
  float seam = 1.0 - smoothstep(0.012, 0.035, abs(p.y - 0.3));
  return vec3(d, mix(0.85, 1.45, mark) * (1.0 - 0.6 * seam), mark);
}

vec3 dallah(vec3 p) {
  p = p / 0.86 + vec3(0.0, 0.13, 0.0);
  p.yz *= rot(-0.16 + uTilt.y * 0.3);
  p.xz *= rot(sin(uTime * 0.55) * 0.75 + uTilt.x * 0.5);
  float foot = cone(p - vec3(0.0, -0.93, 0.0), 0.07, 0.46, 0.34);
  float belly = ellipsoid(p - vec3(0.0, -0.52, 0.0), vec3(0.58, 0.44, 0.58));
  float neck = cone(p - vec3(0.0, 0.02, 0.0), 0.34, 0.36, 0.2);
  float bowl = cone(p - vec3(0.0, 0.48, 0.0), 0.15, 0.2, 0.35);
  float d = smin(smin(foot, belly, 0.1), neck, 0.2);
  d = smin(d, bowl, 0.08);
  float lid = cone(p - vec3(0.0, 0.84, 0.0), 0.2, 0.36, 0.05);
  // Long curved beak, the part everyone recognises.
  float spout = limb(p, vec3(0.2, 0.12, 0.0), vec3(0.62, 0.2, 0.0), 0.17, 0.12);
  spout = smin(spout, limb(p, vec3(0.62, 0.2, 0.0), vec3(0.93, 0.42, 0.0), 0.12, 0.075), 0.08);
  spout = smin(spout, limb(p, vec3(0.93, 0.42, 0.0), vec3(1.1, 0.72, 0.0), 0.075, 0.02), 0.06);
  d = smin(d, spout, 0.1);
  float grip = limb(p, vec3(-0.3, 0.46, 0.0), vec3(-0.68, 0.5, 0.0), 0.05, 0.06);
  grip = smin(grip, limb(p, vec3(-0.68, 0.5, 0.0), vec3(-0.86, 0.22, 0.0), 0.06, 0.07), 0.2);
  grip = smin(grip, limb(p, vec3(-0.86, 0.22, 0.0), vec3(-0.78, -0.2, 0.0), 0.07, 0.06), 0.2);
  grip = smin(grip, limb(p, vec3(-0.78, -0.2, 0.0), vec3(-0.46, -0.44, 0.0), 0.06, 0.05), 0.2);
  float knob = min(length(p - vec3(0.0, 1.1, 0.0)) - 0.085,
                   limb(p, vec3(0.0, 1.15, 0.0), vec3(0.0, 1.3, 0.0), 0.04, 0.012));
  float bands = min(abs(p.y - 0.31), min(abs(p.y + 0.24), abs(p.y - 0.62)));
  float trim = 1.0 - smoothstep(0.02, 0.045, bands);
  vec3 r = vec3(d, mix(0.85, 1.5, trim), trim);
  r = pick(r, vec3(lid, 1.0, 0.0));
  r = pick(r, vec3(grip, 0.8, 0.0));
  r = pick(r, vec3(knob, 1.4, 1.0));
  r.x *= 0.86;
  return r;
}

vec3 shape(vec3 p, vec3 which) {
  if (which.x > 0.5) return bubble(p);
  if (which.y > 0.5) return parcel(p);
  return dallah(p);
}
vec3 scene(vec3 p) {
  vec3 a = shape(p, uFrom);
  if (uMorph <= 0.0) return a;
  vec3 r = mix(a, shape(p, uTo), uMorph);
  // Mid-change the surface boils a little, so it reads as one thing melting.
  float boil = uMorph * (1.0 - uMorph) * 4.0;
  r.x += boil * 0.07 * (sin(p.x * 7.0 + uTime * 3.0) + sin(p.y * 6.0 - uTime * 4.0) * sin(p.z * 6.0));
  return r;
}
vec3 normalAt(vec3 p) {
  vec2 e = vec2(0.004, -0.004);
  return normalize(e.xyy * scene(p + e.xyy).x + e.yyx * scene(p + e.yyx).x +
                   e.yxy * scene(p + e.yxy).x + e.xxx * scene(p + e.xxx).x);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uCenter) / uUnit;
  gl_FragColor = vec4(0.0);
  if (dot(uv, uv) > 2.9) return;
  vec3 ro = vec3(0.0, 0.0, 5.0), rd = normalize(vec3(uv * 0.96, -4.8));
  float t = 3.2;
  vec3 hit = vec3(1.0);
  for (int i = 0; i < 64; i++) {
    hit = scene(ro + rd * t);
    if (hit.x < 0.004 || t > 7.0) break;
    t += hit.x * 0.82;
  }
  if (hit.x > 0.03) return;
  vec3 n = normalAt(ro + rd * t);
  float key = max(dot(n, normalize(vec3(-0.6, 0.6, 0.85))), 0.0);
  float rim = pow(1.0 - max(dot(n, -rd), 0.0), 2.5);
  float shine = pow(max(dot(reflect(rd, n), normalize(vec3(-0.4, 0.6, 0.7))), 0.0), 18.0);
  float light = (0.05 + 0.85 * key * key) * hit.y + 0.3 * rim + 0.5 * shine;
  gl_FragColor = vec4(clamp(light, 0.0, 1.0), clamp(hit.z * 0.85 + rim * 0.5, 0.0, 1.0), 0.0, 1.0);
}`;

const DOTS = `
precision highp float;
uniform sampler2D uShape;
uniform vec2 uGrid;
uniform vec2 uCenter;
uniform float uUnit;
uniform float uCell;     // device pixels per dot
uniform float uTime;
uniform float uSince;    // seconds since the last change began
uniform vec2 uPointer;   // in dots, or far away
uniform vec3 uTap;       // where and how long ago the picture was tapped
uniform float uFloor;    // below this share of the height the dots fade out

float ring(vec2 cell, vec2 from, float age, float speed) {
  float d = length(cell - from) / uUnit;
  float w = d - age * speed;
  return exp(-w * w * 60.0) * exp(-age * 1.1) * step(0.0, age);
}
void main() {
  vec2 cell = floor(gl_FragCoord.xy / uCell) + 0.5;
  vec2 local = gl_FragCoord.xy / uCell - cell;
  vec4 s = texture2D(uShape, cell / uGrid);

  // The still air around the shape: tiny dots with slow waves through them.
  vec2 q = (cell - uCenter) / uUnit;
  float air = 0.012 + 0.03 * pow(0.5 + 0.5 * sin(q.x * 1.6 + sin(q.y * 1.3 + uTime * 0.35) * 1.5 - uTime * 0.5), 3.0);
  float waves = ring(cell, uCenter, uSince - 0.5, 1.5) + 0.6 * ring(cell, uCenter, uSince - 0.85, 1.5)
              + ring(cell, uTap.xy, uTap.z, 1.7);
  float near = exp(-dot(cell - uPointer, cell - uPointer) / 260.0);

  float b = s.a > 0.0 ? s.r + 0.25 * waves + 0.2 * near : air + 0.32 * waves + 0.1 * near;
  float tint = s.a > 0.0 ? s.g : 0.85;
  b *= mix(0.16, 1.0, smoothstep(uFloor * 0.55, uFloor * 1.25, cell.y / uGrid.y));

  float radius = 0.56 * sqrt(clamp(b, 0.0, 1.0));
  float soft = 0.7 / uCell;
  float dot_ = (1.0 - smoothstep(radius - soft, radius + soft, length(local))) * smoothstep(0.0, 0.02, b);

  vec3 sand = vec3(0.976, 0.878, 0.690), mint = vec3(0.365, 0.835, 0.663);
  vec3 ground = mix(vec3(0.020, 0.098, 0.102), vec3(0.031, 0.196, 0.184), exp(-dot(q, q) * 0.32));
  gl_FragColor = vec4(mix(ground, mix(sand, mint, clamp(tint, 0.0, 1.0)), dot_), 1.0);
}`;

function program(gl: WebGLRenderingContext, fragment: string) {
  const p = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, fragment],
  ] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(p, shader);
  }
  gl.bindAttribLocation(p, 0, 'p');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
  const cache = new Map<string, WebGLUniformLocation | null>();
  const at = (name: string) => {
    if (!cache.has(name)) cache.set(name, gl.getUniformLocation(p, name));
    return cache.get(name) ?? null;
  };
  return { p, at };
}

const oneHot = (i: number) => [0, 1, 2].map((n) => (n === i ? 1 : 0));
const ease = (x: number) => x * x * (3 - 2 * x);

/** Where the shape sits. Shares of the canvas, except `unit`. */
export interface DotPlacement {
  x: number;
  /** From the bottom. */
  y: number;
  /** CSS pixels per world unit; the shapes are about 2.2 units wide. */
  unit: number;
  /** Below this height the dots fade out, to leave room for text. */
  floor: number;
}

export interface DotScene {
  setPlaying(playing: boolean): void;
  destroy(): void;
}

/**
 * Starts the picture on `canvas`. Returns null when the browser has no WebGL;
 * the panel then simply stays a plain colour. `onScene` fires as each shape
 * starts to appear, so the caption can change with it. `place` overrides the
 * login page's placement, given the canvas size in CSS pixels.
 */
export function startDotScene(
  canvas: HTMLCanvasElement,
  onScene: (index: number) => void,
  place?: (width: number, height: number) => DotPlacement
): DotScene | null {
  const gl = canvas.getContext('webgl', {
    alpha: false,
    antialias: false,
    powerPreference: 'low-power',
  });
  if (!gl) return null;
  const shape = program(gl, SHAPE);
  const dots = program(gl, DOTS);
  if (!shape || !dots) return null;

  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([-1, -1, 3, -1, -1, 3]),
    gl.STATIC_DRAW
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  for (const [key, value] of [
    [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
    [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ]) {
    gl.texParameteri(gl.TEXTURE_2D, key, value);
  }
  const buffer = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);

  let cols = 1;
  let rows = 1;
  let cell = CELL;
  let wide = true;
  let placed: DotPlacement | undefined;
  let unitScale = 1;
  function resize() {
    const { width, height } = canvas.getBoundingClientRect();
    if (!gl || !width || !height) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    wide = height > 420;
    cell = Math.round((wide ? CELL : CELL * 0.72) * ratio);
    placed = place?.(width, height);
    unitScale = ratio / cell;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    cols = Math.ceil(canvas.width / cell);
    rows = Math.ceil(canvas.height / cell);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      cols,
      rows,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      texture,
      0
    );
  }

  // --- pointer: the shape leans towards it, a tap sends out a ring
  const pointer = { x: -1e4, y: -1e4, tiltX: 0, tiltY: 0 };
  const tilt = { x: 0, y: 0 };
  const tap = { x: 0, y: 0, at: -100 };
  const toCell = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = 1 - (e.clientY - r.top) / r.height;
    return { x: x * cols, y: y * rows, tiltX: x * 2 - 1, tiltY: y * 2 - 1 };
  };
  const onMove = (e: PointerEvent) => Object.assign(pointer, toCell(e));
  const onLeave = () =>
    Object.assign(pointer, { x: -1e4, y: -1e4, tiltX: 0, tiltY: 0 });
  const onDown = (e: PointerEvent) => {
    const c = toCell(e);
    Object.assign(tap, { x: c.x, y: c.y, at: time });
  };

  let time = 0;
  let last = 0;
  let frame = 0;
  let playing = false;
  let caption = 0;

  function draw() {
    if (!gl || !shape || !dots) return;
    const lap = Math.floor(time / SCENE_SECONDS);
    const inScene = time - lap * SCENE_SECONDS;
    const from = lap % SCENE_COUNT;
    const to = (from + 1) % SCENE_COUNT;
    const starts = SCENE_SECONDS - MORPH_SECONDS;
    const morph = ease(Math.max(0, (inScene - starts) / MORPH_SECONDS));
    const since =
      inScene >= starts ? inScene - starts : lap ? inScene + MORPH_SECONDS : -1;
    const showing = morph > 0.35 ? to : from;
    if (showing !== caption) {
      caption = showing;
      onScene(showing);
    }

    const unit = placed
      ? placed.unit * unitScale
      : wide
        ? Math.min(cols / 2.75, rows / 3.7)
        : Math.min(cols / 2.75, rows / 2.75);
    const centerX = cols * (placed?.x ?? 0.5);
    const centerY = rows * (placed?.y ?? (wide ? 0.6 : 0.5));

    gl.useProgram(shape.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.viewport(0, 0, cols, rows);
    gl.uniform2f(shape.at('uGrid'), cols, rows);
    gl.uniform2f(shape.at('uCenter'), centerX, centerY);
    gl.uniform1f(shape.at('uUnit'), unit);
    gl.uniform1f(shape.at('uTime'), time);
    gl.uniform3fv(shape.at('uFrom'), oneHot(from));
    gl.uniform3fv(shape.at('uTo'), oneHot(to));
    gl.uniform1f(shape.at('uMorph'), morph);
    gl.uniform2f(shape.at('uTilt'), tilt.x, tilt.y);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.useProgram(dots.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(dots.at('uGrid'), cols, rows);
    gl.uniform2f(dots.at('uCenter'), centerX, centerY);
    gl.uniform1f(dots.at('uUnit'), unit);
    gl.uniform1f(dots.at('uCell'), cell);
    gl.uniform1f(dots.at('uTime'), time);
    gl.uniform1f(dots.at('uSince'), since);
    gl.uniform2f(dots.at('uPointer'), pointer.x, pointer.y);
    gl.uniform3f(dots.at('uTap'), tap.x, tap.y, time - tap.at);
    gl.uniform1f(dots.at('uFloor'), placed?.floor ?? (wide ? 0.27 : 0.02));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function tick(now: number) {
    // After a hidden tab or a slow frame, carry on rather than jump ahead.
    const step = Math.min((now - last) / 1000, 0.05);
    last = now;
    time += step;
    const follow = 1 - Math.exp(-step * 5);
    tilt.x += (pointer.tiltX - tilt.x) * follow;
    tilt.y += (pointer.tiltY - tilt.y) * follow;
    draw();
    frame = requestAnimationFrame(tick);
  }

  const observer = new ResizeObserver(() => {
    resize();
    draw();
  });
  observer.observe(canvas);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('pointerdown', onDown);
  resize();
  draw();

  return {
    setPlaying(next) {
      if (next === playing) return;
      playing = next;
      cancelAnimationFrame(frame);
      if (next) {
        last = performance.now();
        frame = requestAnimationFrame(tick);
      }
    },
    destroy() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('pointerdown', onDown);
    },
  };
}
