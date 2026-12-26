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
  cat:     {loud:['meow1','meow2','meow3','meow4','angry4'], soft:['mew1','mew2'], happy:'purr', sleep:'sleep'},
  dog:     {loud:['bark1','bark2','bark3','bark4','dog'], soft:['boof1','boof2'], happy:'pant', sleep:'dogsleep'},
  pug:     {loud:['ruff1','ruff2','ruff3','dog'], soft:['ruff1','ruff2'], happy:'pant', sleep:'dogsleep'},
  dachshund:{loud:['arf1','arf2','arf3','dog'], soft:['arf1','arf2'], happy:'pant', sleep:'dogsleep'},
  hamster: {loud:['squeak1','squeak2','squeak3','squeak4'], soft:['peep1','peep2'], happy:'nibble', sleep:'hamsleep'},
  rabbit:  {loud:['thump1','thump2','thump3'], soft:['thumplow1','thumplow2'], happy:'munch', sleep:'rabbitsleep'},
  fox:     {loud:['arf1','arf2','arf3'], soft:['peep1','peep2'], happy:'pant', sleep:'dogsleep'},
  capybara:{loud:['peep1','peep2'], soft:['peep1','peep2'], happy:'nibble', sleep:'hamsleep'},
};
let events = [], lastMeow = 0, sleepSince = 0;
const loops = new Set();
const voice = () => VOICES[CatRig.animal] || VOICES.cat;
const pitch = () => CatRig.coat === 'capybara' ? .75 : CatRig.coat === 'orange' ? .88 : CatRig.coat === 'black' ? 1.06 : 1;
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
  kennel = null; tied = false; freeOn = false; temp = false; bell = null; singing = 0; nap = null; hop = null; going = 0; nextNap = 0; borrowed = false;
  spawn(mouseX, mouseY);
  cat = {x: mouseX, y: mouseY};
  startedAt = clock; autoSing = false;
  meow(1);   // chào một tiếng khi xuất hiện
}
// chuột đang ở trên mình mèo
const onCat = (x, y) => Math.hypot(x - cat.x, y - (cat.y - 22)) < 42;
// khai báo bằng function để Rust thấy được qua globalThis
function move(x, y, now){
  clock = now;
  if (nap || hop || going || singing || temp || tied || parked || held || onCat(x, y)) return;   // đứng yên để còn nắm được
  controller.pointerMove(x, y, now);
}
function press(side, x, y, now){
  clock = now;
  if (!nap && !hop && !going && !singing && !temp && !tied && !parked && !held) controller.press(side, x, y, now);
}
function call(loud, now){ clock = now; controller.meow(loud); }

// ---- Nắm kéo mèo bằng chuột trái ----
function grabCat(x, y, now){
  clock = now;
  hop = null; going = 0; dropBorrowed();
  if (yarn) endToy();
  held = {dx: cat.x - x, dy: cat.y - y, x0: x, y0: y, moved: false};
}
// bị nhấc lên thì mèo gắt, chó sủa
const GRAB = {cat: 'angry4', dog: 'dog', pug: 'dog', dachshund: 'dog'};
function dragTo(x, y){
  if (!held) return;
  if (!held.moved && Math.hypot(x - held.x0, y - held.y0) > 6){
    held.moved = true;
    stopSong();
    nap = null;   // bị bế ra khỏi thùng
    if (GRAB[CatRig.animal]) play(GRAB[CatRig.animal], .96 + Math.random()*.08);
  }
  cat = {x: x + held.dx, y: y + held.dy};
}
function dropCat(x, y, now){
  if (!held) return;
  clock = now;
  const moved = held.moved;
  held = null;
  if (singing) return;
  if (nap){ nap.since = clock; meow(0); return; }   // bấm một cái: thức dậy
  // thả vào thùng carton thì chui vô ngủ
  if (moved && kennel && kennel.boxed && Math.hypot(cat.x - kennel.x, cat.y - kennel.y) < 80){
    if (!tied) setTied(true);
    enterBox(); return;
  }
  if (moved){
    // thả cạnh chuồng thì bị cột; đang cột mà kéo ra thật xa thì được thả
    const gap = kennel ? gapTo(cat.x, cat.y) : 1e9;
    const atDoor = kennel && !kennel.boxed && Math.hypot(cat.x - kennel.x, cat.y - kennel.y + 30) < 95;
    // hàng rào: thả trong rào thì ở trong, thả ngoài rào thì được ra
    const tie = kennel && kennel.fence ? gap <= kennel.rope : atDoor || (tied && gap < kennel.rope*1.35);
    if (atDoor && !tied) cat = {x: kennel.x + 34, y: kennel.y + 22};
    // đặt xuống đúng chỗ thả: điểm nhắm nằm trước mặt mèo một khoảng bằng tầm tay
    const reach = controller._.facts.reach, hx = cat.x - reach*Math.SQRT1_2, hy = cat.y + reach*Math.SQRT1_2*.3746;
    spawn(hx, hy);
    if (tie){ setTied(true); Object.assign(roam, {x: hx, y: hy, walking: false, act: false, wait: clock + 4000}); meow(0); }
    else {
      if (tied) setTied(false);
      if (freeOn){ Object.assign(roam, {x: hx, y: hy, walking: false, act: false, wait: clock + 12000}); yarn = null; }
      else parked = true;
    }
  } else if (parked){
    parked = false;   // bấm một cái: đi theo chuột trở lại
    meow(0);
    controller.pointerMove(x, y, now);
  } else meow(0);
}
function isParked(){ return parked ? '1' : '0'; }

