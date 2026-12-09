/* 하프타임 자세 상담소 — stance-sim.js  (가상 선수: 기본 자세 사진·영상 만들기)
 * 몸 길이(9세 아이 어림)와 관절 각도로 3D 몸을 만들고 옆·앞·비스듬히 찍은 것처럼 2D로 투영한다.
 * 실제 엔진(MediaPipe)과 같은 모양 { pose:[33 {x,y,v}], world:[33 {x,y,z,v}] } 을 돌려주고, 정답(truth)도 함께 준다.
 *
 *   HT.stanceSim.photo(id, { noise })              → { pose, world, aspect, width, height, view, params, truth, sim }
 *   HT.stanceSim.sequence(id, { fps, noise })      → { fps, width, height, aspect, frames:[{t, pose, world, sim}], drill, view, truth }
 *   HT.stanceSim.pose(params, view, { noise, seed })  매개변수로 한 장면
 *   HT.stanceSim.draw(ctx, frameOrPhoto, w, h, opts)  아이 그림
 *   HT.stanceSim.PHOTOS / SEQUENCES / ideal(view)
 *  params: { k(무릎 굽힘°), h(엉덩이 굽힘°), t(상체 앞 기울기°), width(발목 사이 m), valgus(무릎 안쪽°), heelLift(0~1), headDown(°), tilt(골반°), shiftX(m), x(몸 가로 위치 m) }
 */
