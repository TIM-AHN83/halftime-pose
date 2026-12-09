/* 하프타임 자세 상담소 — coach.js  (몸 점 그림 위 "어디를 어떻게" 표시, 2026-12-08 A+C 디자인)
 * 고칠 점(stance-analyzer 의 fix: {id, dir})을 화살표·동그라미·이름표로 바꿔 그린다.
 *
 *   HT.coach.label(fix)                         짧은 이름표 글자("살짝 앉기", "엉덩이 뒤로" …)
 *   HT.coach.plan(fix, mapped, {dir, view})     그릴 것 목록(ops). mapped = 픽셀 좌표 몸 점
 *   HT.coach.intro(mapped, {dir, numbers})      기본 자세 설명 그림용 표시(①~④)
 *   HT.coach.draw(ctx, ops, {theme, bounds, scale})   theme: 'light'(종이) | 'dark'(곤색 판) | 'photo'(사진 위)
 *   HT.coach.fig(ctx, pose, aspect, box, {theme, marks, tone})  머리 동그라미 있는 그림 몸 그리기 → mapped
 *   HT.coach.curve(ctx, a, b, {bend, color, width})            지금 → 이렇게 곡선 화살표
 *   HT.coach.ideal(view)                        바른 자세(시범 선수 D 옆 / E 앞) {pose, aspect}
 */
