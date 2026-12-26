// Chuồng cho từng loài. Gốc toạ độ ở giữa chân chuồng, trên mặt đất; rộng khoảng 130, cao 110.
function drawKennel(ctx, animal, coat, boxed){
  const TAU = Math.PI*2;
  const path = draw => { ctx.beginPath(); draw(); };
  // hình "miếng dán": viền trắng rồi mới tô
  const sticker = (draw, color) => {
    ctx.lineJoin = 'round'; path(draw); ctx.strokeStyle = '#f6f6f3'; ctx.lineWidth = 6; ctx.stroke();
    path(draw); ctx.fillStyle = color; ctx.fill();
  };
  const fill = (draw, color) => { path(draw); ctx.fillStyle = color; ctx.fill(); };
  const line = (draw, color, width) => { path(draw); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.stroke(); };
  const poly = points => () => { points.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); };
  const rect = (x, y, w, h) => poly([[x,y], [x+w,y], [x+w,y+h], [x,y+h]]);
  const oval = (x, y, rx, ry) => () => ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  const door = (w, h, color) => fill(() => {
    ctx.moveTo(-w, -2); ctx.lineTo(-w, -h + w); ctx.quadraticCurveTo(-w, -h, 0, -h);
    ctx.quadraticCurveTo(w, -h, w, -h + w); ctx.lineTo(w, -2); ctx.closePath();
  }, color);
  fill(oval(0, 0, 66, 13), 'rgba(0,0,0,.12)');

  if (boxed){
    drawBox(ctx);
  } else if (animal === 'fox'){
    // đền cáo: cổng torii đỏ và lồng đèn
    sticker(rect(-42, -82, 11, 82), '#D8432F'); sticker(rect(31, -82, 11, 82), '#D8432F');
    sticker(rect(-50, -70, 100, 8), '#D8432F');
    sticker(() => { ctx.moveTo(-64, -96); ctx.quadraticCurveTo(0, -84, 64, -96); ctx.lineTo(58, -82); ctx.quadraticCurveTo(0, -72, -58, -82); ctx.closePath(); }, '#3A1A14');
    sticker(oval(0, -48, 12, 14), '#FFB23E'); fill(rect(-8, -64, 16, 4), '#3A1A14'); fill(rect(-8, -36, 16, 4), '#3A1A14');
    fill(rect(-46, -4, 19, 6), '#8d8d8d'); fill(rect(27, -4, 19, 6), '#8d8d8d');
  } else if (animal === 'capybara'){
    // bồn tắm gỗ nước nóng có quýt nổi
    sticker(() => { ctx.moveTo(-60, -40); ctx.lineTo(-52, -6); ctx.quadraticCurveTo(0, 10, 52, -6); ctx.lineTo(60, -40); ctx.closePath(); }, '#B9824C');
    for (const x of [-36, -12, 12, 36]) line(() => { ctx.moveTo(x*1.08, -30); ctx.lineTo(x, -1); }, '#8A5C33', 2);
    line(() => { ctx.moveTo(-57, -24); ctx.quadraticCurveTo(0, -8, 57, -24); }, '#5C3D22', 4);
    sticker(oval(0, -40, 61, 17), '#8A5C33'); fill(oval(0, -40, 52, 12), '#7FD4E8');
    for (const [x, y] of [[-24,-41], [8,-36], [28,-43]]){ fill(oval(x, y, 7, 6), '#F59A23'); fill(oval(x+3, y-6, 3.5, 2), '#3E9B4F'); }
    for (const x of [-34, 2, 36]) line(() => { ctx.moveTo(x, -58); ctx.quadraticCurveTo(x-8, -68, x, -78); ctx.quadraticCurveTo(x+8, -88, x, -96); }, 'rgba(255,255,255,.85)', 4);
  } else if (animal === 'hamster'){
    // lồng tròn có bánh xe
    sticker(() => { ctx.moveTo(-56, -10); ctx.lineTo(-56, -52); ctx.quadraticCurveTo(-56, -108, 0, -108); ctx.quadraticCurveTo(56, -108, 56, -52); ctx.lineTo(56, -10); ctx.closePath(); }, '#FFF3DC');
    line(oval(16, -44, 27, 27), '#4DA3D9', 7); line(oval(16, -44, 3, 3), '#2B6E99', 5);
    for (let i = 0; i < 6; i++){ const a = i/6*TAU; line(() => { ctx.moveTo(16, -44); ctx.lineTo(16 + Math.cos(a)*27, -44 + Math.sin(a)*27); }, '#4DA3D9', 2); }
    for (let x = -42; x <= 42; x += 14) line(() => { ctx.moveTo(x, -12); ctx.lineTo(x, -52); ctx.quadraticCurveTo(x, -100 + Math.abs(x)*.5, 0, -106); }, 'rgba(120,130,145,.55)', 2);
    sticker(rect(-60, -16, 120, 16), '#F2867B'); fill(oval(0, -108, 7, 5), '#F2867B');
  } else if (animal === 'rabbit'){
    // nhà gỗ lót rơm, có củ cà rốt
    sticker(rect(-52, -66, 104, 66), '#D9B07A');
    sticker(poly([[-64,-62], [-40,-98], [40,-98], [64,-62]]), '#7FA65A');
    door(24, 50, '#4A3020');
    for (const x of [-38, -28, 28, 40]) line(() => { ctx.moveTo(x, -2); ctx.lineTo(x + (x < 0 ? -5 : 5), -17); }, '#E9B53A', 3);
    fill(poly([[34,-30], [50,-36], [40,-10]]), '#F07F2E');
    for (const d of [-6, 0, 6]) line(() => { ctx.moveTo(43, -33); ctx.lineTo(43 + d, -45); }, '#3E9B4F', 3);
  } else if (animal === 'cat'){
    // ổ mèo hình vòm tròn có tai, cửa tròn lót đệm
    const orange = coat === 'orange';
    const wall = orange ? '#FFB868' : '#8E86C9', shade = orange ? '#F29B45' : '#746CB0', inner = orange ? '#FFF0D9' : '#E9E6FA';
    const dome = () => {
      ctx.moveTo(-58, -10);
      ctx.bezierCurveTo(-66, -62, -42, -100, 0, -100);
      ctx.bezierCurveTo(42, -100, 66, -62, 58, -10);
      ctx.quadraticCurveTo(0, 6, -58, -10); ctx.closePath();
    };
    for (const d of [-1, 1]){
      sticker(() => { ctx.moveTo(d*46, -74); ctx.quadraticCurveTo(d*50, -108, d*38, -113); ctx.quadraticCurveTo(d*24, -107, d*14, -94); ctx.closePath(); }, wall);
      fill(() => { ctx.moveTo(d*41, -83); ctx.quadraticCurveTo(d*43, -101, d*37, -104); ctx.quadraticCurveTo(d*29, -100, d*23, -92); ctx.closePath(); }, '#FF9DB0');
    }
    sticker(dome, wall);
    // nửa bên phải tối hơn cho có khối
    fill(() => { ctx.moveTo(14, -98); ctx.bezierCurveTo(48, -88, 64, -56, 58, -10); ctx.quadraticCurveTo(46, -4, 34, -3); ctx.bezierCurveTo(46, -40, 40, -76, 14, -98); ctx.closePath(); }, shade);
    line(() => { ctx.moveTo(-45, -62); ctx.quadraticCurveTo(-36, -86, -14, -93); }, 'rgba(255,255,255,.55)', 5);
    // cửa tròn
    fill(oval(0, -33, 33, 33), inner);
    fill(oval(0, -33, 27, 28), '#2A1D2E');
    // đệm trong cửa
    fill(() => { ctx.moveTo(-26, -24); ctx.quadraticCurveTo(0, -14, 26, -24); ctx.quadraticCurveTo(20, -5, 0, -5); ctx.quadraticCurveTo(-20, -5, -26, -24); ctx.closePath(); }, '#FF9DB0');
    // mũi và râu phía trên cửa
    fill(poly([[-5,-76], [5,-76], [0,-70]]), '#FF7E98');
    for (const d of [-1, 1]) for (const k of [0, 1]) line(() => { ctx.moveTo(d*13, -73 + k*6); ctx.lineTo(d*30, -77 + k*10); }, inner, 1.8);
    // bậc đệm phía trước
    sticker(() => { ctx.moveTo(-40, -6); ctx.quadraticCurveTo(0, -12, 40, -6); ctx.quadraticCurveTo(46, 8, 0, 9); ctx.quadraticCurveTo(-46, 8, -40, -6); ctx.closePath(); }, inner);
  } else {
    // nhà chó mái ngói, có biển khúc xương
    const roof = animal === 'pug' ? '#3F7CB8' : animal === 'dachshund' ? '#4E9A66' : '#C0462F';
    sticker(rect(-48, -64, 96, 64), '#D29657');
    for (const y of [-46, -28, -12]) line(() => { ctx.moveTo(-46, y); ctx.lineTo(46, y); }, '#B07A40', 1.6);
    sticker(poly([[-64,-58], [0,-112], [64,-58], [54,-48], [0,-93], [-54,-48]]), roof);
    sticker(poly([[-50,-55], [0,-96], [50,-55]]), '#D29657');
    door(23, 56, '#3a2414');
    fill(rect(-13, -76, 26, 7), '#FFF4E0');
    for (const x of [-13, 13]) for (const y of [-76, -69]) fill(oval(x, y, 4.5, 4.5), '#FFF4E0');
  }
}

