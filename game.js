'use strict';
const cv = document.getElementById('c'), g = cv.getContext('2d');
const W = 900, H = 500, GROUND = 440, GRAV = 900, R = 7, STEPS = 10;
const STUMP = { x: 80, top: 370, w: 18 };
const BAT = { grip: 28, from: 8, len: 78, width: 7 };
const AIR = 0.00004, MAGNUS = 0.004;     // air drag, and how hard spin bends the flight

let state = 'title', score = 0, best = 0, msg = '', wait = 0, balls = 0;
let shake = 0, freeze = 0;
try { best = Number(localStorage.getItem('wobbleBest')) || 0; } catch (e) {}

const mouse = { x: 190, y: 420 };
let angle = 1.3, spin = 0;               // bat angle (radians) and angular speed
let ball = null, fielders = [];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

// ---- Ragdoll batter: points [x, y, restX, restY, oldX, oldY, stiffness] -------------------
const pt = (x, y, k) => ({ x, y, rx: x, ry: y, ox: x, oy: y, k });
const body = {
  head: pt(135, 292, 60), neck: pt(133, 316, 90), hip: pt(128, 372, 140),
  kneeL: pt(116, 405, 90), footL: pt(110, 440, 400), kneeR: pt(148, 405, 90), footR: pt(158, 440, 400)
};
const bones = [['head','neck'], ['neck','hip'], ['hip','kneeL'], ['kneeL','footL'], ['hip','kneeR'], ['kneeR','footR']]
  .map(([a, b]) => [body[a], body[b], Math.hypot(body[a].x - body[b].x, body[a].y - body[b].y)]);
const elbow = { x: 150, y: 345, ox: 150, oy: 345 };   // a loose elbow that hangs and swings
const ARM = 34;

// The batter leans and crouches with the bat: reaching up and back, or down and forward
function pose() {
  const lean = clamp((mouse.x - 190) / 260, -1, 1), crouch = clamp((mouse.y - 300) / 140, 0, 1);
  body.head.rx = 135 + lean * 16;   body.head.ry = 292 + crouch * 22;
  body.neck.rx = 133 + lean * 12;   body.neck.ry = 316 + crouch * 20;
  body.hip.rx = 128 - lean * 5;     body.hip.ry = 372 + crouch * 12;
  body.kneeL.rx = 116 - crouch * 12; body.kneeR.rx = 148 + crouch * 12;
}

function stepBody(dt) {
  for (const p of Object.values(body)) {
    const vx = (p.x - p.ox) * 0.985, vy = (p.y - p.oy) * 0.985;
    p.ox = p.x; p.oy = p.y;
    p.x += vx + (p.rx - p.x) * p.k * dt * dt;
    p.y += vy + (p.ry - p.y) * p.k * dt * dt;
  }
  body.neck.x += spin * dt * 0.25;       // a hard swing drags the body with it
  for (const [a, b, len] of bones) {
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = (d - len) / d / 2;
    a.x += dx * f; a.y += dy * f; b.x -= dx * f; b.y -= dy * f;
  }
}

function stepArm(dt) {
  const vx = (elbow.x - elbow.ox) * 0.97, vy = (elbow.y - elbow.oy) * 0.97;
  elbow.ox = elbow.x; elbow.oy = elbow.y;
  elbow.x += vx; elbow.y += vy + GRAV * 0.6 * dt * dt;
  const b = batLine(), s = { x: body.neck.x, y: body.neck.y + 6 };
  for (let i = 0; i < 3; i++) {
    for (const o of [s, { x: b.hx, y: b.hy }]) {
      const dx = elbow.x - o.x, dy = elbow.y - o.y, d = Math.hypot(dx, dy) || 1;
      elbow.x = o.x + dx / d * ARM; elbow.y = o.y + dy / d * ARM;
    }
  }
}

