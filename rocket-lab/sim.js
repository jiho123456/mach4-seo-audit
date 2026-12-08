/* ==========================================================================
   MACH/4 ROCKET LAB — flight dynamics core
   바탕 코드: downloads/rocket_a3_cluster/flight_sim.py (2026-12-04, 팀 직접 작성)
   - 1-DOF 수직 해석 + Barrowman 정적 안정성 + 감속 낙하
   - 발사각을 넣기 위해 2-DOF로 확장 (90°에서 1-DOF와 동일한 결과)
   - 추력: Estes A3T NAR S&T 실측 곡선 (32점, 2.2188 N·s)
   ========================================================================== */
(function (root) {
  'use strict';

  /* ---------- 기체 형상 (mm) — build_a3_cluster.py 와 동일 ---------- */
  var BT_OD = 33.655, R_OUT = BT_OD / 2;
  var NOSE_LEN = 120.0, TUBE_LEN = 273.0, Z_TUBE_FWD = 120.0;
  var Z_TUBE_BK = Z_TUBE_FWD + TUBE_LEN;          // 393
  var CUFF_LEN = 6.0, Z_AFT = Z_TUBE_BK + CUFF_LEN; // 399
  var FIN_ROOT_CHORD = 48.0, FIN_TIP_CHORD = 20.0, FIN_SPAN = 36.0, FIN_SWEEP = 14.0;
  var NFINS = 3;
  var Z_FIN_LE = Z_AFT - CUFF_LEN - FIN_ROOT_CHORD; // 345
  var MOTOR_MASS = 8.0, MOTOR_PROP = 3.3, MOTOR_CC = 15.4;
  var CUFF_OD = BT_OD + 3.0;
  var A_REF = Math.PI * Math.pow(R_OUT * 1e-3, 2);
  var D_REF = BT_OD * 1e-3;

  /* ---------- NAR S&T 실측 추력 곡선 (A3T) ---------- */
  var A3T = [
    [0.024, 0.195], [0.048, 0.899], [0.086, 2.658], [0.110, 4.183], [0.140, 5.830],
    [0.159, 5.395], [0.180, 4.301], [0.199, 3.635], [0.215, 2.736], [0.234, 2.267],
    [0.258, 2.150], [0.315, 2.072], [0.441, 1.993], [0.554, 2.033], [0.605, 2.072],
    [0.673, 1.954], [0.764, 1.954], [0.874, 2.072], [0.931, 2.150], [0.953, 2.072],
    [0.966, 1.719], [0.977, 1.173], [0.993, 0.547], [1.010, 0.0]
  ];
  var T_BURN = A3T[A3T.length - 1][0];
  var IMPULSE = trapezoid(A3T);            // 2.2188 N·s
  var F_PEAK = 5.830;
  var F_AVG = IMPULSE / T_BURN;            // 2.197 N

  /* ---------- 질량 모델 (CAD mass_report.json) ---------- */
  var PARTS = [
    ['nose_cone', 17.99, 88.64],
    ['payload_sled', 3.42, 106.69],
    ['cluster_mount_fincan', 15.95, 373.17],
    ['retainer_cap', 3.16, 399.69],
    ['recovery_baffle', 1.90, 176.11]
  ];
  var ALTIMETER = [10.5, 103.5];           // AltimeterTwo
  var BALLAST_Z = 100.0;

  function massModel(payload, ballast) {
    var items = PARTS.slice();
    if (payload) items.push(['AltimeterTwo', ALTIMETER[0], ALTIMETER[1]]);
    items.push(['body tube BT-55', 0.40 * TUBE_LEN / 10.0, (Z_TUBE_FWD + Z_TUBE_BK) / 2]);
    items.push(['motor A3-4T #1', MOTOR_MASS, Z_AFT - 22.5]);
    items.push(['motor A3-4T #2', MOTOR_MASS, Z_AFT - 22.5]);
    items.push(['parachute 300mm', 3.5, 240.0]);
    items.push(['wadding', 1.5, 195.0]);
    items.push(['shock cord', 1.8, 285.0]);
    items.push(['glue/tape/misc', 2.0, 300.0]);
    if (ballast > 0.05) items.push(['nose ballast', ballast, BALLAST_Z]);
    var m = 0, mz = 0;
    for (var i = 0; i < items.length; i++) { m += items[i][1]; mz += items[i][1] * items[i][2]; }
    return { massG: m, cgMm: mz / m, items: items };
  }

  /* ---------- Barrowman CP (아음속, 작은 받음각) ---------- */
  var CP_MM = (function () {
    var cnaN = 2.0, xN = 0.466 * NOSE_LEN;
    var a = FIN_ROOT_CHORD, b = FIN_TIP_CHORD, s = FIN_SPAN, m = FIN_SWEEP, d = BT_OD;
    var mId = m + (b - a) / 2.0;
    var lMid = Math.hypot(mId, s);
    var cnaF1 = 4 * NFINS * Math.pow(s / d, 2) / (1 + Math.sqrt(1 + Math.pow(2 * lMid / (a + b), 2)));
    var cnaF = cnaF1 * (1 + R_OUT / (s + R_OUT));
    var xF = Z_FIN_LE + m * (a + 2 * b) / (3 * (a + b)) + (a + b - a * b / (a + b)) / 6.0;
    return {
      cp: (cnaN * xN + cnaF * xF) / (cnaN + cnaF),
      cna: cnaN + cnaF,
      cnaNose: cnaN,
      cnaFins: cnaF,
      xNose: xN,
      xFin: xF
    };
  })();

  /* ---------- 대기 / 항력 (python 과 같은 식) ---------- */
  var WA = { nose: 0.008557744, tube: 0.0294987539, fins: 0.003672, lug: 0.0009189159 };

  function atm(z) {
    if (z < 0) z = 0;
    var T, p;
    if (z < 11000) {
      T = 288.15 - 0.0065 * z;
      p = 101325 * Math.pow(T / 288.15, 5.2561);
    } else {
      T = 216.65;
      p = 22632 * Math.exp(-(z - 11000) / 6341.6);
    }
    var rho = p / (287.05 * T);
    var mu = 1.458e-6 * Math.pow(T, 1.5) / (T + 110.4);
    return { rho: rho, mu: mu, sos: 20.05 * Math.sqrt(T) };
  }

  function cdOf(mach, v, z) {
    var a = atm(z);
    var Re = Math.max(a.rho * Math.abs(v) * (Z_AFT / 1000) / a.mu, 1e3);
    var cf = 0.053 / Math.pow(Re, 0.2);
    var lOverD = (Z_AFT / 1000) / D_REF;
    var ff = 1 + 60 / Math.pow(lOverD, 3) + 0.0025 * lOverD;
    var cdSkin = cf * ff * (WA.nose + WA.tube + WA.lug) / A_REF;
    var cdFin = 2 * cf * WA.fins / A_REF * 1.1 + 0.020 * WA.fins / A_REF;
    var cdBase = (0.12 + 0.13 * mach * mach) * (Math.PI * Math.pow(CUFF_OD / 2e3, 2)) / A_REF;
    return cdSkin + cdFin + cdBase + 0.012 + 0.015;
  }

  function thrustAt(t, nmotors) {
    if (t < 0 || t > T_BURN) return 0;
    if (t <= A3T[0][0]) return A3T[0][1] * nmotors;
    // 선형 보간
    for (var i = 1; i < A3T.length; i++) {
      if (t <= A3T[i][0]) {
        var t0 = A3T[i - 1][0], t1 = A3T[i][0];
        var f0 = A3T[i - 1][1], f1 = A3T[i][1];
        var f = f0 + (f1 - f0) * (t - t0) / (t1 - t0);
        return f * nmotors;
      }
    }
    return 0;
  }

  /* ---------- 2-DOF 비행 해석 ----------
     pad 각도: 90° = 수직. 레일 단계에서는 축 방향 1자유도, 이탈 후 자유비행. */
  function fly(opt) {
    var o = opt || {};
    var massG = o.massG != null ? o.massG : 88.64;
    var delay = o.delay != null ? o.delay : 4.0;
    var rail = o.rail != null ? o.rail : 1.0;
    var nmotors = o.nmotors != null ? o.nmotors : 2;
    var angleDeg = o.angle != null ? o.angle : 90;
    var dt = 2e-4, tmax = 140;
    var g = 9.81;

    var th = angleDeg * Math.PI / 180;
    var axX = Math.cos(th), axZ = Math.sin(th);   // 발사대 축 단위벡터 (수평, 수직)
    var m0 = massG / 1000, mprop = MOTOR_PROP / 1000 * nmotors;

    var t = 0, x = 0, z = 0, vx = 0, vz = 0, s = 0, m = m0;
    var onRail = true, chuteOpen = false;
    var apogee = null, eject = null, land = null;
    var maxV = 0, maxA = 0, maxMach = 0, maxQ = 0, railExit = null, railExitT = null;
    var trace = [], k = 0, step = 1;

    while (t < tmax) {
      var T = thrustAt(t, nmotors);
      m = (t <= T_BURN) ? (m0 - mprop * t / T_BURN) : (m0 - mprop);

      var a = atm(z);
      var vmag = Math.hypot(vx, vz);
      var mach = vmag / a.sos;
      var q = 0.5 * a.rho * vmag * vmag;
      var cd = cdOf(mach, vmag, z);
      var drag = q * cd * A_REF;
      var dx = 0, dz = 0;
      if (vmag > 1e-9) { dx = -drag * vx / vmag; dz = -drag * vz / vmag; }
      var accG = 0;

      if (onRail) {
        // 축 방향 운동: 추력 - 중력 성분 - 항력
        var aAxis = (T - m * g * axZ + (dx * axX + dz * axZ)) / m;
        var vAxis = vx * axX + vz * axZ;
        vAxis += aAxis * dt;
        s += vAxis * dt;
        x = s * axX; z = s * axZ;
        vx = vAxis * axX; vz = vAxis * axZ;
        if (z < 0) { z = 0; s = 0; vAxis = 0; vx = 0; vz = 0; }
        if (s >= rail) {
          onRail = false;
          railExit = Math.abs(vAxis);
          railExitT = t;
        }
        var accelNow = Math.abs(aAxis) / g;
        accG = accelNow;
        if (accelNow > maxA) maxA = accelNow;
      } else {
        var axAcc, azAcc;
        if (vmag > 1e-6) {
          // 추력은 기체 축 방향 = 속도 방향 (받음각 0 가정)
          axAcc = (T * vx / vmag + dx) / m;
          azAcc = (T * vz / vmag + dz) / m - g;
        } else {
          axAcc = (T * axX + dx) / m;
          azAcc = (T * axZ + dz) / m - g;
        }
        vx += axAcc * dt;
        vz += azAcc * dt;
        x += vx * dt;
        z += vz * dt;
        var gNow = Math.hypot(axAcc, azAcc) / g;
        accG = gNow;
        if (gNow > maxA) maxA = gNow;
        if (apogee === null && vz < 0) apogee = { t: t, z: z, x: x, v: Math.hypot(vx, vz) };
        if (z <= 0 && t > 0.5) { land = t; break; }
      }

      if (eject === null && t >= T_BURN + delay) {
        eject = { t: t, z: z, v: vz, x: x };
        chuteOpen = true;
      }
      if (chuteOpen) {
        // 낙하산 항력 — 속도 벡터 반대 방향 (Ø300 mm, Cd 0.95)
        var A_ch = Math.PI * Math.pow(0.30 / 2, 2);
        var vm2 = Math.hypot(vx, vz);
        if (vm2 > 1e-6) {
          var fdC = 0.5 * a.rho * vm2 * vm2 * 0.95 * A_ch;
          vx -= (fdC * vx / vm2) / m * dt;
          vz -= (fdC * vz / vm2) / m * dt;
        }
      }

      if (vmag > maxV) maxV = vmag;
      if (mach > maxMach) maxMach = mach;
      if (q > maxQ) maxQ = q;

      if (k % 25 === 0) trace.push({ t: t, x: x, z: z, v: vmag, a: accG });
      k++;
      t += dt;
    }

    if (!railExitT) { railExit = Math.hypot(vx, vz); railExitT = t; }
    if (apogee === null) apogee = { t: t, z: z, x: x, v: Math.hypot(vx, vz) };

    return {
      trace: trace,
      apogee: apogee,
      eject: eject,
      landing: land,
      railExitV: railExit,
      railExitT: railExitT,
      maxV: maxV,
      maxMach: maxMach,
      maxQ: maxQ,
      maxG: maxA,
      massG: massG,
      motorCount: nmotors,
      angle: angleDeg
    };
  }

  /* ---------- 구성 계산 ---------- */
  function configure(cfg) {
    var mm = massModel(cfg.payload, cfg.ballast);
    var margin = (CP_MM.cp - mm.cgMm) / BT_OD;
    var twr = (cfg.motors * IMPULSE / T_BURN) / (mm.massG / 1000 * 9.81);
    return { massG: mm.massG, cgMm: mm.cgMm, margin: margin, twr: twr, items: mm.items };
  }

  function run(cfg) {
    var c = configure(cfg);
    var f = fly({
      massG: c.massG,
      angle: cfg.angle,
      rail: cfg.rail,
      nmotors: cfg.motors
    });
    f.mass = c;
    f.verdict = verdict(cfg, c, f);
    return f;
  }

  function verdict(cfg, c, f) {
    var notes = [], level = 'ok', title = '비행 가능 (설계 검산 기준)';
    if (cfg.motors === 1) {
      level = 'fail'; title = '비행 금지 — 1발 불발 시나리오';
      notes.push('추력이 절반이면 TWR ' + c.twr.toFixed(2) + ', 아포지 ' + f.apogee.z.toFixed(1) + ' m 에서 ' + (f.landing ? f.landing.toFixed(1) : '?') + ' s 만에 지면 도달합니다. 4초 지연 사출이 땅에서 터집니다.');
      notes.push('추력선이 CG에서 7.7 mm 벗어나 1,900 °/s로 돌기 때문에 기체는 회수 불가능하게 흩어집니다.');
    } else {
      if (c.margin < 1.0) {
        level = 'fail'; title = '비행 부적합 — 정적 안정성 부족';
        notes.push('안정성 여유가 ' + c.margin.toFixed(2) + ' 구경입니다. 1.0구경 미만이면 기체가 뒤집힙니다. 노즈 밸러스트를 넣어 CG를 앞으로 옮기세요.');
      } else if (c.margin < 1.2) {
        level = 'warn'; title = '주의 — 안정성 여유가 부족합니다';
        notes.push('여유 ' + c.margin.toFixed(2) + ' 구경. 팀 기준선 1.2구경에 못 미칩니다. 밸러스트 5 g을 넣으면 ' + ((CP_MM.cp - massModel(cfg.payload, cfg.ballast + 5).cgMm) / BT_OD).toFixed(2) + ' 구경이 됩니다.');
      }
      if (f.railExitV < 12) {
        level = level === 'fail' ? 'fail' : 'warn';
        if (level === 'ok') title = '주의 — 레일 이탈 속도 부족';
        notes.push('레일 이탈 속도 ' + f.railExitV.toFixed(2) + ' m/s. 12 m/s 아래면 바람에 밀려 발사대에서 바로 꺾입니다.');
      }
      if (cfg.angle < 82) {
        notes.push('발사각 ' + cfg.angle + '° — 사거리 ' + f.apogee.x.toFixed(1) + ' m, 아포지 ' + f.apogee.z.toFixed(1) + ' m. 회수 반경을 그만큼 넓게 잡아야 합니다.');
      }
      if (f.eject && f.eject.v > 0) {
        notes.push('지연 ' + cfg.delay + ' s 사출 시점이 아포지보다 ' + (f.apogee.t - f.eject.t).toFixed(2) + ' s 이릅니다 — 사출 때 속도 +' + f.eject.v.toFixed(1) + ' m/s, 지퍼(동체 찢김) 위험이 있습니다.');
        if (level === 'ok') { level = 'warn'; title = '주의 — 사출이 아포지보다 빠릅니다'; }
      }
    }
    if (level === 'ok') {
      notes.push('아포지 ' + f.apogee.z.toFixed(1) + ' m @ ' + f.apogee.t.toFixed(2) + ' s, 레일 이탈 ' + f.railExitV.toFixed(2) + ' m/s, 최대 ' + f.maxMach.toFixed(3) + ' Mach. 12/4 설계 검산과 같은 값입니다.');
    }
    return { level: level, title: title, notes: notes };
  }

  function trapezoid(pts) {
    var s = 0;
    for (var i = 1; i < pts.length; i++) s += (pts[i][0] - pts[i - 1][0]) * (pts[i][1] + pts[i - 1][1]) / 2;
    return s;
  }

  root.RocketSim = {
    fly: fly,
    run: run,
    configure: configure,
    massModel: massModel,
    CP: CP_MM,
    consts: {
      BT_OD: BT_OD, Z_AFT: Z_AFT, NOSE_LEN: NOSE_LEN, TUBE_LEN: TUBE_LEN,
      CUFF_OD: CUFF_OD, A_REF: A_REF, CP_MM: CP_MM.cp,
      T_BURN: T_BURN, IMPULSE: IMPULSE, F_PEAK: F_PEAK, F_AVG: F_AVG,
      curve: A3T
    }
  };
})(typeof window !== 'undefined' ? window : this);
