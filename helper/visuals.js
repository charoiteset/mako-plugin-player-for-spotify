// Smoke that moves to the music, after the first iTunes visualizer, and five more in its style. Each has draw(sound, hand, colours, dt) and press(hand).
//   sound   wave: 128 points from -1 to 1; bands: 48 from low to high, 0 to 1; bass, middle, treble, level: 0 to 1; beat: 1 on a beat, then fading; hit: true on the beat itself
//   hand    the pointer: x, y, inside, down
//   colours five from the album cover, each [r, g, b] from 0 to 1
// 0, 0 is the middle of the room for the light, which starts behind the player's buttons. The room reaches `wide` to each side and `room` up and down; the picture goes on above it.

const WAVE = 128, BANDS = 48;
const TAU = Math.PI * 2;
const clamp = (v, low = 0, high = 1) => Math.min(high, Math.max(low, v));
const mix = (a, b, t) => a + (b - a) * t;
const any = (low, high) => low + Math.random() * (high - low);
const calm = matchMedia("(prefers-reduced-motion: reduce)");

// ---- Drawing

const SCREEN = `#version 300 es
out vec2 uv; void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0, 1); }`;
const HEAD = `#version 300 es
precision highp float; in vec2 uv; out vec4 result; uniform float wide, high, lift, room, time, strength; uniform vec3 colours[5];
vec2 place() { return (uv * 2. - 1.) * vec2(wide, high) + vec2(0, lift); }
vec2 spot(vec2 p) { return (p - vec2(0, lift)) / vec2(wide, high) * .5 + .5; }
vec2 turn(vec2 p, float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c) * p; }
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.), f.x), f.y); }
float mist(vec2 p) { return noise(p) * .6 + noise(p * 2.3 + 7.) * .4; }
`;

class Brush {
  constructor(canvas) {
    const gl = this.gl = canvas.getContext("webgl2", { antialias: false, powerPreference: "low-power" });
    if (!gl) throw new Error("WebGL isn't available");
    this.canvas = canvas;
    this.wide = this.high = this.room = 1; // how far the picture reaches, and how far the room for the light does
    this.lift = 0; // the middle of the picture
    this.time = 0;
    this.strength = 1; // how much of the visual being drawn shows, while one melts into another
    this.nothing = gl.createVertexArray();
    this.dotLook = this.program(`#version 300 es
      layout(location = 0) in vec4 spot; layout(location = 1) in vec4 colour; uniform float wide, high, lift, tall; out vec4 c; out float edge;
      void main() { gl_Position = vec4(spot.x / wide, (spot.y - lift) / high, 0, 1); gl_PointSize = max(1.5, spot.z * tall); c = colour; edge = spot.w; }`, `#version 300 es
      precision highp float; in vec4 c; in float edge; out vec4 result;
      void main() { float d = length(gl_PointCoord * 2. - 1.); result = vec4(c.rgb, c.a * (edge < 0. ? pow(max(0., 1. - d), 2.) * .6 : 1. - smoothstep(edge, 1., d))); }`);
    this.lineLook = this.program(`#version 300 es
      layout(location = 0) in vec3 spot; layout(location = 1) in vec4 colour; uniform float wide, high, lift; out vec4 c; out float side;
      void main() { gl_Position = vec4(spot.x / wide, (spot.y - lift) / high, 0, 1); c = colour; side = spot.z; }`, `#version 300 es
      precision highp float; in vec4 c; in float side; out vec4 result;
      void main() { float d = 1. - abs(side); result = vec4(c.rgb, c.a * d * d * (3. - 2. * d) * .4); }`); // no hard edge anywhere
    this.dotShape = this.shape([4, 4]);
    this.lineShape = this.shape([3, 4]);
  }

