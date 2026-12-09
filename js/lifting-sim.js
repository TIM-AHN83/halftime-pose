/* 하프타임 자세 상담소 — lifting-sim.js  (시범 영상 만들기)
 * 실제 아이 영상 없이도 분석 과정을 보여 주려고, 가상의 선수가 리프팅하는 "영상"을 만든다.
 * - 공은 중력(9.8m/s²)대로 날고, 발등·허벅지에 닿는 순간 다시 올라간다.
 * - 결과는 실제 분석 엔진(pose-engine.js)과 똑같은 모양의 track 이다.
 *     { fps, width, height, duration, frames:[{ t, pose:[33×{x,y,v}], ball:{x,y,r,score} }], ... }
 *   좌표는 0~1 정규화(x는 가로, y는 세로 기준), ball.r 은 가로 폭 기준.
 * - 랜드마크 번호는 MediaPipe Pose 33점과 같다(11·12 어깨, 23·24 골반, 25·26 무릎, 27·28 발목, 29·30 뒤꿈치, 31·32 발끝).
 * - 검출기처럼 점이 조금씩 흔들리고, 공을 가끔 놓친다(같은 seed면 늘 같은 결과).
 *
 *   HT.liftSim.PROFILES                 A(초보) B(중급) C(잘함) D(약한 발 연습)
 *   HT.liftSim.generate(id | profile)   → track (+ track.truth 정답, frame.sim 그리기용 깨끗한 좌표)
 *   HT.liftSim.draw(ctx, frame, w, h, opts)   가상 선수 그리기(영상처럼)
 */
