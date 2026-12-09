/* 하프타임 자세 상담소 — lifting-analyzer.js  (리프팅 세기 + 자세 점검)
 * 화면(DOM)을 쓰지 않는 순수 함수. 시범 영상(lifting-sim.js)과 실제 영상(pose-engine.js)이 같은 입력을 준다.
 *
 *   HT.liftAnalyzer.analyze(track, { strongFoot:'right'|'left' }) → result
 *
 * 입력 track: { fps, width, height, frames:[{ t, pose:[33×{x,y,v}]|null, ball:{x,y,r,score,src?}|null }] }
 *   (좌표 0~1, ball.r 은 가로 폭 기준)
 *
 * 세는 방법
 *   1) 공의 세로 위치를 이어 붙이고(짧은 빈칸은 메움) 살짝 부드럽게 한다.
 *   2) 공이 내려오다 다시 올라가는 순간(방향 바뀜)을 찾는다.
 *   3) 그 순간 공이 땅 근처면 "땅에 튐", 몸(발·허벅지·머리·가슴) 근처면 "터치".
 *   4) 땅에 튀거나, 공을 0.6초 넘게 놓치거나, 터치 사이가 1.8초 넘게 벌어지면 연속이 끊긴다.
 *   5) 가장 긴 연속 = 기록.
 *
 * 자세 점검 9가지 (공이 닿는 순간의 몸 점으로 잰다)
 *   ankle 발등 평평하게 / height 공 높이 일정 / lean 몸 기울기 / knee 서 있는 발 무릎 /
 *   kick 차는 동작 크기 / drift 공이 앞으로 흘러감 / balance 양발 균형 / arms 팔 벌려 균형 / rhythm 리듬 일정
 */