// lăn chuột: delta của Windows, một nấc 120, dương là lăn lên
function wheel(delta, now){ clock = now; if (!nap && !hop && !going && !singing && !temp && !tied && !parked && !held) controller.scroll(0, -delta*.85, now); }

// ---- Kêu ngẫu nhiên, lâu lâu một tiếng (đang ngủ thì để yên) ----
let nextCall = 0;
function randomCall(){
  if (singing || nap) return;
  if (clock < nextCall) return;
  if (nextCall && controller.state !== 'sleep') controller.meow(Math.random() < .5 ? 1 : 0);
  nextCall = clock + 15000 + Math.random()*30000;
}

// ---- Thả tự do: một "con chuột ảo" dẫn mèo đi khắp các màn hình ----
let screens = [], roam = null;
function setScreens(text){ screens = text.split(';').filter(Boolean).map(s => s.split(',').map(Number)); }
const between = (a, b) => a + Math.random()*(b - a);
function setFree(on, mouseX, mouseY){
  freeOn = !!on;
  temp = false;
  parked = false;
  controller.drop();
  yarn = null;
  nextYarn = clock + between(6000, 15000);
  if (!tied) roam = on ? {x: mouseX, y: mouseY, tx: mouseX, ty: mouseY, speed: 90, wait: clock + 2000, walking: false} : null;
}