// a knock to the body: ix, iy is the change in speed (pixels per substep) shared by the upper body
function kick(ix, iy) {
  for (const [p, w] of [[body.head, 1.2], [body.neck, 1], [body.hip, 0.5]]) { p.ox -= ix * w; p.oy -= iy * w; }
}

function stepBat(dt) {
  const target = Math.atan2(mouse.y - body.neck.y, mouse.x - body.neck.x);
  const diff = Math.atan2(Math.sin(target - angle), Math.cos(target - angle));
  spin += (diff * 260 - spin * 18) * dt; // spring + damping gives the bat weight
  spin = clamp(spin, -22, 22);
  angle += spin * dt;
}

function batLine() {
  const c = Math.cos(angle), s = Math.sin(angle);
  const hx = body.neck.x + c * BAT.grip, hy = body.neck.y + 8 + s * BAT.grip;
  return { hx, hy, ax: hx + c * BAT.from, ay: hy + s * BAT.from, bx: hx + c * BAT.len, by: hy + s * BAT.len };
}

// ---- Stumps and bails that really fall -----------------------------------------------------
const stumps = [0, 1, 2].map(i => ({ x: STUMP.x + i * 9, a: 0, w: 0, rest: false }));
const bails = [0, 1].map(i => ({ x: 0, y: 0, vx: 0, vy: 0, a: 0, w: 0, fly: false }));
function resetStumps() {
  for (const s of stumps) { s.a = s.w = 0; s.rest = false; }
  bails.forEach((b, i) => { b.x = STUMP.x + 4.5 + i * 9; b.y = STUMP.top - 3; b.vx = b.vy = b.a = b.w = 0; b.fly = false; });
}
resetStumps();

function wreck(vx) {
  const hard = Math.min(Math.abs(vx), 900) / 500;
  for (const s of stumps) s.w = -(1.5 + Math.random() * 2.5) * hard;
  for (const b of bails) { b.fly = true; b.vx = vx * 0.35 + (Math.random() - 0.5) * 80; b.vy = -260 - Math.random() * 120; b.w = (Math.random() - 0.5) * 30; }
  shake = 9; burst(STUMP.x + 9, STUMP.top + 10, 14, '#c9a36a', 240, 0.8);
}

function stepStumps(dt) {
  for (const s of stumps) {
    if (s.rest || (s.w === 0 && s.a === 0)) continue;
    s.w += 22 * Math.sin(s.a) * dt;       // gravity pulls harder the more it leans
    s.a += s.w * dt;
    if (Math.abs(s.a) > 1.45) {            // lands on the ground
      s.a = Math.sign(s.a) * 1.45; s.w *= -0.25;
      if (Math.abs(s.w) < 0.8) { s.w = 0; s.rest = true; }
    }
  }
  for (const b of bails) {
    if (!b.fly) continue;
    b.vy += GRAV * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.a += b.w * dt;
    if (b.y > GROUND - 2) { b.y = GROUND - 2; b.vy *= -0.3; b.vx *= 0.7; b.w *= 0.6; if (Math.abs(b.vy) < 20) b.vy = 0; }
  }
}

// ---- Dust, sparks and shake ------------------------------------------------------------------
const parts = [];
function burst(x, y, n, col, speed, up = 0.6) {
  for (let i = 0; i < n && parts.length < 300; i++) {
    const a = Math.random() * Math.PI * 2, s = speed * (0.3 + Math.random() * 0.7), life = 0.35 + Math.random() * 0.5;
    parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - speed * up, life, max: life, r: 1.5 + Math.random() * 2.5, col });
  }
}
function stepParts(dt) {
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life -= dt; p.vy += 500 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.y > GROUND) { p.y = GROUND; p.vy *= -0.3; p.vx *= 0.8; }
    if (p.life <= 0) parts.splice(i, 1);
  }
}