// Nửa hàng rào quanh chuồng: front = nửa phía trước (che con vật), không thì nửa sau.
// Gốc ở giữa chuồng; vòng tròn trên mặt đất bán kính r nhìn nghiêng thành bầu dục.
function drawFence(ctx, r, front, square){
  const rx = r, ry = r*.6, posts = [];
  if (square){
    const corners = front ? [[rx,0], [rx,ry], [-rx,ry], [-rx,0]] : [[-rx,0], [-rx,-ry], [rx,-ry], [rx,0]];
    posts.push(corners[0]);
    for (let c = 1; c < corners.length; c++){
      const a = corners[c-1], b = corners[c], n = Math.max(1, Math.round(Math.hypot(b[0]-a[0], b[1]-a[1])/26));
      for (let i = 1; i <= n; i++) posts.push([a[0] + (b[0]-a[0])*i/n, a[1] + (b[1]-a[1])*i/n]);
    }
  } else {
    const from = front ? 0 : Math.PI, n = Math.max(5, Math.round(Math.PI*Math.sqrt((rx*rx + ry*ry)/2)/24));
    for (let i = 0; i <= n; i++){ const a = from + Math.PI*i/n; posts.push([Math.cos(a)*rx, Math.sin(a)*ry]); }
  }
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const rail = (h, color, width) => {
    ctx.beginPath();
    posts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1] - h) : ctx.moveTo(p[0], p[1] - h));
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
  };
  rail(8, '#f6f6f3', 7); rail(19, '#f6f6f3', 7); rail(8, '#A8743F', 3.5); rail(19, '#A8743F', 3.5);
  for (const p of posts){
    const x = p[0], y = p[1];
    const post = () => { ctx.beginPath(); ctx.moveTo(x-4, y); ctx.lineTo(x-4, y-23); ctx.lineTo(x, y-29); ctx.lineTo(x+4, y-23); ctx.lineTo(x+4, y); ctx.closePath(); };
    post(); ctx.strokeStyle = '#f6f6f3'; ctx.lineWidth = 4; ctx.stroke();
    post(); ctx.fillStyle = '#D29657'; ctx.fill();
  }
}

