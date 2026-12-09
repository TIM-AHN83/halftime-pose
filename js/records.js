/* 하프타임 자세 상담소 — records.js (내 기록)
 * 이 휴대폰에만 남은 기록으로: 최고 타일 2개 → 처음과 지금(몸 점 그림 + 바뀐 숫자 3줄) → 점수 흐름 그래프 → 모든 기록(지우기·카드 다시 만들기)
 * 2026-12-08 A+C 디자인(S6)
 * 사진·영상은 저장하지 않는다. 기록에는 숫자와 몸 점 좌표(keyframe.pose)만 있다.
 */
(function () {
  'use strict';
  const HT = window.HT;
  const h = HT.h;
  let filter = 'all';

  const DRILL_NAME = { photo: '사진 한 장', hold: '버티기', move: '옆으로 움직이기', live: '실시간 코치' };
  // stance-analyzer.js 가 HT.stanceAnalyzer.METRICS 를 주면 그것을 쓴다(이름·단위·좋은 쪽)
  const FALLBACK = {
    knee: { label: '무릎 각도', unit: '°' },
    hip: { label: '엉덩이 각도', unit: '°' },
    trunk: { label: '상체 기울기', unit: '°' },
    shin: { label: '정강이 기울기', unit: '°' },
    parallel: { label: '상체·정강이 차이', unit: '°', better: 'lower' },
    width: { label: '발 너비(어깨의 배)', unit: '배' },
    valgus: { label: '무릎 모임', unit: '°', better: 'lower' },
    hold: { label: '버틴 시간', unit: '초', better: 'higher' },
    lowRatio: { label: '낮은 자세 유지', unit: '%', better: 'higher' },
    bob: { label: '위아래 흔들림', unit: '%', better: 'lower' },
  };
  function metricDefs() { return (HT.stanceAnalyzer && HT.stanceAnalyzer.METRICS) || FALLBACK; }
  function fmt(v, unit) {
    if (v == null || isNaN(v)) return '-';
    const n = unit === '배' ? (Math.round(v * 10) / 10).toFixed(1) : Math.round(v);
    return n + (unit || '');
  }

  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  function poseCanvas(entry, w, hgt) {
    const cv = h('canvas', { class: 'rec-pose', width: Math.round(w * dpr()), height: Math.round(hgt * dpr()), style: { width: w + 'px', height: hgt + 'px' }, 'aria-hidden': 'true' });
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr(), 0, 0, dpr(), 0, 0);
    ctx.fillStyle = '#FAF3E4';
    ctx.fillRect(0, 0, w, hgt);
    ctx.strokeStyle = 'rgba(38,51,91,.14)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(8, hgt - 12); ctx.lineTo(w - 8, hgt - 12); ctx.stroke();
    const kf = entry && entry.keyframe;
    if (kf && kf.pose && HT.coach) {
      HT.coach.fig(ctx, kf.pose, kf.aspect || 1, { x: 0, y: 4, w, h: hgt - 14, pad: 0.12 }, { theme: 'light', line: Math.max(3, w * 0.03), dot: Math.max(2.8, w * 0.028), marks: kf.marks || {} });
    } else if (kf && kf.pose && HT.skel) {
      HT.skel.drawFit(ctx, kf.pose, { w, h: hgt - 6, pad: 0.1, aspect: kf.aspect || 1 }, { line: Math.max(2, w * 0.022), dot: Math.max(2.5, w * 0.024), marks: kf.marks || {}, minV: 0.2 });
    } else {
      ctx.fillStyle = '#70583C'; ctx.font = '700 12px "Noto Sans KR", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('그림 없음', w / 2, hgt / 2);
    }
    return cv;
  }

  /** 최고 타일 2개 */
  function summary(root, stance, lifts, s) {
    const tile = (icon, title, big, unit, sub) => h('div', { class: 'card rec-sum' },
      h('div', { class: 'rec-sum-title' }, h('span', { class: 'ic-wrap', html: HT.icon(icon, 20) }), h('strong', { class: 'li-title' }, title)),
      h('div', { class: 'stat-value' }, String(big || 0), h('small', null, unit)),
      h('p', { class: 'muted small' }, sub));
    const lastLift = lifts[0];
    const surf = lastLift && lastLift.surfaces ? ['right', 'left', 'thigh'].filter((k) => lastLift.surfaces[k]).map((k) => ({ left: '왼발', right: '오른발', thigh: '허벅지' }[k] + ' ' + lastLift.surfaces[k])).join(' · ') : '';
    root.appendChild(h('div', { class: 'grid2' },
      tile('stance', '기본 자세 최고', s.stanceBest, '점', stance.length ? '점검 ' + stance.length + '번' : '아직 점검 전이에요'),
      tile('ball', '리프팅 최고', s.liftBest, '개', lifts.length ? (surf || '기록 ' + lifts.length + '번') : '아직 기록 전이에요')));
  }

  /** 처음과 지금: 두 그림 사이 화살표 + 바뀐 숫자 3줄 */
  function compare(root, stance) {
    const withPose = stance.filter((e) => e.keyframe && e.keyframe.pose);
    if (withPose.length < 2) {
      root.appendChild(h('section', { class: 'card' },
        h('h2', null, '처음과 지금'),
        h('p', { class: 'muted' }, withPose.length ? '한 번 더 점검하면 처음 자세와 지금 자세를 나란히 보여 줘요.' : '기본 자세를 두 번 이상 점검하면 처음과 지금을 몸 점 그림으로 나란히 비교해 줘요.'),
        h('button', { class: 'btn btn-primary btn-block', type: 'button', on: { click: () => HT.go('stance') } }, '기본 자세 점검하기')));
      return;
    }
    const first = withPose[withPose.length - 1], last = withPose[0];
    const defs = metricDefs();
    const keys = Object.keys(defs).filter((k) => first.metrics && last.metrics && first.metrics[k] != null && last.metrics[k] != null);
    const rows = keys.map((k) => {
      const d = defs[k];
      const a = first.metrics[k], b = last.metrics[k];
      let better = null;
      if (d.better === 'higher') better = b > a;
      else if (d.better === 'lower') better = b < a;
      else if (d.range) { const mid = (d.range[0] + d.range[1]) / 2; better = Math.abs(b - mid) < Math.abs(a - mid); }
      const same = Math.abs(b - a) < (d.unit === '배' ? 0.05 : 1.5);
      const rank = same ? 2 : better === true ? 0 : 1;
      return { rank, el: h('div', { class: 'rec-change' },
        h('span', { class: 'rec-change-label' }, d.label),
        h('span', { class: 'rec-change-val num' }, fmt(a, d.unit), h('span', { class: 'rec-change-arrow', 'aria-label': '에서' }, '→'), fmt(b, d.unit)),
        same ? h('span', { class: 'badge soft' }, '비슷해요') : better === true ? h('span', { class: 'badge good' }, '좋아졌어요') : better === false ? h('span', { class: 'badge soft' }, '다시 보기') : h('span', { class: 'badge soft' }, '바뀜')) };
    }).sort((x, y) => x.rank - y.rank).slice(0, 3).map((r) => r.el);
    const diff = last.score - first.score;
    root.appendChild(h('section', { class: 'card' },
      h('div', { class: 'row-between' }, h('h2', null, '처음과 지금'), h('span', { class: 'badge' }, (diff >= 0 ? '+' : '') + diff + '점')),
      h('div', { class: 'rec-compare' },
        h('figure', null, poseCanvas(first, 128, 168), h('figcaption', null, h('strong', null, '처음 ' + first.score + '점'), h('span', { class: 'muted small' }, HT.fmtDate(first.ts) + ' · ' + (DRILL_NAME[first.drill] || '')))),
        h('span', { class: 'rec-compare-arrow', 'aria-hidden': 'true', html: HT.icon('next', 26) }),
        h('figure', null, poseCanvas(last, 128, 168), h('figcaption', null, h('strong', null, '지금 ' + last.score + '점'), h('span', { class: 'muted small' }, HT.fmtDate(last.ts) + ' · ' + (DRILL_NAME[last.drill] || ''))))),
      rows.length ? h('div', { class: 'rec-changes' }, rows) : null,
      h('p', { class: 'muted small' }, '같은 방향(옆 또는 앞)에서 같은 거리로 찍을수록 비교가 정확해요.')));
  }

  /** 점수 흐름 그래프(최근 12번) */
  function trend(root, stance, lifts) {
    const has = { stance: stance.length >= 2, lift: lifts.length >= 2 };
    if (!has.stance && !has.lift) return;
    let kind = has.stance ? 'stance' : 'lift';
    const title = h('h2', null, '');
    const cv = h('canvas', { class: 'rec-chart', role: 'img' });
    let right;
    if (has.stance && has.lift) {
      right = h('div', { class: 'seg seg-sm', role: 'tablist', 'aria-label': '흐름 고르기' });
      [['stance', '기본 자세'], ['lift', '리프팅']].forEach(([k, label]) => {
        const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(kind === k), class: kind === k ? 'on' : '' }, label);
        b.addEventListener('click', () => { kind = k; HT.$$('button', right).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); }); draw(); });
        right.appendChild(b);
      });
    } else right = h('span', { class: 'badge soft' }, kind === 'stance' ? '기본 자세' : '리프팅');
    const card = h('section', { class: 'card rec-trend' }, h('div', { class: 'row-between' }, title, right), h('div', { class: 'rec-chart-box' }, cv));
    root.appendChild(card);
    function draw() {
      if (!cv.isConnected) return;
      const list = (kind === 'stance' ? stance : lifts).slice(0, 12).reverse();
      const vals = list.map((e) => (kind === 'stance' ? e.score : e.count) || 0);
      title.textContent = kind === 'stance' ? '점수 흐름' : '연속 개수 흐름';
      const unit = kind === 'stance' ? '점' : '개';
      cv.setAttribute('aria-label', '최근 ' + vals.length + '번: ' + vals.map((v) => v + unit).join(', '));
      const W = Math.max(240, cv.parentElement.clientWidth || 300), H = 150;
      cv.width = Math.round(W * dpr()); cv.height = Math.round(H * dpr()); cv.style.width = W + 'px'; cv.style.height = H + 'px';
      const ctx = cv.getContext('2d');
      ctx.setTransform(dpr(), 0, 0, dpr(), 0, 0);
      ctx.clearRect(0, 0, W, H);
      const pad = { l: 30, r: 16, t: 26, b: 22 };
      const max = kind === 'stance' ? 100 : Math.max(10, Math.ceil(Math.max(...vals) / 10) * 10);
      const X = (i) => pad.l + (vals.length === 1 ? 0.5 : i / (vals.length - 1)) * (W - pad.l - pad.r);
      const Y = (v) => pad.t + (1 - v / max) * (H - pad.t - pad.b);
      ctx.font = '700 11px "Noto Sans KR", sans-serif';
      ctx.strokeStyle = 'rgba(38,51,91,.12)'; ctx.lineWidth = 1; ctx.fillStyle = '#70583C'; ctx.textAlign = 'right';
      [0, max / 2, max].forEach((v) => { ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(W - pad.r, Y(v)); ctx.stroke(); ctx.fillText(String(v), pad.l - 6, Y(v) + 4); });
      ctx.strokeStyle = '#26335B'; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath(); vals.forEach((v, i) => (i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v)))); ctx.stroke();
      vals.forEach((v, i) => { ctx.beginPath(); ctx.arc(X(i), Y(v), i === vals.length - 1 ? 5.5 : 3.5, 0, Math.PI * 2); ctx.fillStyle = i === vals.length - 1 ? '#F2A446' : '#26335B'; ctx.fill(); if (i === vals.length - 1) { ctx.strokeStyle = '#26335B'; ctx.lineWidth = 1.5; ctx.stroke(); } });
      // 최고 표시(주황 알약)
      let bi = 0; vals.forEach((v, i) => { if (v >= vals[bi]) bi = i; });
      if (HT.skel && HT.skel.tag) HT.skel.tag(ctx, X(bi), Y(vals[bi]) - 16, vals[bi] + unit + ' 최고', { font: 12, bg: '#F2A446', fg: '#26335B', align: 'center', bounds: { w: W, h: H } });
      ctx.fillStyle = '#70583C'; ctx.font = '700 11px "Noto Sans KR", sans-serif';
      const md = (e) => { const d = new Date(e.ts); return (d.getMonth() + 1) + '/' + d.getDate(); };
      ctx.textAlign = 'left'; ctx.fillText(md(list[0]), pad.l - 4, H - 5);
      ctx.textAlign = 'right'; ctx.fillText(md(list[list.length - 1]), W - pad.r + 6, H - 5);
    }
    requestAnimationFrame(draw);
  }

  function entryRow(e, openId) {
    const isStance = e.kind === 'stance';
    const title = isStance ? '기본 자세 ' + e.score + '점' : '리프팅 ' + e.count + '개 연속';
    const sub = HT.fmtDate(e.ts) + ' ' + HT.fmtTime(e.ts) + ' · ' + (isStance ? (DRILL_NAME[e.drill] || '점검') + (e.view === 'front' ? ' · 앞에서' : e.view === 'side' ? ' · 옆에서' : '') : (e.score ? '차는 자세 ' + e.score + '점' : '리프팅'));
    const det = h('details', { class: 'rec-item', open: openId === e.id || undefined });
    det.appendChild(h('summary', null,
      h('span', { class: 'list-ic', html: HT.icon(isStance ? 'stance' : 'ball', 22) }),
      h('span', { class: 'grow' }, h('span', { class: 'li-title' }, title + (e.newBest ? ' · 최고!' : '')), h('span', { class: 'muted small' }, sub)),
      h('span', { class: 'ic-wrap chev', html: HT.icon('next', 18) })));
    const body = h('div', { class: 'rec-body' });
    det.appendChild(body);
    det.addEventListener('toggle', () => {
      if (!det.open || body.childElementCount) return;
      const defs = metricDefs();
      const mrows = isStance && e.metrics ? Object.keys(defs).filter((k) => e.metrics[k] != null).map((k) => h('tr', null, h('th', null, defs[k].label), h('td', { class: 'num' }, fmt(e.metrics[k], defs[k].unit)), h('td', { class: 'muted small' }, defs[k].range ? '목표 ' + defs[k].range[0] + '~' + defs[k].range[1] + (defs[k].unit || '') : ''))) : [];
      if (!isStance) {
        if (e.weakCount != null) mrows.push(h('tr', null, h('th', null, '약한 발 연속'), h('td', { class: 'num' }, e.weakCount + '개'), h('td')));
        if (e.surfaces) mrows.push(h('tr', null, h('th', null, '닿은 곳'), h('td', { colspan: '2' }, ['left', 'right', 'thigh', 'head', 'chest'].filter((k) => e.surfaces[k]).map((k) => ({ left: '왼발', right: '오른발', thigh: '허벅지', head: '머리', chest: '가슴' }[k] + ' ' + e.surfaces[k])).join(' · '))));
      }
      body.append(
        h('div', { class: 'rec-body-row' }, poseCanvas(e, 110, 140),
          h('div', { class: 'grow', style: 'min-width:0' },
            e.tip ? h('p', { class: 'small' }, h('strong', null, '고칠 점 '), e.tip) : null,
            e.praise ? h('p', { class: 'small muted' }, h('strong', null, '잘한 점 '), e.praise) : null,
            mrows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'info-table' }, h('tbody', null, mrows))) : null)),
        h('div', { class: 'row' },
          h('button', { class: 'btn btn-secondary btn-sm', type: 'button', on: { click: () => shareEntry(e) } }, h('span', { html: HT.icon('share', 18) }), '결과 카드'),
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', on: { click: () => confirmRemove(e) } }, h('span', { html: HT.icon('trash', 18) }), '지우기'))
      );
    });
    return det;
  }

  function shareEntry(e) {
    if (!HT.share) return;
    if (e.kind === 'stance') {
      const defs = metricDefs();
      const chips = Object.keys(defs).filter((k) => e.metrics && e.metrics[k] != null).slice(0, 3).map((k) => defs[k].label + ' ' + fmt(e.metrics[k], defs[k].unit));
      HT.share.result({ kind: 'stance', title: '기본 자세 점검', big: e.score, bigUnit: '점', bigLabel: '기본 자세 점수', chips, lines: [e.praise ? '잘했어요: ' + e.praise : '오늘도 점검 완료!', e.tip ? '다음 목표: ' + e.tip : ''].filter(Boolean), pose: e.keyframe && e.keyframe.pose, aspect: e.keyframe && e.keyframe.aspect, marks: e.keyframe && e.keyframe.marks });
    } else {
      HT.share.result({ kind: 'lift', title: '리프팅 점검', big: e.count, bigUnit: '개', bigLabel: '연속 리프팅', chips: [e.score ? '차는 자세 ' + e.score + '점' : null].filter(Boolean), lines: [e.praise ? '잘했어요: ' + e.praise : '오늘도 연습 완료!', e.tip ? '다음 목표: ' + e.tip : ''].filter(Boolean), pose: e.keyframe && e.keyframe.pose, aspect: e.keyframe && e.keyframe.aspect, ball: e.keyframe && e.keyframe.ball });
    }
  }

  function confirmRemove(e) {
    HT.ui.sheet({
      title: '이 기록을 지울까요?',
      body: h('p', { class: 'muted' }, HT.fmtDate(e.ts) + ' 기록이 지워져요. 되돌릴 수 없어요. (최고 기록 숫자는 그대로 남아요)'),
      actions: [{ label: '그대로 두기', kind: 'secondary' }, { label: '지우기', kind: 'danger', fn: () => { HT.history.remove(e.id); HT.ui.toast('지웠어요'); HT.go('records'); } }],
    });
  }

  HT.screens.register('records', {
    nav: 'records',
    mount(root, params) {
      const s = HT.stats.get();
      const all = HT.history.list().filter((e) => e.kind === 'stance' || e.kind === 'lift');
      const stance = all.filter((e) => e.kind === 'stance');
      const lifts = all.filter((e) => e.kind === 'lift');
      root.appendChild(HT.ui.head('내 기록', '기록은 이 휴대폰에만 저장돼요. 사진·영상은 남기지 않고 숫자와 몸 점만 남겨요.'));
      summary(root, stance, lifts, s);
      compare(root, stance);
      trend(root, stance, lifts);
      const list = h('section', { class: 'card flat' },
        h('div', { class: 'row-between' }, h('h2', null, '모든 기록'), h('span', { class: 'muted small' }, all.length + '개')),
        h('div', { class: 'seg', role: 'tablist' }, [['all', '전체'], ['stance', '기본 자세'], ['lift', '리프팅']].map(([k, label]) =>
          h('button', { type: 'button', role: 'tab', 'aria-selected': String(filter === k), class: filter === k ? 'on' : '', on: { click: () => { filter = k; HT.go('records'); } } }, label))));
      if (params && params.focus) filter = 'all';
      const shown = all.filter((e) => filter === 'all' || e.kind === filter);
      if (shown.length) list.appendChild(h('div', { class: 'list' }, shown.slice(0, 60).map((e) => entryRow(e, params && params.focus))));
      else list.appendChild(h('div', { class: 'empty' }, h('p', null, '아직 기록이 없어요. 점검하고 "기록 저장"을 누르면 여기에 쌓여요.')));
      root.appendChild(list);
      root.appendChild(HT.ui.footnote('같은 방향(옆 또는 앞)에서 같은 거리로 찍을수록 비교가 정확해요.'));
      if (params && params.focus) setTimeout(() => { const el = root.querySelector('details[open]'); if (el) try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {} }, 60);
    },
  });
})();