  program(vertex, fragment) {
    const { gl } = this, program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source.trim());
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    const places = new Map();
    for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
      const { name, type } = gl.getActiveUniform(program, i);
      places.set(name.replace("[0]", ""), { at: gl.getUniformLocation(program, name), type });
    }
    return { program, places };
  }

  use({ program, places }, values) {
    const { gl } = this;
    gl.useProgram(program);
    for (const [name, value] of Object.entries({ wide: this.wide, high: this.high, lift: this.lift, room: this.room, time: this.time, strength: this.strength, tall: this.canvas.height / this.high, ...values })) {
      const place = places.get(name);
      if (!place) continue;
      const set = { [gl.FLOAT]: "uniform1f", [gl.FLOAT_VEC2]: "uniform2fv", [gl.FLOAT_VEC3]: "uniform3fv", [gl.FLOAT_VEC4]: "uniform4fv", [gl.INT]: "uniform1i", [gl.SAMPLER_2D]: "uniform1i" }[place.type];
      gl[set](place.at, value);
    }
  }

  shape(sizes) {
    const { gl } = this, array = gl.createVertexArray(), buffer = gl.createBuffer();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let offset = 0;
    const stride = sizes.reduce((a, b) => a + b) * 4;
    sizes.forEach((size, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, offset); offset += size * 4; });
    return { array, buffer };
  }

  // mode: "replace", "over", "add", or "join" for a finished picture on top of another
  blend(mode) {
    const { gl } = this;
    if (mode === "replace") return gl.disable(gl.BLEND);
    gl.enable(gl.BLEND);
    if (mode === "join") return gl.blendFunc(gl.ONE, gl.ONE);
    gl.blendFunc(gl.SRC_ALPHA, mode === "add" ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
  }

  fill(look, values = {}) {
    this.use(look, values);
    this.gl.bindVertexArray(this.nothing);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  send({ array, buffer }, numbers, kind, count) {
    const { gl } = this;
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(numbers), gl.STREAM_DRAW);
    gl.drawArrays(kind, 0, count);
  }

  // Eight numbers a dot: x, y, size, edge (0 soft to 1 hard, or below 0 for a glow), r, g, b, a
  dots(numbers) {
    if (!numbers.length) return;
    this.use(this.dotLook);
    this.send(this.dotShape, numbers, this.gl.POINTS, numbers.length / 8);
  }

  // One line through the points [x, y], with a colour for each
  line(points, width, colour) {
    width = width * 2.2 + .008; // a haze rather than a stroke
    const numbers = [];
    points.forEach(([x, y], i) => {
      const [ax, ay] = points[Math.max(0, i - 1)], [bx, by] = points[Math.min(points.length - 1, i + 1)];
      const long = Math.hypot(bx - ax, by - ay) || 1, dx = -(by - ay) / long * width, dy = (bx - ax) / long * width;
      const c = colour(i / (points.length - 1));
      numbers.push(x + dx, y + dy, 1, ...c, x - dx, y - dy, -1, ...c);
    });
    this.use(this.lineLook);
    this.send(this.lineShape, numbers, this.gl.TRIANGLE_STRIP, points.length * 2);
  }

  texture(width, height, source = null) {
    const { gl } = this, texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    if (source) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const [what, how] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, what, how);
    return texture;
  }

  show(texture) { this.gl.bindTexture(this.gl.TEXTURE_2D, texture); }
}

// The last picture, to bend and draw over: what the smoke is made of.
class Echo {
  constructor(brush) { this.brush = brush; this.pages = []; }
  fit() {
    const { brush } = this, { gl, canvas: { width, height } } = brush;
    if (this.width === width && this.height === height) return;
    this.free();
    [this.width, this.height] = [width, height];
    this.pages = [0, 1].map(() => {
      const texture = brush.texture(width, height), frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      return { texture, frame };
    });
  }
  // Goes on from another's last picture
  take(other) {
    const { gl } = this.brush;
    if (!other.pages.length) return;
    this.fit();
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, other.pages[0].frame);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.pages[0].frame);
    gl.blitFramebuffer(0, 0, other.width, other.height, 0, 0, this.width, this.height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  draw(look, values, extra) {
    const { brush } = this, { gl } = brush;
    this.fit();
    const [before, now] = this.pages;
    gl.bindFramebuffer(gl.FRAMEBUFFER, now.frame);
    brush.show(before.texture);
    brush.blend("replace");
    brush.fill(look, values);
    extra();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    brush.blend("replace");
    brush.show(now.texture);
    this.pages.reverse();
  }
  free() { for (const { texture, frame } of this.pages) { this.brush.gl.deleteTexture(texture); this.brush.gl.deleteFramebuffer(frame); } this.pages = []; }
}