(function () {
  'use strict';
  const HT = (window.HT = window.HT || {});

  /* ---------- 장면 크기 (픽셀) ---------- */
  const W = 360, H = 640;          // 세로 영상 9:16
  const M = 300;                   // 1m = 300px
  const G = 9.8 * M;               // 중력 (px/s²)
  const GROUND = 585;              // 발바닥이 닿는 땅
  const BALL_R = 27;               // 공 반지름(4호 공 크기)
  // 8살쯤 아이 비율(다리 ≈ 키의 47%, 머리가 큰 편)
  const LEN = { thigh: 92, shin: 88, torso: 112, neck: 10, headR: 36, upper: 54, fore: 50 };
  const ANKLE_H = 19;              // 발바닥 → 발목
  const FOOT_REACH = 70;           // 골반에서 공 닿는 지점까지(앞쪽)
  const FOOT_CONTACT_H = 51;       // 발등 리프팅 때 공 아랫면 높이
  const FAR = { dx: -7, dy: -3 };  // 멀리 있는 쪽(왼쪽) 팔다리 원근 차이
  const FPS = 30;

  /* ---------- 시범 선수 ---------- */
  const PROFILES = {
    A: {
      id: 'A', name: '시범 선수 A', level: '초보', seed: 101,
      desc: '발끝이 아래로 내려가서 공이 자꾸 앞으로 가요',
      runs: [3, 6], pattern: 'alt', thighEvery: 0, startX: 50,
      apex: 0.98, apexSd: 0.05, highProb: 0, highApex: 1.7,
      toe: -30, standKnee: 181, lean: 3, drift: 0.07, arms: 24,
    },
    B: {
      id: 'B', name: '시범 선수 B', level: '중급', seed: 202,
      desc: '꽤 잘하지만 공이 머리 위로 높이 뜰 때가 있어요',
      runs: [18], pattern: 'strong', weakAt: [9], startX: 128,
      apex: 0.95, apexSd: 0.04, highProb: 0.28, highApex: 1.85,
      toe: 3, standKnee: 163, lean: 6, drift: 0.004, arms: 20,
    },
    C: {
      id: 'C', name: '시범 선수 C', level: '잘함', seed: 303,
      desc: '양발과 허벅지를 섞어서 차분하게 이어 가요',
      runs: [36], pattern: 'alt', thighEvery: 6, startX: 128,
      apex: 0.8, apexSd: 0.025, highProb: 0, highApex: 1.6,
      toe: 5, standKnee: 158, lean: -2, drift: 0, arms: 30,
    },
    D: {
      id: 'D', name: '시범 선수 D', level: '약한 발 연습', seed: 404,
      desc: '약한 발(왼발)로만 차는 연습을 해요',
      runs: [7], pattern: 'weak', startX: 128,
      apex: 0.92, apexSd: 0.03, highProb: 0, highApex: 1.6,
      toe: 1, standKnee: 161, lean: 2, drift: 0.006, arms: 28,
    },
  };

  /* ---------- 작은 수학 ---------- */
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function gauss(r) {
    let u = 0, v = 0;
    while (!u) u = r();
    while (!v) v = r();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }
  const rad = (d) => (d * Math.PI) / 180;
  const ease = (k) => (k <= 0 ? 0 : k >= 1 ? 1 : k * k * (3 - 2 * k));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  /** 무릎 각도가 kneeDeg일 때 골반~발목 거리 */
  const legLen = (kneeDeg) => Math.sqrt(LEN.thigh ** 2 + LEN.shin ** 2 - 2 * LEN.thigh * LEN.shin * Math.cos(rad(kneeDeg)));
  /** 두 마디 IK: 무릎이 앞(dir)쪽으로 굽게 */
  function ik(hip, ankle, dir) {
    const a = LEN.thigh, b = LEN.shin;
    let dx = ankle.x - hip.x, dy = ankle.y - hip.y;
    let d = Math.hypot(dx, dy);
    const dc = clamp(d, Math.abs(a - b) + 1, a + b - 0.3);
    const ux = dx / (d || 1), uy = dy / (d || 1);
    const al = Math.acos(clamp((a * a + dc * dc - b * b) / (2 * a * dc), -1, 1));
    const c = Math.cos(al), s = Math.sin(al);
    const k1 = { x: hip.x + a * (ux * c - uy * s), y: hip.y + a * (ux * s + uy * c) };
    const k2 = { x: hip.x + a * (ux * c + uy * s), y: hip.y + a * (-ux * s + uy * c) };
    const knee = dir * k1.x >= dir * k2.x ? k1 : k2;
    // 다리가 다 펴져도 닿지 않으면 발목을 다리 길이 끝으로 당긴다
    const realAnkle = d > a + b - 0.3 ? { x: hip.x + ux * (a + b - 0.3), y: hip.y + uy * (a + b - 0.3) } : ankle;
    return { knee, ankle: realAnkle };
  }
  /** 발 모양: 발목 기준, (앞,위) 좌표를 발 각도 phi(+면 발끝 위)로 돌림 */
  function footPts(ankle, phiDeg, dir) {
    const p = rad(phiDeg), c = Math.cos(p), s = Math.sin(p);
    const rot = (f, u) => ({ x: ankle.x + dir * (f * c - u * s), y: ankle.y - (f * s + u * c) });
    return { heel: rot(-12, -17), toe: rot(44, -19), laces: rot(22, -6) };
  }

  /* ---------- 접촉 순서 ---------- */
  function surfaceSeq(pf, n) {
    const out = [];
    for (let i = 0; i < n; i++) {
      let leg = 'right';
      if (pf.pattern === 'alt') leg = i % 2 === 0 ? 'right' : 'left';
      else if (pf.pattern === 'weak') leg = 'left';
      else if (pf.pattern === 'strong') leg = (pf.weakAt || []).indexOf(i) >= 0 ? 'left' : 'right';
      const thigh = pf.thighEvery && i % pf.thighEvery === pf.thighEvery - 1;
      out.push({ leg, surface: thigh ? 'thigh' : leg });
    }
    return out;
  }

  /* ---------- 시범 영상 만들기 ---------- */
  function generate(profileOrId) {
    const pf = typeof profileOrId === 'string' ? PROFILES[profileOrId] : profileOrId;
    const R = rng(pf.seed);
    const dir = 1;                                  // 오른쪽을 보고 선다(카메라는 아이 오른편)
    const hipY = GROUND - ANKLE_H - legLen(pf.standKnee);
    const shoulderLift = LEN.torso;
    const contactYFoot = GROUND - FOOT_CONTACT_H - BALL_R;   // 발등 접촉 때 공 중심
    const contactYThigh = hipY - 9 - BALL_R;                 // 허벅지 접촉 때 공 중심
    const groundBallY = GROUND - BALL_R;

    // 결과 목록
    const segs = [];      // 공 비행 구간 {t0,x0,y0,vx,vy,t1}
    const kicks = [];     // {t, leg, surface, miss, hipX}
    const hipKeys = [];   // 골반 x 이동 {t, x}
    const truth = { touches: [], runs: [], grounds: [], drops: [], bestRun: 0, weakBest: 0 };

    let hipX = pf.startX;
    hipKeys.push({ t: 0, x: hipX });
    const tRelease = 0.55;
    // 손에서 공을 놓는 위치(가슴 앞) — 살짝 앞으로 떨어뜨려 첫 터치 자리(골반 + FOOT_REACH)에 오게
    let bx = hipX + dir * FOOT_REACH * 0.62, by = hipY - shoulderLift + 50;
    let vx = 0, vy = 0, t = tRelease;
    {
      const a = G / 2, c = by - contactYFoot;
      const tf = Math.sqrt(-c / a);
      vx = (dir * FOOT_REACH * 0.38) / tf;
    }

    function apexPick() {
      if (pf.highProb && R() < pf.highProb) return pf.highApex + gauss(R) * 0.05;
      return pf.apex + gauss(R) * pf.apexSd;
    }
    /** 공이 지금 상태(t,bx,by,vx,vy)에서 높이 yTarget(아래로 떨어지면서)에 닿는 시각 */
    function timeToFall(y0, vy0, yT) {
      // y(t) = y0 + vy0 t + G t²/2 = yT  (y는 아래가 +)
      const a = G / 2, b = vy0, c = y0 - yT;
      const disc = b * b - 4 * a * c;
      if (disc < 0) return 0.3; // 그 높이까지 못 감(일어나면 안 되지만 멈추지 않게)
      return (-b + Math.sqrt(disc)) / (2 * a);
    }
    function addSeg(t1) {
      segs.push({ t0: t, x0: bx, y0: by, vx, vy, t1 });
      const dt = t1 - t;
      bx = bx + vx * dt;
      by = by + vy * dt + (G / 2) * dt * dt;
      vy = vy + G * dt;
      t = t1;
    }

    let touchIndex = 0;
    pf.runs.forEach((runLen, ri) => {
      const isLast = ri === pf.runs.length - 1;
      const seq = surfaceSeq(pf, runLen);
      const runTouches = [];
      for (let i = 0; i < runLen; i++) {
        const s = seq[i];
        const cy = s.surface === 'thigh' ? contactYThigh : contactYFoot;
        // 공이 접촉 높이까지 떨어지는 시각
        const dtFall = timeToFall(by, vy, cy);
        const tc = t + dtFall;
        // 접촉 x: 공이 떨어지는 곳(드리프트 반영) — 선수는 그쪽으로 따라간다
        const cx = bx + vx * dtFall;
        const reach = s.surface === 'thigh' ? LEN.thigh * 0.6 : FOOT_REACH;
        const newHip = cx - dir * reach;
        if (Math.abs(newHip - hipX) > 0.5) {
          hipKeys.push({ t: Math.max(t + 0.05, tc - 0.42), x: hipX });
          hipKeys.push({ t: tc - 0.2, x: newHip });
          hipX = newHip;
        }
        addSeg(tc);
        bx = cx; by = cy;
        kicks.push({ t: tc, leg: s.leg, surface: s.surface, hipX, miss: false });
        const touch = { t: tc, surface: s.surface, foot: s.leg, x: cx, y: cy, index: touchIndex++ };
        truth.touches.push(touch);
        runTouches.push(touch);
        // 다음 비행: 높이와 앞으로 흘러감
        const nextY = (i + 1 < runLen && seq[i + 1].surface === 'thigh') ? contactYThigh : contactYFoot;
        // 공은 다음 접촉 높이보다 최소 0.25m는 위로 올라가야 한다(허벅지 터치 앞에서 특히)
        const apexY = Math.min(GROUND - apexPick() * M, Math.min(cy, nextY) - 0.25 * M);
        const rise = Math.max(30, cy - apexY);
        vy = -Math.sqrt(2 * G * rise);
        const flight = Math.sqrt((2 * rise) / G) + Math.sqrt((2 * Math.max(10, nextY - apexY)) / G);
        const driftPx = pf.drift * M + gauss(R) * 2;
        vx = (dir * driftPx) / flight;
      }
      // 실수: 다음 공을 놓친다 → 땅에 떨어짐
      const missLeg = seq.length ? (seq[seq.length - 1].leg === 'right' ? 'left' : 'right') : 'right';
      const tCross = t + timeToFall(by, vy, contactYFoot);
      kicks.push({ t: tCross + 0.13, leg: pf.pattern === 'weak' ? 'left' : missLeg, surface: 'foot', hipX, miss: true });
      const tG = t + timeToFall(by, vy, groundBallY);
      addSeg(tG);
      by = groundBallY;
      truth.grounds.push({ t: tG, x: bx });
      truth.drops.push({ t: tG, x: bx });
      truth.runs.push({ count: runLen, start: runTouches[0].t, end: runTouches[runTouches.length - 1].t, dropT: tG });
      if (!isLast) {
        // 땅에서 튀어 오른 공을 다시 차서 새로 시작
        vy = -vy * 0.7;
        vx = 0;
      } else {
        // 마지막: 두어 번 튀고 앞으로 굴러간다
        vx = dir * (60 + R() * 30);
        for (let b = 0; b < 3; b++) {
          vy = -Math.abs(vy) * 0.55;
          const tb = t + (2 * -vy) / G;
          addSeg(tb);
          by = groundBallY;
        }
        // 굴러가기
        vy = 0;
        segs.push({ t0: t, x0: bx, y0: by, vx, vy: 0, t1: t + 3, roll: true });
      }
    });
    const tEnd = t + 1.3;
    truth.bestRun = Math.max.apply(null, truth.runs.map((r) => r.count));
    // 약한 발(오른발잡이 기준 왼발) 연속
    let streak = 0;
    truth.runs.forEach((run) => {
      let cur = 0;
      truth.touches.filter((tc) => tc.t >= run.start - 1e-6 && tc.t <= run.end + 1e-6).forEach((tc) => {
        if (tc.surface === 'left') { cur++; streak = Math.max(streak, cur); } else cur = 0;
      });
    });
    truth.weakBest = streak;

    /* ---- 시각별 상태 ---- */
    function ballAt(tt) {
      if (tt < tRelease) {
        const hx = hipAt(tt);
        return { x: hx + dir * FOOT_REACH * 0.62, y: hipY - shoulderLift + 50, held: true };
      }
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i];
        if (tt >= s.t0 && tt <= s.t1) {
          const dt = tt - s.t0;
          if (s.roll) return { x: s.x0 + s.vx * dt * Math.max(0, 1 - dt / 6), y: s.y0 };
          return { x: s.x0 + s.vx * dt, y: s.y0 + s.vy * dt + (G / 2) * dt * dt };
        }
      }
      const last = segs[segs.length - 1];
      const dt = last.t1 - last.t0;
      return { x: last.x0 + last.vx * dt, y: last.y0 };
    }
    function hipAt(tt) {
      let x = hipKeys[0].x;
      for (let i = 1; i < hipKeys.length; i++) {
        const a = hipKeys[i - 1], b = hipKeys[i];
        if (tt <= a.t) return x;
        if (tt < b.t) return a.x + (b.x - a.x) * ease((tt - a.t) / (b.t - a.t));
        x = b.x;
      }
      return x;
    }

    function poseAt(tt) {
      const hx = hipAt(tt);
      const lean = rad(pf.lean);
      const hipC = { x: hx, y: hipY };
      // 걷는 중이면 살짝 통통
      let stepping = 0;
      for (let i = 1; i < hipKeys.length; i += 2) {
        const a = hipKeys[i], b = hipKeys[i + 1];
        if (b && tt > a.t && tt < b.t) stepping = Math.sin(Math.PI * (tt - a.t) / (b.t - a.t));
      }
      hipC.y -= stepping * 6;
      const shoulderC = { x: hipC.x - dir * Math.sin(lean) * LEN.torso, y: hipC.y - Math.cos(lean) * LEN.torso };
      // 지금 차는 다리
      let kick = null, kp = 0;
      for (const k of kicks) {
        const a = k.t - 0.24, b = k.t + 0.2;
        if (tt >= a && tt <= b) { kick = k; kp = tt <= k.t ? (tt - a) / 0.24 : 1 + (tt - k.t) / 0.2; break; }
      }
      const restAnkle = {
        right: { x: hx + dir * 6, y: GROUND - ANKLE_H },
        left: { x: hx - dir * 4, y: GROUND - ANKLE_H },
      };
      const legs = {};
      ['right', 'left'].forEach((side) => {
        const hip = { x: hipC.x + (side === 'left' ? -dir * 3 : dir * 3), y: hipC.y };
        let ankle = { x: restAnkle[side].x, y: restAnkle[side].y };
        let phi = 0;
        let knee;
        if (stepping && !kick) {
          // 걸을 때 한 발씩 살짝 들기
          const lift = side === 'right' ? Math.max(0, stepping) : Math.max(0, -stepping + 0.3) * 0.5;
          ankle.y -= lift * 14;
        }
        if (kick && kick.leg === side) {
          const up = kp <= 1 ? ease(kp) : ease(2 - kp);
          if (kick.surface === 'thigh') {
            // 허벅지를 들어 올림: 허벅지 각도 0 → 85°
            const th = rad(85 * up), sh = rad(-12 * up);
            knee = { x: hip.x + dir * Math.sin(th) * LEN.thigh, y: hip.y + Math.cos(th) * LEN.thigh };
            ankle = { x: knee.x + dir * Math.sin(sh) * LEN.shin, y: knee.y + Math.cos(sh) * LEN.shin };
            phi = -20 * up;
          } else {
            // 발등을 공 아래로: 접촉 순간 발등(laces)이 공 아랫면에 닿게
            const ballC = kick.miss ? { x: hip.x + dir * FOOT_REACH, y: contactYFoot } : ballAt(kick.t);
            const phiC = kick.miss ? -10 : pf.toe;
            const fp = footPts({ x: 0, y: 0 }, phiC, dir);
            const target = { x: ballC.x - fp.laces.x, y: ballC.y + BALL_R - fp.laces.y + 1 };
            const rest = restAnkle[side];
            // 살짝 뒤로 뺐다가 앞으로
            const back = Math.sin(Math.PI * clamp(kp, 0, 1)) * -10 * dir * (kp < 0.5 ? 1 : 0);
            ankle = { x: rest.x + (target.x - rest.x) * up + back, y: rest.y + (target.y - rest.y) * up - Math.sin(Math.PI * up) * 6 };
            phi = phiC * up;
          }
        }
        if (!knee) knee = ik(hip, ankle, dir).knee;
        const f = footPts(ankle, phi, dir);
        legs[side] = { hip, knee, ankle, heel: f.heel, toe: f.toe };
      });
      // 디딤발 무릎 각도 맞추기(차는 동안 반대쪽 다리)
      // (골반 높이를 standKnee로 정했으므로 IK가 그 각도를 만든다)

      // 팔
      const armA = rad(pf.arms);
      const held = tt < tRelease;
      const relax = tt > tEnd - 1.0 ? ease((tt - (tEnd - 1.0)) / 0.6) : 0;
      const ball = ballAt(tt);
      const arms = {};
      ['right', 'left'].forEach((side) => {
        const sh = { x: shoulderC.x + (side === 'left' ? -dir * 4 : dir * 4), y: shoulderC.y + 4 };
        let elbow, wrist;
        if (held || tt < tRelease + 0.3) {
          const k = held ? 0 : ease((tt - tRelease) / 0.3);
          const hold = { x: ball.x - dir * 6 + (side === 'left' ? -2 : 3), y: ball.y + (side === 'left' ? -4 : 2) };
          const holdElbow = { x: sh.x + dir * 22, y: sh.y + 50 };
          const fwd = side === 'right' ? 1 : -1;
          const ea = armA * fwd;
          const balE = { x: sh.x + dir * Math.sin(ea) * LEN.upper, y: sh.y + Math.cos(ea) * LEN.upper };
          const balW = { x: balE.x + dir * Math.sin(ea + rad(15) * fwd) * LEN.fore, y: balE.y + Math.cos(ea + rad(15) * fwd) * LEN.fore };
          elbow = { x: holdElbow.x + (balE.x - holdElbow.x) * k, y: holdElbow.y + (balE.y - holdElbow.y) * k };
          wrist = { x: hold.x + (balW.x - hold.x) * k, y: hold.y + (balW.y - hold.y) * k };
        } else {
          const fwd = side === 'right' ? 1 : -1;
          let a = armA * (1 - relax * 0.7);
          if (kick) a += rad(8) * (kick.leg === side ? -1 : 1) * Math.sin(Math.PI * clamp(kp / 2, 0, 1));
          const ea = a * fwd;
          elbow = { x: sh.x + dir * Math.sin(ea) * LEN.upper, y: sh.y + Math.cos(ea) * LEN.upper };
          const wa = ea + rad(15) * fwd;
          wrist = { x: elbow.x + dir * Math.sin(wa) * LEN.fore, y: elbow.y + Math.cos(wa) * LEN.fore };
        }
        arms[side] = { sh, elbow, wrist };
      });
      // 머리: 목 위, 공을 바라봄
      const neckTop = { x: shoulderC.x - dir * Math.sin(lean) * LEN.neck, y: shoulderC.y - Math.cos(lean) * LEN.neck };
      const headC = { x: neckTop.x + dir * 3, y: neckTop.y - LEN.headR + 2 };
      const look = Math.atan2(ball.y - headC.y, dir * (ball.x - headC.x));
      const tilt = clamp(look, rad(-10), rad(60)) * 0.35;
      const hrot = (f, u) => ({ x: headC.x + dir * (f * Math.cos(tilt) + u * Math.sin(tilt)), y: headC.y + (f * Math.sin(tilt) - u * Math.cos(tilt)) });

      // MediaPipe 33점 순서로 담기 (오른쪽 = 카메라 가까운 쪽)
      const p = new Array(33);
      const farP = (q) => ({ x: q.x + FAR.dx * dir, y: q.y + FAR.dy });
      p[0] = hrot(31, -4);                // 코
      p[4] = hrot(17, 8); p[5] = hrot(20, 8); p[6] = hrot(24, 8);       // 오른눈(가까움) 안·가운데·바깥
      p[1] = farP(hrot(15, 9)); p[2] = farP(hrot(18, 9)); p[3] = farP(hrot(21, 9));
      p[8] = hrot(-4, 1); p[7] = farP(hrot(-2, 1));                   // 귀
      p[10] = hrot(23, -17); p[9] = farP(hrot(21, -17));              // 입
      p[12] = arms.right.sh; p[11] = farP(arms.left.sh);
      p[14] = arms.right.elbow; p[13] = farP(arms.left.elbow);
      p[16] = arms.right.wrist; p[15] = farP(arms.left.wrist);
      const hand = (w, e, off) => {
        const ux = w.x - e.x, uy = w.y - e.y, l = Math.hypot(ux, uy) || 1;
        return { x: w.x + (ux / l) * 10 + off, y: w.y + (uy / l) * 10 };
      };
      p[18] = hand(arms.right.wrist, arms.right.elbow, -2); p[20] = hand(arms.right.wrist, arms.right.elbow, 1); p[22] = hand(arms.right.wrist, arms.right.elbow, 3);
      p[17] = farP(hand(arms.left.wrist, arms.left.elbow, -2)); p[19] = farP(hand(arms.left.wrist, arms.left.elbow, 1)); p[21] = farP(hand(arms.left.wrist, arms.left.elbow, 3));
      p[24] = legs.right.hip; p[23] = farP(legs.left.hip);
      p[26] = legs.right.knee; p[25] = farP(legs.left.knee);
      p[28] = legs.right.ankle; p[27] = farP(legs.left.ankle);
      p[30] = legs.right.heel; p[29] = farP(legs.left.heel);
      p[32] = legs.right.toe; p[31] = farP(legs.left.toe);
      return { p, headC, tilt, ball, held, kick };
    }

    /* ---- 프레임 만들기 (검출기처럼 흔들림·놓침) ---- */
    const frames = [];
    const n = Math.ceil(tEnd * FPS);
    let spin = 0, lastBx = null;
    for (let i = 0; i <= n; i++) {
      const tt = i / FPS;
      const st = poseAt(tt);
      const b = st.ball;
      if (lastBx != null) spin += (b.x - lastBx) / BALL_R + (st.held ? 0 : 0.06);
      lastBx = b.x;
      const pose = st.p.map((q, j) => {
        const far = j % 2 === 1 && j >= 11 ? true : [1, 2, 3, 7, 9].indexOf(j) >= 0;
        return {
          x: clamp((q.x + gauss(R) * 1.3) / W, 0, 1),
          y: clamp((q.y + gauss(R) * 1.3) / H, 0, 1),
          v: far ? 0.78 + R() * 0.12 : 0.93 + R() * 0.06,
        };
      });
      let ball = null;
      const visible = b.x - BALL_R < W && b.x + BALL_R > 0;
      if (visible && R() > 0.035) {
        ball = {
          x: (b.x + gauss(R) * 1.6) / W,
          y: (b.y + gauss(R) * 1.6) / H,
          r: (BALL_R + gauss(R) * 1.0) / W,
          score: 0.55 + R() * 0.4,
        };
      }
      frames.push({
        t: tt,
        pose,
        ball,
        sim: { p: st.p, ball: { x: b.x, y: b.y, r: BALL_R, spin }, headC: st.headC, tilt: st.tilt, dir, held: st.held },
      });
    }

    return {
      fps: FPS,
      width: W,
      height: H,
      duration: tEnd,
      frames,
      source: 'demo',
      profile: pf.id,
      strongFoot: 'right',
      truth,
    };
  }

  /* ---------- 그리기 ---------- */
  const C = {
    navy: '#26335B', navy2: '#3A4A7A', orange: '#F2A446', ochre: '#B77E48', brown: '#70583C',
    paper: '#F5ECD9', cream: '#FAF3E4', ink: '#1B2333', sky: '#8DB6E0', wood: '#D9B48A', white: '#FFFFFF',
  };

  function drawScene(ctx) {
    // 하늘
    ctx.fillStyle = C.sky;
    ctx.fillRect(0, 0, W, H);
    // 구름
    ctx.fillStyle = C.cream;
    ctx.globalAlpha = 0.85;
    cloud(ctx, 70, 90, 1);
    cloud(ctx, 260, 150, 0.8);
    ctx.globalAlpha = 1;
    // 멀리 울타리
    ctx.strokeStyle = C.navy2;
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = 2;
    for (let x = 6; x < W; x += 22) { ctx.beginPath(); ctx.moveTo(x, 470); ctx.lineTo(x, 520); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(0, 482); ctx.lineTo(W, 482); ctx.moveTo(0, 502); ctx.lineTo(W, 502); ctx.stroke();
    ctx.globalAlpha = 1;
    // 작은 골대
    ctx.strokeStyle = C.cream;
    ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(292, 528); ctx.lineTo(292, 470); ctx.lineTo(352, 470); ctx.lineTo(352, 528); ctx.stroke();
    ctx.strokeStyle = C.navy2; ctx.globalAlpha = 0.3; ctx.lineWidth = 1;
    for (let x = 298; x < 352; x += 8) { ctx.beginPath(); ctx.moveTo(x, 472); ctx.lineTo(x, 528); ctx.stroke(); }
    for (let y = 478; y < 528; y += 8) { ctx.beginPath(); ctx.moveTo(294, y); ctx.lineTo(350, y); ctx.stroke(); }
    ctx.globalAlpha = 1;
    // 흙 운동장
    ctx.fillStyle = C.wood;
    ctx.fillRect(0, 520, W, H - 520);
    ctx.fillStyle = C.paper;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(0, 520, W, 6);
    ctx.globalAlpha = 1;
    ctx.strokeStyle = C.cream;
    ctx.globalAlpha = 0.8;
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(-10, 612); ctx.quadraticCurveTo(180, 600, W + 10, 614); ctx.stroke();
    ctx.globalAlpha = 1;
    // 흙 알갱이
    ctx.fillStyle = C.ochre;
    ctx.globalAlpha = 0.35;
    for (let i = 0; i < 26; i++) {
      const x = (i * 97) % W, y = 535 + ((i * 53) % 100);
      ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 콘
    ctx.fillStyle = C.orange;
    ctx.beginPath(); ctx.moveTo(24, 560); ctx.lineTo(34, 532); ctx.lineTo(44, 560); ctx.closePath(); ctx.fill();
    ctx.fillStyle = C.cream; ctx.fillRect(28, 545, 12, 4);
  }
  function cloud(ctx, x, y, s) {
    ctx.beginPath();
    ctx.arc(x, y, 16 * s, 0, Math.PI * 2);
    ctx.arc(x + 20 * s, y - 8 * s, 20 * s, 0, Math.PI * 2);
    ctx.arc(x + 42 * s, y, 15 * s, 0, Math.PI * 2);
    ctx.rect(x, y, 42 * s, 15 * s);
    ctx.fill();
  }
  function limb(ctx, pts, width, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.stroke();
  }
  function along(a, b, k) { return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }; }
  function drawLeg(ctx, hip, knee, ankle, heel, toe, far) {
    const shade = far ? 0.22 : 0;
    // 반바지
    limb(ctx, [hip, along(hip, knee, 0.46)], 34, C.navy2);
    // 허벅지·종아리(피부)
    limb(ctx, [along(hip, knee, 0.42), knee, along(knee, ankle, 0.3)], 20, C.cream);
    // 양말
    limb(ctx, [along(knee, ankle, 0.28), ankle], 21, C.orange);
    // 신발
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    ctx.moveTo(heel.x, heel.y);
    ctx.lineTo(ankle.x, ankle.y - 4);
    ctx.lineTo(toe.x, toe.y - 2);
    ctx.lineTo(toe.x, toe.y + 3);
    ctx.lineTo(heel.x, heel.y + 3);
    ctx.closePath();
    ctx.fill();
    limb(ctx, [heel, toe], 11, C.ink);
    if (shade) {
      ctx.globalAlpha = shade;
      limb(ctx, [hip, knee, ankle], 23, C.ink);
      limb(ctx, [heel, toe], 9, C.ink);
      ctx.globalAlpha = 1;
    }
  }
  function drawArm(ctx, sh, el, wr, far) {
    limb(ctx, [sh, along(sh, el, 0.62)], 21, C.navy);
    limb(ctx, [along(sh, el, 0.55), el, wr], 14, C.cream);
    ctx.fillStyle = C.cream;
    ctx.beginPath(); ctx.arc(wr.x, wr.y, 8, 0, Math.PI * 2); ctx.fill();
    if (far) { ctx.globalAlpha = 0.22; limb(ctx, [sh, el, wr], 14, C.ink); ctx.globalAlpha = 1; }
  }
  function drawBall(ctx, b) {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.spin || 0);
    ctx.fillStyle = C.white;
    ctx.strokeStyle = C.navy;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.fill();
    // 오각형 무늬
    ctx.fillStyle = C.navy;
    const pent = (cx, cy, s) => {
      ctx.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
        ctx.lineTo(cx + Math.cos(a) * s, cy + Math.sin(a) * s);
      }
      ctx.closePath(); ctx.fill();
    };
    pent(0, 0, b.r * 0.34);
    for (let i = 0; i < 5; i++) {
      const a = -Math.PI / 2 + (i * 2 * Math.PI) / 5;
      ctx.save();
      ctx.beginPath(); ctx.arc(0, 0, b.r - 1.5, 0, Math.PI * 2); ctx.clip();
      pent(Math.cos(a) * b.r * 0.86, Math.sin(a) * b.r * 0.86, b.r * 0.3);
      ctx.restore();
    }
    ctx.beginPath(); ctx.arc(0, 0, b.r, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  /**
   * 가상 선수 한 장면 그리기. frame.sim 이 있어야 한다.
   * opts.number: 등번호(없으면 선수 설정값)
   */
  function draw(ctx, frame, w, h, opts) {
    if (!frame || !frame.sim) return;
    opts = opts || {};
    const s = frame.sim;
    const p = s.p;
    ctx.save();
    ctx.scale(w / W, h / H);
    drawScene(ctx);
    // 그림자
    ctx.fillStyle = C.navy;
    ctx.globalAlpha = 0.16;
    const hipX = (p[23].x + p[24].x) / 2;
    ctx.beginPath(); ctx.ellipse(hipX + 8, GROUND + 3, 46, 7, 0, 0, Math.PI * 2); ctx.fill();
    const bh = clamp((GROUND - s.ball.y) / 400, 0, 1);
    ctx.beginPath(); ctx.ellipse(s.ball.x, GROUND + 2, BALL_R * (1 - bh * 0.5), 5 * (1 - bh * 0.5), 0, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;

    // 멀리 있는 팔다리(왼쪽)
    drawArm(ctx, p[11], p[13], p[15], true);
    drawLeg(ctx, p[23], p[25], p[27], p[29], p[31], true);
    // 몸통(유니폼)
    const shC = { x: (p[11].x + p[12].x) / 2, y: (p[11].y + p[12].y) / 2 };
    const hpC = { x: (p[23].x + p[24].x) / 2, y: (p[23].y + p[24].y) / 2 };
    const ux = shC.x - hpC.x, uy = shC.y - hpC.y, ul = Math.hypot(ux, uy) || 1;
    const nx = -uy / ul, ny = ux / ul;
    const halfTop = 30, halfBot = 27;
    ctx.fillStyle = C.navy;
    ctx.beginPath();
    ctx.moveTo(shC.x + nx * halfTop, shC.y + ny * halfTop - 2);
    ctx.lineTo(shC.x - nx * halfTop, shC.y - ny * halfTop - 2);
    ctx.lineTo(hpC.x - nx * halfBot, hpC.y - ny * halfBot + 6);
    ctx.lineTo(hpC.x + nx * halfBot, hpC.y + ny * halfBot + 6);
    ctx.closePath();
    ctx.fill();
    // 주황 띠(유니폼 옆선)
    ctx.strokeStyle = C.orange;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(shC.x - nx * 6 * s.dir, shC.y + 4);
    ctx.lineTo(hpC.x - nx * 6 * s.dir, hpC.y + 2);
    ctx.stroke();
    // 등번호
    const num = opts.number != null ? opts.number : (HT.profile ? HT.profile.get().number : 7);
    ctx.fillStyle = C.cream;
    ctx.font = '700 34px "Barlow Condensed", "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), (shC.x + hpC.x) / 2 - 4 * s.dir, (shC.y + hpC.y) / 2 + 4);
    // 반바지 허리
    ctx.fillStyle = C.navy2;
    ctx.beginPath();
    ctx.ellipse(hpC.x, hpC.y + 6, 28, 14, Math.atan2(uy, ux) + Math.PI / 2, 0, Math.PI * 2);
    ctx.fill();
    // 가까운 다리·팔
    drawLeg(ctx, p[24], p[26], p[28], p[30], p[32], false);
    // 목·머리
    const hc = s.headC;
    limb(ctx, [shC, { x: hc.x - 2 * s.dir, y: hc.y + LEN.headR * 0.8 }], 15, C.cream);
    ctx.fillStyle = C.cream;
    ctx.strokeStyle = C.brown;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(hc.x, hc.y, LEN.headR, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // 머리카락
    ctx.save();
    ctx.translate(hc.x, hc.y);
    ctx.rotate(s.tilt * s.dir);
    ctx.fillStyle = C.ink;
    ctx.beginPath();
    ctx.arc(0, 0, LEN.headR + 1, Math.PI * 0.98, Math.PI * 2.08);
    ctx.quadraticCurveTo(LEN.headR * 0.4 * s.dir, -LEN.headR * 0.45, -LEN.headR * 0.7 * s.dir, -LEN.headR * 0.1);
    ctx.closePath();
    ctx.fill();
    // 귀
    ctx.fillStyle = C.cream;
    ctx.strokeStyle = C.brown;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(-5 * s.dir, 4, 7, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // 눈·볼·입
    ctx.fillStyle = C.ink;
    ctx.beginPath(); ctx.arc(20 * s.dir, 1, 4, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = C.orange;
    ctx.globalAlpha = 0.55;
    ctx.beginPath(); ctx.arc(16 * s.dir, 15, 6.5, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = C.brown;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(25 * s.dir, 14, 6, 0.2 * Math.PI, 0.75 * Math.PI); ctx.stroke();
    ctx.restore();
    drawArm(ctx, p[12], p[14], p[16], false);
    // 공
    drawBall(ctx, s.ball);
    ctx.restore();
  }

  HT.liftSim = {
    PROFILES,
    generate,
    draw,
    SIZE: { W, H, M, GROUND, BALL_R },
    list() { return Object.keys(PROFILES).map((k) => PROFILES[k]); },
  };
})();