// ---- Chuồng và dây cột ----
let kennel = null, tied = false, freeOn = false;
function setKennel(shown, x, y, rope, wantTied, fence, boxed, square){
  const wasBoxed = !!(kennel && kennel.boxed), wasFenced = !!(kennel && kennel.fence), had = !!kennel;
  // hàng rào phải đủ rộng để bao được cái chuồng
  kennel = shown ? {x, y, rope: fence ? Math.max(140, rope) : rope, fence: !!fence, boxed: !!boxed, square: !!fence && !!square} : null;
  if (!shown){ if (tied) setTied(false); }
  else if (wantTied && !tied) setTied(true);
  if (had && !wasFenced && kennel && kennel.fence && !tied && !held && gapTo(cat.x, cat.y) <= kennel.rope) setTied(true);
  // vừa bày thùng ra thì lát sau tò mò ghé thử; cất thùng đi thì ra ngay
  if (kennel && kennel.boxed){ if (!wasBoxed) nextNap = clock + 6000; }
  else if (nap || hop || going) leaveBox();
}
function setTied(on){
  tied = on; parked = false; yarn = null; temp = false;
  controller.drop();
  if (on || freeOn) roam = {x: cat.x, y: cat.y, tx: cat.x, ty: cat.y, speed: 70, wait: clock + 800, walking: false};
  else roam = null;
  nextYarn = clock + between(6000, 15000);
}
function isTied(){ return tied ? '1' : '0'; }
// khoảng cách tới chuồng tính theo hình của vùng (tròn hoặc vuông, nhìn nghiêng nên dẹt)
function gapTo(x, y){
  const dx = Math.abs(x - kennel.x), dy = Math.abs(y - kennel.y)/.6;
  return kennel.square ? Math.max(dx, dy) : Math.hypot(dx, dy);
}
// kéo điểm (x, y) về trong vùng cỡ max
function within(x, y, max){
  if (gapTo(x, y) <= max) return [x, y];
  if (kennel.square) return [inside(x, kennel.x - max, kennel.x + max), inside(y, kennel.y - max*.6, kennel.y + max*.6)];
  const k = max/gapTo(x, y);
  return [kennel.x + (x - kennel.x)*k, kennel.y + (y - kennel.y)*k];
}
// dây không cho đi quá xa chuồng (vòng tròn trên mặt đất nhìn nghiêng thành bầu dục)
function leash(){
  const d = gapTo(cat.x, cat.y);
  const max = kennel.rope - (kennel.fence ? 16 : 0);   // đứng phía trong hàng rào
  if (d <= max) return;
  const [x, y] = within(cat.x, cat.y, max);
  cat = {x, y};
  if (d > kennel.rope + 90){    // chuồng vừa bị dời đi xa: dắt theo
    spawn(cat.x, cat.y);
    Object.assign(roam, {x: cat.x, y: cat.y, walking: false, act: false, wait: clock + 1000});
  }
}
// Các hàm ...Frame trả về [góc trái, góc trên, (rộng, cao,) ...lệnh vẽ] theo pixel thật
function begin(dpi, left, top, head){
  ctx.ops = head; ctx.stack = []; ctx.open = false;
  ctx.setTransform(dpi, 0, 0, dpi, -left, -top);
}
function kennelFrame(dpi, w, h){
  if (!kennel) return new Float64Array(0);
  const left = Math.round(kennel.x*dpi - w/2), top = Math.round((kennel.y + 18)*dpi - h);
  begin(dpi, left, top, [left, top]);
  ctx.save(); ctx.translate(kennel.x, kennel.y);
  drawKennel(ctx, CatRig.animal, CatRig.coat, kennel.boxed);
  ctx.restore();
  return new Float64Array(ctx.ops);
}
// chuồng che trước con vật khi nó đi ra phía sau
function kennelFront(){ return kennel && !held && !hop && !nap && cat.y < kennel.y - 8 ? '1' : '0'; }
function fenceFrame(dpi, front){
  if (!kennel || !kennel.fence) return new Float64Array(0);
  const r = kennel.rope, pad = 12, size = v => Math.ceil(v*dpi/64)*64;
  const from = kennel.y - (front ? 40 : r*.6 + 40), to = kennel.y + (front ? r*.6 + pad : pad);
  const left = Math.floor((kennel.x - r - pad)*dpi), top = Math.floor(from*dpi);
  begin(dpi, left, top, [left, top, size(2*(r + pad)), size(to - from)]);
  ctx.save(); ctx.translate(kennel.x, kennel.y);
  drawFence(ctx, r, !!front, kennel.square);
  ctx.restore();
  return new Float64Array(ctx.ops);
}
function ropeFrame(dpi){
  if (!kennel || !tied || kennel.fence || nap || hop) return new Float64Array(0);
  const ax = kennel.x + 26, ay = kennel.y - 4, bx = cat.x, by = cat.y - 15;
  const slack = Math.max(0, kennel.rope - Math.hypot(bx - ax, by - ay));
  const mx = (ax + bx)/2, my = Math.max(ay, by) + Math.min(40, slack*.25);
  const pad = 10, left = Math.floor((Math.min(ax, bx) - pad)*dpi), top = Math.floor((Math.min(ay, by) - pad)*dpi);
  const size = v => Math.ceil(v*dpi/64)*64;
  begin(dpi, left, top, [left, top, size(Math.abs(ax - bx) + pad*2), size(Math.max(ay, by, my) - Math.min(ay, by) + pad*2)]);
  const rope = () => { ctx.beginPath(); ctx.moveTo(ax, ay); ctx.quadraticCurveTo(mx, my, bx, by); };
  ctx.lineCap = 'round';
  rope(); ctx.strokeStyle = '#f6f6f3'; ctx.lineWidth = 6; ctx.stroke();
  rope(); ctx.strokeStyle = '#9A6432'; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = '#5C3D22'; ctx.beginPath(); ctx.arc(ax, ay, 5, 0, 7); ctx.fill();
  return new Float64Array(ctx.ops);
}
function newTarget(){
  if (tied){
    const a = between(0, Math.PI*2), d = Math.sqrt(Math.random())*kennel.rope*.85;
    roam.tx = kennel.x + (kennel.square ? between(-.85, .85)*kennel.rope : Math.cos(a)*d);
    roam.ty = kennel.y + (kennel.square ? between(0, .5)*kennel.rope : Math.abs(Math.sin(a))*d*.55) + 12;
    roam.speed = between(55, 100);
    roam.walking = true;
    return;
  }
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
  if (nap || hop || singing || held) return;
  if (going){ goBox(dt); return; }
  if (!roam || (!tied && !screens.length)) return;
  if (!yarn && !temp && !roam.walking && clock >= nextBell && bellInReach()){ nextBell = clock + between(25000, 60000); spawnToy('bell'); }
  if (!temp && !yarn && clock >= nextYarn && !roam.walking) spawnToy();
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

// ---- Đồ chơi (khi thả tự do, đang ở chuồng, hoặc được đưa cho) ----
let yarn = null, nextYarn = 0;        // yarn: món đang chơi (cuộn len, banh, xương...)
let favorite = '', temp = false;      // temp: đang theo chuột mà được đưa đồ chơi
const TOYS = {cat:['yarn','fish','ball'], dog:['bone','ball'], pug:['bone','ball'], dachshund:['bone','ball'],
  hamster:['carrot','ball'], rabbit:['carrot','ball'], fox:['ball','bone','fish'], capybara:['carrot','ball']};
const BALLS = ['#3F7CB8', '#4E9A66', '#9B5FC0', '#F2A019', '#E86A9A'];

// ---- Cái chuông: bật lên thì nằm sẵn đó, kéo đi được; thú thỉnh thoảng ra nhấn ----
let bell = null, nextBell = 0;
function setBell(shown, x, y){
  if (!shown){ bell = null; if (yarn && yarn.kind === 'bell') endToy(); return; }
  if (!bell){ bell = {x, y, ring: 0}; nextBell = clock + 2500; }
  bell.x = x; bell.y = y;
}
function ringBell(now){
  if (!bell) return;
  clock = now; bell.ring = clock; play('ting', .97 + Math.random()*.06);
}
// đang bị cột hay rào thì chỉ ra được khi chuông nằm trong vùng
const bellInReach = () => bell && (!tied || !kennel || gapTo(bell.x, bell.y) <= kennel.rope);
function bellFrame(dpi, w, h){
  if (!bell) return new Float64Array(0);
  const left = Math.round(bell.x*dpi - w/2), top = Math.round((bell.y + 8)*dpi - h);
  begin(dpi, left, top, [left, top]);
  ctx.save(); ctx.translate(bell.x, bell.y); ctx.scale(.55, .55);
  drawBell(ctx, bell.ring, clock);
  ctx.restore();
  return new Float64Array(ctx.ops);
}
function bellFront(){ return bell && !held && bell.y > cat.y ? '1' : '0'; }
const CHEW = {bone: 1, fish: 1, carrot: 1};
const screenAt = (x, y) => screens.find(([l, t, w, h]) => x >= l && x < l+w && y >= t && y < t+h) || screens[0];
const inside = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// giữ đồ chơi trong màn hình, hoặc trong tầm dây, hàng rào
function keepIn(x, y){
  if (tied && kennel){
    return within(x, y, Math.max(60, kennel.rope - 30));
  }
  const [l, t, w, h] = yarn.box;
  return [inside(x, l+70, l+w-30), inside(y, t+60, t+h-6)];
}
function spawnToy(kind){
  const box = screenAt(cat.x, cat.y) || [0, 0, bounds[0], bounds[1]], [l, t, w] = box;
  const side = cat.x > l + w/2 ? -1 : 1;
  yarn = {kind: kind || favorite || pick(TOYS[CatRig.animal] || TOYS.cat), color: pick(BALLS), box, x: 0, y: 0, vx: -side*60, vy: 0, roll: 0,
          turns: 0, max: 4 + Math.floor(Math.random()*3), wait: clock + 900, end: 0, push: null, pushed: false,
          phase: '', until: 0, eaten: 0, front: false};
  if (yarn.kind === 'bell'){ Object.assign(yarn, {x: bell.x, y: bell.y, vx: 0, max: 2 + Math.floor(Math.random()*3)}); }
  else [yarn.x, yarn.y] = keepIn(cat.x + side*between(150, 240), cat.y + between(-50, 60));
}
function endToy(){
  yarn = null;
  if (!roam) return;
  controller.drop();
  if (temp){ temp = false; roam = null; }
  else Object.assign(roam, {walking: false, act: false, wait: clock + 3000});
  nextYarn = clock + between(35000, 80000);
}
// bấm chọn đồ chơi trong app: đưa ra ngay, và từ giờ hay chơi món đó
function giveToy(kind, now){
  clock = now;
  stopSong();
  leaveBox();
  if (kind === 'bell'){ if (!bellInReach()) return; }
  else favorite = kind === 'any' ? '' : kind;
  if (held) return;
  parked = false;
  controller.drop();
  if (!roam){ roam = {x: cat.x, y: cat.y, tx: cat.x, ty: cat.y, speed: 90, wait: 0, walking: false}; temp = true; }
  roam.walking = false; roam.act = false;
  spawnToy(kind === 'bell' ? 'bell' : favorite);
}
// Cú vỗ trúng thì cuộn len, trái banh văng đi, còn chuông thì kêu
function kickYarn(){
  if (!yarn || yarn.push || yarn.phase || Math.hypot(yarn.x - roam.x, yarn.y - roam.y) > 45) return;
  if (yarn.kind === 'bell'){ ringBell(clock); yarn.wait = clock + between(1300, 2200); return; }
  if (CHEW[yarn.kind]) return;
  const ball = yarn.kind === 'ball', a = between(0, Math.PI*2), v = ball ? between(380, 620) : between(220, 420);
  yarn.vx = Math.cos(a)*v; yarn.vy = Math.sin(a)*v*.5;
  yarn.wait = clock + between(1500, 2600);   // ngắm một chút rồi mới đuổi
}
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
  if (!tied && (yarn.x < l+120 || yarn.x > l+w-90 || yarn.y < t+110 || yarn.y > t+h-30))
    p.dir = Math.atan2(t + h/2 - yarn.y, l + w/2 - yarn.x);
  const [x, y] = keepIn(yarn.x + Math.cos(p.dir)*p.speed*dt, yarn.y + Math.sin(p.dir)*p.speed*.6*dt);
  yarn.roll += (x-yarn.x + y-yarn.y)/15;
  yarn.x = x; yarn.y = y;
  roam.x = x; roam.y = y - 15;
  controller.pointerMove(roam.x, roam.y, clock);
}
// Xương, cá, cà rốt: ngậm đi vòng vòng rồi nằm xuống gặm
function chewToy(dt){
  if (yarn.phase === 'carry'){
    yarn.angle += dt*1.5*yarn.turn;
    const r = tied ? Math.min(70, kennel.rope*.5) : 110;
    step(yarn.cx + Math.cos(yarn.angle)*r, yarn.cy + Math.sin(yarn.angle)*r*.55, 120, dt);
    if (clock > yarn.until){ yarn.phase = 'chew'; yarn.until = clock + 10000; controller.trigger('lieDown'); }
    return;
  }
  if (yarn.kind === 'carrot') yarn.eaten = Math.min(.8, 1 - (yarn.until - clock)/10000);
  if (clock > yarn.until) endToy();
}
function playYarn(dt){
  if (yarn.phase){ chewToy(dt); return; }
  if (yarn.push){ pushYarn(dt); return; }
  const ball = yarn.kind === 'ball';
  if (yarn.kind === 'bell'){
    if (!bell){ endToy(); return; }
    yarn.x = bell.x; yarn.y = bell.y;    // chuông đứng yên (trừ khi bạn kéo nó đi)
    if (yarn.turns >= yarn.max && clock >= yarn.wait){ endToy(); return; }
    if (clock < yarn.wait || !step(yarn.x, yarn.y - 15, 130, dt)) return;
    yarn.turns++;
    controller.press(pick(['left','right']), roam.x, roam.y, clock);
    yarn.wait = clock + 1500;
    return;
  }
  const rawX = yarn.x + yarn.vx*dt, rawY = yarn.y + yarn.vy*dt, [x, y] = keepIn(rawX, rawY);
  if (x !== rawX) yarn.vx *= ball ? -.85 : -.7;
  if (y !== rawY) yarn.vy *= ball ? -.85 : -.7;
  yarn.roll += (x-yarn.x + y-yarn.y)/15;
  yarn.x = x; yarn.y = y;
  const f = Math.exp((ball ? -1.1 : -2.2)*dt); yarn.vx *= f; yarn.vy *= f;
  if (yarn.end){
    if (clock > yarn.end) endToy();
    return;
  }
  if (clock < yarn.wait) return;
  if (!step(yarn.x, yarn.y - 15, ball ? 190 : 130, dt)) return;
  if (CHEW[yarn.kind]){
    Object.assign(yarn, {phase: 'carry', until: clock + between(5000, 7500), cx: roam.x, cy: roam.y,
                         angle: between(0, Math.PI*2), turn: Math.random() < .5 ? -1 : 1});
    return;
  }
  if (yarn.turns >= yarn.max){   // chơi chán rồi: nằm cạnh đồ chơi một lúc
    controller.trigger('lieDown');
    yarn.end = clock + 7000;
    return;
  }
  yarn.turns++;
  // cuộn len: lượt đầu luôn đẩy, về sau lúc đẩy lúc vỗ
  if (yarn.kind === 'yarn' && (!yarn.pushed || Math.random() < .55)) startPush();
  else {
    controller.press(pick(['left','right','both']), roam.x, roam.y, clock);
    yarn.wait = clock + 1500;
  }
}
// đang ngậm: đồ chơi đi theo cái miệng
function holdToy(pose, scale){
  const sk = CatRig.solve(pose), p = CatRig.project(sk._.hp(0, -13, 31));
  yarn.x = cat.x + p.x*scale; yarn.y = cat.y + p.y*scale + 9;
  yarn.front = p.depth > CatRig.project(sk.head).depth - 4;
}
// đồ chơi nằm trước thú (vẽ đè lên) khi ở thấp hơn chân, đang được đẩy hay ngậm trước mặt
function yarnFront(){ return yarn && (yarn.phase ? yarn.front : yarn.push || yarn.y > cat.y) ? '1' : '0'; }
// Trả về [góc trái, góc trên, ...lệnh vẽ] của đồ chơi, hoặc mảng rỗng
function yarnFrame(dpi, w, h){
  if (!yarn || yarn.kind === 'bell') return new Float64Array(0);
  const wool = yarn.kind === 'yarn';
  const left = Math.round(yarn.x*dpi - w/2 - (wool ? 20*dpi : 0)), top = Math.round((yarn.y-12)*dpi - h/2);
  begin(dpi, left, top, [left, top]);
  ctx.save(); ctx.lineCap = 'round';
  if (wool){
    const thread = () => { ctx.beginPath(); ctx.moveTo(yarn.x, yarn.y-6); ctx.quadraticCurveTo(yarn.x-30, yarn.y+9, yarn.x-58, yarn.y-1); };
    thread(); ctx.strokeStyle = '#f6f6f3'; ctx.lineWidth = 7; ctx.stroke();
    thread(); ctx.strokeStyle = '#e9b53a'; ctx.lineWidth = 3; ctx.stroke();
  }
  if (!yarn.phase){ ctx.fillStyle = 'rgba(0,0,0,.1)'; ctx.beginPath(); ctx.ellipse(yarn.x+6, yarn.y, 20, 7, 0, 0, 7); ctx.fill(); }
  ctx.translate(yarn.x, yarn.y-15);
  if (wool){
    ctx.fillStyle = '#f6f6f3'; ctx.beginPath(); ctx.arc(0,0,19,0,7); ctx.fill();
    ctx.fillStyle = '#e9b53a'; ctx.beginPath(); ctx.arc(0,0,15,0,7); ctx.fill(); ctx.clip();
    ctx.rotate(yarn.roll); ctx.strokeStyle = '#b98a22'; ctx.lineWidth = 1.5;
    for (let i=-2;i<=2;i++){ ctx.beginPath(); ctx.ellipse(i*6,0,9,19,.5,0,7); ctx.stroke(); }
  } else drawToy(ctx, yarn.kind, yarn, clock);
  ctx.restore();
  return new Float64Array(ctx.ops);
}