// ---- The bowler: runs in, swings the arm over, lets go, walks back -------------------------
const KINDS = [
  { name: 'Fast', pace: 1.12, spin: 0 },
  { name: 'Medium', pace: 1, spin: 6 },
  { name: 'Slower ball', pace: 0.66, spin: 55 },   // backspin: floats up, then grips and stops
  { name: 'Topspinner', pace: 0.85, spin: -60 }    // topspin: dips, skids on and kicks
];
const bowler = { x: 905, t: 0, phase: 'ready', kind: KINDS[0] };
const SHOULDER = 322, ARMLEN = 40;
function handPos() {
  const th = bowler.phase === 'throw' ? throwAngle() : 0.3;
  return { x: bowler.x - ARMLEN * Math.sin(th), y: SHOULDER + ARMLEN * Math.cos(th) };
}
function throwAngle() { const u = clamp(bowler.t / 0.26, 0, 1); return -0.8 + 3.2 * u * (0.6 + 0.4 * u); }

function stepBowler(dt) {
  bowler.t += dt;
  if (bowler.phase === 'run') {
    bowler.x = 905 - 58 * Math.min(1, bowler.t / 0.5);
    if (bowler.t >= 0.5) { bowler.phase = 'throw'; bowler.t = 0; }
  } else if (bowler.phase === 'throw') {
    if (bowler.t >= 0.26) { newBall(); bowler.phase = 'follow'; bowler.t = 0; }
  } else if (bowler.phase === 'follow') {
    bowler.x -= 40 * dt;
    if (bowler.t > 0.3) bowler.phase = 'back';
  } else if (bowler.phase === 'back') {
    bowler.x += 220 * dt;
    if (bowler.x >= 905) { bowler.x = 905; bowler.phase = 'ready'; }
  }
}

function newBall() {
  balls++;
  const k = bowler.kind, hand = handPos();
  const pace = (430 + Math.random() * 130 + Math.min(balls * 6, 150)) * k.pace;
  const bounceX = 220 + Math.random() * 170;
  // Solve a throw that first pitches at bounceX
  const x = hand.x, y = hand.y, t = (x - bounceX) / pace;
  const vy = (GROUND - R - y - 0.5 * GRAV * t * t) / t;
  ball = { x, y, vx: -pace, vy, w: k.spin, ang: 0, hit: false, bounced: false, struck: false, cool: 0, trail: [] };
}

// ---- Fielders drift toward a ball in the air ---------------------------------------------------
function placeFielders() {
  fielders = [];
  for (let i = 0; i < 3; i++) {
    fielders.push({ x: 390 + i * 160 + Math.random() * 90, y: 130 + Math.random() * 240, r: 26, t: 0, ph: Math.random() * 6 });
  }
}
function stepFielders(dt) {
  for (const f of fielders) {
    f.t += dt;
    if (ball && ball.hit && !ball.bounced) {
      const dx = ball.x - f.x, dy = ball.y - f.y, d = Math.hypot(dx, dy) || 1;
      if (d < 320) { f.x = clamp(f.x + dx / d * 55 * dt, 200, 880); f.y = clamp(f.y + dy / d * 55 * dt, 60, 400); }
    }
  }
}

function start() {
  score = 0; balls = 0; msg = ''; placeFielders(); resetStumps(); parts.length = 0;
  state = 'play'; wait = 0.8; ball = null; bowler.phase = 'ready'; bowler.x = 905;
}

function out(why) {
  state = 'over'; msg = why; wait = 0.8;
  if (score > best) { best = score; try { localStorage.setItem('wobbleBest', best); } catch (e) {} }
}

function endBall(runs, text) {
  score += runs; msg = text; ball = null; wait = 1.1;
  if (runs) placeFielders();
}

