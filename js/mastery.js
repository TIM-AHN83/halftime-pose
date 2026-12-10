/* 하프타임 자세 상담소 — mastery.js (볼 마스터리 · 매일 연습, 2026-12-10 시안)
 * 하루 5분: 오늘의 3가지 × 2바퀴(동작 40초 + 쉬기 10초)를 그림을 보며 따라 한다. 카메라 분석은 하지 않는다(따라 하기 전용).
 * 그림 = 위에서 내려다본 두 발과 공(시안). 나중에 3D·영상 시범으로 바꿀 자리는 drawScene() 한 곳이다.
 * 저장: HT.store 'mastery' = { days:[날짜…], total, byDrill:{id:n} }  ·  밖에서 쓰는 것: HT.mastery.state(), HT.mastery.thumb(canvas)
 */
(function () {
  'use strict';
  const HT = window.HT;
  const h = HT.h;

  const NAVY = '#26335B', ORANGE = '#F2A446', CREAM = '#FAF3E4', BROWN = '#70583C';
  const WORK = 40, REST = 10, READY = 3;
  const BALL_R = 0.105; // 공 지름이 발 길이와 비슷하게
  const LEVELS = [[1, '처음'], [2, '익숙해지면'], [3, '도전']];

  /* 장면 좌표: 가운데가 (0,0), 오른쪽 +x, 앞(위) -y. 발 = [x, y, 들린 정도 0~1] */
  const DRILLS = [
    { id: 'toe', level: 1, name: '발끝 톡톡', sub: '공 위를 발끝으로 번갈아 톡톡', period: 0.9,
      tips: ['공은 그 자리에 두고 발만 바꿔요', '무릎을 살짝 굽히고 통통 가볍게'],
      kf: [{ t: 0, b: [0, -0.08], L: [-0.18, 0.12, 0], R: [0.045, -0.03, 1] },
           { t: 0.5, b: [0, -0.08], L: [-0.045, -0.03, 1], R: [0.18, 0.12, 0] }] },
    { id: 'tick', level: 1, name: '안쪽 왔다 갔다', sub: '두 발 안쪽으로 공을 주고받기', period: 1.1,
      tips: ['발 안쪽 넓은 곳으로 살살 밀어요', '공이 두 발 사이를 벗어나지 않게'],
      kf: [{ t: 0, b: [-0.06, 0], L: [-0.21, 0.01, 0.15], R: [0.25, 0.02, 0] },
           { t: 0.5, b: [0.06, 0], L: [-0.25, 0.02, 0], R: [0.21, 0.01, 0.15] }] },
    { id: 'roll', level: 1, name: '발바닥 굴리기', sub: '발바닥으로 공을 옆으로 굴려 반대 발로', period: 2.4,
      tips: ['발바닥 가운데로 공 위를 눌러 굴려요', '굴린 발은 공을 넘어 바닥에 내려놓아요'],
      kf: [{ t: 0, b: [0.12, -0.02], L: [-0.2, 0.1, 0], R: [0.12, 0, 1] },
           { t: 0.4, b: [-0.12, -0.02], L: [-0.2, 0.1, 0], R: [-0.03, 0.01, 1] },
           { t: 0.5, b: [-0.12, -0.02], L: [-0.12, 0, 1], R: [0.2, 0.1, 0] },
           { t: 0.9, b: [0.12, -0.02], L: [0.03, 0.01, 1], R: [0.2, 0.1, 0] }] },
    { id: 'pull', level: 2, name: '당겼다 밀기', sub: '발바닥으로 당기고 발등으로 다시 밀기', period: 1.6, mirror: true,
      tips: ['당길 때는 발바닥, 밀 때는 발등(신발 끈)', '디딤발 무릎을 굽혀 균형을 잡아요'],
      kf: [{ t: 0, b: [0.08, -0.2], L: [-0.18, 0.12, 0], R: [0.08, -0.16, 1] },
           { t: 0.35, b: [0.08, 0], L: [-0.18, 0.12, 0], R: [0.08, 0.04, 1] },
           { t: 0.5, b: [0.08, 0], L: [-0.18, 0.12, 0], R: [0.08, 0.14, 0.2] },
           { t: 0.75, b: [0.08, -0.2], L: [-0.18, 0.12, 0], R: [0.08, -0.02, 0.2] }] },
    { id: 'inout', level: 2, name: '안쪽·바깥쪽 터치', sub: '한 발의 안쪽과 바깥쪽으로 번갈아', period: 1.3, mirror: true,
      tips: ['안쪽으로 한 번, 바깥쪽(새끼발가락 쪽)으로 한 번', '공이 발에서 한 뼘 넘게 떨어지지 않게'],
      kf: [{ t: 0, b: [0.16, -0.06], L: [-0.25, 0.12, 0], R: [0.26, 0.01, 0.3] },
           { t: 0.4, b: [0, -0.06], L: [-0.25, 0.12, 0], R: [0.1, 0.01, 0.1] },
           { t: 0.5, b: [0, -0.06], L: [-0.25, 0.12, 0], R: [-0.1, 0.01, 0.5] },
           { t: 0.9, b: [0.16, -0.06], L: [-0.25, 0.12, 0], R: [0.06, 0.01, 0.1] }] },
    { id: 'fb', level: 2, name: '발바닥 앞뒤 굴리기', sub: '발바닥을 공 위에 올리고 앞뒤로', period: 1.0, mirror: true,
      tips: ['발끝부터 뒤꿈치까지 공 위를 지나가요', '몸은 세우고 눈은 앞을 한 번씩 봐요'],
      kf: [{ t: 0, b: [0.05, -0.17], L: [-0.18, 0.12, 0], R: [0.05, -0.13, 1] },
           { t: 0.5, b: [0.05, -0.02], L: [-0.18, 0.12, 0], R: [0.05, 0, 1] }] },
    { id: 'vpull', level: 3, name: 'V자 당기기', sub: '당겨서 반대쪽 앞으로, V 모양으로', period: 2.4,
      tips: ['발바닥으로 당기고 발 안쪽으로 비스듬히 밀어요', '공이 지나간 길이 V 모양이 되게'],
      kf: [{ t: 0, b: [0.1, -0.22], L: [-0.2, 0.1, 0], R: [0.1, -0.18, 1] },
           { t: 0.2, b: [0.03, 0], L: [-0.2, 0.1, 0], R: [0.05, 0.04, 1] },
           { t: 0.3, b: [0.02, -0.02], L: [-0.2, 0.1, 0], R: [0.13, 0.03, 0.2] },
           { t: 0.5, b: [-0.1, -0.22], L: [-0.1, -0.18, 1], R: [0.2, 0.1, 0] },
           { t: 0.7, b: [-0.03, 0], L: [-0.05, 0.04, 1], R: [0.2, 0.1, 0] },
           { t: 0.8, b: [-0.02, -0.02], L: [-0.13, 0.03, 0.2], R: [0.2, 0.1, 0] }] },
    { id: 'step', level: 3, name: '헛다리 짚기', sub: '공은 그대로, 발이 공 앞을 돌아 넘기', period: 1.8,
      tips: ['공을 건드리지 않고 발만 크게 돌아요', '넘은 발에 몸무게를 실어요'],
      kf: [{ t: 0, b: [0, -0.1], L: [-0.18, 0.12, 0], R: [0.18, 0.12, 0] },
           { t: 0.14, b: [0, -0.1], L: [-0.18, 0.12, 0], R: [0.04, 0.01, 0.7] },
           { t: 0.28, b: [0, -0.1], L: [-0.18, 0.12, 0], R: [0.02, -0.25, 1] },
           { t: 0.42, b: [0, -0.1], L: [-0.18, 0.12, 0], R: [0.21, -0.1, 0.5] },
           { t: 0.5, b: [0, -0.1], L: [-0.18, 0.12, 0], R: [0.18, 0.12, 0] },
           { t: 0.64, b: [0, -0.1], L: [-0.04, 0.01, 0.7], R: [0.18, 0.12, 0] },
           { t: 0.78, b: [0, -0.1], L: [-0.02, -0.25, 1], R: [0.18, 0.12, 0] },
           { t: 0.92, b: [0, -0.1], L: [-0.21, -0.1, 0.5], R: [0.18, 0.12, 0] }] },
  ];
  const byId = (id) => DRILLS.find((d) => d.id === id);

  /* ---------------- 그림 ---------------- */
  const ease = (u) => u * u * (3 - 2 * u);
  const mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
  /** 동작의 한 순간(phase 0~1). mirror = 왼발·오른발 바꿔서 */
  function pose(d, phase, mirror) {
    const kf = d.kf;
    phase = ((phase % 1) + 1) % 1;
    let i = kf.length - 1;
    for (let k = 0; k < kf.length; k++) if (kf[k].t <= phase) i = k;
    const a = kf[i], b = kf[(i + 1) % kf.length];
    const t1 = i + 1 < kf.length ? b.t : 1 + kf[0].t;
    const u = ease(HT.clamp((phase - a.t) / Math.max(1e-6, t1 - a.t), 0, 1));
    const s = { b: mix(a.b, b.b, u), L: mix(a.L, b.L, u), R: mix(a.R, b.R, u) };
    if (!mirror) return s;
    return { b: [-s.b[0], s.b[1]], L: [-s.R[0], s.R[1], s.R[2]], R: [-s.L[0], s.L[1], s.L[2]] };
  }
  function foot(ctx, p, u, cx, cy, mini) {
    const x = cx + p[0] * u, y = cy + p[1] * u, air = p[2] || 0;
    const len = 0.22 * u * (1 + 0.1 * air), wid = 0.088 * u * (1 + 0.1 * air);
    // 그림자(들릴수록 옅고 멀리)
    ctx.fillStyle = 'rgba(38,51,91,' + (0.16 - 0.08 * air).toFixed(3) + ')';
    ctx.beginPath(); ctx.ellipse(x + air * 0.03 * u, y + air * 0.035 * u, wid * 0.56, len * 0.52, 0, 0, Math.PI * 2); ctx.fill();
    // 신발(앞이 조금 넓은 둥근 모양)
    const r = wid / 2;
    ctx.fillStyle = NAVY;
    ctx.beginPath();
    ctx.moveTo(x - r, y - len / 2 + r);
    ctx.arc(x, y - len / 2 + r, r, Math.PI, 0);
    ctx.lineTo(x + r * 0.86, y + len / 2 - r * 0.86);
    ctx.arc(x, y + len / 2 - r * 0.86, r * 0.86, 0, Math.PI);
    ctx.closePath(); ctx.fill();
    if (air > 0.45) { ctx.strokeStyle = ORANGE; ctx.lineWidth = Math.max(1.5, u * 0.012); ctx.stroke(); }
    if (!mini) { // 발끝 띠
      ctx.strokeStyle = CREAM; ctx.lineWidth = Math.max(1.5, u * 0.012); ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(x - r * 0.55, y - len * 0.2); ctx.lineTo(x + r * 0.55, y - len * 0.2); ctx.stroke();
    }
  }
  function ball(ctx, b, u, cx, cy) {
    const x = cx + b[0] * u, y = cy + b[1] * u, r = BALL_R * u;
    ctx.fillStyle = 'rgba(38,51,91,.16)';
    ctx.beginPath(); ctx.ellipse(x + r * 0.12, y + r * 0.2, r, r * 0.95, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#FFFFFF'; ctx.strokeStyle = NAVY; ctx.lineWidth = Math.max(1.5, u * 0.013);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    // 굴러가는 느낌: 가운데 오각형이 움직인 만큼 돈다
    const ang = (b[0] + b[1]) / BALL_R;
    ctx.fillStyle = NAVY; ctx.beginPath();
    for (let k = 0; k < 5; k++) {
      const a = ang + k * Math.PI * 2 / 5 - Math.PI / 2;
      const px = x + Math.cos(a) * r * 0.42, py = y + Math.sin(a) * r * 0.42;
      if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  }
  /** 한 장면 그리기. opts = { mirror, mini, labels } */
  function drawScene(ctx, W, H, d, phase, opts) {
    opts = opts || {};
    ctx.clearRect(0, 0, W, H);
    const u = Math.min(W / 0.78, H / 0.74), cx = W / 2, cy = H * 0.56;
    if (!opts.mini) { // 바닥 원
      ctx.strokeStyle = 'rgba(38,51,91,.14)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 6]);
      ctx.beginPath(); ctx.arc(cx, cy - 0.02 * u, 0.33 * u, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    // 공이 지나가는 길(주황 점선)
    let minX = 9, maxX = -9, minY = 9, maxY = -9;
    const path = [];
    for (let k = 0; k <= 40; k++) {
      const s = pose(d, k / 40, opts.mirror).b;
      path.push(s); minX = Math.min(minX, s[0]); maxX = Math.max(maxX, s[0]); minY = Math.min(minY, s[1]); maxY = Math.max(maxY, s[1]);
    }
    if (maxX - minX > 0.03 || maxY - minY > 0.03) {
      ctx.strokeStyle = ORANGE; ctx.lineWidth = Math.max(1.5, u * (opts.mini ? 0.02 : 0.012)); ctx.setLineDash(opts.mini ? [3, 3] : [5, 6]); ctx.lineCap = 'round';
      ctx.beginPath(); path.forEach((s, k) => { const x = cx + s[0] * u, y = cy + s[1] * u; if (k) ctx.lineTo(x, y); else ctx.moveTo(x, y); });
      ctx.stroke(); ctx.setLineDash([]);
    }
    const s = pose(d, phase, opts.mirror);
    const feet = [s.L, s.R];
    feet.filter((p) => p[2] < 0.45).forEach((p) => foot(ctx, p, u, cx, cy, opts.mini));
    ball(ctx, s.b, u, cx, cy);
    feet.filter((p) => p[2] >= 0.45).forEach((p) => foot(ctx, p, u, cx, cy, opts.mini));
    if (opts.labels) {
      ctx.fillStyle = BROWN; ctx.font = '800 13px "Noto Sans KR", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('왼발', cx - 0.27 * u, H - 10); ctx.fillText('오른발', cx + 0.27 * u, H - 10);
    }
  }
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);
  function fit(cv, W, H) {
    cv.width = Math.round(W * dpr()); cv.height = Math.round(H * dpr());
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const ctx = cv.getContext('2d'); ctx.setTransform(dpr(), 0, 0, dpr(), 0, 0);
    return ctx;
  }

  /* 화면 안 작은 그림들을 한 번에 돌린다(1초에 약 24번) */
  let minis = [], miniRaf = 0, miniLast = 0;
  function miniLoop(now) {
    miniRaf = requestAnimationFrame(miniLoop);
    if (now - miniLast < 42) return;
    miniLast = now;
    minis = minis.filter((m) => m.cv.isConnected);
    if (!minis.length) { cancelAnimationFrame(miniRaf); miniRaf = 0; return; }
    minis.forEach((m) => drawScene(m.ctx, m.size, m.size, m.d, HT.reducedMotion() ? 0.12 : (now / 1000 / m.d.period) % 1, { mini: true }));
  }
  function miniCanvas(d, size) {
    const cv = h('canvas', { class: 'bm-mini', 'aria-hidden': 'true' });
    const m = { cv, d, size, ctx: fit(cv, size, size) };
    drawScene(m.ctx, size, size, d, 0.12, { mini: true });
    minis.push(m);
    if (!miniRaf) requestAnimationFrame(() => { if (!miniRaf && minis.length) miniRaf = requestAnimationFrame(miniLoop); });
    return cv;
  }

  /* ---------------- 기록 ---------------- */
  const load = () => Object.assign({ days: [], total: 0, byDrill: {} }, HT.store.get('mastery', {}));
  function shift(day, n) { const d = new Date(day + 'T12:00:00'); d.setDate(d.getDate() + n); return HT.today(d); }
  function state() {
    const m = load(), today = HT.today();
    const has = (d) => m.days.indexOf(d) >= 0;
    let streak = 0, d = has(today) ? today : shift(today, -1);
    while (has(d)) { streak++; d = shift(d, -1); }
    return { doneToday: has(today), streak, total: m.total, days: m.days };
  }
  function dayNo() { const d = new Date(); return Math.floor((d - new Date(d.getFullYear(), 0, 0)) / 86400000); }
  /** 오늘의 3가지: 처음 6번까지는 쉬운 동작 2개 + 중간 1개 */
  function todayDrills() {
    const n = dayNo(), lv = (k) => DRILLS.filter((d) => d.level === k);
    const a = lv(1), b = lv(2), c = lv(3);
    const third = load().total < 6 ? a[(n + 1) % a.length] : c[n % c.length];
    return [a[n % a.length], b[n % b.length], third];
  }
  function weekDots(days) {
    const now = new Date(), mon = new Date(now); mon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const today = HT.today();
    return h('div', { class: 'week-dots', role: 'img', 'aria-label': '이번 주 연습한 날' }, ['월', '화', '수', '목', '금', '토', '일'].map((label, i) => {
      const d = new Date(mon); d.setDate(mon.getDate() + i);
      const key = HT.today(d), on = days.indexOf(key) >= 0;
      return h('div', { class: 'week-dot' + (on ? ' on' : '') + (key === today ? ' today' : '') }, h('i', { html: on ? HT.icon('check', 16) : '' }), h('span', null, label));
    }));
  }

  /* ---------------- 따라 하기 ---------------- */
  let stopPlayer = null;
  function player(root, list, daily) {
    root.innerHTML = '';
    minis = [];
    const speed = HT.mastery._speed || 1;
    let idx = 0, phase = 'ready', left = READY, paused = false, raf = 0, last = 0, clock = 0, lastSec = -1, lastBeat = -1, wake = null;

    const stepEl = h('span', { class: 'bm-step' });
    const nameEl = h('h1', { class: 'bm-name' });
    const subEl = h('p', { class: 'bm-sub' });
    const cv = h('canvas', { class: 'bm-stage-cv', role: 'img' });
    const footEl = h('span', { class: 'badge bm-foot' });
    const numEl = h('strong', { class: 'bm-time num' });
    const labelEl = h('span', { class: 'bm-time-label' });
    const bar = h('div', { class: 'progress-fill' });
    const tipsEl = h('ol', { class: 'bm-tips' });
    const pauseBtn = h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => { paused = !paused; HT.audio.play('tap'); paint(true); } } });
    const skipBtn = h('button', { class: 'btn btn-ghost', type: 'button', on: { click: () => { HT.audio.play('tap'); next(); } } }, '넘어가기');
    const stage = h('div', { class: 'bm-stage' }, cv, footEl);

    root.appendChild(h('div', { class: 'bm-top' },
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', on: { click: () => { HT.audio.play('tap'); HT.go('mastery'); } } }, h('span', { html: HT.icon('x', 18) }), '그만하기'),
      stepEl));
    root.appendChild(h('div', { class: 'bm-head' }, nameEl, subEl));
    root.appendChild(stage);
    root.appendChild(h('div', { class: 'bm-timer' },
      h('div', { class: 'bm-time-row' }, numEl, labelEl),
      h('div', { class: 'progress', 'aria-hidden': 'true' }, bar)));
    root.appendChild(h('div', { class: 'bm-actions' }, pauseBtn, skipBtn));
    root.appendChild(h('section', { class: 'card bm-tip-card' }, h('span', { class: 'bm-tip-title' }, '이렇게 해요'), tipsEl));

    let ctx = null, SW = 0;
    const SH = 250;
    function size() { SW = Math.max(240, Math.min(520, stage.clientWidth || 320)); ctx = fit(cv, SW, SH); }
    const cur = () => list[idx];
    const shown = () => (phase === 'rest' ? list[idx + 1] : cur());
    function paint(textOnly) {
      const d = shown(), total = phase === 'work' ? WORK : phase === 'rest' ? REST : READY;
      const mirror = phase === 'work' && d.mirror && left <= WORK / 2;
      if (textOnly !== false) {
        stepEl.textContent = (Math.min(idx + (phase === 'rest' ? 2 : 1), list.length)) + ' / ' + list.length;
        nameEl.textContent = phase === 'rest' ? '잠깐 쉬어요' : d.name;
        subEl.textContent = phase === 'rest' ? '다음 동작: ' + d.name : d.sub;
        labelEl.textContent = phase === 'ready' ? '준비' : phase === 'rest' ? '초 쉬기' : '초 남음';
        tipsEl.innerHTML = '';
        d.tips.forEach((t) => tipsEl.appendChild(h('li', null, t)));
        pauseBtn.innerHTML = '';
        pauseBtn.appendChild(h('span', { html: HT.icon(paused ? 'play' : 'pause', 20) }));
        pauseBtn.appendChild(document.createTextNode(paused ? '계속하기' : '잠깐 멈춤'));
        footEl.style.display = d.mirror && phase === 'work' ? '' : 'none';
        cv.setAttribute('aria-label', d.name + ' 따라 하기 그림: ' + d.sub);
      }
      footEl.textContent = mirror ? '왼발 차례' : '오른발 차례';
      numEl.textContent = String(Math.max(0, Math.ceil(left)));
      bar.style.width = (HT.clamp(1 - left / total, 0, 1) * 100).toFixed(1) + '%';
      if (ctx) drawScene(ctx, SW, SH, d, HT.reducedMotion() ? Math.floor(clock / 0.7) * 0.25 : clock / d.period, { mirror, labels: true });
    }
    function next() {
      if (phase === 'ready') { phase = 'work'; left = WORK; }
      else if (phase === 'work') {
        const m = load(); m.byDrill[cur().id] = (m.byDrill[cur().id] || 0) + 1; HT.store.set('mastery', m);
        if (idx + 1 >= list.length) return finish();
        phase = 'rest'; left = REST; HT.audio.play('ding');
      } else { idx++; phase = 'work'; left = WORK; HT.audio.play('whoosh'); }
      lastSec = -1; clock = 0; lastBeat = -1;
      paint(true);
    }
    function frame(now) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.1, (now - (last || now)) / 1000) * speed;
      last = now;
      if (paused) return;
      const before = left;
      left -= dt; clock += dt;
      const d = shown();
      if (phase === 'work') {
        if (d.mirror && before > WORK / 2 && left <= WORK / 2) { HT.audio.play('whoosh'); clock = 0; lastBeat = -1; }
        const beat = Math.floor(clock / (d.period / 2));
        if (beat !== lastBeat) { lastBeat = beat; if (speed === 1) HT.audio.play('tick'); }
      }
      const sec = Math.ceil(left);
      if (sec !== lastSec) {
        lastSec = sec;
        if (sec > 0 && sec <= 3 && speed === 1) HT.audio.play('count');
      }
      if (left <= 0) return next();
      paint(false);
    }
    function finish() {
      stop();
      const before = state();
      const m = load(), today = HT.today();
      m.total += 1;
      if (daily && m.days.indexOf(today) < 0) m.days = [today].concat(m.days).slice(0, 400);
      HT.store.set('mastery', m);
      if (daily && !before.doneToday) HT.progress.record({ kind: 'stars', n: 1, reason: 'mastery' });
      HT.audio.play('fanfare');
      done(root, daily, list);
    }
    function onVis() { if (document.hidden && !paused) { paused = true; paint(true); } }
    function stop() {
      cancelAnimationFrame(raf); raf = 0;
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('resize', onSize);
      if (wake) { try { wake.release(); } catch (e) { /* 무시 */ } wake = null; }
      stopPlayer = null;
    }
    function onSize() { size(); paint(false); }
    stopPlayer = stop;
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('resize', onSize);
    try { if (navigator.wakeLock) navigator.wakeLock.request('screen').then((w) => { if (stopPlayer === stop) wake = w; else w.release(); }).catch(() => {}); } catch (e) { /* 무시 */ }
    requestAnimationFrame(() => { size(); paint(true); raf = requestAnimationFrame(frame); });
  }

  function done(root, daily, list) {
    root.innerHTML = '';
    const st = state();
    root.appendChild(h('section', { class: 'card bm-done' },
      h('span', { class: 'badge' }, daily ? '오늘 연습 끝' : '연습 끝'),
      h('h1', null, daily ? '오늘도 공이랑 한 뼘 더 친해졌어요' : list[0].name + ', 한 번 해냈어요'),
      daily ? h('div', { class: 'bm-streak' }, h('strong', { class: 'num' }, String(st.streak)), h('span', null, '일 연속')) : null,
      daily ? weekDots(st.days) : null,
      h('p', { class: 'muted' }, daily ? '내일은 다른 세 가지가 기다려요.' : '오늘의 3가지도 이어서 해 볼까요?'),
      h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'button', on: { click: () => { HT.audio.play('tap'); HT.go(daily ? 'home' : 'mastery'); } } }, daily ? '홈으로' : '볼 마스터리로'),
      h('button', { class: 'btn btn-ghost btn-block', type: 'button', on: { click: () => { HT.audio.play('tap'); player(root, list, daily); } } }, '한 번 더 하기')));
    root.appendChild(h('p', { class: 'footnote' }, '따라 하기 연습이에요. 미끄럽지 않은 바닥에서, 주변을 치우고 해요.'));
  }

  /* ---------------- 처음 화면 ---------------- */
  const WHY = {
    player: '공을 자주 만질수록 발이 공을 기억해요. 그러면 경기에서 공 대신 앞을 볼 수 있어요.',
    parent: '하루 5분이면 공을 수백 번 만져요. "잘했어"보다 "어제보다 부드럽네"처럼 달라진 점을 말해 주세요.',
  };
  let level = 1, whyTab = 'player';
  function row(d, onClick) {
    return h('button', { class: 'bm-row', type: 'button', on: { click: onClick } },
      h('span', { class: 'bm-thumb' }, miniCanvas(d, 56)),
      h('span', { class: 'bm-row-text' }, h('strong', null, d.name), h('span', null, d.sub)),
      h('span', { class: 'ic-wrap bm-chev', html: HT.icon('next', 20) }));
  }
  function main(root) {
    const st = state(), picks = todayDrills();
    root.appendChild(h('div', { class: 'page-head' },
      h('h1', null, '볼 마스터리'),
      h('p', null, '하루 5분, 그림을 보며 따라 하는 발 연습')));

    root.appendChild(h('section', { class: 'card bm-today' },
      h('div', { class: 'bm-today-head' },
        h('h2', null, '오늘의 3가지'),
        h('span', { class: 'badge' + (st.doneToday ? ' good' : st.streak ? '' : ' soft') }, st.doneToday ? '오늘 완료' : st.streak ? st.streak + '일 연속' : '약 5분')),
      weekDots(st.days),
      h('div', { class: 'bm-list' }, picks.map((d) => row(d, () => { HT.audio.play('tap'); player(root, [d], false); }))),
      h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'button', on: { click: () => { HT.audio.play('tap'); player(root, picks.concat(picks), true); } } },
        h('span', { html: HT.icon('play', 22) }), st.doneToday ? '한 번 더 하기' : '오늘 연습 시작'),
      h('p', { class: 'muted small center' }, '세 가지를 두 바퀴 · 40초 하고 10초 쉬어요')));

    const listBox = h('div', { class: 'bm-list' });
    const paintList = () => {
      listBox.innerHTML = '';
      DRILLS.filter((d) => d.level === level).forEach((d) => listBox.appendChild(row(d, () => { HT.audio.play('tap'); player(root, [d], false); })));
    };
    const seg = h('div', { class: 'seg', role: 'tablist', 'aria-label': '동작 단계' });
    LEVELS.forEach(([k, label]) => {
      const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(level === k), class: level === k ? 'on' : '' }, label);
      b.addEventListener('click', () => {
        level = k; HT.audio.play('tap');
        HT.$$('button', seg).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
        paintList();
      });
      seg.appendChild(b);
    });
    paintList();
    root.appendChild(h('p', { class: 'sec-label' }, '모든 동작 · 하나만 골라 40초'));
    root.appendChild(h('section', { class: 'card bm-all' }, seg, listBox));

    const whyLine = h('p', { class: 'coach-note-text' }, WHY[whyTab]);
    const whySeg = h('div', { class: 'seg seg-sm', role: 'tablist', 'aria-label': '누구 시선으로' });
    [['player', '선수라면?'], ['parent', '부모라면?']].forEach(([k, label]) => {
      const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(whyTab === k), class: whyTab === k ? 'on' : '' }, label);
      b.addEventListener('click', () => {
        whyTab = k;
        HT.$$('button', whySeg).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
        whyLine.textContent = WHY[k];
      });
      whySeg.appendChild(b);
    });
    root.appendChild(h('section', { class: 'card coach-note', 'aria-label': '코치 노트' },
      h('div', { class: 'coach-note-head' }, h('h2', null, '코치 노트 · 왜 매일 공을 만질까요?')), whySeg, whyLine));

    root.appendChild(h('p', { class: 'footnote' }, '따라 하기 그림은 시안이에요. 곧 영상 시범으로 바꿀 예정이에요. 미끄럽지 않은 바닥에서, 주변을 치우고 해요.'));
  }

  HT.screens.register('mastery', {
    nav: 'mastery',
    mount(root, params) {
      minis = [];
      const one = params && params.drill && byId(params.drill);
      if (one) player(root, [one], false);
      else if (params && params.start) { const p = todayDrills(); player(root, p.concat(p), true); }
      else main(root);
    },
    unmount() { if (stopPlayer) stopPlayer(); minis = []; },
  });

  HT.mastery = {
    state,
    drills: DRILLS,
    /** 홈 메뉴용 작은 그림 */
    thumb(size) { return miniCanvas(todayDrills()[0], size || 56); },
    _speed: 1, // 시험할 때만 바꾼다
  };
})();