(function () {
  'use strict';
  const HT = (window.HT = window.HT || {});

  // 랜드마크 번호
  const L = {
    nose: 0, lEar: 7, rEar: 8,
    lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16,
    lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnk: 27, rAnk: 28, lHeel: 29, rHeel: 30, lToe: 31, rToe: 32,
  };
  const SIDE = {
    left: { hip: L.lHip, knee: L.lKnee, ank: L.lAnk, heel: L.lHeel, toe: L.lToe, sh: L.lSh, wr: L.lWr },
    right: { hip: L.rHip, knee: L.rKnee, ank: L.rAnk, heel: L.rHeel, toe: L.rToe, sh: L.rSh, wr: L.rWr },
  };
  const KO = { left: '왼발', right: '오른발', thigh: '허벅지', head: '머리', chest: '가슴', unknown: '몸' };

  /* ---------- 작은 도우미 ---------- */
  const median = (a) => {
    const b = a.filter((v) => v != null && isFinite(v)).sort((x, y) => x - y);
    if (!b.length) return null;
    const m = b.length >> 1;
    return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
  };
  const mean = (a) => {
    const b = a.filter((v) => v != null && isFinite(v));
    return b.length ? b.reduce((s, v) => s + v, 0) / b.length : null;
  };
  const std = (a) => {
    const b = a.filter((v) => v != null && isFinite(v));
    if (b.length < 2) return 0;
    const m = mean(b);
    return Math.sqrt(b.reduce((s, v) => s + (v - m) * (v - m), 0) / (b.length - 1));
  };
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const deg = (r) => (r * 180) / Math.PI;
  /** b에서 a와 c가 이루는 각도(도) */
  function angleAt(a, b, c) {
    const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
    const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
    if (!d) return null;
    return deg(Math.acos(clamp((v1x * v2x + v1y * v2y) / d, -1, 1)));
  }
  /** 점 p에서 선분 ab까지 거리 (t0~t1 구간만) */
  function distToSeg(p, a, b, t0, t1) {
    const vx = b.x - a.x, vy = b.y - a.y;
    const l2 = vx * vx + vy * vy || 1;
    const t = clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / l2, t0 == null ? 0 : t0, t1 == null ? 1 : t1);
    return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
  }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  /* ---------- 분석 ---------- */
  function analyze(track, opts) {
    opts = opts || {};
    const strong = opts.strongFoot === 'left' ? 'left' : 'right';
    const weak = strong === 'right' ? 'left' : 'right';
    const W = track.width || 360, H = track.height || 640;
    const frames = track.frames || [];
    const n = frames.length;
    const fps = track.fps || (n > 1 ? (n - 1) / Math.max(1e-6, frames[n - 1].t - frames[0].t) : 15);
    const T = frames.map((f) => f.t);

    // 1) 픽셀 좌표로
    const P = frames.map((f) => (f.pose ? f.pose.map((q) => (q ? { x: q.x * W, y: q.y * H, v: q.v == null ? 1 : q.v } : null)) : null));
    const Bd = frames.map((f) => (f.ball ? { x: f.ball.x * W, y: f.ball.y * H, r: (f.ball.r || 0.03) * W, score: f.ball.score == null ? 1 : f.ball.score, src: f.ball.src || 'det' } : null));

    // 1-b) 몸 점 다듬기: 몸 점 찾기가 가끔 왼다리·오른다리를 뒤바꾼다 → 바로 앞 장면과 비교해 바로잡고,
    //      아주 짧게(±0.05초) 가운데값으로 흔들림을 줄인다(발끝·발목 점이 특히 많이 흔들린다).
    (function fixPose() {
      const LEG = [[L.lKnee, L.rKnee], [L.lAnk, L.rAnk], [L.lHeel, L.rHeel], [L.lToe, L.rToe]];
      let prev = null;
      for (let i = 0; i < n; i++) {
        const p = P[i];
        if (!p) continue;
        if (prev && T[i] - prev.t < 0.5) {
          let same = 0, swap = 0, ok = true;
          LEG.forEach(([a, b]) => {
            if (!p[a] || !p[b] || !prev.p[a] || !prev.p[b]) { ok = false; return; }
            same += dist(p[a], prev.p[a]) + dist(p[b], prev.p[b]);
            swap += dist(p[a], prev.p[b]) + dist(p[b], prev.p[a]);
          });
          if (ok && swap < same * 0.6) LEG.forEach(([a, b]) => { const t = p[a]; p[a] = p[b]; p[b] = t; });
        }
        prev = { p, t: T[i] };
      }
      const half = Math.round(0.05 * fps);
      if (half < 1) return;
      const src = P.map((p) => p && p.map((q) => q && { x: q.x, y: q.y }));
      for (let i = 0; i < n; i++) {
        if (!src[i]) continue;
        for (let j = 0; j < src[i].length; j++) {
          if (!src[i][j]) continue;
          const xs = [], ys = [];
          for (let k = i - half; k <= i + half; k++) {
            if (k < 0 || k >= n || !src[k] || !src[k][j] || Math.abs(T[k] - T[i]) > 0.07) continue;
            xs.push(src[k][j].x); ys.push(src[k][j].y);
          }
          if (xs.length >= 3) { P[i][j].x = median(xs); P[i][j].y = median(ys); }
        }
      }
    })();

    // 2) 몸 크기(키)·땅 높이·바라보는 방향
    const bodyH = [], groundArr = [], dirArr = [];
    P.forEach((p) => {
      if (!p || !p[L.nose] || !p[L.lHeel] || !p[L.rHeel]) return;
      const low = Math.max(p[L.lHeel].y, p[L.rHeel].y, p[L.lToe].y, p[L.rToe].y);
      groundArr.push(low);
      bodyH.push((low - p[L.nose].y) * 1.1);
      dirArr.push((p[L.lToe].x - p[L.lHeel].x) + (p[L.rToe].x - p[L.rHeel].x));
    });
    const poseFrames = bodyH.length;
    let Hb = median(bodyH) || H * 0.6;
    if (Hb < H * 0.15) Hb = H * 0.15;
    let groundY = median(groundArr);
    const ballRs = Bd.filter(Boolean).map((b) => b.r);
    const ballR = median(ballRs) || W * 0.04;
    if (groundY == null) {
      // 몸이 안 보이면: 공이 가장 낮게 내려간 곳을 땅으로
      const ys = Bd.filter(Boolean).map((b) => b.y + b.r);
      groundY = ys.length ? Math.max.apply(null, ys) : H * 0.9;
    }
    const dirMed = median(dirArr);
    const dir = dirMed == null || Math.abs(dirMed) < Hb * 0.04 ? 0 : Math.sign(dirMed);

    /* 3) 공이 날아가는 길 = 포물선 조각들
       실제 영상의 공 검출은 지저분하다: 발에 닿는 순간 가리거나 번져서 끊기고, 흰 양말·신발을 공으로 잘못 찾기도 한다.
       그래서 점 하나하나를 믿지 않고, "중력으로 떨어지는 포물선" 조각들로 공 길을 다시 그린다.
         ① 앞뒤 점들의 포물선과 둘 다 안 맞는 점은 잘못 찾은 공으로 뺀다.
         ② 남은 점들을 포물선 조각으로 나눈다(조각 수가 적고 잘 맞는 나눔을 고름 — 동적 계획법).
         ③ 이웃한 두 조각이 "내려오다 → 올라감"이면 그 둘이 만나는 순간이 공이 닿은 순간이다.
            닿는 순간 공이 가려져 안 보여도, 양쪽 포물선이 만나는 곳으로 시각·위치를 정확히 알 수 있다. */
    const pts = [];
    Bd.forEach((b, i) => { if (b) pts.push({ i, t: T[i], x: b.x, y: b.y, w: b.src === 'track' ? 0.75 : 1, out: false }); });
    const tol = Math.max(ballR * 0.9, Hb * 0.03);
    const sig2 = Math.pow(Math.max(ballR * 0.4, Hb * 0.014), 2);
    const g0 = 7.5 * Hb; // 중력(px/s²) ≈ 9.8m/s² ÷ 아이 키(약 1.3m) × 키(px)

    // 점 몇 개로 포물선(중력 g 고정)을 맞춰 시각 t 의 위치를 내는 함수
    function quickFit(list, g) {
      if (list.length < 2) return null;
      const t0 = list[0].t;
      let S = 0, St = 0, Stt = 0, Sx = 0, Stx = 0, Sz = 0, Stz = 0;
      list.forEach((p) => { const u = p.t - t0, z = p.y - (g / 2) * u * u; S++; St += u; Stt += u * u; Sx += p.x; Stx += u * p.x; Sz += z; Stz += u * z; });
      const D = S * Stt - St * St;
      if (D < 1e-9) return null;
      const vx = (S * Stx - St * Sx) / D, vz = (S * Stz - St * Sz) / D;
      const x0 = (Sx - vx * St) / S, z0 = (Sz - vz * St) / S;
      return (t) => { const u = t - t0; return { x: x0 + vx * u, y: z0 + vz * u + (g / 2) * u * u }; };
    }
    // ① 잘못 찾은 공 빼기: 앞쪽 점 3개의 포물선, 뒤쪽 점 3개의 포물선 어느 쪽과도 안 맞으면 뺀다
    for (let pass = 0; pass < 2; pass++) {
      pts.forEach((p, k) => {
        const left = [], right = [];
        for (let j = k - 1; j >= 0 && left.length < 3 && p.t - pts[j].t <= 0.3; j--) if (!pts[j].out) left.unshift(pts[j]);
        for (let j = k + 1; j < pts.length && right.length < 3 && pts[j].t - p.t <= 0.3; j++) if (!pts[j].out) right.push(pts[j]);
        const fl = quickFit(left, g0), fr = quickFit(right, g0);
        const off = (f) => { if (!f) return null; const q = f(p.t); return Math.max(Math.abs(q.y - p.y), Math.abs(q.x - p.x)); };
        const dl = off(fl), dr = off(fr);
        if (dl != null && dr != null) p.out = dl > tol * 2.2 && dr > tol * 2.2;
        else if (dl != null || dr != null) p.out = (dl != null ? dl : dr) > tol * 3.5;
        else p.out = false;
      });
    }
    const bpts = pts.filter((p) => !p.out);

    // ② 포물선 조각 나누기 (동적 계획법). 조각 하나에 벌점 LAMBDA, 잘 안 맞는 점은 최대 9점까지만.
    const LAMBDA = 10;
    function segmentArcs(g) {
      const m = bpts.length;
      const best = new Float64Array(m + 1).fill(Infinity);
      const from = new Int32Array(m + 1);
      best[0] = 0;
      for (let b = 0; b < m; b++) {
        const tb = bpts[b].t;
        let S = 0, St = 0, Stt = 0, Sx = 0, Stx = 0, Sz = 0, Stz = 0;
        for (let a = b; a >= 0; a--) {
          const p = bpts[a];
          if (tb - p.t > 2.5) break;
          if (a < b && bpts[a + 1].t - p.t > 0.7) break;
          const u = p.t - tb, z = p.y - (g / 2) * u * u, w = p.w;
          S += w; St += w * u; Stt += w * u * u; Sx += w * p.x; Stx += w * u * p.x; Sz += w * z; Stz += w * u * z;
          const D = S * Stt - St * St;
          let vx = 0, vz = 0;
          if (a < b && D > 1e-12) { vx = (S * Stx - St * Sx) / D; vz = (S * Stz - St * Sz) / D; }
          const x0 = (Sx - vx * St) / S, z0 = (Sz - vz * St) / S;
          let cost = 0;
          for (let k = a; k <= b; k++) {
            const q = bpts[k], uu = q.t - tb;
            const ry = q.y - (z0 + vz * uu + (g / 2) * uu * uu), rx = q.x - (x0 + vx * uu);
            cost += Math.min(9, (ry * ry + rx * rx) / sig2) * q.w;
          }
          const c = best[a] + cost + LAMBDA;
          if (c < best[b + 1]) { best[b + 1] = c; from[b + 1] = a; }
        }
      }
      const out = [];
      for (let b = m; b > 0;) { const a = from[b]; out.unshift([a, b - 1]); b = a; }
      return out;
    }
    // 조각 하나를 절대 시각 기준 식으로: y(t) = Ay + By·t + g/2·t², x(t) = Ax + Bx·t  (잘 안 맞는 점은 빼고 다시 맞춤)
    function arcOf(a, b, g) {
      let list = bpts.slice(a, b + 1);
      let f = null;
      for (let it = 0; it < 2; it++) {
        const t0 = list[0].t;
        let S = 0, St = 0, Stt = 0, Sx = 0, Stx = 0, Sz = 0, Stz = 0;
        list.forEach((p) => { const u = p.t - t0, z = p.y - (g / 2) * u * u, w = p.w; S += w; St += w * u; Stt += w * u * u; Sx += w * p.x; Stx += w * u * p.x; Sz += w * z; Stz += w * u * z; });
        const D = S * Stt - St * St;
        const vx = list.length > 1 && D > 1e-12 ? (S * Stx - St * Sx) / D : 0;
        const vz = list.length > 1 && D > 1e-12 ? (S * Stz - St * Sz) / D : 0;
        const x0 = (Sx - vx * St) / S, z0 = (Sz - vz * St) / S;
        f = { Ay: z0 - vz * t0 + (g / 2) * t0 * t0, By: vz - g * t0, Ax: x0 - vx * t0, Bx: vx };
        const keep = list.filter((p) => {
          const dy = p.y - (f.Ay + f.By * p.t + (g / 2) * p.t * p.t), dx = p.x - (f.Ax + f.Bx * p.t);
          return (dy * dy + dx * dx) / sig2 < 9;
        });
        if (keep.length === list.length || keep.length < 2) break;
        list = keep;
      }
      const inl = new Set(list);
      bpts.slice(a, b + 1).forEach((p) => { if (!inl.has(p)) p.out = true; });
      return Object.assign(f, { g, t0: list[0].t, t1: list[list.length - 1].t, n: list.length, pts: list });
    }
    const yAt = (s, t) => s.Ay + s.By * t + (s.g / 2) * t * t;
    const xAt = (s, t) => s.Ax + s.Bx * t;
    const vAt = (s, t) => s.By + s.g * t;

    // 중력 크기는 영상마다 다르다(아이 키·거리) → 긴 조각들에서 직접 재서 다시 나눈다
    let gPx = g0;
    if (bpts.length >= 4) {
      const gs = [];
      segmentArcs(g0).forEach(([a, b]) => {
        const list = bpts.slice(a, b + 1);
        if (list.length < 6 || list[list.length - 1].t - list[0].t < 0.3) return;
        const t0 = list[0].t;
        // y = c0 + c1 u + c2 u² 최소제곱
        let s0 = 0, s1 = 0, s2 = 0, s3 = 0, s4 = 0, y0 = 0, y1 = 0, y2 = 0;
        list.forEach((p) => { const u = p.t - t0; s0++; s1 += u; s2 += u * u; s3 += u * u * u; s4 += u * u * u * u; y0 += p.y; y1 += u * p.y; y2 += u * u * p.y; });
        const det3 = (a1, b1, c1, a2, b2, c2, a3, b3, c3) => a1 * (b2 * c3 - b3 * c2) - b1 * (a2 * c3 - a3 * c2) + c1 * (a2 * b3 - a3 * b2);
        const Dm = det3(s0, s1, s2, s1, s2, s3, s2, s3, s4);
        if (Math.abs(Dm) < 1e-12) return;
        const c2 = det3(s0, s1, y0, s1, s2, y1, s2, s3, y2) / Dm;
        if (c2 > 0) gs.push(2 * c2);
      });
      if (gs.length >= 2) gPx = clamp(median(gs), g0 * 0.55, g0 * 1.6);
    }
    const arcs = bpts.length ? segmentArcs(gPx).map(([a, b]) => arcOf(a, b, gPx)).filter((s) => s.n >= 2) : [];

    // 다듬은 공 길(프레임마다) — 그래프·공 높이·놓침 판단에 쓴다
    const bx = new Array(n).fill(null), by = new Array(n).fill(null), seen = new Array(n).fill(0);
    pts.forEach((p) => { if (!p.out) seen[p.i] = p.w; });
    const fill = (s, ta, tb) => {
      for (let i = 0; i < n; i++) {
        if (T[i] < ta - 1e-6 || T[i] > tb + 1e-6) continue;
        bx[i] = xAt(s, T[i]);
        by[i] = yAt(s, T[i]);
      }
    };

    // ③ 닿은 순간 찾기: 이웃한 두 조각이 "내려오다 → 올라감"
    const vMin = Hb * 0.5;
    const events = [];
    arcs.forEach((s, k) => {
      const s2 = arcs[k + 1];
      let ta = s.t0, tb = s.t1;
      if (s2 && s2.t0 - s.t1 <= 0.6) {
        const dB = s.By - s2.By;
        let ts = Math.abs(dB) > 1e-6 ? (s2.Ay - s.Ay) / dB : (s.t1 + s2.t0) / 2;
        ts = clamp(ts, Math.max(s.t0, s.t1 - 0.08), Math.min(s2.t1, s2.t0 + 0.08));
        const v1 = vAt(s, ts), v2 = vAt(s2, ts);
        if (v1 > vMin && v2 < -vMin && s.n + s2.n >= 5) {
          const x = (xAt(s, ts) + xAt(s2, ts)) / 2;
          let i = 0;
          while (i < n - 1 && T[i + 1] <= ts) i++;
          if (i < n - 1 && ts - T[i] > T[i + 1] - ts) i++;
          events.push({ i, t: ts, x, y: yAt(s, ts), vIn: v1, vOut: v2 });
          s.bounceAfter = true;
          tb = ts;
          fill(s2, ts, s2.t0);
        } else if (s2.t0 - s.t1 <= 0.25) {
          tb = s2.t0; // 짧은 빈칸: 같은 비행으로 보고 이어 그림
        }
      }
      fill(s, ta, tb);
    });
    const sy = by;

    // 6) 터치인지 땅인지, 어디에 닿았는지
    function poseNear(i) {
      for (let d = 0; d <= 3; d++) {
        if (P[i - d]) return { p: P[i - d], i: i - d };
        if (P[i + d]) return { p: P[i + d], i: i + d };
      }
      return null;
    }
    const touches = [];
    const grounds = [];
    const catches = []; // 손으로 잡음 → 터치가 아니라 연속이 끝난 것
    events.forEach((ev) => {
      const i = ev.i;
      const rf = { t: ev.t, x: ev.x, y: ev.y };
      const ball = { x: rf.x, y: rf.y };
      const bottom = ball.y + ballR;
      const pn = poseNear(i);
      const nearGround = bottom >= groundY - Hb * 0.05;
      if (!pn) {
        if (nearGround) grounds.push({ t: rf.t, i, x: ball.x });
        else touches.push({ t: rf.t, i, x: ball.x, y: ball.y, surface: 'unknown', foot: null, d: null, pi: null });
        return;
      }
      const p = pn.p;
      // 발: 발목·발끝·그 가운데(발등) 중 가장 가까운 곳
      const footD = (s) => {
        const S = SIDE[s];
        const a = p[S.ank], t = p[S.toe];
        if (!a || !t) return Infinity;
        const m = mid(a, t);
        return Math.min(dist(ball, a), dist(ball, t), dist(ball, m)) - ballR;
      };
      const thighD = (s) => {
        const S = SIDE[s];
        const hip = p[S.hip], knee = p[S.knee];
        if (!hip || !knee) return Infinity;
        // 허벅지 터치는 무릎을 들어 허벅지가 눕고(세로로 내려간 길이가 짧음), 공이 무릎보다 위에 있을 때만
        const tl = dist(hip, knee) || 1;
        const raised = (knee.y - hip.y) < 0.72 * tl;
        if (!raised || ball.y > knee.y + Hb * 0.02) return Infinity;
        return distToSeg(ball, hip, knee, 0.3, 1) - ballR - Hb * 0.03;
      };
      const headC = p[L.lEar] && p[L.rEar] ? mid(mid(p[L.lEar], p[L.rEar]), p[L.nose]) : p[L.nose];
      const headD = headC ? dist(ball, headC) - ballR - Hb * 0.075 : Infinity;
      const shC = mid(p[L.lSh], p[L.rSh]);
      const hpC = mid(p[L.lHip], p[L.rHip]);
      const chestC = { x: shC.x + (hpC.x - shC.x) * 0.25, y: shC.y + (hpC.y - shC.y) * 0.25 };
      // 무릎을 들어 올린 상태면(허벅지 터치 자세) 가슴·머리보다 허벅지로 본다
      const thighUp = thighD('left') < Infinity || thighD('right') < Infinity;
      const chestD = dist(ball, chestC) - ballR - Hb * 0.07 + (thighUp ? Hb * 0.06 : 0);
      const opts2 = [
        { s: 'left', foot: 'left', d: footD('left') },
        { s: 'right', foot: 'right', d: footD('right') },
        { s: 'thigh', foot: 'left', d: thighD('left') },
        { s: 'thigh', foot: 'right', d: thighD('right') },
        { s: 'head', foot: null, d: headD },
        { s: 'chest', foot: null, d: chestD },
      ];
      opts2.sort((x, y) => x.d - y.d);
      if (opts.debug) opts.debug.push({ t: rf.t, y: (groundY - rf.y) / Hb, parts: opts2.map((o) => o.s + (o.foot ? ':' + o.foot[0] : '') + '=' + (o.d === Infinity ? 'inf' : (o.d / Hb).toFixed(3))).join(' ') });
      const best = opts2[0];
      // 손으로 튕김·던짐: 가슴·머리 높이에서 튀었는데 손목이 그 부위보다 공에 더 가깝고(몸 높이의 8% 안) → 터치가 아님, 연속 끝
      if (best.s === 'chest' || best.s === 'head') {
        const wd = Math.min(p[L.lWr] ? dist(ball, p[L.lWr]) : Infinity, p[L.rWr] ? dist(ball, p[L.rWr]) : Infinity) - ballR;
        const partRaw = best.s === 'chest' ? dist(ball, chestC) - ballR : headC ? dist(ball, headC) - ballR : Infinity;
        if (wd < Hb * 0.08 && wd < partRaw) {
          catches.push({ t: rf.t, i, x: ball.x });
          return;
        }
      }
      // 땅에 튄 것: 공 아랫면이 땅 근처. 다만 발이 공 "아래"에 들어가 있으면(아주 낮은 발등 터치) 터치로 본다.
      if (nearGround) {
        let footUnder = false;
        if (best.s === 'left' || best.s === 'right') {
          const S = SIDE[best.s];
          const sole = Math.max(p[S.toe].y, p[S.heel].y);
          footUnder = best.d < Hb * 0.06 && bottom < sole - Hb * 0.025 && groundY - sole > Hb * 0.04;
        }
        if (!footUnder) {
          grounds.push({ t: rf.t, i, x: ball.x });
          return;
        }
      }
      if (best.d > Hb * 0.22) return; // 몸에서 멀리서 꺾임 → 잡음으로 보고 버림
      touches.push({ t: rf.t, i, x: ball.x, y: ball.y, surface: best.s, foot: best.foot, d: best.d / Hb, pi: pn.i });
    });

    // 손으로 잡음: 공이 다시 튀어 오르지 않고, 엉덩이보다 높은 곳에서 손목 바로 옆에 멈춤(또는 가려짐) → 연속 끝
    arcs.forEach((s) => {
      if (s.bounceAfter || s.n < 3) return;
      const t1 = s.t1, at = { x: xAt(s, t1), y: yAt(s, t1) };
      const after = bpts.filter((q) => !q.out && q.t > t1 && q.t <= t1 + 0.4);
      const still = after.length === 0 || (after.length >= 3 && after.every((q) => dist(q, at) < Hb * 0.08));
      if (!still) return;
      let i = 0;
      while (i < n - 1 && T[i + 1] <= t1) i++;
      const pn = poseNear(i);
      if (!pn) return;
      const p = pn.p;
      if (!p[L.lHip] || !p[L.rHip] || at.y > Math.min(p[L.lHip].y, p[L.rHip].y)) return;
      const wd = Math.min(p[L.lWr] ? dist(at, p[L.lWr]) : Infinity, p[L.rWr] ? dist(at, p[L.rWr]) : Infinity) - ballR;
      if (wd < Hb * 0.1) catches.push({ t: t1, i, x: at.x });
    });

    // 7) 연속 나누기
    const lostAt = (i0, i1) => {
      // i0~i1 사이에 공이 0.6초 넘게 안 보인 적이 있나
      let run = 0;
      const lim = Math.round(0.6 * fps);
      for (let i = i0; i <= i1; i++) {
        if (sy[i] == null) { run++; if (run > lim) return true; } else run = 0;
      }
      return false;
    };
    const runs = [];
    let cur = null;
    const allEv = touches.map((t) => ({ k: 't', t }))
      .concat(grounds.map((g) => ({ k: 'g', g })))
      .concat(catches.map((c) => ({ k: 'c', g: c })))
      .sort((a, b) => (a.t || a.g).i - (b.t || b.g).i);
    allEv.forEach((e) => {
      if (e.k === 'g' || e.k === 'c') {
        if (cur) { cur.endReason = e.k === 'c' ? 'catch' : 'ground'; if (e.k === 'c') cur.catchT = e.g.t; runs.push(cur); cur = null; }
        return;
      }
      const tc = e.t;
      if (cur) {
        const prev = cur.touches[cur.touches.length - 1];
        if (tc.t - prev.t > 1.8 || lostAt(prev.i, tc.i)) {
          cur.endReason = 'lost';
          runs.push(cur);
          cur = null;
        }
      }
      if (!cur) cur = { touches: [] };
      cur.touches.push(tc);
    });
    if (cur) { cur.endReason = 'end'; runs.push(cur); }
    // 떨어진 시각: 마지막 터치 뒤 공이 땅에 닿거나 사라진 때
    runs.forEach((r) => {
      const lastT = r.touches[r.touches.length - 1];
      r.count = r.touches.length;
      r.start = r.touches[0].t;
      r.end = lastT.t;
      r.dropT = null;
      if (r.endReason === 'catch') { r.dropT = r.catchT; return; }
      // 마지막 터치 뒤 첫 "땅에 튐"이 있으면 그때, 없으면 공이 땅 근처로 내려가거나 사라진 때
      const g = grounds.filter((x) => x.i > lastT.i).sort((a, b) => a.i - b.i)[0];
      for (let i = lastT.i + 1; i < n; i++) {
        if (g && i >= g.i) { r.dropT = g.t; break; }
        if (by[i] == null || by[i] + ballR >= groundY - Hb * 0.06) { r.dropT = T[i]; break; }
      }
      if (r.dropT == null) r.dropT = T[n - 1];
      if (r.endReason === 'end' && r.dropT < T[n - 1]) r.endReason = 'drop';
      if (r.endReason === 'ground') r.endReason = 'drop';
    });
    touches.forEach((tc) => { tc.run = runs.findIndex((r) => r.touches.indexOf(tc) >= 0); });

    const count = runs.length ? Math.max.apply(null, runs.map((r) => r.count)) : 0;
    const bestRunIdx = runs.findIndex((r) => r.count === count);
    let weakCount = 0;
    runs.forEach((r) => {
      let c = 0;
      r.touches.forEach((tc) => {
        if (tc.surface === weak) { c++; weakCount = Math.max(weakCount, c); } else c = 0;
      });
    });
    const surfaces = { left: 0, right: 0, thigh: 0, head: 0, chest: 0, unknown: 0 };
    touches.forEach((tc) => { surfaces[tc.surface] = (surfaces[tc.surface] || 0) + 1; });

    // 8) 자세 재기
    const footTouches = touches.filter((tc) => (tc.surface === 'left' || tc.surface === 'right') && tc.pi != null);
    const anyTouches = touches.filter((tc) => tc.pi != null);
    const footAng = [], standKnee = [], kickH = [], leans = [], armsA = [];
    footTouches.forEach((tc) => {
      const p = P[tc.pi];
      const S = SIDE[tc.surface];
      const O = SIDE[tc.surface === 'left' ? 'right' : 'left'];
      const heel = p[S.heel], toe = p[S.toe];
      if (dir && heel && toe) {
        const fx = toe.x - heel.x, fy = toe.y - heel.y;
        if (Math.abs(fx) > Hb * 0.03) footAng.push(deg(Math.atan2(-fy, dir * fx)));
      }
      const ka = angleAt(p[O.hip], p[O.knee], p[O.ank]);
      if (ka != null) standKnee.push(ka);
      kickH.push((groundY - p[S.ank].y) / Hb);
    });
    anyTouches.forEach((tc) => {
      const p = P[tc.pi];
      const shC = mid(p[L.lSh], p[L.rSh]);
      const hpC = mid(p[L.lHip], p[L.rHip]);
      if (dir) leans.push(deg(Math.atan2(-dir * (shC.x - hpC.x), hpC.y - shC.y)));
      const a1 = angleAt(p[L.lHip], p[L.lSh], p[L.lWr]);
      const a2 = angleAt(p[L.rHip], p[L.rSh], p[L.rWr]);
      const am = mean([a1, a2]);
      if (am != null) armsA.push(am);
    });
    // 공 높이(터치와 터치 사이 가장 높은 곳), 흘러감, 리듬
    const apexH = [], apexHigh = [], drifts = [], intervals = [];
    runs.forEach((r) => {
      for (let k = 0; k + 1 < r.touches.length; k++) {
        const a = r.touches[k], b = r.touches[k + 1];
        let top = Infinity, ti = -1;
        for (let i = a.i; i <= b.i; i++) if (sy[i] != null && sy[i] < top) { top = sy[i]; ti = i; }
        if (ti >= 0) {
          const hh = (groundY - top) / Hb;
          apexH.push(hh);
          const pn = poseNear(ti);
          const headTop = pn && pn.p[L.nose] ? pn.p[L.nose].y - Hb * 0.09 : groundY - Hb;
          apexHigh.push(top < headTop ? 1 : 0);
        }
        if (dir) drifts.push((dir * (b.x - a.x)) / Hb);
        else drifts.push(Math.abs(b.x - a.x) / Hb);
        intervals.push(b.t - a.t);
      }
    });

    const checks = [];
    const add = (c) => { checks.push(c); return c; };
    const fmt = (v, d) => (v == null ? '—' : Number(v).toFixed(d == null ? 0 : d));

    // 발목·발등
    const fa = median(footAng);
    if (fa == null) {
      add({ id: 'ankle', name: '발등 평평하게', status: 'unknown', value: null, unit: '°', severity: 0, weight: 1,
        kid: '옆에서 찍으면 발 모양도 볼 수 있어요', kidOk: '', detail: '발이 카메라 쪽을 향해 있거나 발이 잘 안 보여서 발 각도를 재지 못했어요. 옆에서 찍어 주세요.' });
    } else {
      const low = fa < -15, high = fa > 28;
      add({ id: 'ankle', name: '발등 평평하게', status: low || high ? 'warn' : 'ok', value: fa, unit: '°',
        severity: low ? Math.min(1, (-15 - fa) / 20) : high ? Math.min(1, (fa - 28) / 20) : 0, weight: 1, dirn: low ? 'down' : high ? 'up' : null,
        kid: low ? '발끝이 아래로 내려가요. 발목에 힘을 꽉 주고, 발등을 책상처럼 평평하게!' : '발끝을 너무 들어요. 발등을 책상처럼 평평하게 하면 공이 똑바로 올라가요',
        kidOk: '발등이 평평해서 공이 똑바로 올라가요',
        detail: '공에 닿을 때 발 각도 보통 ' + fmt(fa) + '° (좋은 범위 -15°~+28°, +는 발끝이 위). 발끝이 아래로 가면 발등 면이 앞을 봐서 공이 앞으로 날아가요.' });
    }
    // 공 높이
    if (apexH.length >= 2) {
      const am = mean(apexH), as = std(apexH), hr = mean(apexHigh);
      const tooHigh = hr > 0.15, wobbly = as > 0.13, tooLow = am < 0.33;
      add({ id: 'height', name: '공 높이 일정', status: tooHigh || wobbly || tooLow ? 'warn' : 'ok', value: am, unit: '키', extra: { std: as, highRatio: hr },
        severity: Math.min(1, Math.max(tooHigh ? hr * 2 : 0, wobbly ? (as - 0.13) / 0.15 : 0, tooLow ? (0.33 - am) / 0.15 : 0)), weight: 0.9,
        kid: tooHigh ? '공이 머리보다 높이 올라갈 때가 있어요. 허리 높이까지만 톡톡!' : tooLow ? '공이 너무 낮아요. 허리 높이까지 올려 봐요' : '공 높이가 들쭉날쭉해요. 늘 허리 높이로 맞춰 봐요',
        kidOk: '공 높이가 늘 비슷해요. 아주 좋아요',
        detail: '공이 가장 높이 간 곳 평균 ' + fmt(am * 100) + '%(키 기준, 허리≈55% 가슴≈72%), 높이 차이 키의 ' + fmt(as * 100) + '% 정도, 머리보다 높았던 비율 ' + fmt(hr * 100) + '%.' });
    }
    // 상체
    const ln = median(leans);
    if (ln != null) {
      const back = ln > 12, fwd = ln < -28;
      add({ id: 'lean', name: '몸 기울기', status: back || fwd ? 'warn' : 'ok', value: ln, unit: '°',
        severity: back ? Math.min(1, (ln - 12) / 15) : fwd ? Math.min(1, (-28 - ln) / 15) : 0, weight: 0.8,
        kid: back ? '몸이 뒤로 젖혀져요. 몸을 살짝 앞으로, 공 위로 가져가요' : '몸을 너무 숙였어요. 허리를 조금 펴요',
        kidOk: '몸이 흔들리지 않고 안정적이에요',
        detail: '어깨-골반 선 기울기 보통 ' + fmt(ln) + '° (+는 뒤로 젖힘, 좋은 범위 -28°~+12°).' });
    }
    // 디딤발 무릎
    const sk = median(standKnee);
    if (sk != null) {
      const locked = sk > 172, deep = sk < 125;
      add({ id: 'knee', name: '서 있는 발 무릎 살짝 굽히기', status: locked || deep ? 'warn' : 'ok', value: sk, unit: '°',
        severity: locked ? Math.min(1, (sk - 172) / 8) : deep ? Math.min(1, (125 - sk) / 20) : 0, weight: 0.8,
        kid: locked ? '공을 안 차는 발 무릎을 살짝 굽혀 봐요. 덜 흔들려요' : '무릎을 너무 굽혔어요. 편하게 살짝만 굽혀요',
        kidOk: '서 있는 발 무릎을 살짝 굽혀서 균형이 좋아요',
        detail: '공을 찰 때 서 있는 발(디딤발) 무릎 각도 보통 ' + fmt(sk) + '° (180°=쭉 폄, 좋은 범위 125°~172°).' });
    }
    // 차는 동작 크기
    const kh = median(kickH);
    if (kh != null) {
      const big = kh > 0.36;
      add({ id: 'kick', name: '작게 차기', status: big ? 'warn' : 'ok', value: kh, unit: '키',
        severity: big ? Math.min(1, (kh - 0.36) / 0.2) : 0, weight: 0.6,
        kid: '발을 너무 높이 들어요. 낮게, 작게 톡톡 차요', kidOk: '작고 부드럽게 차요',
        detail: '공에 닿을 때 차는 발목 높이 보통 키의 ' + fmt(kh * 100) + '% (무릎 높이≈30%, 36%를 넘으면 동작이 큰 편).' });
    }
    // 앞으로 흘러감
    const dm = mean(drifts);
    if (dm != null && drifts.length >= 2) {
      const bad = dm > 0.04;
      add({ id: 'drift', name: '공이 앞으로 흘러감', status: bad ? 'warn' : 'ok', value: dm, unit: '키',
        severity: bad ? Math.min(1, (dm - 0.04) / 0.06) : 0, weight: 0.7,
        kid: '공이 자꾸 앞으로 가요. 공을 쫓아가지 말고 제자리에서 똑바로 올려요', kidOk: '제자리에서 공을 똑바로 올려요',
        detail: '터치 한 번마다 공이 닿는 자리가 평균 키의 ' + fmt(dm * 100, 1) + '%씩 ' + (dir ? '앞으로' : '옆으로') + ' 움직였어요(4%를 넘으면 공을 쫓아가는 편).' });
    }
    // 양발 균형
    const footN = surfaces.left + surfaces.right;
    if (footN >= 4) {
      const weakShare = surfaces[weak] / footN;
      const onlyWeak = surfaces[strong] === 0;
      const bad = footN >= 8 && weakShare < 0.15 && !onlyWeak;
      add({ id: 'balance', name: '양발 균형', status: bad ? 'warn' : 'ok', value: weakShare, unit: '%',
        severity: bad ? 0.35 + 0.65 * (1 - weakShare / 0.15) : 0, weight: 0.45,
        kid: '약한 발(' + KO[weak] + ')도 가끔 써 봐요. 두 발 다 쓰면 훨씬 오래 할 수 있어요',
        kidOk: onlyWeak ? '약한 발(' + KO[weak] + ')로만 연습했어요. 멋진 도전이에요' : '두 발을 골고루 써요',
        detail: '발 터치 ' + footN + '번 중 ' + KO[strong] + ' ' + surfaces[strong] + '번, ' + KO[weak] + ' ' + surfaces[weak] + '번 (약한 발 ' + fmt(weakShare * 100) + '%).' });
    }
    // 팔
    const ar = median(armsA);
    if (ar != null) {
      const bad = ar < 12;
      add({ id: 'arms', name: '팔 벌려 균형', status: bad ? 'warn' : 'ok', value: ar, unit: '°',
        severity: bad ? Math.min(1, (12 - ar) / 10) : 0, weight: 0.3,
        kid: '팔을 살짝 벌리면 균형 잡기가 쉬워요', kidOk: '팔로 균형을 잘 잡아요',
        detail: '팔과 몸통 사이 각도 보통 ' + fmt(ar) + '° (12° 아래면 팔이 몸에 붙은 편).' });
    }
    // 리듬
    if (intervals.length >= 4) {
      const cv = std(intervals) / (mean(intervals) || 1);
      const bad = cv > 0.28;
      add({ id: 'rhythm', name: '박자 일정', status: bad ? 'warn' : 'ok', value: cv, unit: '%',
        severity: bad ? Math.min(1, (cv - 0.28) / 0.3) : 0, weight: 0.5,
        kid: '톡-톡-톡 같은 박자로 해 봐요', kidOk: '톡-톡-톡 박자가 일정해요',
        detail: '터치 사이 시간 평균 ' + fmt(mean(intervals), 2) + '초, 박자 차이는 평균의 ' + fmt(cv * 100) + '% 정도 (28%를 넘으면 박자가 불규칙한 편).' });
    }

    // 원인과 결과 묶기: 발끝이 내려가서 공이 앞으로 가는 경우, 고칠 점은 "발목" 하나로
    const cAnkle = checks.find((c) => c.id === 'ankle');
    const cDrift = checks.find((c) => c.id === 'drift');
    if (cAnkle && cDrift && cAnkle.status === 'warn' && cAnkle.dirn === 'down' && cDrift.status === 'warn') {
      cDrift.relatedTo = 'ankle';
      cAnkle.kid = '발끝이 아래로 내려가서 공이 앞으로 가요. 발목에 힘을 꽉 주고, 발등을 책상처럼 평평하게!';
    }

    // 점수
    let penalty = 0;
    checks.forEach((c) => {
      if (c.status !== 'warn') return;
      penalty += Math.min(1, c.severity) * c.weight * 25 * (c.relatedTo ? 0.5 : 1);
    });
    const measured = checks.filter((c) => c.status !== 'unknown').length;
    const score = measured ? Math.round(clamp(100 - penalty, 35, 100)) : 0;

    // 고칠 점(최대 2개)
    const fixes = checks
      .filter((c) => c.status === 'warn' && !c.relatedTo)
      .sort((a, b) => b.severity * b.weight - a.severity * a.weight)
      .slice(0, 2)
      .map((c) => ({ id: c.id, title: c.name, text: c.kid, detail: c.detail }));

    // 잘한 점(하나)
    let good = null;
    if (weakCount >= 3 && weakCount >= count * 0.5) {
      good = { id: 'weak', title: '약한 발 연속 ' + weakCount + '개', text: '약한 발(' + KO[weak] + ')로 ' + weakCount + '개 연속! 진짜 선수들도 어려워하는 연습이에요' };
    } else if (count >= 20) {
      good = { id: 'count', title: '연속 ' + count + '개', text: '연속 ' + count + '개! 끝까지 집중하는 힘이 대단해요' };
    } else {
      const order = ['rhythm', 'height', 'ankle', 'lean', 'knee', 'balance', 'arms', 'kick'];
      for (const id of order) {
        const c = checks.find((x) => x.id === id && x.status === 'ok');
        if (c) { good = { id: c.id, title: c.name, text: c.kidOk }; break; }
      }
    }
    if (!good && count > 0) good = { id: 'try', title: '도전', text: '끝까지 해 본 것만으로도 멋져요. 오늘 기록이 다음 연습의 출발점이에요' };

    // 믿을 만한 정도
    let active0 = touches.length ? touches[0].i : 0;
    let active1 = runs.length ? Math.min(n - 1, Math.round(runs[runs.length - 1].dropT * fps)) : n - 1;
    if (active1 <= active0) { active0 = 0; active1 = n - 1; }
    let seenN = 0, poseN = 0;
    for (let i = active0; i <= active1; i++) { seenN += seen[i]; if (P[i]) poseN++; }
    const span = Math.max(1, active1 - active0 + 1);
    const ballSeenRatio = seenN / span;
    const poseSeenRatio = poseN / span;
    let confidence = 'high';
    if (!touches.length || ballSeenRatio < 0.5 || poseSeenRatio < 0.5) confidence = 'low';
    else if (ballSeenRatio < 0.75 || poseSeenRatio < 0.75) confidence = 'mid';

    // 그래프용: 땅에서 공까지 높이(키 기준)
    const timeline = frames.map((f, i) => ({ t: f.t, y: sy[i] == null ? null : (groundY - sy[i]) / Hb }));

    return {
      count,
      totalTouches: touches.length,
      runs: runs.map((r) => ({ count: r.count, start: r.start, end: r.end, dropT: r.dropT, endReason: r.endReason, touches: r.touches.map((tc) => touches.indexOf(tc)) })),
      bestRun: bestRunIdx,
      touches: touches.map((tc) => ({ t: tc.t, surface: tc.surface, foot: tc.foot, x: tc.x / W, y: tc.y / H, run: tc.run, label: KO[tc.surface] })),
      grounds: grounds.map((g) => ({ t: g.t, x: g.x / W })),
      // 연속을 끝낸 '손으로 잡음'만 알려 준다(첫 터치 전에 손으로 던져 올린 것은 빼고)
      catches: catches.filter((c) => runs.some((r) => r.endReason === 'catch' && r.catchT === c.t)).map((c) => ({ t: c.t, x: c.x / W })),
      surfaces,
      weakCount,
      strongFoot: strong,
      score,
      checks,
      good,
      fixes,
      confidence,
      ballSeenRatio,
      poseSeenRatio,
      poseFrames,
      timeline,
      meta: { fps, bodyH: Hb / H, groundY: groundY / H, dir, ballR: ballR / W, duration: frames.length ? frames[n - 1].t : 0 },
    };
  }

  HT.liftAnalyzer = { analyze, SURFACE_KO: KO };
})();