// A soft light, for Brush.dots
const glow = (x, y, size, light) => [x, y, size, -1, 1, 1, 1, light];
// Points for Brush.line: at() gets how far along, from 0 to 1
const curve = (count, at) => Array.from({ length: count }, (_, i) => at(i / (count - 1), i));

// ---- What they all share: light drawn into a current that bends it, carries it off and lets it fade, in the cover's colours.
// current: GLSL for vec2 current(vec2 p), where the light at p was a moment ago. It may also have float hold(vec2 p), how much of it stays.
// All of it is ghostly: it lingers, it blurs as it goes, and paler copies of it hang about nearby.
// keep: how slowly it fades. soft: how much it spreads. open: whether light at the edge is drawn on in from outside. bright: evens it out with the others.

class Drift {
  constructor(brush, current, { keep = .98, soft = 0, open = false, bright = 1 } = {}) {
    this.brush = brush;
    this.echo = new Echo(brush);
    keep = 1 - (1 - keep) * .62;
    soft = Math.max(soft, .16);
    this.warp = brush.program(SCREEN, HEAD + `uniform sampler2D last; uniform int from, to; uniform float turnover, bass, way; uniform vec2 at; uniform vec4 hand;
      ${current}
      ${current.includes("float hold(") ? "" : "float hold(vec2 p) { return 1.; }"}
      float light(vec2 q) { vec2 at = spot(q); return texture(last, at).r${open ? "" : " * step(abs(at.x - .5), .5) * step(abs(at.y - .5), .5)"}; }
      void main() { vec2 p = place(), q = current(p), d = p - hand.xy, e = vec2(.012, 0); q -= hand.zw * exp(-dot(d, d) * 9.);
        float v = light(q);
        v = mix(v, (light(q + e) + light(q - e) + light(q + e.yx) + light(q - e.yx)) * .25, ${soft.toFixed(3)});
        result = vec4(vec3(v * ${keep.toFixed(4)} * hold(p) - .0024), 1); }`);
    this.look = brush.program(SCREEN, HEAD + `uniform sampler2D last;
      float haze(vec2 p, float size) { float v = texture(last, spot(p)).r * 2., all = 2.;
        for (int i = 0; i < 10; i++) { float a = float(i) * 2.4, r = sqrt(float(i) + .5) / 3.2; v += texture(last, spot(p + vec2(cos(a), sin(a)) * r * size)).r * (1.2 - r); all += 1.2 - r; }
        return v / all; }
      void main() { vec2 p = place(), away = vec2(sin(time * .37), .6 + .4 * cos(time * .29)), rise = vec2(0, time * .16);
        p += (vec2(mist(p * 2.6 - rise), mist(p * 2.6 + 31. - rise)) - .5) * .075; // it wavers
        float v = haze(p, .03) * ${bright.toFixed(2)}; // the light itself, then two ghosts of it, each further off, bigger and fainter
        v += haze((p - away * .13) / 1.06, .08) * ${(bright * .42).toFixed(3)} * max(0., 1. - v); v += haze((p + away.yx * vec2(-.24, .19)) / 1.16, .14) * ${(bright * .28).toFixed(3)} * max(0., 1. - v);
        v *= mix(.45, 1.1, smoothstep(.22, .72, mist(p * vec2(2.1, 1.5) + 11. - rise * 1.6))); // mist passes through it
        float there = 1. - exp(-v * v * 3.2 - v * .5); vec3 c = mix(colours[0] * .75, colours[1], smoothstep(.05, .5, v));
        c = mix(c, colours[2] * 1.05, smoothstep(.3, .95, v)); c = mix(c, vec3(1), smoothstep(.5, 1.2, v) * .4 + .06);
        result = vec4(c * there, there) * strength; }`); // see-through where there's no light
  }
  flow(sound, hand, colours, values, paint) {
    const { brush } = this, push = (v) => hand.inside ? clamp(v * .02, -.06, .06) : 0;
    this.echo.draw(this.warp, { last: 0, bass: sound.bass, hand: [hand.x, hand.y, push(hand.vx), push(hand.vy)], ...values }, () => {
      brush.blend("add");
      paint();
      if (hand.down) brush.dots([hand.x, hand.y, .3, -1, 1, 1, 1, .5]);
    });
    if (brush.joining) brush.blend("join");
    brush.fill(this.look, { last: 0, colours: colours.flat() });
  }
}