// Đồ chơi, tâm ở (0,0), đáy cách tâm khoảng 15. toy: trạng thái (lăn, rung, bị ăn dần)
function drawToy(ctx, kind, toy, now){
  const TAU = Math.PI*2;
  const stick = (draw, color) => {
    ctx.lineJoin = 'round'; ctx.beginPath(); draw(); ctx.strokeStyle = '#f6f6f3'; ctx.lineWidth = 5; ctx.stroke();
    ctx.beginPath(); draw(); ctx.fillStyle = color; ctx.fill();
  };
  const circle = (x, y, r) => () => ctx.arc(x, y, r, 0, TAU);
  const poly = points => () => { points.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath(); };
  const line = (x1, y1, x2, y2, color, width) => { ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.stroke(); };
  if (kind === 'ball'){
    stick(circle(0, 0, 15), toy.color || '#3F7CB8');
    ctx.rotate(toy.roll);
    ctx.beginPath(); ctx.ellipse(0, 0, 14, 5, 0, 0, TAU); ctx.fillStyle = '#FFF4E4'; ctx.fill();
    ctx.beginPath(); circle(0, 0, 4)(); ctx.fillStyle = toy.color || '#3F7CB8'; ctx.fill();
    return;
  }
  // ba món để gặm nằm ngang dưới đất
  ctx.translate(0, 8);
  if (toy.phase === 'chew') ctx.rotate(Math.sin(now/90)*.09);
  if (kind === 'bone'){
    const shape = color => {
      for (const x of [-14, 14]) for (const y of [-4.5, 4.5]) stick(circle(x, y, 5.5), color);
      stick(poly([[-14,-4], [14,-4], [14,4], [-14,4]]), color);
      ctx.fillStyle = color; for (const x of [-14, 14]) for (const y of [-4.5, 4.5]){ ctx.beginPath(); circle(x, y, 5.5)(); ctx.fill(); }
    };
    shape('#F3E2BC');
  } else if (kind === 'fish'){
    line(-12, 0, 14, 0, '#f6f6f3', 6);
    for (const x of [-5, 1, 7]){ line(x - 2, -8, x + 2, 0, '#f6f6f3', 5); line(x + 2, 0, x - 2, 8, '#f6f6f3', 5); }
    stick(poly([[-24,0], [-12,-10], [-8,0], [-12,10]]), '#C9D3DC');
    stick(poly([[12,0], [23,-9], [19,0], [23,9]]), '#C9D3DC');
    line(-12, 0, 14, 0, '#8796A5', 3);
    for (const x of [-5, 1, 7]){ line(x - 2, -8, x + 2, 0, '#8796A5', 2.4); line(x + 2, 0, x - 2, 8, '#8796A5', 2.4); }
    ctx.beginPath(); circle(-16, -2, 2)(); ctx.fillStyle = '#2b2f36'; ctx.fill();
  } else {
    // cà rốt ngắn dần khi bị gặm
    const tip = 22 - 34*toy.eaten;
    for (const d of [-7, 0, 7]){ line(-13, -1, -24, d - 2, '#f6f6f3', 7); line(-13, -1, -24, d - 2, '#3E9B4F', 4); }
    stick(poly([[-14,-9], [tip,-2.5], [tip,2.5], [-14,9]]), '#F07F2E');
    for (const x of [-6, 3]) if (x + 3 < tip) line(x, -5, x + 1, -1, '#C45F18', 1.6);
  }
}