// ---- Thùng carton: sinh hoạt bình thường, lâu lâu chạy tới nhảy vào nằm (lúc ngủ, lúc ngồi ngó) rồi nhảy ra ----
let nap = null;       // đang ở trong thùng: {since, until, sleepy}
let nextNap = 0;      // lúc nào ghé thùng lần tới
let going = 0;        // đang chạy tới thùng (lúc bắt đầu)
let hop = null;       // đang nhảy vào hoặc ra
let borrowed = false; // đang theo chuột mà mượn "chuột ảo" để dắt tới thùng
const napAwake = () => nap && (!nap.sleepy || (clock - nap.since) % 24000 < 5000);
function dropBorrowed(){ if (borrowed){ borrowed = false; if (!freeOn && !tied) roam = null; } }
function startHop(x, y, done){
  controller.drop();
  hop = {t0: clock, x0: cat.x, y0: cat.y, x, y, done, ms: 450 + Math.hypot(x - cat.x, y - cat.y)*1.5};
}
function visitBox(){
  if (!kennel || !kennel.boxed || nap || hop || going || clock < nextNap) return;
  if (kennel.fence && !tied) return;
  if (held || singing || yarn || temp){ nextNap = clock + 8000; return; }   // đang bận
  going = clock; parked = false;
  if (!roam){ roam = {x: cat.x, y: cat.y, tx: cat.x, ty: cat.y, speed: 90, wait: 0, walking: false}; borrowed = true; }
}
function goBox(dt){
  if (!roam){ going = 0; return; }
  step(kennel.x, kennel.y, 170, dt);
  if (Math.hypot(cat.x - kennel.x, cat.y - kennel.y) < 110 || clock - going > 12000){ going = 0; startHop(kennel.x, kennel.y, enterBox); }
}
function enterBox(){
  stopSong();
  if (yarn) endToy();
  controller.drop();
  dropBorrowed();
  nap = {since: clock, until: clock + between(20000, 45000), sleepy: Math.random() < .5};
  parked = false;
  cat = {x: kennel.x, y: kennel.y};
  meow(0);
}
// hết giờ nằm thì tự nhảy ra, chơi tiếp như cũ
function jumpOut(){
  nap = null;
  nextNap = clock + between(60000, 180000);
  startHop(kennel.x + 90, kennel.y + 30, () => {
    spawn(cat.x, cat.y);
    if (tied) setTied(true);   // đi tiếp trong vùng của chuồng
    else if (freeOn) roam = {x: cat.x, y: cat.y, tx: cat.x, ty: cat.y, speed: 90, wait: clock + 2000, walking: false};
  });
}
// bị gọi ra ngay (đưa đồ chơi, bắt hát, cất thùng)
function leaveBox(){
  going = 0; dropBorrowed();
  if (!nap && !hop) return;
  let {x, y} = cat;
  if (nap){ x += 70; y += 30; }
  nap = null; hop = null;
  nextNap = clock + between(60000, 180000);
  spawn(x, y); cat = {x, y};
  if (tied) setTied(true);
  else if (freeOn) roam = {x, y, tx: x, ty: y, speed: 90, wait: clock + 3000, walking: false};
}
function napPose(){
  const t = (clock - nap.since)/1000, base = CatClips.clips.sit.pose((t/4) % 1, 0), awake = napAwake();
  return Object.assign({}, base, {
    head: Object.assign({}, base.head, awake ? {x: base.head.x + Math.sin(t*1.4)*2.5, roll: Math.sin(t*1.4)*.1}
      : {x: base.head.x + 4, y: base.head.y - 7 + Math.sin(t*2)*.8, roll: .24}),
    eyes: Object.assign({}, base.eyes, awake ? {open: (t % 2.6) < .12 ? .1 : 1} : {open: 0, happy: 1}),
    fx: Object.assign({}, base.fx, {zzz: awake ? 0 : 1, phase: (t/4) % 1}),
  });
}
// phần thân dưới mép thùng bị thùng che, hai chân trước bám lên mép
function drawNap(pose, scale){
  const x = kennel.x, y = kennel.y;
  ctx.save(); ctx.beginPath();
  ctx.moveTo(x - 200, y - 300); ctx.lineTo(x + 200, y - 300); ctx.lineTo(x + 200, y - 42);
  for (let i = BOX_RIM.length - 1; i >= 0; i--) ctx.lineTo(x + BOX_RIM[i][0], y + BOX_RIM[i][1]);
  ctx.lineTo(x - 200, y - 42); ctx.closePath(); ctx.clip();
  CatRig.draw(ctx, pose, {x, y: y - 2, scale});
  ctx.restore();
  for (const d of [-1, 1]){
    ctx.beginPath(); ctx.ellipse(x + d*15, y - 29, 7.5, 6, 0, 0, Math.PI*2);
    ctx.strokeStyle = '#f6f6f3'; ctx.lineWidth = 3.5; ctx.stroke();
    ctx.fillStyle = CatRig.COATS[CatRig.coat].fur; ctx.fill();
  }
}