// ---- Smoke, after G-Force, the first iTunes visualizer. The wave is drawn into a current that carries it off.

class Smoke extends Drift {
  static title = "Smoke";
  constructor(brush) {
    super(brush, `vec2 one(vec2 p, int kind) { float r = length(p), a = atan(p.y, p.x);
        if (kind == 0) return turn(p, .012) * .981;
        if (kind == 1) return turn(p, .05 * exp(-r * 1.3)) * .99;
        if (kind == 2) return p * .994 + .009 * vec2(sin(p.y * 5. + time * .7), cos(p.x * 4. + time * .5));
        if (kind == 3) return p * (.985 + .016 * cos(a * 4. + time * .3));
        return p + vec2(sin(p.y * 3. + time) * .005, -.014 - .006 * cos(p.x * 6.)); }
      vec2 current(vec2 p) { return mix(p, mix(one(p, from), one(p, to), turnover), .75 + bass * .6); }`, { open: true, bright: 0.8 });
    this.from = 0; this.to = 1; this.turnover = 1; this.beats = 0; this.shape = 0;
  }
  press() { this.from = this.to; this.to = (this.to + 1) % 5; this.turnover = 0; this.shape = (this.shape + 1) % 3; }
  draw(sound, hand, colours, dt) {
    const { brush } = this, { wide, time } = brush;
    if (sound.hit && ++this.beats % 24 === 0) this.press();
    this.turnover = Math.min(1, this.turnover + dt * .8);
    const points = Array.from(sound.wave, (v, i) => {
      const t = i / (WAVE - 1), ease = Math.sin(t * Math.PI);
      if (this.shape === 0) return [(t * 2 - 1) * wide * .9, v * ease * .55];
      if (this.shape === 1) { const a = t * TAU + time * .2, r = .42 + sound.bass * .15 + v * ease * .3; return [Math.cos(a) * r, Math.sin(a) * r]; }
      const r = v * .75, a = t * Math.PI + time * .4;
      return [Math.cos(a) * r * 1.2, Math.sin(a) * r];
    });
    const light = .35 + sound.level * .5 + sound.beat * .25;
    this.flow(sound, hand, colours, { from: this.from, to: this.to, turnover: this.turnover }, () => brush.line(points, .012 + sound.beat * .01, () => [1, 1, 1, light]));
  }
}

// ---- Ink. Every beat opens a ring in the water, shaped by the wave, and the water curls it away.

class Ink extends Drift {
  static title = "Ink";
  constructor(brush) {
    super(brush, `vec2 current(vec2 p) { vec2 q = p + .5 * vec2(sin(p.y * 2.3 + time * .21), cos(p.x * 2.1 - time * .17));
        vec2 swirl = vec2(cos(q.y * 4.1 + time * .3) + .6 * cos(q.y * 9.3 - time * .4), -cos(q.x * 3.7 - time * .25) - .6 * cos(q.x * 8.7 + time * .35));
        return p * .998 + swirl * (.004 + bass * .006); }`, { keep: .987, soft: .08 });
    this.drops = []; this.side = 1;
  }
  press(hand) { this.drops.push({ x: hand.x, y: hand.y, size: .75, age: 0 }); }
  draw(sound, hand, colours, dt) {
    const { brush } = this, { wide } = brush;
    if (sound.hit || !(this.drops.at(-1)?.age < .8)) { // a slow drip when there are no drums
      this.side *= -1; // from side to side, so they don't pile up
      this.drops.push({ x: this.side * any(.1, .75) * wide, y: any(-.7, .7) * this.brush.room, size: .3 + sound.bass * .5, age: 0 });
    }
    this.drops = this.drops.filter((drop) => (drop.age += dt) < 1.6);
    this.flow(sound, hand, colours, {}, () => {
      for (const { x, y, size, age } of this.drops) {
        const open = 1 - Math.exp(-age * 2.2), fade = 1 - age / 1.6;
        const ring = Array.from({ length: 65 }, (_, i) => {
          const a = i / 64 * TAU, r = size * open * (1 + sound.wave[Math.abs(32 - i) * 2] * .3);
          return [x + Math.cos(a) * r, y + Math.sin(a) * r];
        });
        brush.line(ring, .014 + sound.level * .014, () => [1, 1, 1, fade * Math.max(.45, .15 + sound.level * .6)]);
      }
    });
  }
}