(function () {
  'use strict';
  const HT = (window.HT = window.HT || {});
  const W = 360, H = 640, GROUND = 560, PXM = 330; // 1 m = 330 px (9세 아이 키 약 1.33 m ≈ 화면 높이의 69%)
  const D2R = Math.PI / 180;
  const LEN = { shin: 0.36, thigh: 0.37, torso: 0.4, neck: 0.1, headR: 0.095, upper: 0.23, fore: 0.21, footB: 0.05, footF: 0.15, ankleH: 0.065, hipW: 0.18, shW: 0.3 };

  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(r) { let u = 0, v = 0; while (!u) u = r(); while (!v) v = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  const DEF = { k: 5, h: 5, t: 3, width: 0.3, valgus: 0, heelLift: 0, headDown: 0, tilt: 0, shiftX: 0, x: 0, ankL: null, ankR: null };

  /** 3D 몸(미터): x = 아이의 왼쪽 +, y = 위 +, z = 앞(얼굴 쪽) + */
  function body(pr) {
    const p = Object.assign({}, DEF, pr);
    const k = p.k * D2R, t = p.t * D2R;
    const s = (p.t + p.k - p.h) * D2R; // 정강이 앞 기울기: 엉덩이 굽힘 = 상체 기울기 + (무릎 굽힘 − 정강이 기울기)
    const lift = p.heelLift * 0.06;
    const J = {};
    [['L', 1], ['R', -1]].forEach(([n, side]) => {
      const ax = p.x + (n === 'L' ? (p.ankL != null ? p.ankL : p.width / 2) : (p.ankR != null ? -p.ankR : -p.width / 2));
      const ank = { x: ax, y: LEN.ankleH + lift, z: 0 };
      const knee = { x: 0, y: ank.y + LEN.shin * Math.cos(s), z: ank.z + LEN.shin * Math.sin(s) };
      const hip = { x: p.x + p.shiftX + side * LEN.hipW / 2, y: knee.y + LEN.thigh * Math.cos(k - s), z: knee.z - LEN.thigh * Math.sin(k - s) };
      hip.y += side * Math.sin(p.tilt * D2R) * LEN.hipW / 2;
      // 무릎 가로 위치: 엉덩이-발목 선 위 + 안쪽(몸 가운데 쪽)으로 valgus
      const f = (hip.y - knee.y) / ((hip.y - ank.y) || 1e-6);
      const inward = Math.sin(p.valgus * D2R) * LEN.thigh * 0.9;
      knee.x = hip.x + (ank.x - hip.x) * f - side * inward;
      J['ank' + n] = ank; J['knee' + n] = knee; J['hip' + n] = hip;
      J['heel' + n] = { x: ax, y: 0.012 + lift * 1.25, z: -LEN.footB };
      J['toe' + n] = { x: ax + side * 0.015, y: 0.012, z: LEN.footF };
    });
    const hc = { x: (J.hipL.x + J.hipR.x) / 2, y: (J.hipL.y + J.hipR.y) / 2, z: (J.hipL.z + J.hipR.z) / 2 };
    const sc = { x: hc.x + p.shiftX * -0.2, y: hc.y + LEN.torso * Math.cos(t), z: hc.z + LEN.torso * Math.sin(t) };
    J.hipC = hc; J.shC = sc;
    J.shL = { x: sc.x + LEN.shW / 2, y: sc.y, z: sc.z };
    J.shR = { x: sc.x - LEN.shW / 2, y: sc.y, z: sc.z };
    // 목·머리: 상체보다 덜 숙인다(아이는 보통 고개를 듦)
    const a = p.t * 0.4 * D2R;
    const head = { x: sc.x, y: sc.y + (LEN.neck + LEN.headR * 0.9) * Math.cos(a), z: sc.z + (LEN.neck + LEN.headR * 0.9) * Math.sin(a) };
    J.head = head;
    const dn = (p.headDown + 10) * D2R;
    J.nose = { x: head.x, y: head.y - Math.sin(dn) * 0.085, z: head.z + Math.cos(dn) * 0.085 };
    J.earL = { x: head.x + 0.07, y: head.y + 0.005, z: head.z - 0.012 };
    J.earR = { x: head.x - 0.07, y: head.y + 0.005, z: head.z - 0.012 };
    J.eyeL = { x: head.x + 0.032, y: head.y + 0.02 - Math.sin(dn) * 0.02, z: head.z + 0.07 };
    J.eyeR = { x: head.x - 0.032, y: head.y + 0.02 - Math.sin(dn) * 0.02, z: head.z + 0.07 };
    J.mouthL = { x: head.x + 0.025, y: head.y - 0.04, z: head.z + 0.075 };
    J.mouthR = { x: head.x - 0.025, y: head.y - 0.04, z: head.z + 0.075 };
    // 팔: 팔꿈치 살짝 굽혀 몸 앞·옆
    [['L', 1], ['R', -1]].forEach(([n, side]) => {
      const sh = J['sh' + n];
      const el = { x: sh.x + side * 0.06, y: sh.y - LEN.upper * Math.cos(35 * D2R), z: sh.z + LEN.upper * Math.sin(35 * D2R) };
      const wr = { x: el.x + side * 0.02, y: el.y - LEN.fore * 0.25, z: el.z + LEN.fore * 0.95 };
      J['el' + n] = el; J['wr' + n] = wr;
    });
    J.p = p;
    J.s = s / D2R;
    return J;
  }

  const ORDER = (J) => [
    J.nose, J.eyeL, J.eyeL, J.eyeL, J.eyeR, J.eyeR, J.eyeR, J.earL, J.earR, J.mouthL, J.mouthR,
    J.shL, J.shR, J.elL, J.elR, J.wrL, J.wrR, J.wrL, J.wrR, J.wrL, J.wrR, J.wrL, J.wrR,
    J.hipL, J.hipR, J.kneeL, J.kneeR, J.ankL, J.ankR, J.heelL, J.heelR, J.toeL, J.toeR,
  ];
  const LEFT = new Set([1, 2, 3, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31]);

  /** 3D → 화면(픽셀). view: 'side'(오른쪽을 봄, 오른쪽 몸이 카메라 쪽) | 'front' | 'oblique' */
  function project(J, view, opts) {
    opts = opts || {};
    const yaw = view === 'front' ? 0 : view === 'side' ? 90 : opts.yaw || 45;
    const c = Math.cos(yaw * D2R), sn = Math.sin(yaw * D2R);
    const cx = W * (opts.cx != null ? opts.cx : 0.5);
    const pts = ORDER(J).map((q) => {
      const sx = q.x * c + q.z * sn;              // 화면 가로(m)
      const depth = -q.x * sn + q.z * c;          // 카메라에서 멀어지는 쪽 −
      return { X: cx + sx * PXM, Y: GROUND - q.y * PXM, depth, q };
    });
    return { pts, yaw };
  }

  function toPose(proj, view, opts, r) {
    opts = opts || {};
    const noise = opts.noise == null ? 0 : opts.noise; // 픽셀 표준편차
    const hip = proj.pts[23].q, hip2 = proj.pts[24].q;
    const hc = { x: (hip.x + hip2.x) / 2, y: (hip.y + hip2.y) / 2, z: (hip.z + hip2.z) / 2 };
    const c = Math.cos(proj.yaw * D2R), sn = Math.sin(proj.yaw * D2R);
    const pose = [], world = [];
    proj.pts.forEach((pt, i) => {
      let v = 0.97;
      if (view !== 'front') v = LEFT.has(i) ? 0.62 : 0.96;  // 옆모습: 먼 쪽(왼쪽 몸)은 흐릿
      if (noise && r) v = Math.max(0.05, Math.min(1, v + (r() - 0.5) * 0.06));
      let X = pt.X, Y = pt.Y;
      if (noise && r) { X += gauss(r) * noise * (v < 0.7 ? 1.6 : 1); Y += gauss(r) * noise * (v < 0.7 ? 1.6 : 1); }
      pose.push({ x: X / W, y: Y / H, v });
      const q = pt.q;
      const wx = (q.x - hc.x) * c + (q.z - hc.z) * sn;
      const wz = -((-(q.x - hc.x) * sn + (q.z - hc.z) * c)) + (noise && r ? gauss(r) * 0.05 : 0); // 깊이는 잡음이 큼
      world.push({ x: wx, y: -(q.y - hc.y), z: wz, v });
    });
    return { pose, world };
  }

  /** 정답값(같은 정의로 3D/투영에서 바로 계산) */
  function truthOf(J, proj) {
    const p = J.p;
    const P2 = (i) => ({ x: proj.pts[i].X / H, y: proj.pts[i].Y / H }); // 가로·세로 같은 단위(세로 높이 = 1)
    const ang = (a, b, c) => {
      const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
      return Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y))))) * 180 / Math.PI;
    };
    const fppa = (h, k, a, sideSign) => {
      const dev = 180 - ang(P2(h), P2(k), P2(a));
      return dev;
    };
    const ls = P2(11), rs = P2(12), la = P2(27), ra = P2(28);
    return {
      k: p.k, h: p.h, t: p.t, s: J.s, kneeIn: 180 - p.k, hipIn: 180 - p.h,
      width: Math.abs(la.x - ra.x) / (Math.abs(ls.x - rs.x) || 1e-6),
      valgusL: fppa(23, 25, 27), valgusR: fppa(24, 26, 28),
      hipH: J.hipC.y - 0.012,
    };
  }

  function pose(params, view, opts) {
    opts = opts || {};
    const J = body(params);
    const proj = project(J, view || 'side', opts);
    const r = opts.noise ? rng(opts.seed || 7) : null;
    const out = toPose(proj, view || 'side', opts, r);
    // 드물게 한 점이 흐릿하게(검출기처럼)
    if (opts.dropout && r) {
      out.pose.forEach((p, i) => { if (r() < opts.dropout) { p.v = 0.15; p.x += (r() - 0.5) * 0.04; p.y += (r() - 0.5) * 0.03; } });
    }
    return Object.assign(out, { J, proj, truth: truthOf(J, proj), view: view || 'side' });
  }

  /* ---------- 시범 선수(사진) ---------- */
  const PHOTOS = {
    A: { id: 'A', name: '시범 선수 A', note: '거의 서 있어요', view: 'side', params: { k: 14, h: 4, t: -2, width: 0.3, headDown: 40 }, expect: 'C1' },
    B: { id: 'B', name: '시범 선수 B', note: '상체를 너무 숙여요', view: 'side', params: { k: 50, h: 95, t: 62, width: 0.3 }, expect: 'C2' },
    C: { id: 'C', name: '시범 선수 C', note: '무릎이 안으로 모여요', view: 'front', params: { k: 55, h: 55, t: 28, width: 0.36, valgus: 16 }, expect: 'C5' },
    D: { id: 'D', name: '시범 선수 D', note: '좋은 기본 자세(옆)', view: 'side', params: { k: 60, h: 62, t: 30, width: 0.36, heelLift: 0.1 }, expect: null },
    E: { id: 'E', name: '시범 선수 E', note: '좋은 기본 자세(앞)', view: 'front', params: { k: 58, h: 60, t: 28, width: 0.38 }, expect: null },
  };
  function ideal(view) { return view === 'front' ? PHOTOS.E.params : PHOTOS.D.params; }

  function photo(id, opts) {
    opts = opts || {};
    const d = PHOTOS[id] || PHOTOS.D;
    const view = opts.view || d.view;
    const out = pose(d.params, view, { noise: opts.noise == null ? 1.5 : opts.noise, seed: (id.charCodeAt(0) * 31) | 0, yaw: opts.yaw, cx: view === 'front' ? 0.5 : 0.42 });
    return { id: d.id, name: d.name, note: d.note, expect: d.expect, pose: out.pose, world: out.world, aspect: W / H, width: W, height: H, view, params: d.params, truth: out.truth, sim: { J: out.J, proj: out.proj, view } };
  }

  /* ---------- 시범 영상(버티기·옆으로 움직이기) ---------- */
  const STAND = { k: 4, h: 4, t: 3 };
  const smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const lerpP = (a, b, u) => { const o = {}; Object.keys(b).forEach((k) => { o[k] = (a[k] != null ? a[k] : b[k]) + (b[k] - (a[k] != null ? a[k] : b[k])) * u; }); return o; };

  const SEQUENCES = {
    H1: { id: 'H1', name: '버티기 · 잘해요', drill: 'hold', view: 'side', dur: 10, note: '끝까지 낮게 버텨요', expectStatus: { C8: 'good' } },
    H2: { id: 'H2', name: '버티기 · 점점 일어서요', drill: 'hold', view: 'side', dur: 10, note: '시간이 지나면 일어서요', expectFix: 'C8' },
    M1: { id: 'M1', name: '움직이기 · 잘해요', drill: 'move', view: 'front', dur: 10, note: '움직여도 낮게 미끄러지듯', expectStatus: { C8: 'good', C9: 'good', C10: 'good' } },
    M2: { id: 'M2', name: '움직이기 · 일어서요', drill: 'move', view: 'front', dur: 10, note: '움직이면 몸이 올라가요', expectFix: 'C8' },
    M3: { id: 'M3', name: '움직이기 · 통통 튀어요', drill: 'move', view: 'front', dur: 10, note: '걸음마다 위아래로 튀어요', expectFix: 'C9' },
    M4: { id: 'M4', name: '움직이기 · 발이 엇갈려요', drill: 'move', view: 'front', dur: 10, note: '옆으로 갈 때 발이 꼬여요', expectFix: 'C10' },
    LIVE: { id: 'LIVE', name: '실시간 코치 시범', drill: 'live', view: 'side', dur: 16, note: '서기 → 낮게 → 고치기 → 버티기' },
  };

  function seqParams(id, t) {
    const GOOD = { k: 60, h: 62, t: 30, width: 0.36, heelLift: 0.1 };
    const GOODF = { k: 58, h: 60, t: 28, width: 0.38 };
    if (id === 'H1' || id === 'H2') {
      if (t < 1.5) return Object.assign({}, GOOD, STAND, { heelLift: 0 });
      if (t < 2.3) return lerpP(Object.assign({}, STAND, { width: 0.36, heelLift: 0 }), GOOD, smooth((t - 1.5) / 0.8));
      let p = Object.assign({}, GOOD);
      // 아주 작은 흔들림
      p.k += Math.sin(t * 2.1) * 1.2; p.h += Math.sin(t * 2.1) * 1.2;
      if (id === 'H2' && t > 5.5) {
        const u = smooth((t - 5.5) / 2.2);
        p = lerpP(p, { k: 16, h: 12, t: 8, width: 0.36, heelLift: 0 }, u);
      }
      return p;
    }
    if (id === 'LIVE') {
      // 0~2.5 서기, 2.5~3.5 내려가지만 상체 숙임, 3.5~6 숙인 채, 6~7 고침, 7~12 좋은 자세 버티기, 12~13 일어섬, 13~16 다시 좋은 자세
      if (t < 2.5) return Object.assign({}, STAND, { width: 0.36 });
      const LEAN = { k: 52, h: 98, t: 62, width: 0.36 };
      if (t < 3.5) return lerpP(Object.assign({}, STAND, { width: 0.36 }), LEAN, smooth(t - 2.5));
      if (t < 6) return LEAN;
      if (t < 7) return lerpP(LEAN, GOOD, smooth(t - 6));
      if (t < 12) { const p = Object.assign({}, GOOD); p.k += Math.sin(t * 2) * 1.5; p.h += Math.sin(t * 2) * 1.5; return p; }
      if (t < 13) return lerpP(GOOD, { k: 18, h: 10, t: 6, width: 0.36, heelLift: 0 }, smooth(t - 12));
      if (t < 14) return lerpP({ k: 18, h: 10, t: 6, width: 0.36, heelLift: 0 }, GOOD, smooth(t - 13));
      return GOOD;
    }
    // 움직이기(앞모습): 0~1.5 서기, 1.5~2.2 내려감, 2.2~3.2 버티기, 3.2~ 옆으로 3걸음씩 왔다 갔다
    const base = Object.assign({}, GOODF, { x: 0 });
    if (t < 1.5) return Object.assign({}, base, STAND);
    if (t < 2.2) return lerpP(Object.assign({}, base, STAND), base, smooth((t - 1.5) / 0.7));
    if (t < 3.2) return base;
    const tm = t - 3.2;
    const stepT = 0.5;                       // 한 걸음(앞발 나감 + 뒷발 따라옴)
    const n = Math.floor(tm / stepT), ph = (tm % stepT) / stepT;
    const d = 0.16;                          // 한 걸음 이동(m)
    // 3걸음 오른쪽(아이의 왼쪽 = 화면 오른쪽), 3걸음 되돌아오기
    const seg = Math.floor(n / 3), within = n % 3;
    const sgn = seg % 2 === 0 ? 1 : -1;
    const startX = (seg % 2 === 0 ? 0 : 3 * d) + sgn * within * d;
    const w0 = base.width;
    const lead = smooth(Math.min(1, ph * 2)), trail = smooth(Math.max(0, ph * 2 - 1));
    // 앞발(가는 쪽 발)과 뒷발 위치
    const leadX = startX + sgn * (w0 / 2 + d * lead);
    let trailX = startX + sgn * (-w0 / 2 + d * trail);
    const p = Object.assign({}, base);
    if (id === 'M4' && n % 2 === 1) {
      // 뒷발이 따라오다 앞발을 지나쳐 꼬였다가 제자리로(걸음 가운데에서 좌우 순서가 뒤집힘)
      trailX = startX + sgn * (-w0 / 2 + d * smooth(ph) + (w0 + 0.3) * Math.sin(Math.PI * ph));
    }
    const lx = sgn > 0 ? leadX : trailX, rx = sgn > 0 ? trailX : leadX; // 아이 왼발(x+)·오른발
    p.x = 0;
    p.ankL = lx; p.ankR = -rx;
    p.shiftX = (lx + rx) / 2;
    p.width = Math.abs(lx - rx);
    if (id === 'M2') {
      const u = smooth(Math.min(1, tm / 2));
      p.k = base.k + (14 - base.k) * u * 0.85; p.h = base.h + (12 - base.h) * u * 0.85; p.t = base.t + (10 - base.t) * u * 0.85;
    }
    const bobAmp = id === 'M3' ? 44 : 3;     // 걸음마다 무릎이 펴졌다 굽혀짐(도) — 평균 높이는 그대로 두고 위아래로
    const b = Math.pow(Math.sin(Math.PI * ph * 2), 2) - 0.45;
    p.k -= bobAmp * b; p.h -= bobAmp * b * 0.9;
    return p;
  }

  function sequence(id, opts) {
    opts = opts || {};
    const d = SEQUENCES[id] || SEQUENCES.H1;
    const fps = opts.fps || 15;
    const view = d.view;
    const r = rng(((id.charCodeAt(0) << 8) + id.charCodeAt(1)) | 0);
    const noise = opts.noise == null ? 1.5 : opts.noise;
    const frames = [];
    const n = Math.round(d.dur * fps);
    for (let i = 0; i < n; i++) {
      const t = i / fps;
      const prm = seqParams(id, t);
      const J = body(prm);
      // 움직이기: 몸 전체를 화면 가운데 근처로(가로 위치는 shiftX·ankL/ankR로 이미 반영)
      const proj = project(J, view, { cx: view === 'front' ? 0.3 : 0.42 });
      const out = toPose(proj, view, { noise }, noise ? r : null);
      if (noise && r() < 0.03) { const k = Math.floor(r() * 33); out.pose[k].v = 0.15; out.pose[k].x += (r() - 0.5) * 0.04; }
      frames.push({ t, pose: out.pose, world: out.world, sim: { J, proj, view }, truthHipH: J.hipC.y - 0.012, truthPrm: prm });
    }
    // 정답: 같은 정의(선 자세 엉덩이 높이 대비 내려간 정도)
    const H0 = body(Object.assign({}, STAND, { width: 0.36 })).hipC.y - 0.012;
    const depth = frames.map((f) => (1 - f.truthHipH / H0) * 100);
    const stanceStart = frames.findIndex((f, i) => f.t > 1.5 && depth[i] >= 6);
    let good = 0, run = 0, best = 0, tot = 0;
    for (let i = Math.max(0, stanceStart); i < frames.length; i++) {
      tot++;
      const kOk = view === 'front' || frames[i].truthPrm.k >= 25;
      const g = depth[i] >= 6 && depth[i] <= 36 && kOk;
      if (g) good++;
      run = g ? run + 1 : 0; best = Math.max(best, run);
    }
    const truth = { lowRatio: tot ? (good / tot) * 100 : 0, holdSec: best / fps, H0 };
    if (d.drill === 'move') {
      const mv = frames.filter((f) => f.t >= 3.25);
      const hh = mv.map((f) => f.truthHipH);
      const hold = frames.filter((f) => f.t >= 2.3 && f.t < 3.2).map((f) => (1 - f.truthHipH / H0) * 100);
      const md = mv.map((f) => (1 - f.truthHipH / H0) * 100);
      const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
      truth.rise = med(hold) - med(md);
      const w = Math.round(fps * 0.5);
      const det = hh.map((v, k) => v - med(hh.slice(Math.max(0, k - w), Math.min(hh.length, k + w + 1))));
      const sd = det.slice().sort((a, b) => a - b);
      truth.bob = ((sd[Math.floor(sd.length * 0.95)] - sd[Math.floor(sd.length * 0.05)]) / H0) * 100;
      // 꼬인 횟수: 왼발 x 가 오른발 x 보다 작아진 구간의 수
      let crosses = 0, prev = false;
      frames.forEach((f) => { const now = f.sim.J.ankL.x < f.sim.J.ankR.x; if (now && !prev) crosses++; prev = now; });
      truth.crossings = crosses;
    }
    return { id: d.id, name: d.name, note: d.note, drill: d.drill, view, fps, width: W, height: H, aspect: W / H, duration: d.dur, frames, truth, expectFix: d.expectFix, expectStatus: d.expectStatus, source: 'demo' };
  }

  /* ---------- 그리기 ---------- */
  const C = { navy: '#26335B', navy2: '#3A4A7A', orange: '#F2A446', ochre: '#B77E48', brown: '#70583C', paper: '#F5ECD9', cream: '#FAF3E4', ink: '#1B2333', sky: '#8DB6E0', wood: '#D9B48A', white: '#FFFFFF' };
  function scene(ctx, view) {
    ctx.fillStyle = C.sky; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = C.cream; ctx.globalAlpha = 0.85;
    cloud(ctx, 60, 80, 1); cloud(ctx, 250, 130, 0.8);
    ctx.globalAlpha = 1;
    // 실내 체육관 벽 느낌의 띠
    ctx.fillStyle = C.paper; ctx.globalAlpha = 0.55; ctx.fillRect(0, 430, W, 70); ctx.globalAlpha = 1;
    ctx.strokeStyle = C.navy2; ctx.globalAlpha = 0.25; ctx.lineWidth = 2;
    for (let x = 0; x < W; x += 30) { ctx.beginPath(); ctx.moveTo(x, 430); ctx.lineTo(x, 500); ctx.stroke(); }
    ctx.globalAlpha = 1;
    ctx.fillStyle = C.wood; ctx.fillRect(0, 500, W, H - 500);
    ctx.strokeStyle = C.cream; ctx.globalAlpha = 0.8; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, 600); ctx.lineTo(W, 600); ctx.stroke();
    ctx.globalAlpha = 1;
    // 콘 두 개(움직이기 표시)
    if (view === 'front') {
      cone(ctx, 26, GROUND + 22); cone(ctx, W - 40, GROUND + 22);
    }
  }
  function cone(ctx, x, y) { ctx.fillStyle = C.orange; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 10, y - 26); ctx.lineTo(x + 20, y); ctx.closePath(); ctx.fill(); ctx.fillStyle = C.cream; ctx.fillRect(x + 4, y - 12, 12, 4); }
  function cloud(ctx, x, y, s) { ctx.beginPath(); ctx.arc(x, y, 16 * s, 0, Math.PI * 2); ctx.arc(x + 20 * s, y - 8 * s, 20 * s, 0, Math.PI * 2); ctx.arc(x + 42 * s, y, 15 * s, 0, Math.PI * 2); ctx.rect(x, y, 42 * s, 15 * s); ctx.fill(); }
  function limb(ctx, pts, width, color) { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(pts[0].X, pts[0].Y); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].X, pts[i].Y); ctx.stroke(); }
  const along = (a, b, k) => ({ X: a.X + (b.X - a.X) * k, Y: a.Y + (b.Y - a.Y) * k });
  function leg(ctx, P, hip, knee, ank, heel, toe, far) {
    limb(ctx, [P[hip], along(P[hip], P[knee], 0.48)], 32, C.navy2);
    limb(ctx, [along(P[hip], P[knee], 0.42), P[knee], along(P[knee], P[ank], 0.3)], 19, C.cream);
    limb(ctx, [along(P[knee], P[ank], 0.28), P[ank]], 20, C.orange);
    ctx.fillStyle = C.ink;
    ctx.beginPath(); ctx.moveTo(P[heel].X, P[heel].Y + 3); ctx.lineTo(P[ank].X, P[ank].Y - 4); ctx.lineTo(P[toe].X, P[toe].Y - 2); ctx.lineTo(P[toe].X, P[toe].Y + 3); ctx.closePath(); ctx.fill();
    limb(ctx, [P[heel], P[toe]], 11, C.ink);
    if (far) { ctx.globalAlpha = 0.22; limb(ctx, [P[hip], P[knee], P[ank]], 22, C.ink); ctx.globalAlpha = 1; }
  }
  function arm(ctx, P, sh, el, wr, far) {
    limb(ctx, [P[sh], along(P[sh], P[el], 0.6)], 20, C.navy);
    limb(ctx, [along(P[sh], P[el], 0.55), P[el], P[wr]], 13, C.cream);
    ctx.fillStyle = C.cream; ctx.beginPath(); ctx.arc(P[wr].X, P[wr].Y, 7.5, 0, Math.PI * 2); ctx.fill();
    if (far) { ctx.globalAlpha = 0.22; limb(ctx, [P[sh], P[el], P[wr]], 13, C.ink); ctx.globalAlpha = 1; }
  }

  /** frame.sim = { proj, view } (photo() 결과나 sequence 프레임) */
  function draw(ctx, frame, w, h, opts) {
    if (!frame || !frame.sim) return;
    opts = opts || {};
    const view = frame.sim.view;
    const P = frame.sim.proj.pts;
    ctx.save();
    ctx.scale(w / W, h / H);
    scene(ctx, view);
    const hipC = along(P[23], P[24], 0.5), shC = along(P[11], P[12], 0.5);
    ctx.fillStyle = C.navy; ctx.globalAlpha = 0.16;
    ctx.beginPath(); ctx.ellipse(hipC.X + 4, GROUND + 4, view === 'front' ? 70 : 50, 7, 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    const num = opts.number != null ? opts.number : (HT.profile ? HT.profile.get().number : 7);
    if (view === 'front') {
      leg(ctx, P, 23, 25, 27, 29, 31, false);
      leg(ctx, P, 24, 26, 28, 30, 32, false);
      // 몸통
      ctx.fillStyle = C.navy;
      ctx.beginPath();
      ctx.moveTo(P[11].X - 8, P[11].Y - 4); ctx.lineTo(P[12].X + 8, P[12].Y - 4);
      ctx.lineTo(P[24].X + 10, P[24].Y + 6); ctx.lineTo(P[23].X - 10, P[23].Y + 6); ctx.closePath(); ctx.fill();
      ctx.fillStyle = C.navy2; ctx.fillRect(Math.min(P[24].X, P[23].X) - 12, (P[23].Y + P[24].Y) / 2 - 4, Math.abs(P[23].X - P[24].X) + 24, 20);
      ctx.fillStyle = C.cream; ctx.font = '700 30px "Barlow Condensed", "Noto Sans KR", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(num), shC.X, (shC.Y + hipC.Y) / 2 - 4);
      ctx.strokeStyle = C.orange; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(P[11].X - 4, P[11].Y); ctx.lineTo(P[12].X + 4, P[12].Y); ctx.stroke();
      arm(ctx, P, 11, 13, 15, false); arm(ctx, P, 12, 14, 16, false);
      // 머리(앞)
      const hd = { X: (P[7].X + P[8].X) / 2, Y: (P[7].Y + P[8].Y) / 2 };
      limb(ctx, [shC, { X: hd.X, Y: hd.Y + 20 }], 14, C.cream);
      ctx.fillStyle = C.cream; ctx.strokeStyle = C.brown; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(hd.X, hd.Y, 30, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(hd.X, hd.Y - 6, 31, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
      const ey = P[2].Y;
      ctx.beginPath(); ctx.arc(P[2].X, ey, 3.6, 0, Math.PI * 2); ctx.arc(P[5].X, ey, 3.6, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.orange; ctx.globalAlpha = 0.5; ctx.beginPath(); ctx.arc(P[2].X + 9, ey + 12, 6, 0, Math.PI * 2); ctx.arc(P[5].X - 9, ey + 12, 6, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = C.brown; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(hd.X, ey + 10, 7, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
    } else {
      const dir = P[31].X >= P[29].X ? 1 : -1;
      arm(ctx, P, 11, 13, 15, true);
      leg(ctx, P, 23, 25, 27, 29, 31, true);
      const ux = shC.X - hipC.X, uy = shC.Y - hipC.Y, ul = Math.hypot(ux, uy) || 1;
      const nx = -uy / ul, ny = ux / ul;
      ctx.fillStyle = C.navy;
      ctx.beginPath();
      ctx.moveTo(shC.X + nx * 28, shC.Y + ny * 28); ctx.lineTo(shC.X - nx * 28, shC.Y - ny * 28);
      ctx.lineTo(hipC.X - nx * 25, hipC.Y - ny * 25); ctx.lineTo(hipC.X + nx * 25, hipC.Y + ny * 25); ctx.closePath(); ctx.fill();
      ctx.fillStyle = C.cream; ctx.font = '700 30px "Barlow Condensed", "Noto Sans KR", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(num), (shC.X + hipC.X) / 2 - 3 * dir, (shC.Y + hipC.Y) / 2 + 2);
      ctx.fillStyle = C.navy2; ctx.beginPath(); ctx.ellipse(hipC.X, hipC.Y + 4, 27, 15, Math.atan2(uy, ux) + Math.PI / 2, 0, Math.PI * 2); ctx.fill();
      leg(ctx, P, 24, 26, 28, 30, 32, false);
      // 머리(옆)
      const hd = { X: P[8].X + 8 * dir, Y: P[8].Y - 2 };
      limb(ctx, [shC, { X: hd.X - 3 * dir, Y: hd.Y + 22 }], 14, C.cream);
      ctx.fillStyle = C.cream; ctx.strokeStyle = C.brown; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.arc(hd.X, hd.Y, 30, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      const tilt = Math.atan2(P[0].Y - P[8].Y, (P[0].X - P[8].X) * dir) - 0.2;
      ctx.save(); ctx.translate(hd.X, hd.Y); ctx.rotate(tilt * dir);
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(0, 0, 31, Math.PI * 0.98, Math.PI * 2.05); ctx.quadraticCurveTo(12 * dir, -14, -21 * dir, -3); ctx.closePath(); ctx.fill();
      ctx.fillStyle = C.cream; ctx.strokeStyle = C.brown; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(-5 * dir, 4, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = C.ink; ctx.beginPath(); ctx.arc(19 * dir, 1, 3.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.orange; ctx.globalAlpha = 0.55; ctx.beginPath(); ctx.arc(15 * dir, 14, 6, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
      ctx.strokeStyle = C.brown; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(24 * dir, 13, 5.5, 0.2 * Math.PI, 0.75 * Math.PI); ctx.stroke();
      ctx.restore();
      arm(ctx, P, 12, 14, 16, false);
    }
    ctx.restore();
  }

  HT.stanceSim = {
    W, H, GROUND, LEN, PHOTOS, SEQUENCES,
    body, project, pose, photo, sequence, draw, ideal,
    photoList() { return Object.keys(PHOTOS).map((k) => PHOTOS[k]); },
    seqList(drill) { return Object.keys(SEQUENCES).map((k) => SEQUENCES[k]).filter((s) => !drill || s.drill === drill); },
  };
})();
