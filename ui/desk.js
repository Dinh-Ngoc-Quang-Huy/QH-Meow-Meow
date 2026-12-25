"use strict";
// Mèo desktop. Chạy bằng Chakra có sẵn trong Windows (không có trình duyệt): file này giả lập
// phần canvas mà bộ xương mèo cần, ghi lại thành dãy lệnh để Rust vẽ.

let clock = 0;
globalThis.performance = { now: () => clock };

// ---- Canvas tối giản. Mọi toạ độ được đổi ra pixel thật ngay tại đây ----
// Lệnh: 0 moveTo, 1 lineTo, 2 quad, 3 cubic, 4 close, 5 fill, 6 stroke, 7 clip, 8 save, 9 restore, 10 beginPath
const colors = new Map();
function rgba(css){
  let c = colors.get(css);
  if (c) return c;
  if (css[0] === '#'){
    let h = css.slice(1);
    if (h.length < 6) h = [...h].map(x => x + x).join('');
    c = [0, 2, 4].map(i => parseInt(h.slice(i, i+2), 16));
    c.push(h.length === 8 ? parseInt(h.slice(6), 16)/255 : 1);
  } else {
    const n = (css.match(/[\d.]+/g) || [0,0,0,0]).map(Number);
    c = [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
  }
  if (colors.size < 500) colors.set(css, c);
  return c;
}

const ctx = {
  ops: [], m: [1,0,0,1,0,0], stack: [], open: false,
  fillStyle: '#000', strokeStyle: '#000', lineWidth: 1, lineCap: 'butt', lineJoin: 'miter', globalAlpha: 1,
  STATE: ['fillStyle','strokeStyle','lineWidth','lineCap','lineJoin','globalAlpha'],
  pt(x, y){ const m = this.m; this.ops.push(m[0]*x + m[2]*y + m[4], m[1]*x + m[3]*y + m[5]); },
  save(){ const s = {m: this.m.slice()}; for (const k of this.STATE) s[k] = this[k]; this.stack.push(s); this.ops.push(8); },
  restore(){ const s = this.stack.pop(); if (!s) return; this.m = s.m; for (const k of this.STATE) this[k] = s[k]; this.ops.push(9); },
  setTransform(a,b,c,d,e,f){ this.m = [a,b,c,d,e,f]; },
  getTransform(){ const [a,b,c,d,e,f] = this.m; return {a,b,c,d,e,f}; },
  transform(a,b,c,d,e,f){
    const m = this.m;
    this.m = [m[0]*a + m[2]*b, m[1]*a + m[3]*b, m[0]*c + m[2]*d, m[1]*c + m[3]*d,
              m[0]*e + m[2]*f + m[4], m[1]*e + m[3]*f + m[5]];
  },
  translate(x, y){ this.transform(1,0,0,1,x,y); },
  scale(x, y){ this.transform(x,0,0,y,0,0); },
  rotate(a){ const c = Math.cos(a), s = Math.sin(a); this.transform(c,s,-s,c,0,0); },
  beginPath(){ this.ops.push(10); this.open = false; },
  closePath(){ this.ops.push(4); },
  moveTo(x, y){ this.ops.push(0); this.pt(x, y); this.open = true; },
  lineTo(x, y){ this.ops.push(this.open ? 1 : 0); this.pt(x, y); this.open = true; },
  quadraticCurveTo(a, b, x, y){ if (!this.open) this.moveTo(a, b); this.ops.push(2); this.pt(a, b); this.pt(x, y); },
  bezierCurveTo(a, b, c, d, x, y){ if (!this.open) this.moveTo(a, b); this.ops.push(3); this.pt(a, b); this.pt(c, d); this.pt(x, y); },
  arc(x, y, r, a0, a1, ccw){ this.ellipse(x, y, r, r, 0, a0, a1, ccw); },
  ellipse(x, y, rx, ry, rot, a0, a1, ccw){
    const TAU = Math.PI*2;
    let d = ccw ? a0 - a1 : a1 - a0;
    d = d >= TAU ? TAU : ((d % TAU) + TAU) % TAU;
    if (ccw) d = -d;
    const cr = Math.cos(rot), sr = Math.sin(rot);
    const at = (u, v) => [x + rx*u*cr - ry*v*sr, y + rx*u*sr + ry*v*cr];
    this.lineTo(...at(Math.cos(a0), Math.sin(a0)));
    const n = Math.max(1, Math.ceil(Math.abs(d) / (Math.PI/2) - 1e-6)), step = d/n, k = 4/3*Math.tan(step/4);
    for (let i = 0; i < n; i++){
      const s = a0 + i*step, e = s + step, c1 = Math.cos(s), s1 = Math.sin(s), c2 = Math.cos(e), s2 = Math.sin(e);
      this.bezierCurveTo(...at(c1 - k*s1, s1 + k*c1), ...at(c2 + k*s2, s2 - k*c2), ...at(c2, s2));
    }
  },
  paint(op, style){
    const c = rgba(style), a = c[3]*Math.max(0, Math.min(1, this.globalAlpha));
    this.ops.push(op, c[0], c[1], c[2], a);
  },
  fill(){ this.paint(5, this.fillStyle); },
  stroke(){
    const m = this.m, s = Math.sqrt(Math.abs(m[0]*m[3] - m[1]*m[2])) || 1;
    this.paint(6, this.strokeStyle);
    this.ops.push(this.lineWidth*s, {butt:0, round:1, square:2}[this.lineCap] || 0, {miter:0, round:1, bevel:2}[this.lineJoin] || 0);
  },
  clip(){ this.ops.push(7); },
};

// ---- Âm thanh: cùng quy tắc như trong cửa sổ app. Rust lấy events sau mỗi khung ----
const VOICES = {
  cat:     {loud:['meow1','meow2','meow3','meow4'], soft:['mew1','mew2'], happy:'purr', sleep:'sleep'},
  dog:     {loud:['bark1','bark2','bark3','bark4'], soft:['boof1','boof2'], happy:'pant', sleep:'dogsleep'},
  pug:     {loud:['ruff1','ruff2','ruff3'], soft:['ruff1','ruff2'], happy:'pant', sleep:'dogsleep'},
  dachshund:{loud:['arf1','arf2','arf3'], soft:['arf1','arf2'], happy:'pant', sleep:'dogsleep'},
  hamster: {loud:['squeak1','squeak2','squeak3','squeak4'], soft:['peep1','peep2'], happy:'nibble', sleep:'hamsleep'},
  rabbit:  {loud:['thump1','thump2','thump3'], soft:['thumplow1','thumplow2'], happy:'munch', sleep:'rabbitsleep'},
};
let events = [], lastMeow = 0, sleepSince = 0;
const loops = new Set();
const voice = () => VOICES[CatRig.animal] || VOICES.cat;
const pitch = () => CatRig.coat === 'orange' ? .88 : CatRig.coat === 'black' ? 1.06 : 1;
const pick = list => list[Math.floor(Math.random()*list.length)];
const play = (name, rate = 1) => events.push(`play ${name} ${rate.toFixed(3)}`);
function loop(name, on, rate = 1){
  if (on === loops.has(name)) return;
  on ? loops.add(name) : loops.delete(name);
  events.push(`${on ? 'start' : 'stop'} ${name} ${rate.toFixed(3)}`);
}
function meow(loud){
  if (clock - lastMeow < (loud > .5 ? 700 : 350)) return;
  lastMeow = clock;
  play(pick(loud > .5 ? voice().loud : voice().soft), pitch()*(.95 + Math.random()*.1));
}

// ---- Con mèo ----
const SCALE = 1;   // cỡ thú
// Nhịp thong thả: đứng yên lâu hơn mới ngồi, ngồi lâu hơn mới nằm ngủ
CatController.TUNE.sitAfter = 4;
CatController.TUNE.sleepAfter = 9;
CatController.TUNE.faceAfter = 1.2;
const CALM = .75;   // tốc độ diễn khi không phải đang đi hay chạy

let controller, bounds = [0, 0], cat = {x: 0, y: 0};
let held = null;      // đang bị nắm kéo đi
let parked = false;   // bị đặt sang một bên, không theo chuột nữa

function spawn(x, y){
  controller = CatController.create({x, y, scale: SCALE});
  controller.setBounds(bounds[0], bounds[1]);
  controller.pointerMove(x, y, clock);
  controller.on('meow', ({loud}) => meow(loud));
  controller.on('hit', ({side}) => { play(side === 'both' ? 'pats' : 'pat', 1 + (Math.random()-.5)*.16); kickYarn(); });
  controller.on('state', ({state, prev}) => {
    if (state === 'stretch') play('rub');
    else if (prev === 'stretch' && state !== 'spinFall') play('drop');
    if (state === 'spinFall') play('fall');
    if (state === 'sleep') sleepSince = clock;
    if (prev === 'sleep' || state === 'wake') meow(0);
  });
}
function start(coat, width, height, mouseX, mouseY, now){
  clock = now;
  CatRig.coat = coat;
  CatClips.animal = CatRig.animal;
  for (const name of [...loops]) loop(name, false);
  bounds = [width, height];
  held = null; parked = false; roam = null; yarn = null; nextCall = 0;
  spawn(mouseX, mouseY);
  cat = {x: mouseX, y: mouseY};
  meow(1);   // chào một tiếng khi xuất hiện
}
// chuột đang ở trên mình mèo
const onCat = (x, y) => Math.hypot(x - cat.x, y - (cat.y - 22)) < 42;
// khai báo bằng function để Rust thấy được qua globalThis
function move(x, y, now){
  clock = now;
  if (parked || held || onCat(x, y)) return;   // đứng yên để còn nắm được
  controller.pointerMove(x, y, now);
}
function press(side, x, y, now){
  clock = now;
  if (!parked && !held) controller.press(side, x, y, now);
}
function call(loud, now){ clock = now; controller.meow(loud); }

// ---- Nắm kéo mèo bằng chuột trái ----
function grabCat(x, y, now){
  clock = now;
  held = {dx: cat.x - x, dy: cat.y - y, x0: x, y0: y, moved: false};
}
function dragTo(x, y){
  if (!held) return;
  if (Math.hypot(x - held.x0, y - held.y0) > 6) held.moved = true;
  cat = {x: x + held.dx, y: y + held.dy};
}
function dropCat(x, y, now){
  if (!held) return;
  clock = now;
  const moved = held.moved;
  held = null;
  if (moved){
    // đặt xuống đúng chỗ thả: điểm nhắm nằm trước mặt mèo một khoảng bằng tầm tay
    const reach = controller._.facts.reach, hx = cat.x - reach*Math.SQRT1_2, hy = cat.y + reach*Math.SQRT1_2*.3746;
    spawn(hx, hy);
    if (roam){ Object.assign(roam, {x: hx, y: hy, walking: false, act: false, wait: clock + 12000}); yarn = null; }
    else parked = true;
  } else if (parked){
    parked = false;   // bấm một cái: đi theo chuột trở lại
    meow(0);
    controller.pointerMove(x, y, now);
  } else meow(0);
}
function isParked(){ return parked ? '1' : '0'; }

// lăn chuột: delta của Windows, một nấc 120, dương là lăn lên
function wheel(delta, now){ clock = now; if (!parked && !held) controller.scroll(0, -delta*.85, now); }

// ---- Kêu ngẫu nhiên, lâu lâu một tiếng (đang ngủ thì để yên) ----
let nextCall = 0;
function randomCall(){
  if (clock < nextCall) return;
  if (nextCall && controller.state !== 'sleep') controller.meow(Math.random() < .5 ? 1 : 0);
  nextCall = clock + 15000 + Math.random()*30000;
}

// ---- Thả tự do: một "con chuột ảo" dẫn mèo đi khắp các màn hình ----
let screens = [], roam = null;
function setScreens(text){ screens = text.split(';').filter(Boolean).map(s => s.split(',').map(Number)); }
const between = (a, b) => a + Math.random()*(b - a);
function setFree(on, mouseX, mouseY){
  parked = false;
  controller.drop();
  yarn = null;
  nextYarn = clock + between(6000, 15000);
  roam = on ? {x: mouseX, y: mouseY, tx: mouseX, ty: mouseY, speed: 90, wait: clock + 2000, walking: false} : null;
}
function newTarget(){
  const [x, y, w, h] = pick(screens), far = Math.random() < .2;
  roam.tx = x + between(.08, .92)*w;
  roam.ty = y + between(.15, .92)*h;
  roam.speed = far ? between(240, 340) : between(65, 120);   // thỉnh thoảng chạy, còn lại đi dạo
  roam.walking = true;
}
// [việc, số giây đứng lại để làm]
const ACTS = [['meow',4], ['stretch',5], ['roll',4], ['pawLeft',2.5], ['pawRight',2.5], ['pawBoth',3],
  ['purr360',5], ['spinFall',6], ['sit',9], ['lieDown',12], ['sleep',22], ['loading',6], ['idle',4]];
function step(tx, ty, speed, dt){
  const dx = tx - roam.x, dy = ty - roam.y, d = Math.hypot(dx, dy), far = speed*dt;
  if (d <= far){ roam.x = tx; roam.y = ty; } else { roam.x += dx/d*far; roam.y += dy/d*far; }
  controller.pointerMove(roam.x, roam.y, clock);
  return d <= far;
}
function wander(dt){
  if (!roam || !screens.length || held) return;
  if (!yarn && clock >= nextYarn && !roam.walking) spawnYarn();
  if (yarn){ playYarn(dt); return; }
  if (roam.walking){
    if (step(roam.tx, roam.ty, roam.speed, dt)){
      roam.walking = false;
      roam.wait = clock + between(2000, 4500);
      roam.act = true;
    }
  } else if (clock >= roam.wait){
    if (roam.act){
      roam.act = false;
      const [name, seconds] = pick(ACTS);
      controller.trigger(name);
      roam.wait = clock + seconds*1000*between(.8, 1.4);
    } else newTarget();
  }
}

// ---- Cuộn len (chỉ khi thả tự do) ----
let yarn = null, nextYarn = 0;
const screenAt = (x, y) => screens.find(([l, t, w, h]) => x >= l && x < l+w && y >= t && y < t+h) || screens[0];
function spawnYarn(){
  const box = screenAt(cat.x, cat.y), [l, t, w, h] = box;
  const side = cat.x > l + w/2 ? -1 : 1;
  yarn = {box, x: cat.x + side*between(160, 260), y: Math.max(t + 80, Math.min(t + h - 12, cat.y + between(-60, 60))),
          vx: -side*60, vy: 0, roll: 0, turns: 0, max: 4 + Math.floor(Math.random()*3), wait: clock + 900, end: 0,
          push: null, pushed: false};
}
// Cú vỗ trúng thì cuộn len văng đi
function kickYarn(){
  if (!yarn || yarn.push || Math.hypot(yarn.x - roam.x, yarn.y - roam.y) > 45) return;
  const a = between(0, Math.PI*2), v = between(220, 420);
  yarn.vx = Math.cos(a)*v; yarn.vy = Math.sin(a)*v*.5;
  yarn.wait = clock + between(1500, 2600);   // ngắm cuộn len một chút rồi mới đuổi
}
const inside = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// Vươn chân đẩy cuộn len lăn vòng vòng (cùng tư thế khi kéo len trong cửa sổ app)
function startPush(){
  const time = between(5000, 9000);
  controller.grab({until: clock + time});
  yarn.push = {end: clock + time, dir: between(0, Math.PI*2), spin: between(1.1, 1.9)*(Math.random() < .5 ? -1 : 1),
               speed: between(70, 115), change: clock + between(1800, 3200)};
  yarn.pushed = true;
  yarn.vx = yarn.vy = 0;
}
function pushYarn(dt){
  const p = yarn.push, [l, t, w, h] = yarn.box;
  if (clock >= p.end){
    yarn.push = null;
    controller.drop();
    yarn.vx = Math.cos(p.dir)*170; yarn.vy = Math.sin(p.dir)*90;   // buông ra, len còn trớn lăn thêm
    yarn.wait = clock + 2000;
    return;
  }
  if (clock >= p.change){ p.spin = -p.spin*between(.7, 1.3); p.change = clock + between(1800, 3200); }
  p.dir += p.spin*dt;
  // sắp đụng mép màn hình thì quay vào giữa
  if (yarn.x < l+120 || yarn.x > l+w-90 || yarn.y < t+110 || yarn.y > t+h-30)
    p.dir = Math.atan2(t + h/2 - yarn.y, l + w/2 - yarn.x);
  const x = inside(yarn.x + Math.cos(p.dir)*p.speed*dt, l+70, l+w-30);
  const y = inside(yarn.y + Math.sin(p.dir)*p.speed*.6*dt, t+60, t+h-6);
  yarn.roll += (x-yarn.x + y-yarn.y)/15;
  yarn.x = x; yarn.y = y;
  roam.x = x; roam.y = y - 15;
  controller.pointerMove(roam.x, roam.y, clock);
}
function playYarn(dt){
  if (yarn.push){ pushYarn(dt); return; }
  const [l, t, w, h] = yarn.box;
  let x = yarn.x + yarn.vx*dt, y = yarn.y + yarn.vy*dt;
  if (x < l+70 || x > l+w-30){ yarn.vx *= -.7; x = inside(x, l+70, l+w-30); }
  if (y < t+60 || y > t+h-6){ yarn.vy *= -.7; y = inside(y, t+60, t+h-6); }
  yarn.roll += (x-yarn.x + y-yarn.y)/15;
  yarn.x = x; yarn.y = y;
  const f = Math.exp(-2.2*dt); yarn.vx *= f; yarn.vy *= f;
  if (yarn.end){
    if (clock > yarn.end){ yarn = null; nextYarn = clock + between(35000, 80000); roam.walking = false; roam.act = false; roam.wait = clock + 3000; }
    return;
  }
  if (clock < yarn.wait) return;
  if (!step(yarn.x, yarn.y - 15, 130, dt)) return;
  if (yarn.turns >= yarn.max){   // chơi chán rồi: nằm cạnh cuộn len một lúc
    controller.trigger('lieDown');
    yarn.end = clock + 7000;
    return;
  }
  yarn.turns++;
  // lượt đầu luôn đẩy, về sau lúc đẩy lúc vỗ
  if (!yarn.pushed || Math.random() < .55) startPush();
  else {
    controller.press(pick(['left','right','both']), roam.x, roam.y, clock);
    yarn.wait = clock + 1500;
  }
}
// len nằm trước mèo (vẽ đè lên mèo) khi ở thấp hơn chân mèo hoặc đang được đẩy
function yarnFront(){ return yarn && (yarn.push || yarn.y > cat.y) ? '1' : '0'; }
// Trả về [góc trái, góc trên, ...lệnh vẽ] của cuộn len, hoặc mảng rỗng
function yarnFrame(dpi, w, h){
  if (!yarn) return new Float64Array(0);
  const left = Math.round(yarn.x*dpi - w/2 - 20*dpi), top = Math.round((yarn.y-12)*dpi - h/2);
  ctx.ops = [left, top]; ctx.stack = []; ctx.open = false;
  ctx.setTransform(dpi, 0, 0, dpi, -left, -top);
  ctx.save(); ctx.lineCap = 'round';
  const thread = () => { ctx.beginPath(); ctx.moveTo(yarn.x, yarn.y-6); ctx.quadraticCurveTo(yarn.x-30, yarn.y+9, yarn.x-58, yarn.y-1); };
  thread(); ctx.strokeStyle = '#f6f6f3'; ctx.lineWidth = 7; ctx.stroke();
  thread(); ctx.strokeStyle = '#e9b53a'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = 'rgba(0,0,0,.1)'; ctx.beginPath(); ctx.ellipse(yarn.x+6, yarn.y, 20, 7, 0, 0, 7); ctx.fill();
  ctx.translate(yarn.x, yarn.y-15);
  ctx.fillStyle = '#f6f6f3'; ctx.beginPath(); ctx.arc(0,0,19,0,7); ctx.fill();
  ctx.fillStyle = '#e9b53a'; ctx.beginPath(); ctx.arc(0,0,15,0,7); ctx.fill(); ctx.clip();
  ctx.rotate(yarn.roll); ctx.strokeStyle = '#b98a22'; ctx.lineWidth = 1.5;
  for (let i=-2;i<=2;i++){ ctx.beginPath(); ctx.ellipse(i*6,0,9,19,.5,0,7); ctx.stroke(); }
  ctx.restore();
  return new Float64Array(ctx.ops);
}

// Trả về [góc trái, góc trên của cửa sổ, ...lệnh vẽ] theo pixel thật
function frame(dt, now, dpi, w, h){
  clock = now;
  wander(dt);
  randomCall();
  let pose, scale = SCALE;
  if (held){
    pose = CatClips.clips.pawBoth.pose(.27, 0);   // bị nhấc lên: giơ hai chân trước
    pose.root.yaw -= Math.PI/8;
  } else {
    const moving = controller.state === 'walk' || controller.state === 'run';
    const out = controller.update(dt*(moving ? 1 : CALM), now);
    pose = out.pose; scale = out.scale;
    cat = {x: out.x, y: out.y};
  }
  const {x, y} = cat;
  const state = controller.state, v = voice();
  loop(v.happy, state === 'purr360', pitch());
  loop('roll', state === 'roll');
  loop(v.sleep, state === 'sleep' && now - sleepSince < 14000, pitch());
  const left = Math.round(x*dpi - w/2), top = Math.round(y*dpi - h*.7);
  ctx.ops = [left, top]; ctx.stack = []; ctx.open = false;
  ctx.setTransform(dpi, 0, 0, dpi, -left, -top);
  CatRig.draw(ctx, pose, {x, y, scale});
  return new Float64Array(ctx.ops);
}
function takeEvents(){ const e = events; events = []; return e.join('\n'); }
// Đang ngủ hay ngồi yên thì vẽ thưa lại cho đỡ tốn CPU
function restingText(){ return /sleep|sit|lieDown/.test(controller.state) ? '1' : '0'; }