// ---- Whirlpool. The wave circles the edge and is pulled down the middle.

class Whirlpool extends Drift {
  static title = "Whirlpool";
  constructor(brush) {
    super(brush, `vec2 current(vec2 p) { float r = length(p); return turn(p, way * (.012 + .055 * exp(-r * 2.2)) * (.7 + bass * .8)) * (1.009 + .008 * bass); }
      float hold(vec2 p) { return .9 + .1 * smoothstep(.04, .3, length(p)); }`, { keep: .986 });
    this.way = 1; this.wanted = 1;
  }
  press() { this.wanted *= -1; }
  draw(sound, hand, colours, dt) {
    const { brush } = this, { wide, time } = brush;
    this.way = mix(this.way, this.wanted, Math.min(1, dt * 2));
    const arms = [0, 1, 2].map((arm) => Array.from({ length: 64 }, (_, i) => {
      const t = i / 63, a = time * .5 * this.way + arm / 3 * TAU + t * 1.7, r = .92 - sound.bass * .12 + sound.wave[i * 2] * Math.sin(t * Math.PI) * .22;
      return [Math.cos(a) * r * Math.max(1, wide * .85), Math.sin(a) * r];
    }));
    const light = .25 + sound.level * .6 + sound.beat * .3;
    this.flow(sound, hand, colours, { way: this.way }, () => { for (const arm of arms) brush.line(arm, .012 + sound.beat * .014, (t) => [1, 1, 1, light * Math.sin(t * Math.PI)]); });
  }
}

// ---- Silk. Fine threads, each moved by its own part of the music, leave folds of cloth behind them.

class Silk extends Drift {
  static title = "Silk";
  constructor(brush) {
    super(brush, `vec2 current(vec2 p) { vec2 q = turn(p, -way); q += vec2(.003 * sin(q.y * 4. + time * .4), .0075 * sin(q.x * 1.9 + time * .45) + .004 * sin(q.x * 4.3 - time * .6)) * (.8 + bass * .8); return turn(q, way) * .998; }`, { keep: .974, bright: 0.85 });
    this.angle = 0; this.wanted = 0;
  }
  press() { this.wanted += Math.PI / 4; }
  draw(sound, hand, colours, dt) {
    const { brush } = this, { wide, room, time } = brush, reach = Math.hypot(wide, room);
    this.angle = mix(this.angle, this.wanted, Math.min(1, dt * 2.5));
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    const threads = [2, 8, 16, 26, 36].map((band, n) => {
      const loud = sound.bands[band], points = Array.from({ length: 80 }, (_, i) => {
        const x = (i / 79 * 2 - 1) * reach;
        const y = (n - 2) * .24 * room + Math.sin(x * (1.3 + n * .25) + time * (.5 + n * .11) + n) * (.12 + loud * .28) + sound.wave[Math.floor(i * 1.6)] * .05 * (1 + sound.beat);
        return [x * c - y * s, x * s + y * c];
      });
      return { points, light: .12 + loud * .6 };
    });
    this.flow(sound, hand, colours, { way: this.angle }, () => { for (const { points, light } of threads) brush.line(points, .006 + sound.beat * .004, () => [1, 1, 1, light]); });
  }
}

// ---- Ripples. The wave closes into a ring and spreads over a pond.

class Ripples extends Drift {
  static title = "Ripples";
  constructor(brush) {
    super(brush, `vec2 current(vec2 p) { vec2 d = p - at; float r = length(d); return at + d * (1. - .011 / (r + .35) - .006 * bass) + .0015 * sin(p.yx * 13. + time); }`, { keep: .979 });
    this.x = this.y = this.toX = this.toY = 0; this.rings = [];
  }
  press(hand) { this.toX = hand.x; this.toY = hand.y; }
  draw(sound, hand, colours, dt) {
    const { brush } = this, ease = Math.min(1, dt * 3);
    this.x += (this.toX - this.x) * ease; this.y += (this.toY - this.y) * ease;
    if (sound.hit) this.rings.push({ age: 0, loud: sound.bass });
    this.rings = this.rings.filter((ring) => (ring.age += dt) < .35);
    const ring = (size, rough) => curve(97, (t, i) => { const a = t * TAU, r = size + sound.wave[Math.abs(48 - i) * 2] * rough; return [this.x + Math.cos(a) * r, this.y + Math.sin(a) * r]; });
    this.flow(sound, hand, colours, { at: [this.x, this.y] }, () => {
      brush.line(ring(.1 + sound.bass * .06, .05), .007, () => [1, 1, 1, .1 + sound.middle * .4]);
      for (const { age, loud } of this.rings) brush.line(ring(.12 + age * .5, .02), .016, () => [1, 1, 1, (.4 + loud * .6) * (1 - age / .35)]);
    });
  }
}

