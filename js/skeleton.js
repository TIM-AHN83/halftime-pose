/* 하프타임 자세 상담소 — skeleton.js  (몸 점 그리기·각도 계산 공용 도구)
 * MediaPipe Pose 33점 기준. 좌표는 0~1로 정규화된 {x, y, v(보이는 정도)}.
 *
 *   HT.skel.L                         점 이름 → 번호 (L.lHip = 23 …)
 *   HT.skel.BONES                     이을 선 [a, b]
 *   HT.skel.draw(ctx, pose, o)        점·선 그리기. o: {w, h, ox, oy, scale, color, dot, line, alpha, marks:{번호:'good'|'warn'|'bad'}, minV}
 *   HT.skel.fit(pose, w, h, pad)      몸 전체가 w×h 안에 들어오게 하는 {scale, ox, oy} (기록 비교·공유 카드용)
 *   HT.skel.angle(a, b, c)            b에서 잰 a-b-c 사이 각도(도, 0~180)
 *   HT.skel.tilt(a, b)                a→b 선이 수직에서 기운 각도(도, 0~90)
 *   HT.skel.arc(ctx, a, b, c, o)      b 관절에 각도 호와 숫자 그리기
 *   HT.skel.ok(pose, idxs, minV)      그 점들이 다 보이는지
 */