// ---- Mèo hát karaoke: ngồi, cầm micro, miệng mấp máy theo bài hát ----
// độ to của bài hát, mỗi ký tự là 1/10 giây (đo từ file song.mp3)
const SONG = '33257975666664654668777676776554447887787588768788999997877533334788666767565366889877657765545799878778997777799989877554332236677776777677779988877798887769998754488766656887765554433326766777778877877999999879988887798766555765444477766554433322236';
let singing = 0;      // lúc bắt đầu hát, 0 = không hát
function stopSong(){ if (!singing) return; singing = 0; fromBox = false; loop('song', false); }
// mèo tự hát: một bài lúc mới bật, sau đó 15 đến 30 phút mới hát lại
let nextSong = 0, fromBox = false, autoSing = false, startedAt = 0;
function songTime(){
  if (!autoSing || CatRig.animal !== 'cat' || singing || clock < nextSong) return;
  if (held || yarn || temp) nextSong = clock + 10000;   // đang bận thì lát nữa hát
  else sing(clock);
}
// công tắc hát: bật là hát ngay (lúc mới mở thì chào xong đã), tắt là im luôn
function setSinging(on, now){
  clock = now;
  autoSing = !!on;
  if (on) nextSong = Math.max(clock, startedAt + 2500);
  else if (singing){
    const back = fromBox && kennel && kennel.boxed;
    stopSong();
    if (back) enterBox();
  }
}
function sing(now){
  clock = now;
  if (CatRig.animal !== 'cat' || held) return;
  const inBox = !!nap;
  leaveBox();
  fromBox = inBox;
  if (yarn) endToy();
  controller.drop();
  nextSong = now + (15 + Math.random()*15)*60000;
  singing = now || 1;
  loop('song', true);
}
function singPose(){
  const t = (clock - singing)/1000, base = CatClips.clips.sit.pose((t/4) % 1, 0);
  const loud = +SONG.charAt(Math.floor(t*10)) / 9 || 0, sway = Math.sin(t*2.2);
  return Object.assign({}, base, {
    head: Object.assign({}, base.head, {x: base.head.x + sway*2, roll: sway*.16}),
    legFR: {x: -5, y: 31, z: 34, curl: .7},
    eyes: Object.assign({}, base.eyes, {open: .5, happy: loud > .75 ? 1 : 0}),
    mouth: {open: Math.max(.05, loud*loud*.9)},
  });
}
// micro trên tay và vài nốt nhạc bay lên
function drawMic(pose, x, y, scale){
  const sk = CatRig.solve(pose), p = CatRig.project(sk.legFR.paw), t = (clock - singing)/1000;
  const line = (x1, y1, x2, y2, color, width) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(); };
  const oval = (cx, cy, rx, ry, color) => { ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI*2); ctx.fillStyle = color; ctx.fill(); };
  ctx.save(); ctx.translate(x, y); ctx.scale(scale, scale); ctx.lineCap = 'round';
  line(p.x - 5, p.y + 12, p.x + 3, p.y - 5, '#f6f6f3', 9); line(p.x - 5, p.y + 12, p.x + 3, p.y - 5, '#2b2f36', 5);
  oval(p.x + 4, p.y - 9, 9, 9, '#f6f6f3'); oval(p.x + 4, p.y - 9, 7, 7, '#8d96a0');
  line(p.x - 2, p.y - 9, p.x + 10, p.y - 9, '#5d656e', 1.2); line(p.x + 4, p.y - 15, p.x + 4, p.y - 3, '#5d656e', 1.2);
  oval(p.x + 1.5, p.y - 11.5, 2, 1.6, '#ffffff');
  oval(p.x - 1, p.y + 2, 5.5, 4.5, CatRig.coat === 'orange' ? '#E9892B' : '#151517');   // ngón chân ôm lấy micro
  ['#FFD23E', '#E86A9A', '#4DA3D9'].forEach((color, i) => {
    const k = (t*.45 + i/3) % 1, side = i % 2 ? -1 : 1;
    const nx = side*(34 + 12*k) + Math.sin(k*9 + i)*5, ny = -45 - 55*k, r = 4*Math.min(1, Math.min(k, 1 - k)*6);
    if (r < 1) return;
    for (const c of [['#f6f6f3', 2.4], [color, 0]]){
      oval(nx, ny, r*1.2 + c[1], r + c[1], c[0]);
      line(nx + r, ny, nx + r, ny - r*3.6, c[0], 2 + c[1]); line(nx + r, ny - r*3.6, nx + r*2.3, ny - r*2.6, c[0], 2 + c[1]);
    }
  });
  ctx.restore();
}