(function () {
  'use strict';
  const HT = window.HT;
  const C = { navy: '#26335B', ink: '#1B2333', cream: '#FAF3E4', orange: '#F2A446', good: '#38A86B', alert: '#E0533D', brown: '#70583C' };

  const LABEL = {
    C1: { low: '살짝 앉기', high: '살짝만 앉기' },
    C2: { knees: '엉덩이 뒤로', lean: '가슴 들기' },
    C3: { back: '발 앞쪽에 무게', front: '발바닥 전체로' },
    C4: { down: '앞을 봐요' },
    C5: { in: '무릎 바깥으로' },
    C6: { narrow: '발 조금 넓게', wide: '발 조금 모으기' },
    C7: { tilt: '허리선 수평' },
    C8: { rise: '끝까지 낮게', riseHold: '끝까지 낮게' },
    C9: { bob: '통통 튀지 않기' },
    C10: { cross: '발 부딪치지 않게' },
  };
  function label(fix) {
    if (!fix) return '';
    const L = LABEL[fix.id];
    if (!L) return fix.name || '';
    return (fix.dir && L[fix.dir]) || L[Object.keys(L)[0]];
  }

  function helpers(m) {
    const V = (i) => (m[i] && (m[i].v == null || m[i].v >= 0.2) ? m[i] : null);
    const mid = (a, b) => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a || b || null);
    const vsum = (ids) => ids.reduce((s, i) => s + (m[i] ? (m[i].v == null ? 1 : m[i].v) : 0), 0);
    const right = vsum([24, 26, 28]) >= vsum([23, 25, 27]);
    const P = {
      hip: V(right ? 24 : 23) || mid(V(23), V(24)),
      knee: V(right ? 26 : 25) || mid(V(25), V(26)),
      ank: V(right ? 28 : 27) || mid(V(27), V(28)),
      heel: V(right ? 30 : 29),
      sh: V(right ? 12 : 11) || mid(V(11), V(12)),
      hipC: mid(V(23), V(24)), shC: mid(V(11), V(12)),
      kneeL: V(25), kneeR: V(26), ankL: V(27), ankR: V(28), hipL: V(23), hipR: V(24),
      head: mid(V(7), V(8)) || V(0),
    };
    const U = P.hip && P.ank ? Math.max(30, Math.hypot(P.hip.x - P.ank.x, P.hip.y - P.ank.y)) : 80;
    return { P, U, mid };
  }

  /** 고칠 점 하나 → 그릴 것 */
  function plan(fix, m, o) {
    o = o || {};
    if (!fix || !m) return [];
    const dir = o.dir || 1, back = -dir;
    const { P, U, mid } = helpers(m);
    const ops = [];
    const txt = label(fix);
    const side = (s) => (s < 0 ? 'right' : 'left'); // s 방향으로 글자가 뻗게
    switch (fix.id) {
      case 'C1': {
        if (!P.hip || !P.knee) break;
        const s = fix.dir === 'high' ? -1 : 1;
        const x = P.hip.x + back * U * 0.34;
        ops.push({ t: 'ring', p: P.knee, r: U * 0.12 });
        ops.push({ t: 'arrow', a: { x, y: P.hip.y - s * U * 0.26 }, b: { x, y: P.hip.y + s * U * 0.22 } });
        ops.push({ t: 'tag', x: x + back * U * 0.06, y: P.hip.y + s * U * 0.36, text: txt, align: side(back) });
        break;
      }
      case 'C2': {
        if (fix.dir === 'lean') {
          if (!P.sh) break;
          ops.push({ t: 'ring', p: P.sh, r: U * 0.11 });
          const b = { x: P.sh.x + back * U * 0.22, y: P.sh.y - U * 0.42 };
          ops.push({ t: 'arrow', a: { x: P.sh.x + back * U * 0.04, y: P.sh.y - U * 0.08 }, b });
          ops.push({ t: 'tag', x: b.x + back * U * 0.06, y: b.y, text: txt, align: side(back) });
        } else {
          if (!P.hip) break;
          ops.push({ t: 'ring', p: P.hip, r: U * 0.11 });
          const b = { x: P.hip.x + back * U * 0.55, y: P.hip.y };
          ops.push({ t: 'arrow', a: { x: P.hip.x + back * U * 0.14, y: P.hip.y }, b });
          ops.push({ t: 'tag', x: b.x, y: b.y - U * 0.16, text: txt, align: side(back) });
        }
        break;
      }
      case 'C3': {
        if (fix.dir === 'front') {
          const f = P.heel || P.ank;
          if (!f) break;
          ops.push({ t: 'ring', p: f, r: U * 0.1 });
          ops.push({ t: 'arrow', a: { x: f.x, y: f.y - U * 0.36 }, b: { x: f.x, y: f.y - U * 0.1 } });
          ops.push({ t: 'tag', x: f.x + back * U * 0.08, y: f.y - U * 0.42, text: txt, align: side(back) });
        } else {
          if (!P.ank) break;
          ops.push({ t: 'ring', p: P.ank, r: U * 0.1 });
          const y = P.ank.y - U * 0.2;
          const b = { x: P.ank.x + dir * U * 0.42, y };
          ops.push({ t: 'arrow', a: { x: P.ank.x - dir * U * 0.04, y }, b });
          ops.push({ t: 'tag', x: b.x, y: y - U * 0.15, text: txt, align: side(dir) });
        }
        break;
      }
      case 'C4': {
        if (!P.head) break;
        ops.push({ t: 'ring', p: P.head, r: U * 0.15 });
        const b = { x: P.head.x + dir * U * 0.55, y: P.head.y - U * 0.04 };
        ops.push({ t: 'arrow', a: { x: P.head.x + dir * U * 0.18, y: P.head.y }, b });
        ops.push({ t: 'tag', x: b.x, y: b.y - U * 0.15, text: txt, align: side(dir) });
        break;
      }
      case 'C5': {
        const cx = P.hipC ? P.hipC.x : P.hip ? P.hip.x : null;
        if (cx == null) break;
        [P.kneeL, P.kneeR].forEach((k) => {
          if (!k) return;
          const out = Math.sign(k.x - cx) || 1;
          ops.push({ t: 'ring', p: k, r: U * 0.1 });
          ops.push({ t: 'arrow', a: { x: k.x + out * U * 0.1, y: k.y }, b: { x: k.x + out * U * 0.42, y: k.y } });
        });
        const ky = P.kneeL && P.kneeR ? Math.max(P.kneeL.y, P.kneeR.y) : (P.knee || P.hip).y;
        ops.push({ t: 'tag', x: cx, y: ky + U * 0.3, text: txt, align: 'center' });
        break;
      }
      case 'C6':
      case 'C10': {
        const cx = P.hipC ? P.hipC.x : P.hip ? P.hip.x : null;
        if (cx == null) break;
        const inward = fix.id === 'C6' && fix.dir === 'wide';
        let ay = 0;
        [P.ankL, P.ankR].forEach((a) => {
          if (!a) return;
          ay = Math.max(ay, a.y);
          const out = Math.sign(a.x - cx) || 1;
          const y = a.y - U * 0.08;
          const near = { x: a.x + out * U * 0.08, y }, far = { x: a.x + out * U * 0.4, y };
          ops.push({ t: 'arrow', a: inward ? far : near, b: inward ? near : far });
        });
        ops.push({ t: 'tag', x: cx, y: ay - U * 0.34, text: txt, align: 'center' });
        break;
      }
      case 'C7': {
        if (!P.hipL || !P.hipR) break;
        const low = P.hipL.y > P.hipR.y ? P.hipL : P.hipR;
        ops.push({ t: 'line', a: { x: P.hipL.x - U * 0.15, y: (P.hipL.y + P.hipR.y) / 2 }, b: { x: P.hipR.x + U * 0.15, y: (P.hipL.y + P.hipR.y) / 2 } });
        ops.push({ t: 'ring', p: low, r: U * 0.1 });
        ops.push({ t: 'arrow', a: { x: low.x, y: low.y + U * 0.34 }, b: { x: low.x, y: low.y + U * 0.12 } });
        ops.push({ t: 'tag', x: P.hipC.x, y: P.hipC.y - U * 0.26, text: txt, align: 'center' });
        break;
      }
      case 'C8': {
        const hp = P.hipC || P.hip;
        if (!hp) break;
        const x = hp.x + back * U * 0.36;
        ops.push({ t: 'ring', p: hp, r: U * 0.12 });
        ops.push({ t: 'line', a: { x: hp.x - U * 0.6, y: (P.head || hp).y - U * 0.22 }, b: { x: hp.x + U * 0.6, y: (P.head || hp).y - U * 0.22 } });
        ops.push({ t: 'arrow', a: { x, y: hp.y - U * 0.26 }, b: { x, y: hp.y + U * 0.18 } });
        ops.push({ t: 'tag', x: x + back * U * 0.06, y: hp.y + U * 0.32, text: txt, align: side(back) });
        break;
      }
      case 'C9': {
        if (!P.head) break;
        ops.push({ t: 'ring', p: P.head, r: U * 0.15 });
        ops.push({ t: 'line', a: { x: P.head.x - U * 0.45, y: P.head.y - U * 0.26 }, b: { x: P.head.x + U * 0.45, y: P.head.y - U * 0.26 } });
        ops.push({ t: 'tag', x: P.head.x, y: P.head.y - U * 0.42, text: txt, align: 'center' });
        break;
      }
      default:
        break;
    }
    return ops;
  }

  /** 기본 자세 설명 그림(바른 자세 위): 살짝 앉기 ↓, 엉덩이 뒤로 ←, 무릎은 발끝 방향 ○, (움직여도 낮게 ↔) */
  function intro(m, o) {
    o = o || {};
    const dir = o.dir || 1, back = -dir;
    const { P, U } = helpers(m);
    const ops = [];
    const num = !!o.numbers;
    if (P.hip) {
      // 투명 의자(점선)
      const seatY = P.hip.y + U * 0.05, x0 = P.hip.x + back * U * 0.2, x1 = P.hip.x + back * U * 0.62;
      const floor = P.ank ? P.ank.y + U * 0.05 : seatY + U * 0.5;
      ops.push({ t: 'line', a: { x: x0, y: seatY }, b: { x: x1, y: seatY }, faint: true });
      ops.push({ t: 'line', a: { x: x0, y: seatY }, b: { x: x0, y: floor }, faint: true });
      ops.push({ t: 'line', a: { x: x1, y: seatY - U * 0.5 }, b: { x: x1, y: floor }, faint: true });
      // 2 엉덩이 뒤로 ←
      const hb = { x: P.hip.x + back * U * 0.62, y: P.hip.y - U * 0.12 };
      ops.push({ t: 'arrow', a: { x: P.hip.x + back * U * 0.12, y: P.hip.y - U * 0.06 }, b: hb, curve: 0.25 });
      ops.push({ t: 'tag', x: hb.x + back * U * 0.04, y: hb.y - U * 0.2, text: '엉덩이 뒤로', align: back < 0 ? 'right' : 'left', n: num ? 2 : null });
      // 1 살짝 앉기 ↓
      const ax = P.hip.x + dir * U * 0.08;
      ops.push({ t: 'arrow', a: { x: ax + back * U * 0.0, y: P.hip.y + U * 0.12 }, b: { x: ax, y: P.hip.y + U * 0.5 } });
      ops.push({ t: 'tag', x: P.hip.x + back * U * 0.3, y: P.hip.y + U * 0.62, text: '살짝 앉기', align: 'center', n: num ? 1 : null });
    }
    if (P.knee) {
      // 3 무릎은 발끝 방향 ○
      ops.push({ t: 'ring', p: P.knee, r: U * 0.12 });
      ops.push({ t: 'tag', x: P.knee.x + dir * U * 0.2, y: P.knee.y + U * 0.02, text: '무릎은 발끝 방향', align: dir > 0 ? 'left' : 'right', n: num ? 3 : null });
    }
    if (o.ceiling && P.head) {
      // 4 움직여도 낮게: 머리 위 낮은 천장(점선) + ↔
      const y = P.head.y - U * 0.34;
      ops.push({ t: 'line', a: { x: P.head.x - U * 0.95, y }, b: { x: P.head.x + U * 0.75, y } });
      ops.push({ t: 'arrow', a: { x: P.head.x - U * 0.3, y: y - U * 0.14 }, b: { x: P.head.x + U * 0.45, y: y - U * 0.14 }, both: true });
      ops.push({ t: 'tag', x: P.head.x + dir * U * 0.45, y: y + U * 0.16, text: '움직여도 낮게', align: dir > 0 ? 'left' : 'right', n: num ? 4 : null });
    }
    return ops;
  }

  function curve(ctx, a, b, o) {
    o = o || {};
    const col = o.color || C.orange, w = o.width || 3;
    const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
    const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
    const bend = o.bend == null ? 0.35 : o.bend;
    const cx = mx + (dy / len) * len * bend * (o.flip ? -1 : 1), cy = my - (Math.abs(dx) / len) * len * bend;
    ctx.save();
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = w;
    if (o.dash) ctx.setLineDash(o.dash);
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(cx, cy, b.x, b.y); ctx.stroke();
    ctx.setLineDash([]);
    const ang = Math.atan2(b.y - cy, b.x - cx), hd = w * 3.4;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - Math.cos(ang - 0.5) * hd, b.y - Math.sin(ang - 0.5) * hd);
    ctx.moveTo(b.x, b.y);
    ctx.lineTo(b.x - Math.cos(ang + 0.5) * hd, b.y - Math.sin(ang + 0.5) * hd);
    ctx.stroke();
    ctx.restore();
  }

  function numDot(ctx, x, y, n, r) {
    ctx.save();
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = C.orange; ctx.fill();
    ctx.fillStyle = C.navy;
    ctx.font = '700 ' + Math.round(r * 1.25) + 'px "Barlow Condensed", "Noto Sans KR", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(String(n), x, y + 1);
    ctx.restore();
  }

  /** ops 그리기. st: {theme:'light'|'dark'|'photo', bounds:{w,h}, scale(글자·선 배율)} */
  function draw(ctx, ops, st) {
    st = st || {};
    const k = st.scale || 1;
    const theme = st.theme || 'light';
    const S = HT.skel;
    // 선 → 동그라미 → 화살표 → 이름표 순서(글자가 맨 위)
    ops.filter((o) => o.t === 'line').forEach((o) => {
      ctx.save();
      ctx.setLineDash([6 * k, 5 * k]);
      ctx.lineWidth = (o.faint ? 1.6 : 2.2) * k;
      ctx.strokeStyle = o.faint ? (theme === 'light' ? 'rgba(112,88,60,.45)' : 'rgba(250,243,228,.45)') : C.orange;
      ctx.beginPath(); ctx.moveTo(o.a.x, o.a.y); ctx.lineTo(o.b.x, o.b.y); ctx.stroke();
      ctx.restore();
    });
    ops.filter((o) => o.t === 'ring').forEach((o) => S.ring(ctx, o.p, { r: Math.max(8 * k, o.r || 14 * k), color: C.orange, width: 2.6 * k, dash: [4 * k, 3.5 * k], outlineColor: theme === 'light' ? 'rgba(0,0,0,0)' : 'rgba(27,35,51,.6)' }));
    ops.filter((o) => o.t === 'arrow').forEach((o) => {
      const opt = { color: C.orange, width: 3.2 * k, head: 10 * k, outline: theme !== 'light' };
      if (o.curve) {
        // 살짝 휜 화살표: 짧은 꺾은선 두 토막으로
        const mx = (o.a.x + o.b.x) / 2, my = (o.a.y + o.b.y) / 2 - Math.abs(o.b.x - o.a.x) * o.curve;
        ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = C.orange; ctx.lineWidth = 3.2 * k;
        ctx.beginPath(); ctx.moveTo(o.a.x, o.a.y); ctx.quadraticCurveTo(mx, my, (o.b.x + mx) / 2, (o.b.y + my) / 2); ctx.stroke(); ctx.restore();
        S.arrow(ctx, { x: (o.b.x + mx) / 2, y: (o.b.y + my) / 2 }, o.b, opt);
      } else {
        S.arrow(ctx, o.a, o.b, opt);
        if (o.both) S.arrow(ctx, o.b, o.a, opt);
      }
    });
    ops.filter((o) => o.t === 'tag').forEach((o) => {
      const style = theme === 'light' ? { bg: C.orange, fg: C.navy } : theme === 'dark' ? { bg: 'none', fg: C.orange } : { bg: C.navy, fg: C.cream, border: C.orange };
      const box = S.tag(ctx, o.x, o.y, o.text, Object.assign({ font: Math.round(13.5 * k), align: o.align, bounds: st.bounds }, style));
      if (o.n) numDot(ctx, o.align === 'right' ? box.x + box.w : box.x, box.y, o.n, 10 * k);
    });
  }

  /** 그림 몸(머리 동그라미) 그리기. box: {x, y, w, h, pad}. st: {theme, marks, dotColor, line, dot} */
  function fig(ctx, pose, aspect, box, st) {
    st = st || {};
    if (!pose || !HT.skel) return null;
    const m = HT.skel.mapFit(pose, Object.assign({ pad: 0.1, aspect: aspect || 1 }, box));
    const k = st.scale || 1;
    const dark = st.theme === 'dark';
    HT.skel.figure(ctx, m, {
      bone: dark ? C.cream : C.navy,
      line: (st.line || 5) * k, dot: (st.dot || 4.6) * k,
      dotColor: st.dotColor || C.orange, dotStroke: dark ? C.navy : C.cream,
      headFill: dark ? 'rgba(0,0,0,0)' : null,
      marks: st.marks || {}, alpha: st.alpha, dash: st.dash,
      dotIds: st.dotIds || [11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28],
    });
    return m;
  }

  function ideal(view) {
    const SIM = HT.stanceSim;
    if (!SIM) return null;
    const p = SIM.photo(view === 'front' ? 'E' : 'D', { noise: 0 });
    return { pose: p.pose, aspect: p.aspect || SIM.W / SIM.H };
  }

  HT.coach = { label, plan, intro, draw, fig, curve, ideal, C };
})();