// ---- Jellyfish. They swim with the bass and trail their arms.

class Jellyfish extends Drift {
  static title = "Jellyfish";
  constructor(brush) {
    super(brush, `vec2 current(vec2 p) { return p + vec2(.004 * sin(p.y * 7. + time * 1.1 + p.x * 2.), .0065 + .002 * sin(p.x * 5. + time * .5)); }`, { keep: .976 });
    this.all = [{ x: -.45, y: -.3, size: .3, band: 3 }, { x: .45, y: .25, size: .23, band: 14 }, { x: 0, y: .8, size: .16, band: 26 }].map((one, i) => ({ ...one, homeX: one.x, homeY: one.y, open: 0, i }));
    this.called = 0;
  }
  press(hand) { this.called = 3; this.call = [hand.x, hand.y]; }
  draw(sound, hand, colours, dt) {
    const { brush } = this, { room, time } = brush, lines = [], dots = [];
    this.called -= dt;
    for (const one of this.all) {
      const loud = sound.bands[one.band];
      one.open += (loud * .6 + sound.bass * .4 - one.open) * Math.min(1, dt * 7);
      const [toX, toY] = this.called > 0 ? [this.call[0] + (one.i - 1) * .4, this.call[1] + one.i * .1] : [one.homeX + Math.sin(time * .3 + one.i * 2) * .25, one.homeY * room + Math.sin(time * .43 + one.i) * .25];
      one.x += (toX - one.x) * dt * 1.2; one.y += (toY - one.y) * dt * 1.2 + one.open * dt * .1;
      const w = one.size * (1.15 - one.open * .35), h = one.size * (.75 + one.open * .5);
      lines.push({ path: curve(40, (t) => { const a = Math.PI * t; return [one.x + Math.cos(a) * w, one.y + Math.sin(a) * h + sound.wave[Math.floor(t * 127)] * .02]; }), wide: .012, light: .2 + loud * .5 });
      lines.push({ path: curve(30, (t) => [one.x + (t * 2 - 1) * w, one.y + Math.sin(t * TAU * 3 + time * 3) * .018]), wide: .007, light: .12 + loud * .3 });
      for (let arm = -2; arm <= 2; arm++) dots.push(...glow(one.x + arm * w * .38 + Math.sin(time * 2.4 + arm) * .015, one.y - .02, .045, .3 + loud * .5));
    }
    this.flow(sound, hand, colours, {}, () => { for (const { path, wide, light } of lines) brush.line(path, wide, () => [1, 1, 1, light]); brush.dots(dots); });
  }
}

export const LIBRARY = [Smoke, Ink, Whirlpool, Silk, Ripples, Jellyfish];

// ---- Hearing

// Decides whether the drum just hit. bass is how loud the lows are now and usual is their average over the last second, both from 0 to 1. since is the seconds since the last beat.
export function isBeat(bass, usual, since) {
  // TODO(human): how eager should the visuals be? This works, but it's a guess at your taste.
  return bass > .3 && bass > usual * 1.18 && since > .22;
}