// ---- Ball physics -------------------------------------------------------------------------------
// One bounce off a surface. (nx, ny) points from the surface to the ball and (ux, uy) is the
// surface's own speed at the contact. The ball can grip and slide, so spin changes the bounce.
function impact(b, nx, ny, ux, uy, e, mu) {
  const rx = b.vx - ux, ry = b.vy - uy, vn = rx * nx + ry * ny;
  if (vn >= 0) return 0;
  const jn = -(1 + e) * vn;
  b.vx += jn * nx; b.vy += jn * ny;
  const tx = -ny, ty = nx, slip = rx * tx + ry * ty - b.w * R;   // how fast the ball's skin slides on it
  const jt = clamp(-slip / 3.5, -mu * jn, mu * jn);              // 3.5 is 1 + 1 / (2/5): a solid ball
  b.vx += jt * tx; b.vy += jt * ty; b.w = clamp(b.w - 2.5 * jt / R, -150, 150);
  return jn;
}

function collideBat(dt) {
  if (ball.cool > 0) { ball.cool -= dt; return; }
  const b = batLine(), dx = b.bx - b.ax, dy = b.by - b.ay;
  const t = clamp(((ball.x - b.ax) * dx + (ball.y - b.ay) * dy) / (dx * dx + dy * dy), 0, 1);
  const px = b.ax + dx * t, py = b.ay + dy * t;
  let nx = ball.x - px, ny = ball.y - py;
  const d = Math.hypot(nx, ny);
  if (d > R + BAT.width || d === 0) return;
  nx /= d; ny /= d;
  // velocity of the bat at the contact point
  const ux = -(py - body.neck.y - 8) * spin, uy = (px - body.neck.x) * spin;
  const jn = impact(ball, nx, ny, ux, uy, 0.65, 0.45);
  if (jn > 0) {
    const sp = Math.hypot(ball.vx, ball.vy);
    if (sp > 1400) { ball.vx *= 1400 / sp; ball.vy *= 1400 / sp; }
    ball.hit = true; ball.bounced = false; ball.cool = 0.06;
    kick(-nx * jn * 0.00012, -ny * jn * 0.00012);       // the ball pushes back on the batter
    burst(px, py, Math.min(12, jn / 90 | 0), '#ffd166', 260, 0.2);
    if (jn > 450) { shake = Math.max(shake, Math.min(8, jn / 180)); freeze = 0.04; }
  }
  ball.x = px + nx * (R + BAT.width); ball.y = py + ny * (R + BAT.width);
}

function stepBall(dt) {
  const b = ball, live = state === 'play';
  b.vy += GRAV * dt;
  const drag = AIR * Math.hypot(b.vx, b.vy) * dt;                  // air pushes back harder when it is fast
  b.vx -= b.vx * drag; b.vy -= b.vy * drag;
  const vx = b.vx, vy = b.vy;
  b.vx += MAGNUS * -b.w * vy * dt; b.vy += MAGNUS * b.w * vx * dt; // spin curves the flight
  b.w *= 1 - 0.3 * dt;
  b.x += b.vx * dt; b.y += b.vy * dt; b.ang += b.w * dt;
  collideBat(dt);
  if (b.y > GROUND - R) groundContact(b, dt);
  if (!b.struck && b.x < STUMP.x + STUMP.w + R && b.x > STUMP.x - R && b.y > STUMP.top - R) {
    b.struck = true; wreck(b.vx); b.vx *= 0.35; b.w *= 0.5;
    if (live) return out('Bowled!');
  }
  if (!live) return;
  if (b.hit && !b.bounced) {
    for (const f of fielders) {
      if (Math.hypot(b.x - f.x, b.y - f.y) < f.r + R) return out('Caught!');
    }
  }
  if (b.x > W + R) {
    if (!b.hit) return endBall(0, 'Missed');
    return b.bounced ? endBall(4, 'FOUR!') : endBall(6, 'SIX!');
  }
  const stopped = b.hit && b.bounced && b.vy === 0 && Math.abs(b.vx) < 40;
  if (stopped || b.x < -R || b.y < -600) {
    if (!b.hit) return endBall(0, 'Dot ball');
    const runs = b.x > 600 ? 3 : b.x > 380 ? 2 : 1;
    return endBall(runs, runs + (runs > 1 ? ' runs' : ' run'));
  }
}