// Chuông bấm để bàn: đế đen, chuông đỏ mặt cười, nút bạc. Gốc ở giữa đáy, rộng khoảng 56.
function drawBell(ctx, ring, now){
  const TAU = Math.PI*2;
  const path = draw => { ctx.beginPath(); draw(); };
  const fill = (draw, color) => { path(draw); ctx.fillStyle = color; ctx.fill(); };
  const stick = (draw, color) => { ctx.lineJoin = 'round'; path(draw); ctx.strokeStyle = '#f6f6f3'; ctx.lineWidth = 5; ctx.stroke(); fill(draw, color); };
  const line = (draw, color, width) => { path(draw); ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.stroke(); };
  const age = (now - ring)/900, ringing = ring && age < 1;
  const press = ringing ? Math.max(0, 1 - age*5)*3 : 0;           // nút bị nhấn xuống
  const shake = ringing ? Math.sin(age*40)*1.6*(1 - age) : 0;     // chuông rung
  fill(() => ctx.ellipse(0, 0, 33, 8, 0, 0, TAU), 'rgba(0,0,0,.14)');
  // đế
  stick(() => { ctx.moveTo(-30, -13); ctx.lineTo(-30, -5); ctx.quadraticCurveTo(0, 9, 30, -5); ctx.lineTo(30, -13); ctx.quadraticCurveTo(0, -23, -30, -13); ctx.closePath(); }, '#17171b');
  line(() => { ctx.moveTo(-25, -5); ctx.quadraticCurveTo(0, 4, 25, -5); }, 'rgba(255,255,255,.4)', 1.6);
  ctx.save(); ctx.translate(shake, 0);
  // nút bạc
  const stem = () => { ctx.moveTo(-3, -39); ctx.lineTo(-3, -47 + press); ctx.lineTo(3, -47 + press); ctx.lineTo(3, -39); ctx.closePath(); };
  path(stem); ctx.strokeStyle = '#59616b'; ctx.lineWidth = 2; ctx.stroke(); fill(stem, '#C3CAD2');
  const cap = () => ctx.ellipse(0, -49 + press, 6.5, 4, 0, 0, TAU);
  path(cap); ctx.stroke(); fill(cap, '#C3CAD2');
  fill(() => ctx.ellipse(-2, -50.5 + press, 2.4, 1.3, 0, 0, TAU), '#ffffff');
  // vòm chuông
  stick(() => { ctx.moveTo(-24, -10); ctx.bezierCurveTo(-25, -30, -15, -41, 0, -41); ctx.bezierCurveTo(15, -41, 25, -30, 24, -10); ctx.quadraticCurveTo(0, -2, -24, -10); ctx.closePath(); }, '#DF2F2F');
  line(() => { ctx.moveTo(-21, -13); ctx.quadraticCurveTo(0, -6, 21, -13); }, '#A81D1D', 1.6);
  line(() => { ctx.moveTo(13, -35); ctx.quadraticCurveTo(19, -30, 20, -22); }, 'rgba(255,255,255,.75)', 3.5);
  // mặt cười
  for (const x of [-7, 7]) fill(() => ctx.ellipse(x, -27, 2.2, 3.8, 0, 0, TAU), '#1b1012');
  line(() => { ctx.moveTo(-13, -20); ctx.quadraticCurveTo(0, -9, 13, -20); }, '#1b1012', 2.2);
  ctx.restore();
  if (ringing) for (const s of [-1, 1]){
    line(() => { ctx.moveTo(s*30, -34); ctx.lineTo(s*38, -41); }, '#FFD23E', 3);
    line(() => { ctx.moveTo(s*32, -23); ctx.lineTo(s*42, -23); }, '#FFD23E', 3);
  }
}