class Ear {
  constructor() {
    this.sound = { wave: new Float32Array(WAVE), bands: new Float32Array(BANDS), bass: 0, middle: 0, treble: 0, level: 0, beat: 0, hit: false };
    this.heard = null; this.usual = 0; this.since = 9; this.loudest = .55; this.swing = .2; this.silentFor = 0;
  }
  hear(bytes) { this.heard = bytes; }
  listen(dt) {
    const { sound, heard } = this;
    let top = 0, swing = 0;
    if (heard) {
      for (let i = 0; i < WAVE; i++) swing = Math.max(swing, Math.abs(heard[i] - 128) / 127);
      for (let i = 0; i < BANDS; i++) top = Math.max(top, heard[WAVE + i] / 255);
    }
    this.silentFor = top > .02 ? 0 : this.silentFor + dt;
    // follow the volume, so a quiet song or a low slider moves as much as a loud one
    this.loudest = Math.max(.55, top, this.loudest - dt * .03);
    this.swing = Math.max(.02, swing, this.swing * (1 - dt * .2));
    for (let i = 0; i < WAVE; i++) sound.wave[i] = heard ? mix(sound.wave[i], (heard[i] - 128) / 127 / this.swing, .6) : sound.wave[i] * .9;
    for (let i = 0; i < BANDS; i++) {
      const now = heard ? clamp((heard[WAVE + i] / 255 - this.loudest + .55) / .55) : 0;
      sound.bands[i] = now > sound.bands[i] ? mix(sound.bands[i], now, .65) : Math.max(now, sound.bands[i] - dt * 2.2);
    }
    const mean = (from, to) => { let sum = 0; for (let i = from; i < to; i++) sum += sound.bands[i]; return sum / (to - from); };
    sound.bass = mean(0, 10) ** 1.5; sound.middle = mean(10, 30); sound.treble = mean(30, 48); sound.level = mean(0, 48);
    this.since += dt;
    sound.hit = isBeat(sound.bass, this.usual, this.since);
    if (sound.hit) this.since = 0;
    sound.beat = sound.hit ? (calm.matches ? .3 : 1) : sound.beat * Math.exp(-dt * 5);
    this.usual = mix(this.usual, sound.bass, Math.min(1, dt * 1.5));
    return sound;
  }
}

// ---- Colours

const PLAIN = [[.45, .1, .3], [.85, .25, .4], [.95, .5, .35], [.75, .9, .45], [.6, .5, .85]];

