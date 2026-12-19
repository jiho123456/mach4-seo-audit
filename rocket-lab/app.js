/* ==========================================================================
   MACH/4 ROCKET LAB — UI + rendering
   ========================================================================== */
(function () {
  'use strict';
  var Sim = window.RocketSim;
  var $ = function (id) { return document.getElementById(id); };

  var state = { angle: 90, ballast: 0, motors: 2, rail: 1.0, payload: true };
  var flight = null;      // 현재 설정의 해석 결과
  var view = null;        // 월드→화면 스케일
  var anim = { running: false, t: 0, raf: 0, last: 0, speed: 1, done: true };
  var reducedMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  function prefersReduced() { return reducedMQ.matches; }

  /* ------------------------------------------------------------------ */
  /* 계산                                                                */
  /* ------------------------------------------------------------------ */
  function compute() {
    if (state.motors === 'sf2') { flight = sf2Check(); return; }
    flight = Sim.run({
      angle: state.angle, ballast: state.ballast, motors: state.motors,
      rail: state.rail, payload: state.payload, delay: 4.0
    });
  }

  function sf2Check() {
    var m = Sim.configure({ payload: state.payload, ballast: state.ballast, motors: 2 });
    var F = 172.6;                       // CFD 출구 추력 (N)
    var twr = F / (m.massG / 1000 * 9.81);
    return {
      sf2: true, mass: m,
      twr: twr, maxG: F / (m.massG / 1000) / 9.81,
      verdict: {
        level: 'fail',
        title: '설계 검토 중단 - 기체 강도 초과',
        notes: [
          'SF2는 추력 172.6 N, 연소실 24.25 bar입니다. ' + m.massG.toFixed(1) + ' g 기체에 걸면 이륙 TWR이 ' + twr.toFixed(0) + ', 최대 ' + (F / (m.massG / 1000) / 9.81).toFixed(0) + ' g가 걸립니다.',
          '동체는 두께 0.55 mm의 종이 지관(BT-55)입니다. 24 bar 연소실 압력과 200 g 관성하중을 견디지 못합니다.',
          '그래서 이 조합은 시뮬레이션하지 않습니다. SF2는 Ø47 알루미늄 연소실을 따로 설계해 붙일 모터입니다.'
        ]
      }
    };
  }

  /* ------------------------------------------------------------------ */
  /* 리포트                                                              */
  /* ------------------------------------------------------------------ */
  var fmt = function (v, d) { return (v == null || !isFinite(v)) ? '-' : v.toFixed(d == null ? 1 : d); };
  function setUnit(id, txt) {
    var b = document.getElementById(id);
    if (b && b.nextElementSibling) b.nextElementSibling.innerHTML = txt;
  }

  function renderReport() {
    var f = flight, v = f.verdict;

    if (f.sf2) {
      $('m-apo').textContent = '-';
      $('m-time').textContent = '-';
      $('m-rail').textContent = '-';
      $('m-vmax').textContent = '-';
      $('m-gmax').textContent = fmt(f.maxG, 0);
      $('m-mach').textContent = '-';
      $('m-stab').textContent = f.mass.margin.toFixed(2);
      $('m-twr').textContent = fmt(f.twr, 0);
      ['m-apo', 'm-time', 'm-rail', 'm-vmax', 'm-mach'].forEach(function (id) { setUnit(id, '&nbsp;'); });
    } else {
      setUnit('m-apo', 'm'); setUnit('m-time', 's'); setUnit('m-rail', 'm/s');
      setUnit('m-vmax', 'm/s'); setUnit('m-mach', '&nbsp;');
      $('m-apo').textContent = fmt(f.apogee.z, 1);
      $('m-time').textContent = fmt(f.landing, 1);
      $('m-rail').textContent = fmt(f.railExitV, 2);
      $('m-vmax').textContent = fmt(f.maxV, 1);
      $('m-gmax').textContent = fmt(f.maxG, 1);
      $('m-mach').textContent = fmt(f.maxMach, 3);
      $('m-stab').textContent = f.mass.margin.toFixed(2);
      $('m-twr').textContent = f.mass.twr.toFixed(2);
    }

    var stabCell = $('m-stab-cell');
    stabCell.className = 'metric ' + (f.mass.margin < 1.0 ? 'bad' : f.mass.margin < 1.2 ? 'warn' : 'ok');

    var box = $('verdict');
    box.setAttribute('data-level', v.level);
    $('v-badge').textContent = v.level === 'ok' ? 'PASS' : v.level === 'warn' ? 'CAUTION' : 'NO-GO';
    $('v-title').textContent = v.title;
    var plain;
    if (f.sf2) {
      plain = '이 모터는 종이 동체가 버티지 못할 만큼 강력해서, 쏘기 전에 설계 검토를 멈췄습니다.';
    } else if (state.motors === 1) {
      plain = '모터 한 발이 꺼지면 힘이 모자라서 땅에 떨어지기 전에 낙하산이 터집니다. 두 발이 함께 점화돼야 합니다.';
    } else if (f.mass.margin < 1.0) {
      plain = '1.2구경 이상이면 바람을 타도 똑바로 올라가고, 그 아래면 비행이 불안정합니다. 지금은 그보다 낮아 뒤집힐 수 있습니다.';
    } else if (f.mass.margin < 1.2) {
      plain = '1.2구경 이상이면 바람을 타도 똑바로 올라가고, 그 아래면 비행이 불안정합니다. 지금은 기준에 조금 못 미칩니다.';
    } else if (v.level === 'ok') {
      plain = '1.2구경 이상이면 바람을 타도 똑바로 올라가고, 그 아래면 비행이 불안정합니다. 지금 설정은 이 기준을 넘습니다.';
    } else {
      plain = '1.2구경 이상이면 바람을 타도 똑바로 올라가고, 그 아래면 비행이 불안정합니다. 지금은 자세 안정성은 기준을 넘지만 다른 주의 항목이 있습니다.';
    }
    $('v-plain').textContent = plain;
    $('v-notes').innerHTML = v.notes.map(function (n) { return '<li>' + n + '</li>'; }).join('');
    $('v-mass').textContent = '이륙 중량 ' + f.mass.massG.toFixed(2) + ' g · CG ' + f.mass.cgMm.toFixed(1) +
      ' mm · CP ' + Sim.consts.CP_MM.toFixed(1) + ' mm (구경 ' + Sim.consts.BT_OD.toFixed(1) + ' mm)';

    $('hud-alt').textContent = '0.0';
    $('hud-vel').textContent = '0.0';
    $('hud-mach').textContent = '0.000';
    $('hud-acc').textContent = '0.0';

    var launchBtn = $('launch');
    if (f.sf2) {
      launchBtn.disabled = true;
      $('launch-label').textContent = '시뮬레이션 불가';
    } else {
      launchBtn.disabled = false;
      $('launch-label').textContent = '발사 시퀀스';
    }
    drawChart();
  }

  /* ------------------------------------------------------------------ */
  /* 캔버스 공통                                                         */
  /* ------------------------------------------------------------------ */
  function fitCanvas(cv) {
    var r = cv.getBoundingClientRect();
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    if (cv.width !== w * dpr || cv.height !== h * dpr) {
      cv.width = w * dpr; cv.height = h * dpr;
    }
    var ctx = cv.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: h };
  }

  /* ---- 비행 뷰 ---- */
  var stars = null;
  function makeStars(w, h) {
    var s = [], seed = 20261204;
    function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
    for (var i = 0; i < 90; i++) s.push([rnd() * w, rnd() * h * 0.72, rnd() * 1.1 + 0.25, rnd() * 0.5 + 0.18]);
    return s;
  }

  function computeView(w, h) {
    var apoZ = flight.sf2 ? 100 : Math.max(flight.apogee.z, 5);
    var range = 0;
    if (!flight.sf2) {
      for (var i = 0; i < flight.trace.length; i++) {
        if (flight.trace[i].x > range) range = flight.trace[i].x;
      }
      if (flight.apogee.x > range) range = flight.apogee.x;
    }
    var groundY = h - 34;
    var availW = Math.max(w - 100, 40);
    var availH = Math.max(groundY - 34, 40);
    var sx = availW / Math.max(range * 1.12, range + 6);
    var sy = availH / (apoZ * 1.14);
    var scale = Math.min(sx, sy);
    var padX = Math.max(46, (w - range * scale) / 2 - 10);
    view = { scale: scale, padX: padX, groundY: groundY, w: w, h: h, apoZ: apoZ };
    return view;
  }

  function drawScene(progress) {
    var cv = $('sky');
    var fit = fitCanvas(cv), ctx = fit.ctx, w = fit.w, h = fit.h;
    if (!view || view.w !== w || view.h !== h) { computeView(w, h); stars = makeStars(w, h); }
    var V = view, sc = V.scale, gy = V.groundY, px = V.padX;

    ctx.clearRect(0, 0, w, h);

    /* 하늘 */
    var sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#050810');
    sky.addColorStop(0.55, '#081020');
    sky.addColorStop(1, '#101b2b');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, w, h);

    /* 별 */
    if (!stars) stars = makeStars(w, h);
    for (var i = 0; i < stars.length; i++) {
      var st = stars[i];
      ctx.fillStyle = 'rgba(210,232,255,' + st[3] + ')';
      ctx.beginPath(); ctx.arc(st[0], st[1], st[2], 0, 6.284); ctx.fill();
    }

    /* 지평선 글로우 */
    var glow = ctx.createRadialGradient(px + 40, gy, 8, px + 40, gy, Math.max(w, h) * 0.8);
    glow.addColorStop(0, 'rgba(255,140,70,.14)');
    glow.addColorStop(1, 'rgba(255,140,70,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, w, h);

    /* 고도 격자 */
    var stepM = 20;
    var steps = [5, 10, 20, 25, 50];
    for (var s = 0; s < steps.length; s++) {
      if (V.apoZ * sc / (steps[s] * sc) <= 7) { stepM = steps[s]; break; }
    }
    ctx.font = '10.5px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (var zm = stepM; zm <= V.apoZ * 1.05; zm += stepM) {
      var y = gy - zm * sc;
      ctx.strokeStyle = 'rgba(120,160,210,.10)';
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(40, y); ctx.lineTo(w - 8, y); ctx.stroke();
      ctx.fillStyle = 'rgba(196,214,236,.72)';
      ctx.fillText(zm + ' m', 34, y);
    }

    /* 지면 */
    ctx.strokeStyle = 'rgba(160,190,230,.32)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    ctx.fillStyle = 'rgba(160,190,230,.05)';
    ctx.fillRect(0, gy, w, h - gy);
    ctx.strokeStyle = 'rgba(160,190,230,.16)';
    for (var gx = 0; gx < w; gx += 14) {
      ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx - 6, gy + 5); ctx.stroke();
    }

    var ang = (flight.sf2 ? 90 : state.angle) * Math.PI / 180;
    var axX = Math.cos(ang), axZ = Math.sin(ang);

    /* 발사대 */
    var railLen = state.rail * sc;
    ctx.strokeStyle = 'rgba(190,215,245,.5)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(px - 6 * axX, gy + 6 * axZ); ctx.lineTo(px - 6 * axX + railLen * axX, gy - (railLen - 6) * axZ); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,107,53,.35)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(px + 4 * axX, gy - 4 * axZ); ctx.lineTo(px + 4 * axX + railLen * axX, gy - (railLen + 4) * axZ); ctx.stroke();

    var tr = flight.sf2 ? null : flight.trace;

    /* 예상 궤적 (점선) */
    if (tr) {
      ctx.save();
      ctx.setLineDash([3, 5]);
      ctx.strokeStyle = 'rgba(67,220,255,.28)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (var p = 0; p < tr.length; p++) {
        var X = px + tr[p].x * sc, Y = gy - tr[p].z * sc;
        p ? ctx.lineTo(X, Y) : ctx.moveTo(X, Y);
      }
      ctx.stroke();
      ctx.restore();

      /* 아포지 표시 */
      var apoY = gy - flight.apogee.z * sc, apoX = px + flight.apogee.x * sc;
      ctx.save();
      ctx.setLineDash([2, 4]);
      ctx.strokeStyle = 'rgba(255,255,255,.22)';
      ctx.beginPath(); ctx.moveTo(apoX - 18, apoY); ctx.lineTo(Math.min(w - 10, apoX + 96), apoY); ctx.stroke();
      ctx.restore();
      ctx.fillStyle = 'rgba(255,255,255,.9)';
      ctx.beginPath(); ctx.arc(apoX, apoY, 2.2, 0, 6.284); ctx.fill();
      ctx.fillStyle = 'rgba(235,242,251,.9)';
      ctx.font = '10.5px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'right'; ctx.textBaseline = 'alphabetic';
      /* 상단 HUD와 겹치면 궤적 아래로 내린다 */
      var lx = Math.max(64, apoX - 12);
      var ly = (apoY < 262 && lx > w - 300) ? apoY + 17 : apoY - 7;
      ctx.fillText('APOGEE ' + flight.apogee.z.toFixed(1) + ' m', lx, ly);
    }

    /* 비행 궤적 + 로켓 */
    if (tr) {
      var idx = Math.min(tr.length - 1, Math.max(0, Math.round(progress * (tr.length - 1))));
      ctx.lineCap = 'round';
      /* 사출 시점까지는 상승(주황), 그 뒤는 낙하(청록) */
      var idxE = tr.length - 1;
      if (flight.eject) {
        for (var e2 = 0; e2 < tr.length; e2++) { if (tr[e2].t >= flight.eject.t) { idxE = e2; break; } }
      }
      var ascTo = Math.min(idx, idxE);
      var grad = ctx.createLinearGradient(px, gy, px, gy - V.apoZ * sc);
      grad.addColorStop(0, 'rgba(255,107,53,.95)');
      grad.addColorStop(0.6, 'rgba(255,176,58,.9)');
      grad.addColorStop(1, 'rgba(255,240,220,.85)');
      ctx.strokeStyle = grad; ctx.lineWidth = 2.2;
      ctx.shadowColor = 'rgba(255,120,50,.6)'; ctx.shadowBlur = 9;
      ctx.beginPath();
      for (var q = 0; q <= ascTo; q++) {
        var X2 = px + tr[q].x * sc, Y2 = gy - tr[q].z * sc;
        q ? ctx.lineTo(X2, Y2) : ctx.moveTo(X2, Y2);
      }
      ctx.stroke();
      ctx.shadowBlur = 0;
      if (idx > ascTo) {
        ctx.strokeStyle = 'rgba(67,220,255,.62)'; ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (var r2 = ascTo; r2 <= idx; r2++) {
          var X3 = px + tr[r2].x * sc, Y3 = gy - tr[r2].z * sc;
          r2 === ascTo ? ctx.moveTo(X3, Y3) : ctx.lineTo(X3, Y3);
        }
        ctx.stroke();
      }

      /* 0.25 s 간격 눈금 */
      ctx.fillStyle = 'rgba(255,255,255,.5)';
      for (var d = 0; d <= idx; d += 50) {
        ctx.beginPath();
        ctx.arc(px + tr[d].x * sc, gy - tr[d].z * sc, 1.15, 0, 6.284);
        ctx.fill();
      }

      var cur = tr[idx];
      var cx = px + cur.x * sc, cy = gy - cur.z * sc;

      /* 사출 마커 */
      if (flight.eject) {
        var ex = px + flight.eject.x * sc, ey = gy - flight.eject.z * sc;
        ctx.strokeStyle = 'rgba(67,220,255,.75)'; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.arc(ex, ey, 5, 0, 6.284); ctx.stroke();
        ctx.fillStyle = 'rgba(67,220,255,.85)';
        ctx.font = '10.5px ui-monospace, Menlo, monospace'; ctx.textAlign = 'left';
        ctx.fillText('EJECT ' + flight.eject.t.toFixed(2) + ' s', ex + 9, ey + 15);
      }

      /* 로켓 */
      var pa = Math.PI / 2 - Math.atan2(cur.v, 0.0001);
      var moving = cur.v > 0.4;
      var vxApprox = 0, vzApprox = 0;
      if (idx > 0) {
        var pr = tr[Math.max(0, idx - 1)];
        vxApprox = (cur.x - pr.x); vzApprox = (cur.z - pr.z);
      }
      if (Math.abs(vxApprox) + Math.abs(vzApprox) > 1e-6) pa = Math.PI / 2 - Math.atan2(vzApprox, vxApprox);
      var burning = cur.t <= Sim.consts.T_BURN + 0.02;
      drawRocket(ctx, cx, cy, pa, burning ? 1 : 0, cur.t);

      /* 현재 고도 표시 */
      ctx.strokeStyle = 'rgba(255,255,255,.12)'; ctx.setLineDash([2, 4]);
      ctx.beginPath(); ctx.moveTo(px - 10, cy); ctx.lineTo(cx, cy); ctx.stroke(); ctx.setLineDash([]);
    } else {
      /* SF2 선택: 발사대 위 경고 */
      var bx = px * axX, by = gy - 4;
      drawRocket(ctx, px, gy - 14, 0, 0, 0);
      ctx.fillStyle = 'rgba(255,85,102,.9)';
      ctx.font = '11px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'left';
      ctx.fillText('STRUCTURE LIMIT EXCEEDED', px + 16, gy - 60);
      ctx.fillStyle = 'rgba(255,255,255,.6)';
      ctx.fillText('172.6 N · 24.25 bar → 0.55 mm 종이 동체', px + 16, gy - 46);
    }

    /* 스케일 안내 */
    $('scale-note').textContent = '격자 1칸 = ' + stepM + ' m';
  }

  function drawRocket(ctx, x, y, rot, plume, t) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    var s = 1;
    /* 화염 */
    if (plume) {
      var fl = 12 + Math.sin(t * 90) * 4;
      var fg = ctx.createLinearGradient(0, 9, 0, 9 + fl + 12);
      fg.addColorStop(0, 'rgba(255,236,180,.95)');
      fg.addColorStop(0.4, 'rgba(255,150,50,.85)');
      fg.addColorStop(1, 'rgba(255,80,20,0)');
      ctx.fillStyle = fg;
      ctx.beginPath();
      ctx.moveTo(-3.4, 9); ctx.lineTo(3.4, 9); ctx.lineTo(0, 9 + fl + 10); ctx.closePath();
      ctx.fill();
    }
    /* 동체 */
    ctx.fillStyle = '#e9eef7';
    ctx.beginPath();
    ctx.moveTo(0, -15);
    ctx.quadraticCurveTo(3.4, -9, 3.4, -1);
    ctx.lineTo(3.4, 8); ctx.lineTo(-3.4, 8); ctx.lineTo(-3.4, -1);
    ctx.quadraticCurveTo(-3.4, -9, 0, -15);
    ctx.fill();
    /* 노즈 띠 */
    ctx.fillStyle = '#ff6b35';
    ctx.beginPath(); ctx.moveTo(0, -15); ctx.quadraticCurveTo(2.1, -12, 2.6, -8.5);
    ctx.lineTo(-2.6, -8.5); ctx.quadraticCurveTo(-2.1, -12, 0, -15); ctx.fill();
    /* 창 */
    ctx.fillStyle = '#0b1420';
    ctx.beginPath(); ctx.arc(0, -2, 1.8, 0, 6.284); ctx.fill();
    /* 핀 */
    ctx.fillStyle = '#3b6ea8';
    ctx.beginPath(); ctx.moveTo(-3.4, 2); ctx.lineTo(-7.6, 10); ctx.lineTo(-3.4, 8.5); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(3.4, 2); ctx.lineTo(7.6, 10); ctx.lineTo(3.4, 8.5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /* ---- 차트 ---- */
  function drawChart() {
    var cv = $('chart');
    if (!cv) return;
    var fit = fitCanvas(cv), ctx = fit.ctx, w = fit.w, h = fit.h;
    ctx.clearRect(0, 0, w, h);

    if (flight.sf2) {
      ctx.fillStyle = 'rgba(255,85,102,.85)';
      ctx.font = '13px ui-monospace, Menlo, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('이 조합은 해석하지 않습니다', w / 2, h / 2 - 6);
      ctx.fillStyle = 'rgba(180,198,220,.85)';
      ctx.font = '12px -apple-system, "Apple SD Gothic Neo", sans-serif';
      ctx.fillText('추력 172.6 N은 이 기체의 구조 한계를 넘습니다', w / 2, h / 2 + 14);
      return;
    }

    var tr = flight.trace;
    var pad = { l: 42, r: 42, t: 16, b: 24 };
    var W = w - pad.l - pad.r, H = h - pad.t - pad.b;
    var tMax = Math.max(tr[tr.length - 1].t, flight.landing || 1);
    var zMax = Math.max(flight.apogee.z * 1.08, 5);
    var vMax = Math.max(flight.maxV * 1.08, 5);

    function X(t) { return pad.l + t / tMax * W; }
    function Yz(z) { return pad.t + H - z / zMax * H; }
    function Yv(v) { return pad.t + H - v / vMax * H; }

    /* 격자 */
    ctx.strokeStyle = 'rgba(140,170,210,.10)'; ctx.lineWidth = 1;
    ctx.font = '10.5px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
    for (var i = 0; i <= 4; i++) {
      var y = pad.t + H * i / 4;
      ctx.beginPath(); ctx.moveTo(pad.l, y); ctx.lineTo(pad.l + W, y); ctx.stroke();
      ctx.fillStyle = 'rgba(255,150,80,.7)';
      ctx.fillText(Math.round(zMax * (1 - i / 4)), pad.l - 6, y);
      ctx.fillStyle = 'rgba(67,220,255,.65)';
      ctx.textAlign = 'left';
      ctx.fillText(Math.round(vMax * (1 - i / 4)), pad.l + W + 6, y);
      ctx.textAlign = 'right';
    }
    ctx.strokeStyle = 'rgba(140,170,210,.22)';
    ctx.beginPath(); ctx.moveTo(pad.l, pad.t); ctx.lineTo(pad.l, pad.t + H); ctx.lineTo(pad.l + W, pad.t + H); ctx.stroke();

    /* 축 라벨 */
    ctx.fillStyle = 'rgba(255,160,96,.9)';
    ctx.font = '10.5px ui-monospace, Menlo, monospace';
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('고도 m', 2, 2);
    ctx.fillStyle = 'rgba(67,220,255,.85)';
    ctx.textAlign = 'right';
    ctx.fillText('속도 m/s', w - 2, 2);
    ctx.fillStyle = 'rgba(176,194,216,.85)';
    ctx.textAlign = 'center'; ctx.textBaseline = 'top';
    for (var s = 0; s <= 4; s++) {
      var tt = tMax * s / 4;
      ctx.fillText(tt.toFixed(0) + 's', X(tt), pad.t + H + 6);
    }

    /* 사출선 */
    if (flight.eject) {
      ctx.save(); ctx.setLineDash([2, 4]);
      ctx.strokeStyle = 'rgba(67,220,255,.35)';
      ctx.beginPath(); ctx.moveTo(X(flight.eject.t), pad.t); ctx.lineTo(X(flight.eject.t), pad.t + H); ctx.stroke();
      ctx.restore();
    }

    /* 고도 곡선 */
    ctx.beginPath();
    for (var p = 0; p < tr.length; p++) {
      var xx = X(tr[p].t), yy = Yz(tr[p].z);
      p ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy);
    }
    ctx.strokeStyle = '#ff8a3d'; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
    ctx.lineTo(X(tMax), pad.t + H); ctx.lineTo(pad.l, pad.t + H); ctx.closePath();
    var fill = ctx.createLinearGradient(0, pad.t, 0, pad.t + H);
    fill.addColorStop(0, 'rgba(255,138,61,.22)');
    fill.addColorStop(1, 'rgba(255,138,61,0)');
    ctx.fillStyle = fill; ctx.fill();

    /* 속도 곡선 */
    ctx.beginPath();
    for (var q = 0; q < tr.length; q++) {
      var xx2 = X(tr[q].t), yy2 = Yv(tr[q].v);
      q ? ctx.lineTo(xx2, yy2) : ctx.moveTo(xx2, yy2);
    }
    ctx.strokeStyle = 'rgba(67,220,255,.9)'; ctx.lineWidth = 1.6; ctx.stroke();

    /* 아포지 점 */
    var ax = X(flight.apogee.t), ay = Yz(flight.apogee.z);
    ctx.fillStyle = '#fff';
    ctx.beginPath(); ctx.arc(ax, ay, 3, 0, 6.284); ctx.fill();
    ctx.font = '10.5px ui-monospace, Menlo, monospace';
    ctx.fillStyle = 'rgba(235,242,251,.92)';
    ctx.textAlign = 'left'; ctx.textBaseline = 'bottom';
    ctx.fillText(flight.apogee.z.toFixed(1) + ' m', ax + 6, ay - 4);
  }

  /* ------------------------------------------------------------------ */
  /* 비행 애니메이션                                                     */
  /* ------------------------------------------------------------------ */
  function setStatus(txt, cls) {
    $('status').textContent = txt;
    $('led').className = 'led' + (cls ? ' ' + cls : '');
  }

  function updateHud(t) {
    if (!flight || flight.sf2) return;
    var tr = flight.trace;
    // 이진 탐색
    var a = 0, b = tr.length - 1;
    while (b - a > 1) {
      var mid = (a + b) >> 1;
      if (tr[mid].t <= t) a = mid; else b = mid;
    }
    var p0 = tr[a], p1 = tr[Math.min(a + 1, tr.length - 1)];
    var k = (p1.t - p0.t) > 1e-9 ? (t - p0.t) / (p1.t - p0.t) : 0;
    k = Math.max(0, Math.min(1, k));
    var z = p0.z + (p1.z - p0.z) * k;
    var v = p0.v + (p1.v - p0.v) * k;
    var acc = (p0.a || 0) + ((p1.a || 0) - (p0.a || 0)) * k;
    $('hud-alt').textContent = z.toFixed(1);
    $('hud-vel').textContent = v.toFixed(1);
    $('hud-mach').textContent = (v / 340).toFixed(3);
    $('hud-acc').textContent = acc.toFixed(1);
  }

  function step(ts) {
    if (!anim.running) return;
    if (!anim.last) anim.last = ts;
    var dt = Math.min((ts - anim.last) / 1000, 0.05);
    anim.last = ts;
    anim.t += dt * anim.speed;

    var tEnd = Math.max(flight.trace[flight.trace.length - 1].t, 0.1);
    if (anim.t >= tEnd) {
      anim.t = tEnd;
      anim.running = false;
      anim.done = true;
      setStatus('LANDED', '');
      $('launch-label').textContent = '다시 쏘기';
      drawScene(1);
      updateHud(tEnd);
      return;
    }
    drawScene(anim.t / tEnd);
    updateHud(anim.t);
    anim.raf = requestAnimationFrame(step);
  }

  function launch() {
    if (!flight || flight.sf2 || anim.running) return;
    cancelAnimationFrame(anim.raf);
    var tEnd = Math.max(flight.trace[flight.trace.length - 1].t, 0.1);
    var cd = $('countdown');

    /* 모션 최소화 설정: 카운트다운·프레임 애니메이션 없이 최종 비행 결과를 바로 그린다 */
    if (prefersReduced()) {
      cd.classList.remove('show');
      cd.textContent = '';
      anim.running = false; anim.done = true; anim.t = tEnd; anim.last = 0;
      setStatus('LANDED', '');
      $('launch-label').textContent = '다시 쏘기';
      $('launch').disabled = false;
      drawScene(1);
      updateHud(tEnd);
      return;
    }

    $('launch').disabled = true;
    setStatus('ARMED', 'warn');
    var seq = ['T-3', 'T-2', 'T-1', 'IGNITION'];
    var i = 0;
    cd.classList.add('show');
    var iv = setInterval(function () {
      if (i >= seq.length) {
        clearInterval(iv);
        cd.classList.remove('show');
        cd.textContent = '';
        anim.running = true; anim.done = false; anim.t = 0; anim.last = 0;
        anim.speed = Math.max(tEnd / 6.5, 1);
        setStatus('FLIGHT', 'fly');
        anim.raf = requestAnimationFrame(step);
        $('launch').disabled = false;
        return;
      }
      cd.textContent = seq[i++];
    }, 450);
  }

  /* ------------------------------------------------------------------ */
  /* 이벤트                                                              */
  /* ------------------------------------------------------------------ */
  function refresh() {
    compute();
    renderReport();
    view = null;
    anim.running = false;
    anim.t = 0;
    cancelAnimationFrame(anim.raf);
    setStatus('READY', '');
    if (!flight.sf2) $('launch-label').textContent = '발사 시퀀스';
    drawScene(0);
  }

  function bind() {
    var angle = $('angle'), ballast = $('ballast');
    angle.addEventListener('input', function () {
      state.angle = +angle.value;
      $('angle-out').textContent = state.angle + '°';
      refresh();
    });
    ballast.addEventListener('input', function () {
      state.ballast = +ballast.value;
      $('ballast-out').textContent = state.ballast + ' g';
      refresh();
    });

    document.querySelectorAll('[data-motors]').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('[data-motors]').forEach(function (x) {
          x.classList.remove('on'); x.setAttribute('aria-checked', 'false');
        });
        b.classList.add('on'); b.setAttribute('aria-checked', 'true');
        var v = b.getAttribute('data-motors');
        state.motors = (v === 'sf2') ? 'sf2' : +v;
        refresh();
      });
    });

    document.querySelectorAll('[data-rail]').forEach(function (b) {
      b.addEventListener('click', function () {
        document.querySelectorAll('[data-rail]').forEach(function (x) {
          x.classList.remove('on'); x.setAttribute('aria-checked', 'false');
        });
        b.classList.add('on'); b.setAttribute('aria-checked', 'true');
        state.rail = +b.getAttribute('data-rail');
        refresh();
      });
    });

    $('payload').addEventListener('change', function (e) {
      state.payload = e.target.checked;
      refresh();
    });

    $('launch').addEventListener('click', launch);

    $('reset').addEventListener('click', function () {
      state = { angle: 90, ballast: 0, motors: 2, rail: 1.0, payload: true };
      $('angle').value = 90; $('angle-out').textContent = '90°';
      $('ballast').value = 0; $('ballast-out').textContent = '0 g';
      $('payload').checked = true;
      document.querySelectorAll('[data-motors]').forEach(function (x) {
        var on = x.getAttribute('data-motors') === '2';
        x.classList.toggle('on', on); x.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      document.querySelectorAll('[data-rail]').forEach(function (x) {
        var on = x.getAttribute('data-rail') === '1.0';
        x.classList.toggle('on', on); x.setAttribute('aria-checked', on ? 'true' : 'false');
      });
      refresh();
    });

    window.addEventListener('resize', function () {
      view = null;
      drawScene(anim.done ? 1 : (anim.t ? anim.t / Math.max(flight.trace[flight.trace.length - 1].t, 0.1) : 0));
      drawChart();
    });
  }

  document.addEventListener('DOMContentLoaded', function () {
    bind();
    refresh();
  });
})();