function groundContact(b, dt) {
  b.y = GROUND - R;
  const pitch = b.x > 60 && b.x < 520, e = pitch ? 0.62 : 0.5, mu = pitch ? 0.5 : 0.75;
  b.bounced = true;
  if (b.vy > 45) {
    const v = b.vy;
    impact(b, 0, -1, 0, 0, e, mu);
    if (v > 120) burst(b.x, GROUND, Math.min(10, v / 60 | 0), pitch ? '#d9b98a' : '#7bc47f', 90, 1);
    return;
  }
  // rolling: the skin grips the ground, and a little rolling resistance slows it
  b.vy = 0;
  const slip = b.vx - b.w * R, lim = mu * GRAV * dt;
  const j = clamp(-slip / 3.5, -lim, lim);
  b.vx += j; b.w -= 2.5 * j / R;
  b.vx -= Math.sign(b.vx) * Math.min(Math.abs(b.vx), (pitch ? 60 : 150) * dt);
  if (Math.abs(b.vx - b.w * R) < 5) b.w = b.vx / R;
}

function update(dt) {
  pose();
  const h = dt / STEPS;
  for (let i = 0; i < STEPS; i++) {
    stepBody(h); stepArm(h); stepBat(h);
    if (ball) stepBall(h);
    stepStumps(h);
  }
  if (ball) { ball.trail.push(ball.x, ball.y); if (ball.trail.length > 40) ball.trail.splice(0, 2); }
  stepParts(dt); stepFielders(dt); stepBowler(dt);
  shake = Math.max(0, shake - dt * 30);
  if (wait > 0) wait -= dt;
  else if (state === 'play' && !ball && bowler.phase === 'ready') {
    msg = ''; bowler.kind = KINDS[Math.random() * KINDS.length | 0]; bowler.phase = 'run'; bowler.t = 0;
  }
}