function toHsl(r, g, b) {
  const high = Math.max(r, g, b), low = Math.min(r, g, b), l = (high + low) / 2, d = high - low;
  if (!d) return [0, 0, l];
  const h = high === r ? ((g - b) / d + 6) % 6 : high === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, d / (1 - Math.abs(2 * l - 1)), l];
}
function toRgb(h, s, l) {
  const f = (n) => { const k = (n + h * 12) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}

// The cover's strongest colours, made light enough to glow on black
export function coloursOf(image) {
  const size = 32, canvas = Object.assign(document.createElement("canvas"), { width: size, height: size }), paper = canvas.getContext("2d");
  paper.drawImage(image, 0, 0, size, size);
  const { data } = paper.getImageData(0, 0, size, size);
  const groups = Array.from({ length: 12 }, () => ({ weight: 0, x: 0, y: 0, s: 0 }));
  for (let i = 0; i < data.length; i += 4) {
    const [h, s, l] = toHsl(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255), weight = s * (1 - Math.abs(2 * l - 1)) + .001, group = groups[Math.floor(h * 12) % 12];
    group.weight += weight; group.x += Math.cos(h * TAU) * weight; group.y += Math.sin(h * TAU) * weight; group.s += s * weight;
  }
  const best = groups.sort((a, b) => b.weight - a.weight).filter((g) => g.weight > groups[0].weight * .06).slice(0, 5);
  const grey = best[0].weight < 25;
  return Array.from({ length: 5 }, (_, i) => {
    const g = best[i % best.length], again = Math.floor(i / best.length), hue = (Math.atan2(g.y, g.x) / TAU + 1 + again * .06) % 1;
    return toRgb(hue, grey ? .22 : clamp(g.s / g.weight * 1.25, .45, .95), [.5, .58, .64, .74, .6][i]);
  });
}

// ---- The show

export class Show {
  // top: says how far down the room for the light starts
  constructor(canvas, top) {
    this.canvas = canvas;
    this.top = top;
    this.brush = new Brush(canvas);
    this.made = []; // each is made when it's first picked
    this.shown = []; // the picked one last, and before it those still melting into it
    this.pick(0);
    this.ear = new Ear();
    this.hand = { x: 0, y: 0, vx: 0, vy: 0, inside: false, down: false };
    this.colours = PLAIN.map((c) => [...c]);
    this.wanted = PLAIN;
    this.on = false;
    const point = (e) => {
      const box = canvas.getBoundingClientRect();
      this.next = [((e.clientX - box.left) / box.width * 2 - 1) * this.brush.wide, (1 - (e.clientY - box.top) / box.height * 2) * this.brush.high + this.brush.lift];
      if (!this.hand.inside) [this.hand.x, this.hand.y] = this.next;
      this.hand.inside = true;
    };
    addEventListener("pointermove", point); // over the buttons too, since the light goes on behind them
    canvas.onpointerdown = (e) => { point(e); canvas.setPointerCapture(e.pointerId); [this.hand.x, this.hand.y] = this.next; this.hand.down = true; this.visual.press(this.hand); };
    canvas.onpointerup = canvas.onpointercancel = () => { this.hand.down = false; };
    document.documentElement.onpointerleave = () => { this.hand.inside = this.hand.down = false; };
    new ResizeObserver(() => this.fit()).observe(canvas);
    this.fit();
  }
  fit() {
    const { canvas, brush } = this, { clientWidth, clientHeight } = canvas;
    if (!clientWidth || !clientHeight) return;
    const sharp = Math.min(devicePixelRatio, 1.5), width = Math.round(clientWidth * sharp), height = Math.round(clientHeight * sharp);
    if (canvas.width !== width || canvas.height !== height) { [canvas.width, canvas.height] = [width, height]; brush.gl.viewport(0, 0, width, height); }
    const free = Math.max(60, clientHeight - this.top()), one = Math.min(clientWidth / 1.9, free / 2); // pixels
    brush.wide = clientWidth / 2 / one;
    brush.high = clientHeight / 2 / one;
    brush.room = free / 2 / one;
    brush.lift = brush.high - brush.room; // so 0 is in the middle of what's free
  }
  // seconds: how long the one before takes to melt into it
  pick(number, seconds = 0) {
    const visual = this.made[number] ??= new LIBRARY[number](this.brush), before = this.visual;
    if (visual === before) return;
    this.visual = visual;
    this.melting = seconds;
    const old = this.shown.find((one) => one.visual === visual);
    if (before && !old) visual.echo.take(before.echo); // the new current carries the old light off
    const others = this.shown.filter((one) => one !== old).sort((a, b) => b.strength - a.strength).slice(0, 2);
    this.shown = [...others, old ?? { visual, strength: before ? 0 : 1 }];
  }
  // What the picked one gains, the others lose
  melt(dt) {
    const now = this.shown.at(-1);
    now.strength = this.shown.length > 1 && this.melting ? Math.min(1, now.strength + dt / this.melting) : 1;
    if (now.strength === 1) this.shown = [now];
    const others = this.shown.slice(0, -1), sum = others.reduce((all, one) => all + one.strength, 0);
    for (const one of others) one.strength *= (1 - now.strength) / sum;
  }
  // image: the cover, or null
  wear(image) {
    this.wanted = image ? coloursOf(image) : PLAIN;
  }
  run(on) {
    if (on === this.on) return;
    this.on = on;
    this.last = performance.now();
    if (on) requestAnimationFrame((now) => this.frame(now));
  }
  frame(now) {
    if (!this.on) return;
    requestAnimationFrame((later) => this.frame(later));
    if (now - this.last < 14) return; // 60 a second is plenty, on any screen
    const dt = Math.min(.05, (now - this.last) / 1000) * (calm.matches ? .4 : 1), { hand } = this;
    this.last = now;
    this.brush.time += dt;
    if (this.next && dt) {
      const [x, y] = this.next, ease = .5;
      hand.vx = (x - hand.x) * ease / dt; hand.vy = (y - hand.y) * ease / dt;
      hand.x += (x - hand.x) * ease; hand.y += (y - hand.y) * ease;
    }
    this.colours.forEach((c, i) => c.forEach((v, j) => { c[j] = mix(v, this.wanted[i][j], Math.min(1, dt * 2)); }));
    const sound = this.ear.listen(dt);
    this.melt(dt);
    this.shown.forEach(({ visual, strength }, i) => {
      this.brush.strength = strength;
      this.brush.joining = i > 0;
      visual.draw(sound, hand, this.colours, dt);
    });
  }
}