// ---- Thùng carton mở nắp. Gốc ở giữa đáy; miệng thùng cao 30, mép trước thấp nhất ở (0,-26) ----
const BOX_RIM = [[-52,-42], [0,-26], [52,-42]];
function boxShape(ctx, points, color){
  ctx.beginPath();
  points.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
  ctx.closePath();
  ctx.lineJoin = 'round';
  ctx.fillStyle = color; ctx.fill(); ctx.strokeStyle = '#6B4626'; ctx.lineWidth = 1.8; ctx.stroke();
}
function drawBox(ctx){
  const L = [-52,-42], F = [0,-26], R = [52,-42], B = [0,-58];
  const all = [[-52,-12], [0,4], [52,-12], [52,-42], [70,-62], [18,-78], [0,-58], [-18,-78], [-70,-62], [-52,-42]];
  ctx.beginPath(); all.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath();
  ctx.lineJoin = 'round'; ctx.strokeStyle = '#f6f6f3'; ctx.lineWidth = 6; ctx.stroke();
  // hai nắp sau
  boxShape(ctx, [L, B, [-18,-78], [-70,-62]], '#DDB98F');
  boxShape(ctx, [B, R, [70,-62], [18,-78]], '#D2AB7E');
  // lòng thùng
  boxShape(ctx, [L, B, R, F], '#8A6342');
  boxShape(ctx, [L, B, [0,-44], [-30,-35]], '#9C734F');
  // hai mặt trước
  boxShape(ctx, [L, F, [0,4], [-52,-12]], '#D9A66B');
  boxShape(ctx, [F, R, [52,-12], [0,4]], '#B7854F');
  // hai nắp trước xoè ra
  boxShape(ctx, [L, F, [-13,-13], [-66,-29]], '#E7C398');
  boxShape(ctx, [F, R, [66,-29], [13,-13]], '#DCB485');
  // dấu "hàng dễ vỡ" bên hông
  for (const x of [22, 34]) boxShape(ctx, [[x,-10], [x+8,-12.5], [x+8,-2], [x,.5]], '#C9975C');
}
