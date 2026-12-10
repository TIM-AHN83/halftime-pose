/* 하프타임 자세 상담소 — stance.js  (화면 'stance': 기본 자세 점검)
 * 시작 → [실시간 코치 | 사진 한 장 | 영상(버티기·옆으로 움직이기) | 시범 선수] → 결과(점수·잘한 점 1·고칠 점 1·부모님용 자세히) → 기록 저장·결과 카드
 * 사진·영상·카메라 화면은 이 기기 안에서만 분석하고 저장하지 않는다. 기록에는 숫자와 몸 점 좌표만 남긴다.
 *   HT.go('stance', { mode:'live'|'photo'|'video', demo:'A'..'E'|'H1'|'H2'|'M1'..'M4'|'LIVE' })
 *   HT.stance.test.* — 점검용 훅(시범 데이터로 실제 저장 흐름 확인)
 */
(function () {
  'use strict';
  const HT = window.HT;
  const h = HT.h;
  const AN = () => HT.stanceAnalyzer;
  const SIM = () => HT.stanceSim;
  let S = null;
  let GEN = 0;

  const DRILL_NAME = { photo: '사진 한 장', hold: '버티기', move: '옆으로 움직이기', live: '실시간 코치' };
  const STATUS_WORD = { good: '좋아요', ok: '조금만 더', fix: '이것부터', na: '못 봤어요' };
  const CONF_WORD = { high: '잘 보였어요', mid: '조금 흐려요', low: '잘 안 보였어요' };

  /* ---------- 상태·정리 ---------- */
  function newState(root) { return { root, alive: true, timers: [], rafs: [], urls: [], live: null, ac: null, media: [], lastPhoto: null, target: 3, facing: 'user' }; }
  function stopAll() {
    GEN++;
    if (!S) return;
    S.timers.forEach(clearTimeout); S.timers = [];
    S.rafs.forEach(cancelAnimationFrame); S.rafs = [];
    if (S.live) { try { S.live.stop(); } catch (e) {} S.live = null; }
    if (S.ac) { try { S.ac.abort(); } catch (e) {} S.ac = null; }
    S.media.forEach((v) => { try { v.pause(); v.removeAttribute('src'); v.srcObject = null; v.load(); } catch (e) {} }); S.media = [];
    S.urls.forEach((u) => { try { URL.revokeObjectURL(u); } catch (e) {} }); S.urls = [];
    if (S.onResize) { window.removeEventListener('resize', S.onResize); S.onResize = null; }
    if (S.onVis) { document.removeEventListener('visibilitychange', S.onVis); S.onVis = null; }
    document.body.classList.remove('live-mode');
    hush();
  }
  /* ---------- 말로 들려주기(실시간 코치) ---------- */
  let voiceKo = null;
  function pickVoice() {
    try {
      const vs = window.speechSynthesis.getVoices() || [];
      voiceKo = vs.find((v) => /^ko(-|_)?/i.test(v.lang)) || null;
    } catch (e) { voiceKo = null; }
  }
  if ('speechSynthesis' in window) { pickVoice(); try { window.speechSynthesis.addEventListener('voiceschanged', pickVoice); } catch (e) {} }
  function speak(text) {
    if (!text || !('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') return false;
    if (HT.audio && HT.audio.enabled && !HT.audio.enabled()) return false;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR'; u.rate = 1.0; u.pitch = 1.0;
      if (voiceKo) u.voice = voiceKo;
      window.speechSynthesis.speak(u);
      return true;
    } catch (e) { return false; }
  }
  function hush() { try { if ('speechSynthesis' in window) window.speechSynthesis.cancel(); } catch (e) {} }
  function later(fn, ms) {
    const g = GEN;
    const id = setTimeout(() => { if (g === GEN && S && S.alive) fn(); }, ms);
    if (S) S.timers.push(id);
    return id;
  }
  function raf(fn) {
    const g = GEN;
    const id = requestAnimationFrame((t) => { if (g === GEN && S && S.alive) fn(t); });
    if (S) S.rafs.push(id);
    if (S && S.rafs.length > 50) S.rafs = S.rafs.slice(-20);
    return id;
  }
  function clear() { stopAll(); S.root.innerHTML = ''; window.scrollTo(0, 0); }
  /** 시간 배열(오름차순)에서 tt와 가장 가까운 칸(빠진 장면이 있어도 맞게) */
  function nearestIdx(arr, tt) {
    let lo = 0, hi = arr.length - 1;
    if (hi < 0) return 0;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (arr[mid] < tt) lo = mid; else hi = mid; }
    return Math.abs(arr[lo] - tt) <= Math.abs(arr[hi] - tt) ? lo : hi;
  }
  function age() { return (HT.profile && HT.profile.get().age) || 9; }
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);

  function head(title, sub, back, extra) {
    return HT.ui.head(title, sub, back === false ? null : back || (() => { clear(); renderStart(); }), extra);
  }

  /* ---------- 그리기 도우미 ---------- */
  function sizeCanvas(cv, cssW, aspect) {
    const w = Math.max(200, Math.round(cssW));
    const hh = Math.round(w / (aspect || 0.5625));
    cv.style.width = w + 'px';
    cv.style.height = hh + 'px';
    cv.width = Math.round(w * dpr());
    cv.height = Math.round(hh * dpr());
    return { w: cv.width, h: cv.height };
  }
  function overlay(ctx, cw, ch, pose, o) {
    if (!pose || !HT.skel) return;
    o = o || {};
    const k = Math.min(cw, ch);
    HT.skel.draw(ctx, pose, { w: cw, h: ch, marks: o.marks || {}, line: Math.max(2.5, k * 0.012), dot: Math.max(3, k * 0.014), minV: 0.3, alpha: o.alpha == null ? 0.95 : o.alpha });
    (o.arcs || []).forEach((a) => {
      const P = (i) => pose[i] && { x: pose[i].x * cw, y: pose[i].y * ch };
      const pa = P(a.a), pb = P(a.b), pc = P(a.c);
      if (pa && pb && pc) HT.skel.arc(ctx, pa, pb, pc, { r: k * 0.07, tone: a.tone, label: a.label, font: Math.max(13, k * 0.04), labelGap: k * 0.05, line: Math.max(2, k * 0.008) });
    });
  }
  /** 바른 자세(시범 선수 D·E)를 아이 몸에 맞춰 겹친다: 옆 = 가까운 발목·다리 길이, 앞 = 두 발목 가운데·엉덩이 높이 */
  function ghostPose(userPose, aspect, view, dir) {
    if (!SIM() || !userPose) return null;
    const ideal = SIM().photo(view === 'front' ? 'E' : 'D', { noise: 0 }).pose;
    const ia = SIM().W / SIM().H;
    const U = (i) => ({ x: userPose[i].x * aspect, y: userPose[i].y });
    const G = (i) => ({ x: ideal[i].x * ia, y: ideal[i].y });
    let su, gi, anchorU, anchorG, flip = 1;
    if (view === 'front') {
      const um = { x: (U(27).x + U(28).x) / 2, y: (U(27).y + U(28).y) / 2 }, gm = { x: (G(27).x + G(28).x) / 2, y: (G(27).y + G(28).y) / 2 };
      const uh = um.y - (U(23).y + U(24).y) / 2, gh = gm.y - (G(23).y + G(24).y) / 2;
      su = uh / (gh || 1); anchorU = um; anchorG = gm;
    } else {
      const vsum = (ids) => ids.reduce((s, i) => s + (userPose[i].v == null ? 1 : userPose[i].v), 0);
      const right = vsum([24, 26, 28]) >= vsum([23, 25, 27]);
      const [hp, an] = right ? [24, 28] : [23, 27];
      const ul = Math.hypot(U(hp).x - U(an).x, U(hp).y - U(an).y), gl = Math.hypot(G(24).x - G(28).x, G(24).y - G(28).y);
      su = ul / (gl || 1); anchorU = U(an); anchorG = G(28);
      flip = dir < 0 ? -1 : 1; // 시범 선수는 오른쪽을 봄
    }
    gi = ideal.map((p) => {
      const x = anchorU.x + flip * (p.x * ia - anchorG.x) * su;
      const y = anchorU.y + (p.y - anchorG.y) * su;
      return { x: x / aspect, y, v: p.v };
    });
    return gi;
  }
  function drawGhost(ctx, cw, ch, g) {
    if (!g || !HT.skel) return;
    const k = Math.min(cw, ch);
    HT.skel.draw(ctx, g, { w: cw, h: ch, color: '#38A86B', line: Math.max(3, k * 0.014), dot: false, dash: [k * 0.025, k * 0.018], alpha: 0.85, minV: 0 });
  }
  /** 바른 자세(시범 선수 D 옆 / E 앞). 옆모습에서 아이가 왼쪽을 보면 좌우를 뒤집어 같은 쪽을 보게 한다 */
  function idealFor(view, dir) {
    const id = HT.coach && HT.coach.ideal(view === 'front' ? 'front' : 'side');
    if (!id) return null;
    if (view !== 'front' && dir < 0) return { pose: id.pose.map((p) => (p ? { x: 1 - p.x, y: p.y, v: p.v } : p)), aspect: id.aspect };
    return id;
  }
  /** 고칠 점의 관절 점 색: 지금 = 빨강(이것부터)/주황, 이렇게 = 초록 */
  function fixMarks(fx, tone) {
    const mk = {};
    if (!fx) return mk;
    ((AN().CHECKS[fx.id] || {}).joints || []).forEach((j) => (mk[j] = tone || (fx.status === 'fix' ? 'bad' : 'warn')));
    return mk;
  }
  function setupCanvas(cv, W, H) {
    cv.width = Math.round(W * dpr()); cv.height = Math.round(H * dpr());
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr(), 0, 0, dpr(), 0, 0);
    ctx.clearRect(0, 0, W, H);
    return ctx;
  }
  /** 작은 그림(지금 / 이렇게). fix를 주면 고칠 곳에 동그라미·화살표 */
  function miniFig(pose, aspect, marks, label, tone, fix, dir) {
    const W = 124, H = 144;
    const cv = h('canvas', { class: 'st-mini-cv', 'aria-hidden': 'true' });
    const ctx = setupCanvas(cv, W, H);
    ctx.fillStyle = '#FAF3E4'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = 'rgba(38,51,91,.14)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(10, H - 12); ctx.lineTo(W - 10, H - 12); ctx.stroke();
    if (pose && HT.coach) {
      const m = HT.coach.fig(ctx, pose, aspect, { x: 0, y: 4, w: W, h: H - 14, pad: 0.14 }, { theme: 'light', line: 4, dot: 4, marks: marks || {} });
      if (fix && m) HT.coach.draw(ctx, HT.coach.plan(fix, m, { dir: dir || 1 }).filter((op) => op.t !== 'tag'), { theme: 'light', scale: 0.75 });
    }
    return h('figure', { class: 'st-mini' }, cv, h('figcaption', null, h('span', { class: 'st-dot ' + (tone || '') }), label));
  }
  function minisRow(a, b) {
    return h('div', { class: 'st-minis' }, a, h('span', { class: 'st-minis-arrow', 'aria-hidden': 'true', html: HT.icon('next', 26) }), b);
  }

  /* ---------- 시작 화면 (연습 · 기본 자세, S2) ---------- */
  function renderStart() {
    const root = S.root;
    root.appendChild(HT.ui.practiceSwitch('stance'));
    root.appendChild(head('기본 자세', '낮게, 엉덩이 뒤로, 무릎은 발끝 쪽으로.', false));

    const fig = h('canvas', { class: 'st-intro-cv', role: 'img', 'aria-label': '기본 자세 그림: 1 살짝 앉기, 2 엉덩이 뒤로, 3 무릎은 발끝 방향, 4 움직여도 낮게' });
    root.appendChild(h('section', { class: 'card st-intro' },
      h('div', { class: 'fig-box' }, fig),
      h('ol', { class: 'num-tips' },
        numTip(1, '살짝 앉기', '보이지 않는 의자에 살짝 앉아요'),
        numTip(2, '엉덩이 뒤로', '엉덩이로 뒤에 있는 문을 살짝 닫아요'),
        numTip(3, '무릎은 발끝 방향', '두 발로 바닥을 양옆으로 쫙 찢어요'),
        numTip(4, '움직여도 낮게', '낮은 천장 밑으로 다녀요')),
      h('p', { class: 'muted small' }, '깊을수록 좋은 게 아니에요. 무릎을 알맞게 굽히고, 움직일 때 일어서지 않는 것이 핵심이에요.')));
    requestAnimationFrame(() => drawIntro(fig));

    root.appendChild(h('button', { class: 'st-mode hero', type: 'button', on: { click: () => { HT.audio.play('tap'); clear(); renderLiveStart(); } } },
      h('span', { class: 'st-mode-ic', html: HT.icon('live', 28) }),
      h('span', { class: 'st-mode-text' }, h('strong', null, '실시간 코치'), h('span', null, '폰을 세워 두면 한마디씩 알려 줘요 · 3초 버티면 성공!')),
      h('span', { class: 'ic-wrap', html: HT.icon('next', 22) })));
    root.appendChild(h('div', { class: 'grid2 st-mode2-row' },
      modeBtn('camera2', '사진 한 장', '옆에서 찍어 각도 재기', () => { clear(); renderPhotoStart(); }),
      modeBtn('video', '영상으로', '버티기·옆으로 움직이기', () => { clear(); renderVideoStart(); })));

    root.appendChild(HT.ui.fold('play', '시범 선수로 먼저 보기', [
      h('p', { class: 'muted small' }, '찍기 전에 어떻게 분석되는지 봐요. 시범 기록은 우리 아이 기록에 넣지 않아요.'),
      h('div', { class: 'st-demo-list' },
        SIM().photoList().map((d) => demoChip(d.name.replace('시범 선수 ', '선수 ') + ' · ' + d.note, 'camera2', () => startPhotoDemo(d.id))),
        demoChip('버티기 · 점점 일어서요', 'video', () => startVideoDemo('H2')),
        demoChip('움직이기 · 일어서요', 'video', () => startVideoDemo('M2')),
        demoChip('움직이기 · 통통 튀어요', 'video', () => startVideoDemo('M3')),
        demoChip('실시간 코치 시범', 'live', () => { clear(); renderLive({ demo: true }); })),
    ], { badge: '가상 선수', cls: 'st-demos' }));
    root.appendChild(HT.ui.fold('camera', '이렇게 찍어요', guideList()));
    root.appendChild(HT.ui.footnote('사진·영상은 이 휴대폰 안에서만 분석하고 저장하지 않아요.'));
  }
  function numTip(n, title, sub) {
    return h('li', null, h('span', { class: 'num-dot num', 'aria-hidden': 'true' }, String(n)),
      h('span', { class: 'num-tip-text' }, h('strong', null, title), h('span', null, sub)));
  }
  function modeBtn(icon, title, sub, fn) {
    return h('button', { class: 'st-mode st-mode2', type: 'button', on: { click: () => { HT.audio.play('tap'); fn(); } } },
      h('span', { class: 'st-mode2-title' }, h('span', { class: 'ic-wrap', html: HT.icon(icon, 20) }), h('strong', null, title)),
      h('span', { class: 'st-mode2-sub' }, sub));
  }
  function demoChip(label, icon, fn) {
    return h('button', { class: 'chip st-demo', type: 'button', on: { click: () => { HT.audio.play('tap'); fn(); } } }, h('span', { html: HT.icon(icon, 18) }), label);
  }
  /** 기본 자세 그림: 바른 자세 위에 ①살짝 앉기 ②엉덩이 뒤로 ③무릎은 발끝 방향 ④움직여도 낮게 */
  function drawIntro(cv) {
    if (!cv.isConnected || !HT.coach) return;
    const W = Math.max(240, Math.min(440, cv.parentElement.clientWidth || 300)), H = 236;
    const ctx = setupCanvas(cv, W, H);
    ctx.strokeStyle = 'rgba(38,51,91,.2)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(14, H - 12); ctx.lineTo(W - 14, H - 12); ctx.stroke();
    const id = HT.coach.ideal('side');
    if (!id) return;
    const m = HT.coach.fig(ctx, id.pose, id.aspect, { x: W * 0.36, y: 46, w: W * 0.48, h: H - 58, pad: 0.06 }, { theme: 'light', line: 5, dot: 4.6 });
    HT.coach.draw(ctx, HT.coach.intro(m, { dir: 1, numbers: true, ceiling: true }), { theme: 'light', bounds: { w: W, h: H }, scale: 0.95 });
  }
  function guideList() {
    return h('ul', { class: 'note-list' },
      h('li', null, h('strong', null, '옆에서'), ' 찍으면 무릎·엉덩이 각도를, ', h('strong', null, '앞에서'), ' 찍으면 무릎 모임·발 너비를 봐요'),
      h('li', null, '휴대폰은 허리 높이(의자 위), 2~3m 떨어져서 세로로'),
      h('li', null, '머리부터 발끝·바닥까지 다 나오게'),
      h('li', null, '무릎이 보이는 반바지, 몸에 붙는 옷, 밝은 곳'),
      h('li', null, '영상은 처음 2초 똑바로 서 있다가 시작해요(키를 재요)'));
  }
  function guideCard() {
    return h('section', { class: 'card flat' },
      h('h2', null, '이렇게 찍어요'),
      guideList(),
      h('p', { class: 'muted small' }, '사진·영상은 이 휴대폰 안에서만 분석하고 저장하지 않아요.'));
  }

  /* ---------- 사진 ---------- */
  function renderPhotoStart() {
    const root = S.root;
    root.appendChild(head('사진 한 장으로 점검', '기본 자세를 잡고 옆에서 한 장 찍어요. 앞에서도 찍으면 무릎까지 봐요.'));
    root.appendChild(h('section', { class: 'card' },
      h('div', { class: 'st-photo-tips' },
        tip('stance', '옆에서', '무릎·엉덩이 각도, 무게, 고개'),
        tip('target', '앞에서', '무릎 모임, 발 너비, 골반')),
      pickButtons((cap) => pickPhoto(cap), '사진'),
      h('p', { class: 'muted small' }, '사진은 이 휴대폰 안에서만 분석해요. 저장하지 않고, 숫자와 몸 점만 남겨요.')));
    root.appendChild(h('section', { class: 'card flat' },
      h('h3', null, '시범 선수로 보기'),
      h('span', { class: 'st-demo-label' }, '시범으로 보기'),
      h('div', { class: 'st-demo-list' }, SIM().photoList().map((d) => demoChip(d.name.replace('시범 선수 ', '선수 ') + ' · ' + d.note, 'camera2', () => startPhotoDemo(d.id))))));
    root.appendChild(guideCard());
    root.appendChild(HT.ui.footnote());
  }
  function tip(icon, title, sub) { return h('div', { class: 'st-tip' }, h('span', { class: 'ic-wrap', html: HT.icon(icon, 22) }), h('strong', null, title), h('span', { class: 'muted small' }, sub)); }

  /** "지금 찍기"(카메라 바로) / "앨범에서 고르기"(갤러리) 두 버튼 */
  function pickButtons(fn, what, secondary) {
    return h('div', { class: 'grid2 st-pick' },
      h('button', { class: 'btn ' + (secondary ? 'btn-secondary' : 'btn-primary'), type: 'button', on: { click: () => fn('environment') } }, h('span', { html: HT.icon('camera', 20) }), '지금 찍기'),
      h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => fn(null) } }, h('span', { html: HT.icon('upload', 20) }), '앨범에서 고르기'));
  }
  async function pickPhoto(capture) {
    const file = await HT.ui.pickFile('image/*', capture || undefined);
    if (!file || !S) return;
    clear();
    const g = GEN;
    const busy = busyView('사진을 여는 중이에요');
    try {
      const url = await HT.ui.fileToImage(file, 1280);
      const img = await HT.loadImage(url);
      busy.say('몸 점을 찾고 있어요');
      const r = await HT.pose.analyzeImage(img, { onStatus: busy.say });
      if (!S || g !== GEN) return;
      const aspect = r.width / r.height;
      const res = AN().analyzePhoto({ pose: r.pose, world: r.world, aspect, age: age(), standing: null });
      clear();
      showPhotoResult(res, { img, aspect, pose: r.pose, demo: false });
    } catch (e) {
      if (!S || g !== GEN || (e && e.aborted)) return;
      clear();
      errorView(e, () => { clear(); renderPhotoStart(); });
    }
  }
  function startPhotoDemo(id) {
    clear();
    const ph = SIM().photo(id);
    const res = AN().analyzePhoto({ pose: ph.pose, world: ph.world, aspect: ph.aspect, age: age() });
    showPhotoResult(res, { sim: ph, aspect: ph.aspect, pose: ph.pose, demo: true, demoInfo: ph });
  }

  function shareIconBtn() {
    return h('button', { class: 'icon-btn', type: 'button', 'aria-label': '결과 카드 만들기', html: HT.icon('share', 22) });
  }
  function showPhotoResult(res, src) {
    const root = S.root;
    const shareBtn = res.ok ? shareIconBtn() : null;
    root.appendChild(head(src.demo ? src.demoInfo.name + ' 분석' : '사진 점검 결과', src.demo ? src.demoInfo.note + ' (가상 선수)' : '몸 점으로 잰 결과예요', () => { clear(); src.demo ? renderStart() : renderPhotoStart(); }, shareBtn));
    if (!res.ok) { errorView({ friendly: res.message }, () => { clear(); renderPhotoStart(); }, true); return; }
    // 찍은 사진 위 몸 점(부모님이 점을 제대로 찾았는지 확인) + 고칠 곳 화살표 + 바른 자세 겹쳐 보기
    const stage = h('div', { class: 'st-stage' });
    const cv = h('canvas', { class: 'st-cv', role: 'img', 'aria-label': '사진 위에 몸 점과 고칠 곳 화살표를 그린 그림' });
    stage.appendChild(cv);
    let ghostOn = false;
    const ghost = ghostPose(src.pose, src.aspect, res.view === 'front' ? 'front' : 'side', res.dir);
    const toggle = h('button', { class: 'chip st-ghost-btn', type: 'button', 'aria-pressed': 'false', on: { click: () => { ghostOn = !ghostOn; toggle.setAttribute('aria-pressed', String(ghostOn)); toggle.classList.toggle('on', ghostOn); paint(); } } }, h('span', { html: HT.icon('eye', 18) }), '바른 자세 겹쳐 보기');
    const stageCard = h('section', { class: 'card st-stage-card' },
      h('div', { class: 'row-between' }, h('h3', null, src.demo ? '시범 선수 위 몸 점' : '찍은 사진 위 몸 점'), h('span', { class: 'badge soft' }, res.viewText + ' 찍었어요')),
      stage,
      h('div', { class: 'st-stage-bar' }, toggle, h('span', { class: 'muted small' }, '초록 점선이 바른 자세예요')));
    function paint() {
      if (!cv.isConnected) return;
      const box = stage.clientWidth || 300;
      const maxH = Math.min(window.innerHeight * 0.62, 640);
      const w = Math.min(box, maxH * src.aspect);
      const { w: cw, h: ch } = sizeCanvas(cv, w, src.aspect);
      const ctx = cv.getContext('2d');
      ctx.clearRect(0, 0, cw, ch);
      if (src.img) ctx.drawImage(src.img, 0, 0, cw, ch);
      else if (src.sim) SIM().draw(ctx, src.sim, cw, ch);
      ctx.fillStyle = 'rgba(27,35,51,.12)'; ctx.fillRect(0, 0, cw, ch);
      overlay(ctx, cw, ch, src.pose, { marks: res.marks, arcs: (res.arcs || []).map((a) => Object.assign({}, a, { label: null })) });
      if (ghostOn) drawGhost(ctx, cw, ch, ghost);
      if (res.fix && HT.coach) {
        const mp = src.pose.map((p) => (p ? { x: p.x * cw, y: p.y * ch, v: p.v } : p));
        HT.coach.draw(ctx, HT.coach.plan(res.fix, mp, { dir: res.dir || 1 }), { theme: 'photo', bounds: { w: cw, h: ch }, scale: Math.max(1, cw / 330) });
      }
    }
    S.onResize = () => paint();
    window.addEventListener('resize', S.onResize);

    resultCards(res, {
      kind: 'photo', demo: src.demo, aspect: src.aspect, pose: src.pose, drill: 'photo', stage: stageCard, shareBtn,
      retake: () => { clear(); src.demo ? renderStart() : renderPhotoStart(); },
      extra: () => {
        if (src.demo) return null;
        // 옆 + 앞 두 장을 합친 점수
        const prev = S.lastPhoto;
        let merged = null;
        if (prev && prev.view !== res.view && (res.view === 'side' || res.view === 'front') && Date.now() - prev.ts < 20 * 60 * 1000) merged = mergePhotos(prev.res, res);
        S.lastPhoto = { view: res.view, res, ts: Date.now() };
        const card = h('section', { class: 'card flat st-suggest' });
        if (merged) {
          card.append(h('div', { class: 'row-between' }, h('h3', null, '옆 + 앞 합친 점수'), h('span', { class: 'st-score-sm num' }, merged.score + '점')),
            h('p', { class: 'muted small' }, '두 장을 합쳐 점검 ' + merged.measured.length + '가지를 봤어요.' + (merged.fix ? ' 가장 먼저 고칠 점: ' + merged.fix.cue : ' 고칠 점이 없어요!')));
        } else if (res.view === 'side' || res.view === 'front') {
          card.append(h('p', null, res.suggest + (res.view === 'side' ? ' — 앞에서 한 장 더' : ' — 옆에서 한 장 더')), pickButtons((cap) => pickPhoto(cap), '사진', true));
        } else {
          card.append(h('p', null, res.suggest));
        }
        return card;
      },
    });
    requestAnimationFrame(paint);
  }
  function mergePhotos(a, b) {
    const judged = {};
    [a, b].forEach((r) => r.checks.forEach((c) => { if (c.status !== 'na' && !judged[c.id]) judged[c.id] = { status: c.status, dir: c.dir, value: c.value, show: c.show, target: c.target, metric: c.metric }; }));
    return AN().summarize(judged, { age: age() });
  }

  /* ---------- 결과 카드(사진·영상·실시간 공통) ---------- */
  const LIMIT_NOTE = '휴대폰 카메라로 추정한 값이라 10~15°쯤 다를 수 있어요. 참고 범위는 연구와 코치 자료로 정한 값이에요. 진단이 아니에요.';
  function fmtMetric(k, v) {
    const d = AN().METRICS[k];
    if (!d || v == null || !isFinite(v)) return null;
    const n = d.unit === '배' ? (Math.round(v * 10) / 10).toFixed(1) : d.unit === '초' ? (Math.round(v * 10) / 10) : Math.round(v);
    return d.label + ' ' + n + d.unit;
  }
  function feedbackNote() {
    return h('p', { class: 'feedback-note' }, '써 보니 어땠어요? 한 줄 의견을 인스타 DM으로 보내 주세요 · ',
      h('a', { href: HT.instagram || 'https://www.instagram.com/halftime.footballtalk/', target: '_blank', rel: 'noopener' }, '@halftime.footballtalk'));
  }
  function resultCards(res, o) {
    const root = S.root;
    const fx = res.fix;
    const tiles = [];
    if (o.kind === 'video') {
      tiles.push(tile('낮게 유지', res.lowRatio == null ? '-' : Math.round(res.lowRatio), res.lowRatio == null ? '' : '%'));
      tiles.push(tile('버틴 시간', res.holdSec == null ? '-' : Math.round(res.holdSec * 10) / 10, res.holdSec == null ? '' : '초'));
      if (res.drill === 'move') { tiles.push(tile('위아래 흔들림', Math.round(res.bob || 0), '%')); tiles.push(tile('발 엇갈림', res.crossings, '번')); }
    }
    if (o.kind === 'live') {
      tiles.push(tile('버틴 시간', Math.round((o.longest || 0) * 10) / 10, '초'));
      tiles.push(tile('성공', o.rounds || 0, '번'));
    }
    const badges = h('div', { class: 'st-board-badges' },
      res.viewText ? h('span', { class: 'badge' }, res.viewText + ' 봤어요') : null,
      h('span', { class: 'badge soft st-conf ' + res.confidence }, CONF_WORD[res.confidence] || ''));
    const notes = [
      res.confidence !== 'high' && res.confidenceWhy ? h('p', { class: 'muted small' }, res.confidenceWhy) : null,
      res.depthNote ? h('p', { class: 'small st-note-warn' }, res.depthNote) : null,
    ];
    const fixLine = h('p', { class: 'st-board-fix' }, fx ? [h('span', { class: 'st-board-fix-k' }, '가장 먼저 고칠 점'), h('strong', null, HT.coach.label(fx))] : h('strong', null, '고칠 점 없이 좋아요!'));

    if (o.kind === 'video') {
      // 점수 카드 → 숫자 타일 2×2 → 영상 카드 → 잘했어요 → 지금 → 이렇게
      root.appendChild(h('section', { class: 'card navy st-score' },
        h('div', { class: 'row-between st-score-top' },
          h('div', { class: 'stack-8', style: 'gap:2px' },
            h('span', { class: 'muted small' }, '기본 자세 점수'),
            h('div', { class: 'st-big num' }, String(res.score), h('small', null, '점'))),
          badges),
        fixLine, notes));
      if (tiles.length) root.appendChild(h('div', { class: 'st-tiles2' }, tiles));
      if (o.stage) root.appendChild(o.stage);
      root.appendChild(h('section', { class: 'card st-praise' },
        h('div', { class: 'card-row' }, h('span', { class: 'st-round good', html: HT.icon('check', 24) }),
          h('div', { class: 'grow' }, h('span', { class: 'st-label' }, '잘했어요'), h('p', { class: 'st-praise-text' }, res.praise.text)))));
      root.appendChild(fixCard(res, o));
    } else {
      // 판정 보드 → 고칠 말 → 잘했어요 / 다음에 볼 것 → 찍은 사진 위 몸 점
      root.appendChild(boardCard(res, o, fixLine, badges, notes, tiles));
      root.appendChild(h('section', { class: 'card st-cue-card' },
        h('span', { class: 'st-label' }, fx ? '이것만 바꿔 봐요 · ' + fx.name : '고칠 점'),
        h('p', { class: 'st-cue' }, fx ? fx.cue : '지금 자세 그대로! 정말 좋아요'),
        fx ? null : h('p', { class: 'muted small' }, o.kind === 'photo' ? '영상으로 버티기·옆으로 움직이기도 해 볼까요?' : '다음엔 버티는 시간을 늘려 봐요.')));
      root.appendChild(h('div', { class: 'grid2 st-halves' },
        h('section', { class: 'card st-half' },
          h('span', { class: 'st-half-label good' }, h('span', { class: 'ic-wrap', html: HT.icon('check', 18) }), '잘했어요'),
          h('p', { class: 'st-half-text' }, res.praise.text)),
        h('section', { class: 'card st-half' },
          h('span', { class: 'st-half-label' }, h('span', { class: 'ic-wrap', html: HT.icon('target', 18) }), '다음에 볼 것'),
          h('p', { class: 'st-half-text' }, res.nextFix ? res.nextFix.name : o.kind === 'photo' ? '영상으로 버티기' : '더 오래 버티기'))));
      if (o.stage) root.appendChild(o.stage);
    }

    // 점검 칩(아이용: 숫자 없이 색으로)
    const measured = res.checks.filter((c) => c.status !== 'na');
    const unmeasured = res.checks.filter((c) => c.status === 'na');
    root.appendChild(h('section', { class: 'card flat' },
      h('h3', null, '점검 ' + measured.length + '가지'),
      h('div', { class: 'st-checks' }, measured.map((c) => h('span', { class: 'st-check ' + c.status }, h('span', { class: 'st-dot ' + (c.status === 'good' ? 'good' : c.status === 'ok' ? 'warn' : 'bad') }), c.name, h('em', null, STATUS_WORD[c.status]))))));

    const extra = o.extra && o.extra();
    if (extra) root.appendChild(extra);

    // 부모님용 자세히 보기(잰 것만 표로, 못 본 것은 한 줄로)
    const C = AN().CHECKS;
    const rows = measured.map((c) => h('tr', null,
      h('th', null, c.name, C[c.id].caption ? h('span', { class: 'st-cap' }, C[c.id].caption) : null),
      h('td', { class: 'num' }, c.show || '-'),
      h('td', { class: 'muted small' }, c.target || ''),
      h('td', null, h('span', { class: 'badge ' + (c.status === 'good' ? 'good' : c.status === 'fix' ? 'alert' : 'soft') }, STATUS_WORD[c.status]))));
    const whyList = measured.filter((c) => c.status !== 'good').map((c) => {
      const def = C[c.id];
      const parentLine = def.parent[c.dir] || Object.values(def.parent)[0];
      const isMain = fx && fx.id === c.id;
      return h('li', null, h('strong', null, (isMain ? fx.name : c.name) + ' — '), parentLine, isMain && def.why && def.why.indexOf(parentLine.slice(0, 10)) < 0 ? h('span', { class: 'muted' }, ' ' + def.why) : null);
    });
    root.appendChild(HT.ui.fold('book', '부모님용 자세히 보기', [
      h('div', { class: 'table-wrap' }, h('table', { class: 'info-table st-table' }, h('thead', null, h('tr', null, h('th', null, '점검'), h('th', null, '값'), h('th', null, '참고 범위'), h('th', null, '판정'))), h('tbody', null, rows))),
      unmeasured.length ? h('p', { class: 'muted small' }, '이번에 못 본 점검 ' + unmeasured.length + '가지 — ' + (res.noDepth ? '영상 처음 2초는 똑바로 서 있어 주세요.' : '앞에서 찍거나 영상으로 볼 수 있어요.')) : null,
      whyList.length ? h('ul', { class: 'note-list st-why' }, whyList) : null,
      res.nextFix ? h('p', { class: 'st-parent-text' }, h('strong', null, '다음에 볼 것: '), res.nextFix.name + ' — ' + res.nextFix.parent + ' 첫 번째가 익숙해지면 그다음에 말해 주세요.') : null,
      h('p', { class: 'st-parent-text muted' }, '아이에게는 "더 낮게!"보다 몸 밖을 가리키는 짧은 말(위 "이것만 바꿔 봐요")이 더 잘 통해요. 좋아질 때까지 같은 말을 반복해 주세요.'),
      h('p', { class: 'st-parent-text muted' }, LIMIT_NOTE + ' 아프거나 불편하면 쉬고 코치·전문가와 상의해 주세요.'),
    ], { cls: 'st-parent' }));

    // 버튼: 큰 버튼 하나 + 보조 둘
    const share = () => shareCard(res, o);
    if (o.shareBtn) o.shareBtn.addEventListener('click', share);
    const shareBtn = h('button', { class: 'btn btn-secondary', type: 'button', on: { click: share } }, h('span', { html: HT.icon('share', 20) }), '결과 카드');
    let actions;
    if (o.demo) {
      actions = [
        h('p', { class: 'muted small', style: 'text-align:center' }, '시범 선수 기록이라 우리 아이 기록에는 넣지 않아요'),
        h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'button', on: { click: o.retake } }, h('span', { html: HT.icon('refresh', 22) }), o.kind === 'live' ? '시범 다시 보기' : '다른 선수 보기'),
        h('div', { class: 'grid2' }, shareBtn,
          h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => { clear(); renderStart(); } } }, h('span', { html: HT.icon('stance', 20) }), '처음으로')),
      ];
    } else {
      const saveBtn = h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'button', on: { click: () => save(res, o, saveBtn) } }, h('span', { html: HT.icon('check', 22) }), '기록 저장');
      actions = [saveBtn, h('div', { class: 'grid2' }, shareBtn,
        h('button', { class: 'btn btn-secondary', type: 'button', on: { click: o.retake } }, h('span', { html: HT.icon('refresh', 20) }), '다시 하기'))];
    }
    root.appendChild(h('section', { class: 'stack-8' }, actions, feedbackNote()));
    root.appendChild(HT.ui.footnote(o.kind === 'photo' ? '각도는 10~15°쯤 다를 수 있어요.' : null));
  }
  function tile(label, v, unit) { return h('div', { class: 'st-tile' }, h('span', { class: 'stat-label' }, label), h('span', { class: 'stat-value' }, String(v), h('small', null, unit))); }

  /** 판정 보드(사진·실시간): 점수 동그라미 + 가장 먼저 고칠 점 + 지금 ↷ 이렇게 그림 + 배지 */
  function boardCard(res, o, fixLine, badges, notes, tiles) {
    const fx = res.fix;
    const cv = o.pose ? h('canvas', { class: 'st-board-cv', role: 'img', 'aria-label': fx ? '지금 자세와 바른 자세를 나란히 그린 그림. 고칠 곳: ' + HT.coach.label(fx) : '지금 자세 그림' }) : null;
    const card = h('section', { class: 'card navy st-board' },
      h('div', { class: 'st-board-top' },
        h('div', { class: 'st-score-circle' }, h('span', { class: 'num' }, String(res.score)), h('small', null, '점')),
        h('div', { class: 'st-board-head' },
          h('span', { class: 'muted small' }, o.kind === 'live' ? '가장 좋았던 순간 · 기본 자세 점수' : '기본 자세 점수'),
          fixLine)),
      cv ? h('div', { class: 'st-board-fig' }, cv) : null,
      cv ? h('div', { class: 'st-board-legend' }, fx
        ? [h('span', null, h('i', { class: 'st-dot ' + (fx.status === 'fix' ? 'bad' : 'warn') }), '지금'), h('span', null, h('i', { class: 'st-dot good' }), '이렇게')]
        : h('span', null, h('i', { class: 'st-dot good' }), '지금 자세')) : null,
      badges, notes,
      tiles.length ? h('div', { class: 'st-tiles' }, tiles) : null);
    if (cv) requestAnimationFrame(() => drawBoard(cv, res, o));
    return card;
  }
  function drawBoard(cv, res, o) {
    if (!cv.isConnected || !HT.coach) return;
    const W = Math.max(240, Math.min(440, cv.parentElement.clientWidth || 300));
    const H = Math.round(Math.min(230, Math.max(196, W * 0.66)));
    const ctx = setupCanvas(cv, W, H);
    const fx = res.fix;
    const floor = H - 8;
    ctx.strokeStyle = 'rgba(250,243,228,.22)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(8, floor); ctx.lineTo(W - 8, floor); ctx.stroke();
    if (!fx) {
      HT.coach.fig(ctx, o.pose, o.aspect, { x: W * 0.25, y: 8, w: W * 0.5, h: floor - 8, pad: 0.06 }, { theme: 'dark', marks: res.marks || {} });
      return;
    }
    const half = W * 0.46, top = 36;
    const mNow = HT.coach.fig(ctx, o.pose, o.aspect, { x: 0, y: top, w: half, h: floor - top, pad: 0.1 }, { theme: 'dark', marks: fixMarks(fx), line: 4.5, dot: 4.4 });
    const id = idealFor(res.view, res.dir);
    if (id) HT.coach.fig(ctx, id.pose, id.aspect, { x: W - half, y: top, w: half, h: floor - top, pad: 0.1 }, { theme: 'dark', marks: fixMarks(fx, 'good'), line: 4.5, dot: 4.4 });
    if (mNow) HT.coach.draw(ctx, HT.coach.plan(fx, mNow, { dir: res.dir || 1 }), { theme: 'dark', bounds: { w: W, h: H }, scale: 0.9 });
    HT.coach.curve(ctx, { x: W * 0.4, y: 26 }, { x: W * 0.6, y: 26 }, { bend: 0.3, width: 3 });
  }
  /** 영상 결과의 "이것만 바꿔 봐요"(지금 → 이렇게) */
  function fixCard(res, o) {
    const fx = res.fix;
    if (!fx) {
      return h('section', { class: 'card st-fix' },
        h('span', { class: 'st-label' }, '고칠 점'),
        h('p', { class: 'st-cue' }, '지금 자세 그대로! 정말 좋아요'),
        h('p', { class: 'muted small' }, '다음엔 버티는 시간을 늘려 봐요.'));
    }
    const mk = fixMarks(fx), mkG = fixMarks(fx, 'good');
    let minis = null;
    if ((fx.id === 'C8' || fx.id === 'C9') && res.worst && res.worst.pose && res.best && res.best.pose) {
      // 높이 문제는 같은 영상의 "가장 올라갔을 때"와 "낮을 때"를 나란히
      minis = minisRow(miniFig(res.worst.pose, o.aspect, mk, '올라갔을 때', 'bad', fx, res.dir), miniFig(res.best.pose, o.aspect, mkG, '낮을 때', 'good'));
    } else if (o.pose) {
      const id = idealFor(res.view, res.dir);
      minis = minisRow(miniFig(o.pose, o.aspect, mk, '지금', fx.status === 'fix' ? 'bad' : 'warn', fx, res.dir), miniFig(id && id.pose, id && id.aspect, mkG, '이렇게', 'good'));
    }
    return h('section', { class: 'card st-fix' },
      h('span', { class: 'st-label' }, '이것만 바꿔 봐요 · ' + fx.name),
      h('p', { class: 'st-cue' }, fx.cue),
      minis);
  }

  function keyframeOf(res, o) {
    const pose = o.pose || (res.best && res.best.pose);
    if (!pose) return null;
    return { pose: pose.map((p) => (p ? { x: Math.round(p.x * 1e4) / 1e4, y: Math.round(p.y * 1e4) / 1e4, v: Math.round((p.v == null ? 1 : p.v) * 100) / 100 } : p)), aspect: o.aspect, marks: res.marks };
  }
  function save(res, o, btn) {
    if (o.demo || !btn || btn.disabled) return;
    btn.disabled = true;
    const metrics = Object.assign({}, res.metrics || {});
    if (o.kind === 'live') metrics.hold = Math.round((o.longest || 0) * 10) / 10;
    const r = HT.progress.record({
      kind: 'stance', drill: o.drill, score: res.score, metrics, view: res.view,
      keyframe: keyframeOf(res, o), praise: res.praise && res.praise.text, tip: res.fix ? res.fix.cue : null,
      source: o.kind === 'photo' ? 'photo' : o.kind === 'video' ? 'video' : 'live',
    });
    if (r && r.ignored) { btn.disabled = false; return; }
    HT.audio.play(r && r.newBest ? 'fanfare' : 'ding');
    const rect = btn.getBoundingClientRect();
    if (r && r.newBest) HT.fx.confetti({ x: rect.left + rect.width / 2, y: rect.top, count: 90 });
    if (r && r.starsGained && HT.fx.starsTo) HT.fx.starsTo(rect.left + rect.width / 2, rect.top, Math.min(3, r.starsGained));
    HT.ui.toast(r && r.newBest ? '최고 점수예요! 기록했어요' : '기록했어요. 내 기록에서 지난번과 비교해 봐요', { tone: 'good' });
    const latest = HT.history.list('stance')[0];
    // 저장한 버튼은 "내 기록에서 비교하기"로 바꾼다(다시 눌러도 두 번 저장되지 않게 새 버튼으로 교체)
    const nb = h('button', { class: btn.className, type: 'button', on: { click: () => HT.go('records', { focus: latest && latest.id }) } }, h('span', { html: HT.icon('chart', 22) }), '내 기록에서 비교하기');
    btn.replaceWith(nb);
  }
  function shareCard(res, o) {
    if (!HT.share) return;
    // 공유 카드에는 각도 숫자 대신 말로(아이·부모가 바로 알아보게)
    const measured = res.checks.filter((c) => c.status !== 'na');
    const goods = measured.filter((c) => c.status === 'good').length;
    const chips = ['좋아요 ' + goods + '/' + measured.length + '가지'];
    if (o.kind === 'video') {
      if (res.holdSec != null) chips.push('버틴 시간 ' + (Math.round(res.holdSec * 10) / 10) + '초');
      if (res.lowRatio != null) chips.push('낮게 유지 ' + Math.round(res.lowRatio) + '%');
    } else if (o.kind === 'live') {
      chips.push('버틴 시간 ' + (Math.round((o.longest || 0) * 10) / 10) + '초');
    } else if (res.viewText) chips.push(res.viewText + ' 찍은 사진');
    HT.share.result({
      kind: 'stance', title: '기본 자세 점검' + (o.demo ? ' (시범 선수)' : o.kind === 'video' ? ' · ' + DRILL_NAME[res.drill] : o.kind === 'live' ? ' · 실시간' : ''),
      big: res.score, bigUnit: '점', bigLabel: '기본 자세 점수', chips: chips.slice(0, 3),
      lines: ['잘했어요: ' + res.praise.text, res.fix ? '다음 목표: ' + res.fix.cue : '다음 목표: 더 오래 버티기'],
      pose: o.pose || (res.best && res.best.pose), aspect: o.aspect, marks: res.marks,
      arcs: (res.arcs || []).map((a) => ({ a: a.a, b: a.b, c: a.c, label: null, tone: a.tone })),
      nextGoal: res.fix ? res.fix.cue : '더 오래 버티기',
      shareText: o.demo ? '시범 선수로 하프타임 자세 상담소를 둘러봤어요' : undefined,
    });
  }

  /* ---------- 공통 화면 ---------- */
  function busyView(text, onCancel) {
    const msg = h('p', { class: 'st-busy-text' }, text);
    const bar = h('div', { class: 'progress' }, h('div', { class: 'progress-fill', style: { width: '0%' } }));
    const preview = h('canvas', { class: 'st-preview', 'aria-hidden': 'true' });
    const card = h('section', { class: 'card st-busy', role: 'status', 'aria-live': 'polite' },
      h('div', { class: 'st-spin', 'aria-hidden': 'true' }), msg, bar, preview,
      onCancel ? h('button', { class: 'btn btn-ghost', type: 'button', on: { click: onCancel } }, '그만하기') : null,
      h('p', { class: 'muted small' }, '휴대폰 안에서 분석하고 있어요. 어디로도 보내지 않아요.'));
    S.root.appendChild(card);
    return {
      say: (t) => { msg.textContent = t; },
      progress: (k) => { bar.firstChild.style.width = Math.round(k * 100) + '%'; },
      preview,
    };
  }
  function errorView(e, back, keepHead) {
    const root = S.root;
    if (!keepHead) root.appendChild(head('잠깐만요', null, back));
    root.appendChild(h('section', { class: 'card' },
      h('div', { class: 'card-row' }, h('span', { class: 'st-round warn', html: HT.icon('info', 24) }), h('p', { class: 'grow' }, (e && (e.friendly || e.message)) || '분석하지 못했어요. 다시 해 볼까요?')),
      h('div', { class: 'grid2' },
        h('button', { class: 'btn btn-primary', type: 'button', on: { click: back } }, '다시 하기'),
        h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => { clear(); renderStart(); } } }, '시범 선수로 보기'))));
  }

  /* ---------- 영상 ---------- */
  function renderVideoStart() {
    const root = S.root;
    root.appendChild(head('영상으로 점검', '낮은 자세를 얼마나 유지하는지 봐요. 처음 2초는 똑바로 서 있어요.'));
    root.appendChild(drillCard('hold', '버티기', '옆에서 찍어요', ['처음 2초 똑바로 서기', '기본 자세를 잡고 10초 버티기', '무릎·엉덩이 각도와 버틴 시간을 봐요']));
    root.appendChild(drillCard('move', '옆으로 움직이기', '앞에서 찍어요', ['처음 2초 똑바로 서기 → 낮게 1초', '낮은 자세로 옆으로 3걸음씩 왔다 갔다', '움직일 때 일어서는지·튀는지·발이 꼬이는지 봐요']));
    root.appendChild(h('p', { class: 'muted small' }, '영상은 1분 안으로, 보통 속도로 찍어요(슬로모션은 안 돼요). 1분이 넘으면 앞쪽 1분만 봐요. 이 휴대폰 안에서만 분석해요.'));
    root.appendChild(HT.ui.footnote());
  }
  function drillCard(drill, title, view, steps) {
    const demos = SIM().seqList(drill);
    return h('section', { class: 'card' },
      h('div', { class: 'row-between' }, h('h2', null, title), h('span', { class: 'badge soft' }, view)),
      h('ol', { class: 'note-list' }, steps.map((s) => h('li', null, s))),
      pickButtons((cap) => pickVideo(drill, cap), '영상', drill === 'move'),
      h('span', { class: 'st-demo-label' }, '시범으로 보기'),
      h('div', { class: 'st-demo-list' }, demos.map((d) => demoChip(d.name, 'play', () => startVideoDemo(d.id)))));
  }
  async function pickVideo(drill, capture) {
    const file = await HT.ui.pickFile('video/*', capture || undefined);
    if (!file || !S) return;
    clear();
    const g = GEN;
    S.ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const busy = busyView('분석 도구를 불러오는 중이에요', () => { if (S && S.ac) S.ac.abort(); clear(); renderVideoStart(); });
    let pctx = null;
    try {
      const track = await HT.pose.analyzeVideo(file, {
        fps: 15, ball: false, model: 'full', signal: S.ac && S.ac.signal,
        onStatus: busy.say,
        onProgress: (k) => { if (g === GEN) { busy.progress(k); busy.say('몸 점을 찾고 있어요 ' + Math.round(k * 100) + '%'); } },
        onFrame: (frame, canvas) => {
          if (g !== GEN) return;
          if (!pctx) { sizeCanvas(busy.preview, Math.min(240, S.root.clientWidth - 40), canvas.width / canvas.height); pctx = busy.preview.getContext('2d'); }
          const cw = busy.preview.width, ch = busy.preview.height;
          pctx.drawImage(canvas, 0, 0, cw, ch);
          overlay(pctx, cw, ch, frame.pose, {});
        },
      });
      if (g !== GEN || !S) return;
      const aspect = track.width / track.height;
      const res = AN().analyzeSequence(track.frames, { drill, aspect, fps: track.fps, age: age() });
      clear();
      const url = URL.createObjectURL(file); // 재생용(화면을 떠나면 clear()가 지움)
      S.urls.push(url);
      showVideoResult(res, { kind: 'real', url, track, aspect, drill });
      if (track.truncated) HT.ui.toast('앞쪽 1분만 분석했어요');
    } catch (e) {
      if (!S || g !== GEN || (e && e.aborted)) return;
      clear();
      errorView(e, () => { clear(); renderVideoStart(); });
    }
  }
  function startVideoDemo(id) {
    clear();
    const seq = SIM().sequence(id, { fps: 15 });
    const res = AN().analyzeSequence(seq.frames, { drill: seq.drill, aspect: seq.aspect, fps: seq.fps, age: age() });
    showVideoResult(res, { kind: 'demo', seq, track: seq, aspect: seq.aspect, drill: seq.drill });
  }

  function showVideoResult(res, src) {
    const root = S.root;
    const simDraw = src.kind === 'demo';
    const demo = simDraw && !src.asReal;
    const shareBtn = res.ok ? shareIconBtn() : null;
    root.appendChild(head(demo ? src.seq.name : DRILL_NAME[src.drill] + ' 점검 결과', demo ? src.seq.note + ' (가상 선수)' : '처음 선 자세와 비교해 엉덩이 높이를 따라갔어요', () => { clear(); renderVideoStart(); }, shareBtn));
    if (!res.ok) { errorView({ friendly: res.message }, () => { clear(); renderVideoStart(); }, true); return; }
    const frames = src.track.frames, fps = src.track.fps || 15;
    const dur = frames.length / fps;
    const stage = h('div', { class: 'st-stage' });
    const cv = h('canvas', { class: 'st-cv', role: 'img', 'aria-label': '영상 위에 몸 점을 그린 화면' });
    const depthTag = h('span', { class: 'st-depth-tag', 'aria-live': 'off' }, '');
    stage.append(cv, depthTag);
    let video = null;
    if (!simDraw) {
      video = h('video', { class: 'st-hidden-video', muted: true, playsinline: true, preload: 'auto', src: src.url });
      video.muted = true; video.playsInline = true;
      S.media.push(video);
      stage.appendChild(video);
    }
    const playBtn = h('button', { class: 'icon-btn st-play', type: 'button', 'aria-label': '재생', html: HT.icon('play', 22) });
    const timeTxt = h('span', { class: 'num st-time' }, '0.0초');
    const tl = h('canvas', { class: 'st-timeline', role: 'slider', 'aria-label': '시간', 'aria-valuemin': '0', 'aria-valuemax': String(Math.round(dur)), tabindex: '0' });
    const videoCard = h('section', { class: 'card st-video-card' },
      stage,
      h('div', { class: 'st-player' },
        h('div', { class: 'st-player-top' }, playBtn, timeTxt, h('span', { class: 'muted small' }, '그래프를 눌러 장면 고르기')),
        tl,
        h('div', { class: 'st-legend' }, h('span', null, h('i', { class: 'band' }), '낮은 자세 범위'), h('span', null, h('i', { class: 'line' }), '엉덩이 내려간 정도'), h('span', null, h('i', { class: 'stand' }), '처음 서 있던 구간'))));

    let t = 0, playing = false, lastNow = 0;
    const W0 = () => Math.min(stage.clientWidth || 320, Math.min(window.innerHeight * 0.56, 600) * src.aspect);
    function frameAt(tt) { return frames[Math.max(0, Math.min(frames.length - 1, Math.round(tt * fps)))]; }
    function paint() {
      const { w: cw, h: ch } = sizeCanvas(cv, W0(), src.aspect);
      const ctx = cv.getContext('2d');
      const f = frameAt(t);
      if (simDraw) SIM().draw(ctx, f, cw, ch);
      else if (video && video.readyState >= 2) ctx.drawImage(video, 0, 0, cw, ch);
      else { ctx.fillStyle = '#26335B'; ctx.fillRect(0, 0, cw, ch); }
      ctx.fillStyle = 'rgba(27,35,51,.1)'; ctx.fillRect(0, 0, cw, ch);
      if (f && f.pose) overlay(ctx, cw, ch, f.pose, { marks: res.marks });
      const i = nearestIdx(res.series.t, t);
      const d = res.series.depth[i];
      depthTag.textContent = t < res.calibEnd ? '똑바로 서서 키를 재는 중' : isFinite(d) ? '엉덩이 ' + Math.round(Math.max(0, d)) + '% 내려감' : '';
      depthTag.className = 'st-depth-tag ' + (t < res.calibEnd ? '' : d >= 6 && d <= 36 ? 'good' : 'warn');
      timeTxt.textContent = t.toFixed(1) + '초';
      drawTimeline();
    }
    function drawTimeline() {
      const w = tl.clientWidth || (S.root.clientWidth - 32);
      const hh = 96;
      tl.width = Math.round(w * dpr()); tl.height = Math.round(hh * dpr()); tl.style.height = hh + 'px';
      const ctx = tl.getContext('2d');
      ctx.setTransform(dpr(), 0, 0, dpr(), 0, 0);
      ctx.clearRect(0, 0, w, hh);
      const pad = { l: 30, r: 8, t: 8, b: 18 };
      const X = (tt) => pad.l + ((tt - res.series.t[0]) / Math.max(0.1, dur - res.series.t[0])) * (w - pad.l - pad.r);
      const maxD = 40;
      const Y = (d) => pad.t + (1 - Math.max(0, Math.min(maxD, d)) / maxD) * (hh - pad.t - pad.b);
      // 서 있던 구간
      ctx.fillStyle = 'rgba(112,88,60,.12)'; ctx.fillRect(X(res.series.t[0]), pad.t, Math.max(0, X(res.calibEnd) - X(res.series.t[0])), hh - pad.t - pad.b);
      // 낮은 자세 범위(6~23%)
      ctx.fillStyle = 'rgba(56,168,107,.16)'; ctx.fillRect(pad.l, Y(23), w - pad.l - pad.r, Y(6) - Y(23));
      // 축
      ctx.strokeStyle = 'rgba(38,51,91,.18)'; ctx.lineWidth = 1;
      [0, 20, 40].forEach((v) => { ctx.beginPath(); ctx.moveTo(pad.l, Y(v)); ctx.lineTo(w - pad.r, Y(v)); ctx.stroke(); });
      ctx.fillStyle = '#70583C'; ctx.font = '700 10px "Noto Sans KR", sans-serif'; ctx.textAlign = 'right';
      [0, 20, 40].forEach((v) => ctx.fillText(v + '%', pad.l - 4, Y(v) + 3));
      ctx.textAlign = 'left';
      ctx.fillText('0초', pad.l, hh - 4);
      ctx.textAlign = 'right'; ctx.fillText(dur.toFixed(0) + '초', w - pad.r, hh - 4);
      // 움직인 구간 표시
      if (res.series.moveStart != null) { ctx.fillStyle = 'rgba(242,164,70,.18)'; ctx.fillRect(X(res.series.moveStart), hh - pad.b - 4, X(res.series.moveEnd) - X(res.series.moveStart), 4); }
      // 깊이 선
      ctx.strokeStyle = '#26335B'; ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.beginPath();
      res.series.t.forEach((tt, k) => { const d = res.series.depth[k]; if (!isFinite(d)) return; const x = X(tt), y = Y(d); k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); });
      ctx.stroke();
      // 발 꼬임
      (res.crossT || []).forEach((tt) => { ctx.fillStyle = '#E0533D'; ctx.beginPath(); ctx.arc(X(tt), pad.t + 5, 4, 0, Math.PI * 2); ctx.fill(); });
      // 재생 위치
      ctx.strokeStyle = '#F2A446'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(X(Math.max(t, res.series.t[0])), pad.t - 4); ctx.lineTo(X(Math.max(t, res.series.t[0])), hh - pad.b + 2); ctx.stroke();
      tl.setAttribute('aria-valuenow', String(Math.round(t)));
      tl._X = X; tl._pad = pad; tl._w = w;
    }
    function seekTo(tt) {
      t = Math.max(0, Math.min(dur - 1 / fps, tt));
      if (video) { try { video.currentTime = t; } catch (e) {} }
      paint();
    }
    function setPlaying(v) {
      playing = v;
      playBtn.innerHTML = HT.icon(v ? 'pause' : 'play', 22);
      playBtn.setAttribute('aria-label', v ? '멈춤' : '재생');
      if (video) { if (v) { try { video.currentTime = t; video.play().catch(() => {}); } catch (e) {} } else video.pause(); }
      if (v) { lastNow = performance.now(); raf(tick); }
    }
    function tick(now) {
      if (!playing) return;
      if (video && !video.paused) t = video.currentTime;
      else t += (now - lastNow) / 1000;
      lastNow = now;
      if (t >= dur - 1 / fps) { t = dur - 1 / fps; paint(); setPlaying(false); return; }
      paint();
      raf(tick);
    }
    playBtn.addEventListener('click', () => setPlaying(!playing));
    const scrub = (e) => {
      const r = tl.getBoundingClientRect();
      const x = e.clientX - r.left;
      const pad = tl._pad || { l: 30, r: 8 };
      const k = Math.max(0, Math.min(1, (x - pad.l) / ((tl._w || r.width) - pad.l - pad.r)));
      setPlaying(false);
      seekTo(res.series.t[0] + k * (dur - res.series.t[0]));
    };
    tl.addEventListener('pointerdown', (e) => { tl.setPointerCapture && tl.setPointerCapture(e.pointerId); scrub(e); tl._drag = true; });
    tl.addEventListener('pointermove', (e) => { if (tl._drag) scrub(e); });
    tl.addEventListener('pointerup', () => { tl._drag = false; });
    tl.addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') { setPlaying(false); seekTo(t + 0.5); } if (e.key === 'ArrowLeft') { setPlaying(false); seekTo(t - 0.5); } });
    if (video) video.addEventListener('seeked', () => { if (!playing) paint(); });
    // 배경 영상도 가장 좋은 장면(뼈대와 같은 장면)으로 맞춘다
    if (video) video.addEventListener('loadeddata', () => { try { video.currentTime = t; } catch (e) {} paint(); }, { once: true });
    S.onResize = () => paint();
    window.addEventListener('resize', S.onResize);
    // 가장 좋은 장면부터 보여 주고, 시범은 처음부터 자동 재생
    t = demo ? 0 : res.best.t;
    requestAnimationFrame(() => { paint(); if (demo && !HT.reducedMotion()) setPlaying(true); });

    resultCards(res, {
      kind: 'video', demo, aspect: src.aspect, pose: res.best.pose, drill: src.drill, stage: videoCard, shareBtn,
      retake: () => { clear(); renderVideoStart(); },
    });
  }

  /* ---------- 실시간 코치 ---------- */
  function renderLiveStart() {
    const root = S.root;
    root.appendChild(head('실시간 코치', '폰을 세워 두고 2~3m 떨어져 서요. 자세가 맞으면 초록색으로 바뀌어요.'));
    const targets = h('div', { class: 'row', role: 'radiogroup', 'aria-label': '버틸 시간' }, [3, 5, 10].map((n) => h('button', { class: 'chip' + (S.target === n ? ' on' : ''), type: 'button', role: 'radio', 'aria-checked': String(S.target === n), on: { click: () => { S.target = n; clear(); renderLiveStart(); } } }, n + '초 버티기')));
    const facing = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': '카메라' }, [['user', '앞 카메라 · 혼자'], ['environment', '뒤 카메라 · 부모']].map(([v, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(S.facing === v), class: S.facing === v ? 'on' : '', on: { click: () => { S.facing = v; clear(); renderLiveStart(); } } }, l)));
    root.appendChild(h('section', { class: 'card' },
      h('ol', { class: 'note-list' },
        h('li', null, '휴대폰을 의자 위에 세우고, 아이는 휴대폰 옆으로 서요(무릎·엉덩이를 봐요)'),
        h('li', null, h('strong', null, '먼저 2초 똑바로'), ' 서면 키를 재요'),
        h('li', null, '기본 자세를 잡으면 한마디씩 알려 줘요. 초록색으로 버티면 성공!'),
        h('li', null, '무릎 모임은 앞으로 서서 한 번 더 볼 수 있어요')),
      h('div', { class: 'field' }, h('label', null, '목표'), targets),
      h('div', { class: 'field' }, h('label', null, '카메라'), facing),
      h('p', { class: 'st-sound-note' }, h('span', { html: HT.icon('soundOn', 18) }), '소리를 켜 두면 한마디를 말로 들려줘요. 글자가 안 보이면 부모님이 읽어 주세요'),
      h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'button', on: { click: () => { speak(' '); clear(); renderLive({ demo: false }); } } }, h('span', { html: HT.icon('live', 22) }), '카메라 켜기'),
      h('button', { class: 'btn btn-secondary btn-block', type: 'button', on: { click: () => { speak(' '); clear(); renderLive({ demo: true }); } } }, h('span', { html: HT.icon('play', 20) }), '시범으로 먼저 보기'),
      h('p', { class: 'muted small' }, h('span', { html: HT.icon('shield', 14), style: 'display:inline-flex;vertical-align:-2px;margin-right:4px' }), '녹화하지 않아요. 카메라 화면은 이 휴대폰 안에서만 보고 바로 버려요.'),
      window.HT_ARTIFACT ? h('p', { class: 'muted small' }, '미리보기 링크에서는 카메라가 막혀 있을 수 있어요. 공개 주소에서는 바로 돼요.') : null,
      HT.inApp && HT.inAppHint ? h('p', { class: 'muted small' }, HT.inAppHint()) : null));
    root.appendChild(HT.ui.footnote());
  }

  function renderLive(o) {
    const root = S.root;
    const demo = !!o.demo;
    // 실시간 코치(S4): 위쪽 바·탭바를 숨기고 카메라 화면을 가로 끝까지, 아래는 어두운 판
    document.body.classList.add('live-mode');
    window.scrollTo(0, 0);
    const wrap = h('div', { class: 'st-live' });
    const cam = h('div', { class: 'st-live-cam' });
    const mirror = h('div', { class: 'st-live-mirror' + (!demo && S.facing === 'user' ? ' flip' : '') });
    const video = demo ? null : h('video', { class: 'st-live-video', muted: true, playsinline: true, autoplay: true });
    const cv = h('canvas', { class: 'st-live-cv', 'aria-hidden': 'true' });
    if (video) { mirror.appendChild(video); S.media.push(video); }
    mirror.appendChild(cv);
    const viewBadge = h('span', { class: 'st-live-title' }, demo ? '실시간 코치 시범' : '실시간 코치');
    const closeBtn = h('button', { class: 'st-float-btn', type: 'button', 'aria-label': '실시간 코치 닫기', html: HT.icon('x', 22), on: { click: () => { hush(); clear(); renderLiveStart(); } } });
    const soundBtn = h('button', { class: 'st-float-btn', type: 'button' });
    const paintSound = () => {
      const on = HT.audio.enabled();
      soundBtn.innerHTML = HT.icon(on ? 'soundOn' : 'soundOff', 22);
      soundBtn.setAttribute('aria-label', on ? '소리 끄기' : '소리 켜기');
    };
    paintSound();
    soundBtn.addEventListener('click', () => { HT.audio.setEnabled(!HT.audio.enabled()); if (!HT.audio.enabled()) hush(); paintSound(); });
    const camBtn = demo ? null : h('button', { class: 'st-float-btn', type: 'button', 'aria-label': '카메라 바꾸기', html: HT.icon('refresh', 22) });
    const phaseChip = h('span', { class: 'st-live-phase' }, h('i', { class: 'st-dot warn' }), h('span', null, '준비'));
    const calib = h('div', { class: 'progress st-calib' }, h('div', { class: 'progress-fill', style: { width: '0%' } }));
    const camOff = h('div', { class: 'st-cam-off', hidden: true },
      h('p', null, '카메라가 꺼졌어요'),
      h('button', { class: 'btn btn-accent', type: 'button', on: { click: () => restartCam() } }, h('span', { html: HT.icon('camera', 20) }), '카메라 다시 켜기'));
    cam.append(mirror,
      h('div', { class: 'st-live-top' }, closeBtn, viewBadge, h('div', { class: 'st-live-top-r' }, camBtn, soundBtn)),
      h('div', { class: 'st-live-bottom' }, phaseChip, calib),
      camOff);
    const cue = h('p', { class: 'st-live-cue', role: 'status', 'aria-live': 'polite' }, demo ? '시범을 시작해요' : '카메라를 켜는 중이에요');
    const thresholds = [1, 2, 3].map((k) => (S.target * k) / 3);
    const stageEls = thresholds.map((th) => h('span', { class: 'st-stage-dot num' }, Math.round(th) + '초'));
    const stages = h('div', { class: 'st-stages', role: 'img', 'aria-label': S.target + '초 버티기 3단계' }, stageEls);
    const holdLine = h('p', { class: 'st-live-hold' }, '0.0초 · ' + S.target + '초 버티면 성공!');
    const pauseBtn = h('button', { class: 'btn st-live-pause', type: 'button' }, h('span', { html: HT.icon('pause', 22) }), '멈춤');
    const endBtn = h('button', { class: 'btn btn-accent st-live-end', type: 'button' }, h('span', { html: HT.icon('check', 22) }), '끝내기');
    const stats = h('p', { class: 'st-live-stats' }, '가장 오래 버틴 시간 0초 · 성공 0번');
    wrap.append(cam, h('div', { class: 'st-live-panel' },
      cue, stages, holdLine,
      h('div', { class: 'st-live-ctrl' }, pauseBtn, endBtn),
      stats,
      h('p', { class: 'st-live-foot' }, '녹화하지 않아요 · 휴대폰 카메라로 추정한 참고값이에요. 진단이 아니에요.')));
    root.appendChild(wrap);

    const state = AN().liveInit({ aspect: 0.5625, age: age(), target: S.target });
    let paused = false, lastDom = 0, vw = 0, vh = 0, lastPhase = null, spoken = '', spokenAt = -9;
    const PHASE = { calibrate: '키 재는 중', getlow: '자세 잡기', hold: '버티는 중', success: '성공!' };
    const VIEWW = { side: '옆모습', front: '앞모습', oblique: '비스듬히', unknown: '찾는 중' };

    function layout(aspect) {
      const maxW = Math.min(cam.clientWidth || window.innerWidth || 375, 480);
      const maxH = Math.max(260, Math.min(window.innerHeight * 0.5, 640));
      const w = Math.max(200, Math.min(maxW, maxH * aspect));
      mirror.style.width = w + 'px';
      mirror.style.height = w / aspect + 'px';
      cv.width = Math.round(w * dpr()); cv.height = Math.round((w / aspect) * dpr());
    }
    /** 새 한마디만 말로(1.2초 안에 또 바뀌면 다음 장면에서) */
    function say(text, force) {
      const now = performance.now() / 1000;
      if (!text || (text === spoken && !force)) return;
      if (!force && now - spokenAt < 1.2) return;
      spoken = text; spokenAt = now;
      speak(text);
    }
    function onFrame(frame, drawBg) {
      if (paused || !S) return;
      if (frame.width && frame.height && (frame.width !== vw || frame.height !== vh)) { vw = frame.width; vh = frame.height; layout(vw / vh); }
      const aspect = vw && vh ? vw / vh : 0.5625;
      const res = AN().liveStep(state, Object.assign({}, frame, { aspect }));
      const ctx = cv.getContext('2d');
      const cw = cv.width, ch = cv.height;
      ctx.clearRect(0, 0, cw, ch);
      if (drawBg) drawBg(ctx, cw, ch);
      if (frame.pose) overlay(ctx, cw, ch, frame.pose, { marks: res.marks, alpha: 0.95 });
      const tone = res.phase === 'success' ? 'good' : res.tone;
      wrap.className = 'st-live tone-' + tone;
      if (lastPhase === 'calibrate' && res.phase !== 'calibrate') { HT.audio.play('ding'); say(res.cue, true); }
      lastPhase = res.phase;
      const now = performance.now();
      if (now - lastDom > 110 || res.justSucceeded) {
        lastDom = now;
        const held = (Math.floor(res.holdT * 10) / 10).toFixed(1);
        stageEls.forEach((el, i) => {
          const done = res.phase === 'success' || res.holdT >= thresholds[i] - 1e-6;
          const cur = !done && (i === 0 || res.holdT >= thresholds[i - 1] - 1e-6) && res.phase === 'hold';
          el.className = 'st-stage-dot num' + (done ? ' done' : cur ? ' now' : '');
        });
        holdLine.textContent = res.phase === 'success' ? '성공! ' + state.target + '초 버텼어요' : held + '초 · ' + state.target + '초 버티면 성공!';
        cue.textContent = res.cue;
        phaseChip.lastChild.textContent = res.phase === 'hold' && tone === 'good' ? '초록색이에요' : PHASE[res.phase] || '';
        phaseChip.firstChild.className = 'st-dot ' + (tone === 'good' ? 'good' : tone === 'bad' ? 'bad' : 'warn');
        viewBadge.textContent = (demo ? '실시간 코치 시범' : '실시간 코치') + ' · ' + VIEWW[res.view || 'unknown'];
        calib.style.display = res.phase === 'calibrate' ? '' : 'none';
        if (res.calib != null) calib.firstChild.style.width = Math.round(res.calib * 100) + '%';
        stats.textContent = '가장 오래 버틴 시간 ' + (Math.round(state.longest * 10) / 10) + '초 · 성공 ' + state.rounds + '번';
      }
      say(res.cue, !!res.justSucceeded);
      if (res.justSucceeded) {
        HT.audio.play('ding'); HT.audio.play('star', 0.15);
        const r = stages.getBoundingClientRect();
        HT.fx.confetti({ x: r.left + r.width / 2, y: r.top + r.height / 2, count: 70, power: 700 });
        if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) {}
      }
    }
    pauseBtn.addEventListener('click', () => {
      paused = !paused;
      if (S.live && S.live.pause) S.live.pause(paused);
      if (!paused && S.live && S.live.resume) S.live.resume();
      if (paused) hush();
      pauseBtn.innerHTML = '';
      pauseBtn.append(h('span', { html: HT.icon(paused ? 'play' : 'pause', 22) }), paused ? '계속' : '멈춤');
    });
    if (camBtn) camBtn.addEventListener('click', async () => {
      if (!S.live || camBtn.disabled) return;
      camBtn.disabled = true;
      try { const f = await S.live.switchCamera(); S.facing = f; mirror.classList.toggle('flip', f === 'user'); }
      catch (e) { HT.ui.toast((e && e.friendly) || '카메라를 바꾸지 못했어요'); }
      finally { camBtn.disabled = false; }
    });
    endBtn.addEventListener('click', () => finish());
    function finish() {
      hush();
      const best = state.best;
      const longest = state.longest, rounds = state.rounds;
      const aspect = vw && vh ? vw / vh : 0.5625;
      clear();
      if (!best) {
        S.root.appendChild(head('실시간 코치', null, () => { clear(); renderLiveStart(); }));
        S.root.appendChild(h('section', { class: 'card' }, h('p', null, '아직 기본 자세를 잡은 순간이 없어요. 머리부터 발끝까지 나오게 서서 다시 해 볼까요?'),
          h('div', { class: 'grid2' }, h('button', { class: 'btn btn-primary', type: 'button', on: { click: () => { clear(); renderLive(o); } } }, '다시 하기'), h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => { clear(); renderStart(); } } }, '처음으로'))));
        return;
      }
      const shareBtn = shareIconBtn();
      S.root.appendChild(head(demo ? '실시간 코치 시범 결과' : '실시간 코치 결과', '가장 점수가 좋았던 순간이에요', () => { clear(); renderLiveStart(); }, shareBtn));
      const res = {
        score: best.score, view: best.view, dir: best.dir, viewText: AN().VIEW_TEXT[best.view], confidence: 'mid', confidenceWhy: '실시간은 한 순간만 봐서 사진보다 덜 정확해요',
        praise: best.praise, fix: best.fix, nextFix: null, checks: best.checks, marks: best.marks, metrics: best.metrics, arcs: [],
      };
      resultCards(res, { kind: 'live', demo, aspect, pose: best.pose, drill: 'live', longest, rounds, shareBtn, retake: () => { clear(); renderLive(o); } });
    }

    if (demo) {
      const seq = SIM().sequence('LIVE', { fps: 15 });
      layout(seq.aspect);
      vw = seq.width; vh = seq.height;
      let t0 = null, lastI = -1, pauseAt = 0, pausedTotal = 0;
      const loop = (now) => {
        if (!S) return;
        if (paused) { if (!pauseAt) pauseAt = now; raf(loop); return; }
        if (pauseAt) { pausedTotal += now - pauseAt; pauseAt = 0; }
        if (t0 == null) t0 = now;
        const tt = (now - t0 - pausedTotal) / 1000;
        const i = Math.min(seq.frames.length - 1, Math.floor(tt * seq.fps));
        if (i !== lastI) {
          lastI = i;
          const f = seq.frames[i];
          onFrame({ t: f.t, pose: f.pose, world: f.world, width: seq.width, height: seq.height }, (ctx, cw, ch) => SIM().draw(ctx, f, cw, ch));
        }
        if (i >= seq.frames.length - 1) { later(finish, 900); return; }
        raf(loop);
      };
      raf(loop);
      return;
    }
    // 실제 카메라: 다른 앱·화면 꺼짐이면 카메라를 끄고(배터리·사생활) 돌아오면 버튼으로 다시 켠다
    S.onVis = () => {
      if (!S) return;
      if (document.hidden) {
        if (S.live) { try { S.live.stop(); } catch (e) {} S.live = null; camOff.hidden = false; hush(); }
      } else if (S.live && S.live.resume && !paused) S.live.resume();
    };
    document.addEventListener('visibilitychange', S.onVis);
    layout(3 / 4);
    function startCam() {
      const g = GEN;
      cue.textContent = '카메라를 켜는 중이에요';
      return HT.pose.live.start(video, {
        facing: S.facing, stream: o.stream, fps: 20,
        onStatus: (t) => { if (g === GEN) cue.textContent = t; },
        onResult: (f) => { if (g === GEN) onFrame(f); },
        onEnded: () => { if (g === GEN && S) { if (S.live) { try { S.live.stop(); } catch (e) {} S.live = null; } camOff.hidden = false; hush(); } },
      }).then((ctl) => {
        if (g !== GEN || !S) { ctl.stop(); return; }
        S.live = ctl;
        camOff.hidden = true;
        const f = ctl.facing();
        mirror.classList.toggle('flip', f === 'user');
        cue.textContent = '먼저 똑바로 서요';
        say('먼저 똑바로 서요', true);
      });
    }
    function restartCam() {
      if (!S || S.live) return;
      startCam().catch((e) => { HT.ui.toast((e && e.friendly) || '카메라를 켤 수 없어요'); });
    }
    const g0 = GEN;
    startCam().catch((e) => {
      if (!S || g0 !== GEN) return;
      clear();
      S.root.appendChild(head('실시간 코치', null, () => { clear(); renderLiveStart(); }));
      S.root.appendChild(h('section', { class: 'card' },
        h('div', { class: 'card-row' }, h('span', { class: 'st-round warn', html: HT.icon('camera', 24) }), h('p', { class: 'grow' }, (e && e.friendly) || '카메라를 켤 수 없어요.')),
        h('div', { class: 'stack-8' },
          h('button', { class: 'btn btn-primary btn-block', type: 'button', on: { click: () => { clear(); renderLive({ demo: true }); } } }, '시범으로 보기'),
          h('div', { class: 'grid2' },
            h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => { clear(); renderPhotoStart(); } } }, '사진으로 하기'),
            h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => { clear(); renderVideoStart(); } } }, '영상으로 하기')))));
    });
  }

  /* ---------- 화면 등록 ---------- */
  HT.screens.register('stance', {
    nav: 'home', // 2026-12-10 시안: 자세 점검은 홈 메뉴에서 들어간다
    mount(root, params) {
      S = newState(root);
      params = params || {};
      const d = params.demo;
      if (d && SIM()) {
        if (SIM().PHOTOS[d]) return startPhotoDemo(d);
        if (d === 'LIVE') return renderLive({ demo: true });
        if (SIM().SEQUENCES[d]) return startVideoDemo(d);
      }
      if (params.mode === 'photo') return renderPhotoStart();
      if (params.mode === 'video') return renderVideoStart();
      if (params.mode === 'live') return renderLiveStart();
      renderStart();
    },
    unmount() { stopAll(); if (S) S.alive = false; S = null; },
  });

  /* ---------- 점검용 훅 ---------- */
  HT.stance = {
    test: {
      /** 시범 사진을 "실제 사진"처럼 결과 화면에 띄움(저장 흐름 확인용) */
      photoAsReal(id) { if (!S) return; clear(); const ph = SIM().photo(id || 'D'); const res = AN().analyzePhoto({ pose: ph.pose, world: ph.world, aspect: ph.aspect, age: age() }); showPhotoResult(res, { sim: ph, aspect: ph.aspect, pose: ph.pose, demo: false }); return res; },
      videoAsReal(id) { if (!S) return; clear(); const seq = SIM().sequence(id || 'H1'); const res = AN().analyzeSequence(seq.frames, { drill: seq.drill, aspect: seq.aspect, fps: seq.fps, age: age() }); showVideoResult(res, { kind: 'demo', seq, track: seq, aspect: seq.aspect, drill: seq.drill, asReal: true }); return res; },
      liveWithStream(stream) { if (!S) return; clear(); renderLive({ demo: false, stream }); },
      state: () => S,
    },
  };
})();
