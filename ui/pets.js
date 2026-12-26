// Cáo và capybara: dùng khung xương và động tác của mèo, đổi đầu, tai, đuôi và hoa văn.
// Chạy được cả trên Chakra của Windows nên không dùng cú pháp mới (??, ?., {...o}).
(function(){
  const TAU = Math.PI*2;
  const smooth = (v, lo, hi) => { const k = Math.max(0, Math.min(1, (v - lo)/(hi - lo))); return k*k*(3 - 2*k); };
  // 0..1: điểm p (nằm sát bề mặt, dày khoảng r) có đang lộ ra không, hay bị đầu, thân che mất
  function shows(t, p, r){
    const q = CatRig.project(p);
    return smooth(q.depth + r - t.depthAt(q.x, q.y, 0), -3, 1);
  }
  function dot(ctx, p, rx, ry, color){
    if (rx < .3) return;
    const q = CatRig.project(p);
    ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(q.x, q.y, rx, ry, 0, 0, TAU); ctx.fill();
  }
  // mảng màu dán trên mặt đầu, giống cách vẽ mắt: điểm nào khuất thì bỏ
  function decal(ctx, t, sk, az, el, rx, ry, color){
    const at = t.decal(sk, az, el, 2), points = [];
    for (let i = 0; i < 24; i++){
      const a = i/24*TAU, p = at(Math.cos(a)*rx, Math.sin(a)*ry);
      if (p.ok) points.push(p);
    }
    if (points.length < 3) return;
    ctx.fillStyle = color; ctx.beginPath();
    points.forEach((p, i) => i ? ctx.lineTo(p.u, p.v) : ctx.moveTo(p.u, p.v));
    ctx.closePath(); ctx.fill();
  }
  // khối lồi ra (mõm): thu nhỏ dần khi bị che
  function snout(ctx, t, sk, x, y, z, rx, ry, rz, k, color){
    if (k <= .15) return;
    ctx.fillStyle = color; ctx.beginPath(); t.lump(ctx, sk, x, y, z, rx*k, ry*k, rz*k); ctx.fill();
  }
  // yếm ngực nhọn xuống dưới, chỉ vẽ khi ngực đang lộ ra
  function bib(ctx, t, sk, color){
    const a = sk.chest, b = sk.pelvis, fx = a.x - b.x, fz = a.z - b.z, n = Math.hypot(fx, fz) || 1;
    const p = {x: a.x + fx/n*11, y: a.y - 1, z: a.z + fz/n*11};
    const q = CatRig.project(p), x = q.x, y = q.y;
    const k = smooth(q.depth - CatRig.project(a).depth, -4, 2)*shows(t, p, 7);
    if (k <= .15) return;
    ctx.save(); ctx.translate(x, y); ctx.scale(k, k); ctx.translate(-x, -y);
    ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x - 11, y - 2);
    ctx.quadraticCurveTo(x, y - 8, x + 11, y - 2);
    ctx.quadraticCurveTo(x + 10, y + 8, x + 4, y + 9); ctx.lineTo(x + 3, y + 15); ctx.lineTo(x, y + 12);
    ctx.lineTo(x - 3, y + 17); ctx.lineTo(x - 4, y + 10);
    ctx.quadraticCurveTo(x - 10, y + 8, x - 11, y - 2); ctx.fill();
    ctx.restore();
  }

  // ---- Cáo ----
  CatRig.addAnimal('fox', {
    coats: {fox: {label: 'Fox', fur: '#E8702A', rim: '#E8702A', eye: '#24110A', lid: '#3A1606', pupil: '#24110A',
                  spin: [[255,255,255],[168,74,18]], mouth: '#6B1420', light: '#FFF4E4', dark: '#4A2313'}},
    dim: {tailLen: 4, tailR0: 4, tailR1: 2, eyeR: 4.8, eyeW: 1.3, eyeAz: .5, eyeEl: .14},
    word: 'WOW!',
    // mõm dài
    skull(){ return [
      [{x: 0, y: -8, z: 14, r: [10, 8, 10]}, {x: 0, y: -8.5, z: 27, r: [3.6, 3.2, 4]}],
      // chùm lông má xoè nhọn hai bên
      [{x: 17, y: -8, z: 2, r: [9, 8, 8]}, {x: 31, y: -11, z: -1, r: [1.2, 1.2, 1.2]}],
      [{x: -17, y: -8, z: 2, r: [9, 8, 8]}, {x: -31, y: -11, z: -1, r: [1.2, 1.2, 1.2]}]
    ]; },
    // tai to, nhọn (từ ngọn tới gốc)
    ears(side, ear){
      const points = [], n = 7, pitch = ear.pitch || 0, splay = ear.splay || 0;
      for (let i = 0; i < n; i++){
        const k = i/(n-1), up = 1 - k;
        points.push({x: side*(13 + (8 + splay*8)*up), y: 13 + 33*up - pitch*9*up, z: -2 - 4*up - pitch*12*up,
                     a: 0, b: 0, hw: 1 + 10*Math.pow(k, .75), hh: 1 + 2.5*k, th: 1 + 3*k});
      }
      return points;
    },
    paint(ctx, sk, pose, t, extra){
      const coat = extra.coat, pitch = s => (s > 0 ? pose.earL.pitch : pose.earR.pitch) || 0;
      // chóp tai sẫm
      for (const s of [1, -1]){
        const p = pitch(s), tip = sk._.hp(s*20.5, 44 - p*9, -6 - p*12), k = shows(t, tip, 6);
        dot(ctx, tip, 6.5*k, 8.5*k, coat.dark);
      }
      // hai má trắng, mõm trắng
      for (const s of [1, -1]) decal(ctx, t, sk, s*.66, -.32, 15, 11, coat.light);
      decal(ctx, t, sk, 0, -.42, 12, 10, coat.light);
      const nose = sk._.hp(0, -6.5, 31), k = shows(t, nose, 5);
      snout(ctx, t, sk, 0, -9.5, 24, 6, 4.5, 8, k, coat.light);
      dot(ctx, nose, 3.4*k, 2.7*k, coat.dark);
      bib(ctx, t, sk, coat.light);
    }
  });

  // ---- Chín cái đuôi, xoè hình quạt và đong đưa ----
  function tails(ctx, sk, coat){
    const fx = sk.chest.x - sk.pelvis.x, fz = sk.chest.z - sk.pelvis.z, n = Math.hypot(fx, fz) || 1;
    const bx = -fx/n, bz = -fz/n, sx = bz, sz = -bx;       // hướng ra sau và sang bên
    const base = {x: sk.pelvis.x + bx*6, y: sk.pelvis.y + 3, z: sk.pelvis.z + bz*6};
    const time = performance.now()/520;
    // ngoài cùng vẽ trước, cái giữa nằm trên
    for (const i of [-4, 4, -3, 3, -2, 2, -1, 1, 0]){
      const a = i*.3 + Math.sin(time + i*.7)*.07, len = 50 - Math.abs(i)*2.5;
      const out = Math.sin(a), up = Math.cos(a), line = [];
      for (let j = 0; j <= 8; j++){
        const k = j/8, curl = Math.sin(time*1.3 + i + k*2.2)*3.5*k;
        line.push(CatRig.project({
          x: base.x + (sx*out + bx*.42)*len*k + sx*curl,
          y: Math.max(2, base.y + up*len*k + k*k*5),
          z: base.z + (sz*out + bz*.42)*len*k + sz*curl}));
      }
      const width = k => k >= 1 ? 0 : 2.4 + 6.4*Math.sin(Math.PI*Math.min(1, k*.86 + .06));
      const shape = from => {
        const left = [], right = [];
        for (let j = from; j <= 8; j++){
          const p = line[j], q = line[Math.min(8, j+1)], r = line[Math.max(0, j-1)];
          const dx = q.x - r.x, dy = q.y - r.y, d = Math.hypot(dx, dy) || 1, w = width(j/8);
          left.push([p.x - dy/d*w, p.y + dx/d*w]); right.unshift([p.x + dy/d*w, p.y - dx/d*w]);
        }
        ctx.beginPath();
        left.concat(right).forEach((p, j) => j ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
        ctx.closePath();
      };
      ctx.lineJoin = 'round';
      shape(0); ctx.strokeStyle = '#f6f6f3'; ctx.lineWidth = 4.5; ctx.stroke();
      shape(0); ctx.fillStyle = coat.fur; ctx.fill();
      shape(0); ctx.strokeStyle = '#B85515'; ctx.lineWidth = .9; ctx.stroke();
      shape(6); ctx.fillStyle = coat.light; ctx.fill();
    }
  }

  // ---- Capybara ----
  CatRig.addAnimal('capybara', {
    coats: {capybara: {label: 'Capybara', fur: '#B07D4B', rim: '#B07D4B', eye: '#1D120A', lid: '#2A180C', pupil: '#1D120A',
                       spin: [[255,255,255],[126,85,48]], mouth: '#6B2A20', muzzle: '#8A5C36', dark: '#4A2C17', light: '#C99A66'}},
    dim: {tailLen: 3, tailR0: 5, tailR1: 3, thigh: 10, shin: 9, upper: 9.5, fore: 9.5,
          eyeAz: .7, eyeEl: .3, eyeR: 3.6, eyeW: 1.2},
    body: {pelvis: [19, 21], mid: [20, 21], chest: [17, 18], neck: [15, 16], front: [8.4, 7.4], back: [[11, 13], [9, 10]]},
    word: 'OOM',
    // mõm vuông, to
    skull(){ return [[{x: 0, y: -5, z: 12, r: [17, 14, 13]}, {x: 0, y: -6, z: 25, r: [13, 11, 9]}]]; },
    // lúc nào cũng lim dim, thư thả
    pose(p){
      const eyes = Object.assign({}, p.eyes);
      eyes.open = Math.min(eyes.open, .55);
      return Object.assign({}, p, {eyes: eyes});
    },
    // tai nhỏ, tròn
    ears(side, ear){
      const points = [], n = 6, pitch = ear.pitch || 0;
      for (let i = 0; i < n; i++){
        const k = i/(n-1), up = 1 - k;
        points.push({x: side*(15 + 4*up), y: 14 + 12*up - pitch*3*up, z: -8 - pitch*3*up,
                     a: 0, b: 0, hw: 3.5 + 3.5*Math.sin(Math.min(1, k*1.6)*Math.PI/2), hh: 2.5 + k, th: 2 + 2*k});
      }
      return points;
    },
    paint(ctx, sk, pose, t, extra){
      const coat = extra.coat;
      for (const s of [1, -1]){
        const ear = sk._.hp(s*19, 23, -7), k = shows(t, ear, 5);
        dot(ctx, ear, 2.6*k, 3.4*k, coat.dark);
      }
      // đầu mũi sẫm màu
      const tip = sk._.hp(0, -5, 34), k = shows(t, tip, 5);
      snout(ctx, t, sk, 0, -5, 27, 13.5, 11, 9.5, k, coat.muzzle);
      for (const s of [1, -1]) dot(ctx, sk._.hp(s*6, 0, 34), 1.7*k, 2.6*k, coat.dark);
      if (k > .5){
        const a = CatRig.project(sk._.hp(0, -3, 35)), b = CatRig.project(sk._.hp(0, -9, 35));
        ctx.strokeStyle = coat.dark; ctx.lineWidth = 1.3*k; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
  });

  // Vẽ thêm ngoài khung: chín đuôi của cáo và quả quýt của capybara
  const draw = CatRig.draw;
  CatRig.draw = function(ctx, pose, options){
    const animal = CatRig.animal;
    if (animal !== 'fox' && animal !== 'capybara') return draw.apply(this, arguments);
    const o = options || {}, k = o.scale || 1, sk = CatRig.solve(pose);
    const layer = fn => { ctx.save(); ctx.translate(o.x || 0, o.y || 0); ctx.scale(k, k); fn(); ctx.restore(); };
    if (animal === 'fox'){
      const coat = CatRig.COATS[CatRig.coat];
      const fx = sk.chest.x - sk.pelvis.x, fz = sk.chest.z - sk.pelvis.z, n = Math.hypot(fx, fz) || 1;
      const rear = {x: sk.pelvis.x - fx/n*24, y: sk.pelvis.y, z: sk.pelvis.z - fz/n*24};
      // quay lưng lại thì đuôi nằm trước thân
      const front = CatRig.project(rear).depth > CatRig.project(sk.chest).depth + 6;
      layer(() => {
        if (o.shadow !== false){
          const p = CatRig.project({x: sk.pelvis.x, y: 0, z: sk.pelvis.z});
          ctx.fillStyle = 'rgba(0,0,0,.1)'; ctx.beginPath(); ctx.ellipse(p.x, p.y, 28, 10, 0, 0, TAU); ctx.fill();
        }
        if (!front) tails(ctx, sk, coat);
      });
      const result = draw.call(this, ctx, pose, Object.assign({}, o, {shadow: false}));
      if (front) layer(() => tails(ctx, sk, coat));
      return result;
    }
    const result = draw.apply(this, arguments);
    layer(() => {
      const p = CatRig.project(sk._.hp(0, 25.5, -2));
      const circle = (x, y, r, color) => { ctx.fillStyle = color; ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); };
      circle(p.x, p.y, 8, '#f6f6f3');
      circle(p.x, p.y, 6, '#F59A23');
      circle(p.x - 2, p.y - 2, 1.6, '#FFC56B');
      ctx.fillStyle = '#3E9B4F'; ctx.beginPath(); ctx.ellipse(p.x + 3, p.y - 6, 3.6, 1.8, -.5, 0, TAU); ctx.fill();
    });
    return result;
  };
})();