// ---- Drawing ---------------------------------------------------------------------------------------
function line(x1, y1, x2, y2, w, col) {
  g.strokeStyle = col; g.lineWidth = w; g.lineCap = 'round';
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
}
function dot(x, y, r, col) { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
function text(s, x, y, size, col = '#fff') {
  g.fillStyle = col; g.font = `bold ${size}px system-ui,sans-serif`; g.textAlign = 'center'; g.fillText(s, x, y);
}

function drawBowler() {
  if (bowler.x >= 900) return;
  const x = bowler.x, run = bowler.phase === 'run' ? bowler.t * 24 : bowler.phase === 'back' ? bowler.t * 14 : 0;
  const lean = bowler.phase === 'run' ? -4 : bowler.phase === 'follow' ? -10 : 0;
  const sw = Math.sin(run) * 16;
  line(x, 386, x - sw, GROUND, 8, '#274c6b'); line(x, 386, x + sw, GROUND, 8, '#274c6b');
  line(x, 386, x + lean, SHOULDER, 14, '#457b9d');
  dot(x + lean, SHOULDER - 16, 12, '#c68642');
  const h = handPos();
  line(x + lean, SHOULDER, h.x + lean, h.y, 7, '#c68642');
  if (bowler.phase === 'run' || bowler.phase === 'throw') text(bowler.kind.name, x - 4, 262, 15, 'rgba(20,33,61,.8)');
}

function draw() {
  g.save();
  if (shake > 0) g.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
  g.fillStyle = '#8ecae6'; g.fillRect(-20, -20, W + 40, GROUND + 20);
  g.fillStyle = '#4f9d52'; g.fillRect(-20, GROUND, W + 40, H - GROUND + 20);
  g.fillStyle = '#d9b98a'; g.fillRect(60, GROUND, 460, 12);
  if (ball) {   // shadow shrinks and fades as the ball goes up
    const high = clamp((GROUND - ball.y) / 330, 0, 1);
    g.fillStyle = `rgba(0,0,0,${0.3 - high * 0.22})`; g.beginPath();
    g.ellipse(ball.x, GROUND + 5, R * (1.6 - high), 3, 0, 0, 7); g.fill();
  }
  for (const f of fielders) {
    const y = f.y + Math.sin(f.t * 2 + f.ph) * 4;
    dot(f.x, y, f.r, 'rgba(230,57,70,.35)'); dot(f.x, y - 7, 7, '#9d0208');
    line(f.x, y, f.x, y + 12, 6, '#9d0208'); line(f.x - 14, y - 4, f.x + 14, y - 4, 4, '#9d0208');
  }
  for (const s of stumps) line(s.x, GROUND, s.x + Math.sin(s.a) * 70, GROUND - Math.cos(s.a) * 70, 4, '#7a4b22');
  for (const b of bails) {
    const c = Math.cos(b.a) * 4.5, s = Math.sin(b.a) * 4.5;
    line(b.x - c, b.y - s, b.x + c, b.y + s, 3, '#e9c46a');
  }
  for (const [a, b] of bones) line(a.x, a.y, b.x, b.y, 9, '#f8f9fa');
  dot(body.head.x, body.head.y, 14, '#c68642');
  dot(body.head.x, body.head.y - 6, 12, '#1d3557');
  const bat = batLine();
  line(body.neck.x, body.neck.y + 6, elbow.x, elbow.y, 7, '#c68642');
  line(elbow.x, elbow.y, bat.hx, bat.hy, 7, '#c68642');
  line(bat.hx, bat.hy, bat.ax, bat.ay, 5, '#222');
  line(bat.ax, bat.ay, bat.bx, bat.by, BAT.width * 2, '#e9c46a');
  drawBowler();
  if (ball) {
    const tr = ball.trail;
    for (let i = 0; i < tr.length; i += 2) dot(tr[i], tr[i + 1], R * (0.15 + 0.5 * i / tr.length), `rgba(208,0,0,${0.05 + 0.2 * i / tr.length})`);
    dot(ball.x, ball.y, R, '#d00000');
    const c = Math.cos(ball.ang) * R * 0.8, s = Math.sin(ball.ang) * R * 0.8;
    line(ball.x - c, ball.y - s, ball.x + c, ball.y + s, 1.5, '#fff');   // the seam turns with the spin
  }
  for (const p of parts) { g.globalAlpha = Math.max(0, p.life / p.max); dot(p.x, p.y, p.r, p.col); }
  g.globalAlpha = 1;
  g.restore();
  g.fillStyle = 'rgba(0,0,0,.55)'; g.fillRect(12, 12, 230, 36);
  text(`Runs ${score}    Best ${best}`, 127, 37, 18);
  if (state === 'title') text('Click to play', W / 2, 220, 40, '#14213d');
  else if (msg) text(msg, W / 2, 110, 44, '#14213d');
  if (state === 'over') text('Click to bat again', W / 2, 160, 24, '#14213d');
}

function aim(e) {
  const r = cv.getBoundingClientRect();
  mouse.x = (e.clientX - r.left) * W / r.width;
  mouse.y = (e.clientY - r.top) * H / r.height;
}
cv.addEventListener('pointermove', aim);
cv.addEventListener('pointerdown', e => {
  aim(e);
  if (state === 'title' || (state === 'over' && wait <= 0)) start();
});

let last = 0;
function loop(t) {
  const dt = Math.min((t - last) / 1000 || 0, 1 / 30);
  last = t;
  if (freeze > 0) { freeze -= dt; stepParts(dt); }   // a hard hit stops time for a moment
  else update(dt);
  draw(); requestAnimationFrame(loop);
}
requestAnimationFrame(loop);