(function () {
  'use strict';
  const HT = window.HT;

  const L = {
    nose: 0, lEye: 2, rEye: 5, lEar: 7, rEar: 8,
    lShoulder: 11, rShoulder: 12, lElbow: 13, rElbow: 14, lWrist: 15, rWrist: 16,
    lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnkle: 27, rAnkle: 28,
    lHeel: 29, rHeel: 30, lFoot: 31, rFoot: 32,
  };
  const BONES = [
    [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
    [11, 23], [12, 24], [23, 24],
    [23, 25], [25, 27], [27, 29], [29, 31], [27, 31],
    [24, 26], [26, 28], [28, 30], [30, 32], [28, 32],
    [0, 11], [0, 12],
  ];
  const TONE = { good: '#38A86B', warn: '#F2A446', bad: '#E0533D' };

  function vis(p, minV) { return p && (p.v == null || p.v >= (minV == null ? 0.35 : minV)); }

  function draw(ctx, pose, o) {
    if (!pose) return;
    o = o || {};
    const w = o.w || ctx.canvas.width, h = o.h || ctx.canvas.height;
    const sc = o.scale || 1, ox = o.ox || 0, oy = o.oy || 0;
    const X = (p) => ox + p.x * w * sc, Y = (p) => oy + p.y * h * sc;
    const minV = o.minV;
    ctx.save();
    ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = o.color || '#26335B';
    ctx.lineWidth = o.line || Math.max(2, Math.min(w, h) * 0.012);
    if (o.dash) ctx.setLineDash(o.dash);
    BONES.forEach(([a, b]) => {
      if (o.noFace && (a === 0 || b === 0)) return;
      const pa = pose[a], pb = pose[b];
      if (!vis(pa, minV) || !vis(pb, minV)) return;
      ctx.beginPath();
      ctx.moveTo(X(pa), Y(pa));
      ctx.lineTo(X(pb), Y(pb));
      ctx.stroke();
    });
    ctx.setLineDash([]);
    if (o.dot !== false) {
      const r = o.dot || Math.max(3, Math.min(w, h) * 0.014);
      const marks = o.marks || {};
      [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32].forEach((i) => {
        if (o.noFace && i === 0) return;
        if (o.dotIds && o.dotIds.indexOf(i) < 0) return;
        const p = pose[i];
        if (!vis(p, minV)) return;
        const m = marks[i];
        ctx.beginPath();
        ctx.arc(X(p), Y(p), m ? r * 1.5 : r, 0, Math.PI * 2);
        ctx.fillStyle = m ? TONE[m] || m : o.dotColor || '#F2A446';
        ctx.fill();
        ctx.lineWidth = Math.max(1.5, r * 0.4);
        ctx.strokeStyle = o.dotStroke || '#26335B';
        ctx.stroke();
      });
    }
    ctx.restore();
  }

  function bounds(pose, minV) {
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0, n = 0;
    pose.forEach((p, i) => {
      if (i > 0 && i < 11) return; // 얼굴 점은 빼고 몸통·팔다리로
      if (!vis(p, minV)) return;
      x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); n++;
    });
    if (!n) return { x0: 0, y0: 0, x1: 1, y1: 1 };
    return { x0, y0, x1, y1 };
  }
  /** 정규화 좌표 pose를 w×h 상자에 꽉 차게(비율 유지) 그릴 때 쓰는 값. draw(ctx,pose,{w:1,h:1,scale,ox,oy}) */
  function fit(pose, w, h, pad, aspect) {
    pad = pad == null ? 0.12 : pad;
    aspect = aspect || 1; // 원래 사진의 가로/세로 비(정규화 x와 y의 단위 차이 보정)
    const b = bounds(pose);
    const bw = Math.max(0.05, (b.x1 - b.x0) * aspect), bh = Math.max(0.05, b.y1 - b.y0);
    const s = Math.min((w * (1 - pad * 2)) / bw, (h * (1 - pad * 2)) / bh);
    const cx = ((b.x0 + b.x1) / 2) * aspect, cy = (b.y0 + b.y1) / 2;
    return { sx: s * aspect, sy: s, ox: w / 2 - cx * s, oy: h / 2 - cy * s };
  }
  /** fit() 결과로 그리기 */
  function drawFit(ctx, pose, box, o) {
    const f = fit(pose, box.w, box.h, box.pad, box.aspect);
    const mapped = pose.map((p) => (p ? { x: (box.x || 0) + f.ox + p.x * f.sx, y: (box.y || 0) + f.oy + p.y * f.sy, v: p.v } : p));
    draw(ctx, mapped, Object.assign({ w: 1, h: 1 }, o));
    return mapped;
  }

  function angle(a, b, c) {
    if (!a || !b || !c) return NaN;
    const v1x = a.x - b.x, v1y = a.y - b.y, v1z = (a.z || 0) - (b.z || 0);
    const v2x = c.x - b.x, v2y = c.y - b.y, v2z = (c.z || 0) - (b.z || 0);
    const d = Math.hypot(v1x, v1y, v1z) * Math.hypot(v2x, v2y, v2z);
    if (!d) return NaN;
    const cos = HT.clamp((v1x * v2x + v1y * v2y + v1z * v2z) / d, -1, 1);
    return (Math.acos(cos) * 180) / Math.PI;
  }
  function tilt(a, b) {
    if (!a || !b) return NaN;
    const dx = b.x - a.x, dy = b.y - a.y;
    return (Math.atan2(Math.abs(dx), Math.abs(dy)) * 180) / Math.PI;
  }

  function arc(ctx, a, b, c, o) {
    o = o || {};
    const ang1 = Math.atan2(a.y - b.y, a.x - b.x);
    const ang2 = Math.atan2(c.y - b.y, c.x - b.x);
    let d = ang2 - ang1;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    const r = o.r || 28;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(b.x, b.y);
    ctx.arc(b.x, b.y, r, ang1, ang1 + d, d < 0);
    ctx.closePath();
    ctx.fillStyle = (TONE[o.tone] || o.tone || '#F2A446') + '55';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(b.x, b.y, r, ang1, ang1 + d, d < 0);
    ctx.lineWidth = o.line || 3;
    ctx.strokeStyle = TONE[o.tone] || o.tone || '#F2A446';
    ctx.stroke();
    if (o.label != null) {
      const mid = ang1 + d / 2;
      const tx = b.x + Math.cos(mid) * (r + (o.labelGap || 16));
      const ty = b.y + Math.sin(mid) * (r + (o.labelGap || 16));
      ctx.font = '700 ' + (o.font || 15) + 'px "Barlow Condensed", "Noto Sans KR", sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const text = String(o.label);
      const tw = ctx.measureText(text).width + 10;
      ctx.fillStyle = 'rgba(250,243,228,.92)';
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(tx - tw / 2, ty - 11, tw, 22, 6); else ctx.rect(tx - tw / 2, ty - 11, tw, 22);
      ctx.fill();
      ctx.fillStyle = '#26335B';
      ctx.fillText(text, tx, ty + 1);
    }
    ctx.restore();
  }

  function ok(pose, idxs, minV) {
    if (!pose) return false;
    return idxs.every((i) => vis(pose[i], minV));
  }

  /* ---------- 코치 표시(2026-12-08 A+C 디자인): 화살표·동그라미·이름표 ----------
   * 좌표는 캔버스 픽셀. 사진·영상 위에서도 보이게 곤색 테두리를 한 번 두르고 그 위에 색을 칠한다. */
  const NAVY = '#26335B', CREAM = '#FAF3E4', ORANGE = '#F2A446';
  /** 굵은 화살표 a→b. o: {color, width, head, outline, dash} */
  function arrow(ctx, a, b, o) {
    o = o || {};
    const wdt = o.width || 4, hd = o.head || wdt * 3.2;
    const ang = Math.atan2(b.y - a.y, b.x - a.x);
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 2) return;
    const shaftEnd = { x: b.x - Math.cos(ang) * hd * 0.8, y: b.y - Math.sin(ang) * hd * 0.8 };
    const headPts = [
      b,
      { x: b.x - Math.cos(ang - 0.45) * hd, y: b.y - Math.sin(ang - 0.45) * hd },
      { x: b.x - Math.cos(ang + 0.45) * hd, y: b.y - Math.sin(ang + 0.45) * hd },
    ];
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const pass = (stroke, extra) => {
      ctx.strokeStyle = stroke;
      ctx.fillStyle = stroke;
      ctx.lineWidth = wdt + extra;
      if (o.dash && !extra) ctx.setLineDash(o.dash); else ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(shaftEnd.x, shaftEnd.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath(); ctx.moveTo(headPts[0].x, headPts[0].y); ctx.lineTo(headPts[1].x, headPts[1].y); ctx.lineTo(headPts[2].x, headPts[2].y); ctx.closePath();
      ctx.lineWidth = extra ? extra : 1; ctx.fill(); ctx.stroke();
    };
    if (o.outline !== false) pass(o.outlineColor || NAVY, Math.max(2, wdt * 0.6));
    pass(o.color || ORANGE, 0);
    ctx.restore();
  }
  /** 관절에 동그라미(점선 가능). o: {r, color, width, dash, fill} */
  function ring(ctx, p, o) {
    o = o || {};
    if (!p) return;
    const r = o.r || 18;
    ctx.save();
    ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
    if (o.fill) { ctx.fillStyle = o.fill; ctx.fill(); }
    ctx.lineWidth = (o.width || 3) + 2; ctx.strokeStyle = o.outlineColor || 'rgba(27,35,51,.55)'; ctx.stroke();
    if (o.dash) ctx.setLineDash(o.dash);
    ctx.lineWidth = o.width || 3; ctx.strokeStyle = o.color || ORANGE; ctx.stroke();
    ctx.restore();
  }
  /** 짧은 이름표(알약). anchor 기준 align: 'left'|'right'|'center', 화면 밖으로 나가지 않게 bounds 안으로. o: {font, bg, fg, pad, bounds:{w,h}, border} */
  function tag(ctx, x, y, text, o) {
    o = o || {};
    const fs = o.font || 14;
    ctx.save();
    ctx.font = '800 ' + fs + 'px "Noto Sans KR", "Apple SD Gothic Neo", sans-serif';
    ctx.textBaseline = 'middle';
    const padX = o.pad || Math.round(fs * 0.6), hgt = Math.round(fs * 1.75);
    const tw = ctx.measureText(String(text)).width + padX * 2;
    let left = o.align === 'right' ? x - tw : o.align === 'center' ? x - tw / 2 : x;
    let top = y - hgt / 2;
    if (o.bounds) {
      left = Math.max(4, Math.min(o.bounds.w - tw - 4, left));
      top = Math.max(4, Math.min(o.bounds.h - hgt - 4, top));
    }
    if (o.bg === 'none') {
      // 알약 없이 글자만(어두운 판 위): 어두운 테두리로 읽기 쉽게
      ctx.textAlign = 'left';
      ctx.lineJoin = 'round';
      ctx.lineWidth = Math.max(3, fs * 0.28);
      ctx.strokeStyle = o.stroke || 'rgba(27,35,51,.9)';
      ctx.strokeText(String(text), left + padX, top + hgt / 2 + 1);
      ctx.fillStyle = o.fg || ORANGE;
      ctx.fillText(String(text), left + padX, top + hgt / 2 + 1);
      ctx.restore();
      return { x: left, y: top, w: tw, h: hgt };
    }
    ctx.fillStyle = o.bg || NAVY;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(left, top, tw, hgt, hgt / 2); else ctx.rect(left, top, tw, hgt);
    ctx.fill();
    if (o.border) { ctx.lineWidth = 2; ctx.strokeStyle = o.border; ctx.stroke(); }
    ctx.fillStyle = o.fg || CREAM;
    ctx.textAlign = 'left';
    ctx.fillText(String(text), left + padX, top + hgt / 2 + 1);
    ctx.restore();
    return { x: left, y: top, w: tw, h: hgt };
  }

  /** 몸 점을 상자 좌표로 옮기기만(그리지 않음). box: {x, y, w, h, pad, aspect} */
  function mapFit(pose, box) {
    const f = fit(pose, box.w, box.h, box.pad, box.aspect);
    return pose.map((p) => (p ? { x: (box.x || 0) + f.ox + p.x * f.sx, y: (box.y || 0) + f.oy + p.y * f.sy, v: p.v } : p));
  }
  /** 머리 동그라미가 있는 "그림용" 몸(설명 그림·결과 판). mapped = 이미 픽셀 좌표인 몸 점.
   *  o: {bone, line, dot, dotColor, dotStroke, marks, minV, alpha, dash, headFill, dotIds} */
  function figure(ctx, mapped, o) {
    o = o || {};
    if (!mapped) return null;
    const minV = o.minV == null ? 0.2 : o.minV;
    const v = (i) => vis(mapped[i], minV) ? mapped[i] : null;
    const mid = (a, b) => (a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a || b || null);
    const sh = mid(v(11), v(12));
    const earC = mid(v(7), v(8));
    const nose = v(0);
    let headC = earC && nose ? { x: earC.x * 0.6 + nose.x * 0.4, y: earC.y * 0.6 + nose.y * 0.4 } : earC || nose;
    draw(ctx, mapped, { w: 1, h: 1, color: o.bone || NAVY, line: o.line || 4, dot: o.dot || 4.5, dotColor: o.dotColor, dotStroke: o.dotStroke, marks: o.marks || {}, minV, alpha: o.alpha, dash: o.dash, noFace: true, dotIds: o.dotIds });
    if (headC && sh) {
      const d = Math.hypot(headC.x - sh.x, headC.y - sh.y) || 10;
      const r = Math.max(4, d * 0.5);
      // 목: 어깨 가운데 → 머리 동그라미 아래쪽
      const ux = (sh.x - headC.x) / d, uy = (sh.y - headC.y) / d;
      ctx.save();
      ctx.globalAlpha = o.alpha == null ? 1 : o.alpha;
      ctx.lineCap = 'round';
      ctx.strokeStyle = o.bone || NAVY;
      ctx.lineWidth = o.line || 4;
      if (o.dash) ctx.setLineDash(o.dash);
      ctx.beginPath(); ctx.moveTo(headC.x + ux * r, headC.y + uy * r); ctx.lineTo(sh.x, sh.y); ctx.stroke();
      ctx.beginPath(); ctx.arc(headC.x, headC.y, r, 0, Math.PI * 2);
      if (o.headFill) { ctx.fillStyle = o.headFill; ctx.fill(); }
      ctx.lineWidth = (o.line || 4) * 0.9;
      ctx.stroke();
      ctx.restore();
      return { head: headC, headR: r };
    }
    return { head: headC, headR: 0 };
  }

  HT.skel = { L, BONES, TONE, draw, drawFit, fit, mapFit, figure, bounds, angle, tilt, arc, ok, vis, arrow, ring, tag };
})();