// Trả về [góc trái, góc trên của cửa sổ, ...lệnh vẽ] theo pixel thật
function frame(dt, now, dpi, w, h){
  clock = now;
  if (nap && !held && clock > nap.until) jumpOut();
  visitBox();
  if (hop && clock - hop.t0 >= hop.ms){ const done = hop.done; cat = {x: hop.x, y: hop.y}; hop = null; done(); }
  wander(dt);
  randomCall();
  let pose, scale = SCALE, lift = 0;
  songTime();
  if (singing && clock - singing > SONG.length*100){
    const back = fromBox && kennel && kennel.boxed;
    stopSong();
    if (back) enterBox();
  }
  if (hop){
    const k = (clock - hop.t0)/hop.ms;
    cat = {x: hop.x0 + (hop.x - hop.x0)*k, y: hop.y0 + (hop.y - hop.y0)*k};
    lift = Math.sin(k*Math.PI)*60;
    pose = CatClips.clips.pawBoth.pose(.27, 0);
    pose.root.yaw -= Math.PI/8;
  } else if (nap && kennel){
    cat = {x: kennel.x, y: kennel.y};
    pose = napPose();
  } else if (singing){
    pose = singPose();
  } else if (held){
    pose = CatClips.clips.pawBoth.pose(.27, 0);   // bị nhấc lên: giơ hai chân trước
    pose.root.yaw -= Math.PI/8;
  } else {
    const moving = controller.state === 'walk' || controller.state === 'run';
    const out = controller.update(dt*(moving ? 1 : CALM), now);
    pose = out.pose; scale = out.scale;
    cat = {x: out.x, y: out.y};
    if (tied && kennel) leash();
    if (yarn && yarn.phase === 'chew'){
      if (controller.state === 'sleep') controller.trigger('lieDown');
      pose = Object.assign({}, pose, {eyes: Object.assign({}, pose.eyes, {open: .5, happy: 1})});
    }
  }
  if (yarn && yarn.phase) holdToy(pose, scale);
  const {x, y} = cat;
  const state = controller.state, v = voice();
  loop(v.happy, state === 'purr360', pitch());
  loop('roll', state === 'roll');
  const dozing = nap && !napAwake() && now - nap.since < 19000;   // ngáy một đoạn đầu
  loop(v.sleep, nap ? dozing : state === 'sleep' && now - sleepSince < 14000, pitch());
  const left = Math.round(x*dpi - w/2), top = Math.round(y*dpi - h*.7);
  ctx.ops = [left, top]; ctx.stack = []; ctx.open = false;
  ctx.setTransform(dpi, 0, 0, dpi, -left, -top);
  if (nap) drawNap(pose, scale);
  else CatRig.draw(ctx, pose, {x, y: y - lift, scale, fx: !singing && !(yarn && yarn.phase === 'chew')});
  if (singing) drawMic(pose, x, y, scale);
  return new Float64Array(ctx.ops);
}
function takeEvents(){ const e = events; events = []; return e.join('\n'); }
// Đang ngủ hay ngồi yên thì vẽ thưa lại cho đỡ tốn CPU
// đang đi, chạy, lăn: cần vẽ dày cho khỏi giật
function movingText(){ return hop || (!nap && !singing && /walk|run|roll|spinFall/.test(controller.state)) ? '1' : '0'; }
function restingText(){ return hop ? '0' : nap ? (napAwake() ? '0' : '1') : !singing && /sleep|sit|lieDown/.test(controller.state) ? '1' : '0'; }
