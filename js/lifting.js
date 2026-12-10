/* 하프타임 자세 상담소 — lifting.js  (리프팅 점검 화면 #lift)
 * 처음 화면: 내 기록 · 다음 목표(내 최고 +1) · 시범 영상(A~D) · 영상 올리기 · 촬영 안내 · 최근 기록
 * 분석 화면: 영상(또는 시범 영상) 위에 몸의 점·뼈대·공 자취를 그리고, 터치마다 숫자가 올라간다.
 *            아래 시간 띠(공 높이·터치·떨어짐)를 눌러 원하는 곳을 다시 볼 수 있다.
 * 결과: 연속 N개 · 닿은 곳 · 자세 점수 · 잘한 점 1 · 고칠 점 1(+부모님용 1) · 개수 확인 → 기록 저장 · 결과 카드(HT.share)
 * 공개판 문구 원칙: 'AI 정확도'를 내세우지 않는다(휴대폰 카메라로 추정한 값, 진단 아님). 교정·부상 예방이라고 하지 않는다.
 */
(function () {
  'use strict';
  const HT = window.HT;
  const h = HT.h;
  const KO = { left: '왼발', right: '오른발', thigh: '허벅지', head: '머리', chest: '가슴', unknown: '몸' };
  const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [27, 29], [29, 31], [27, 31], [24, 26], [26, 28], [28, 30], [30, 32], [28, 32]];
  const DOTS = [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32];
  const C = { navy: '#26335B', navy2: '#3A4A7A', orange: '#F2A446', cream: '#FAF3E4', good: '#38A86B', alert: '#E0533D', ink: '#1B2333', brown: '#70583C', paper: '#F5ECD9', ochre: '#B77E48', white: '#FFFFFF' };

  const LIMIT_NOTE = '휴대폰 카메라로 추정한 값이라 실제와 조금 다를 수 있어요. 진단이 아니에요.';
  const S = { demoId: 'A' };
  // 분석 세대 번호: 새 분석·시범·화면 이동마다 올라간다. await 뒤에 번호가 바뀌었으면 늦게 온 결과는 버린다.
  let GEN = 0;
  function fresh() {
    Object.assign(S, { view: 'home', raf: 0, timers: [], urls: [], abort: null, player: null, track: null, res: null, source: null, saved: false, saving: false, confirmCount: 0, video: null, resultShown: false, onResize: null });
  }
  fresh();

  function later(fn, ms) { const id = setTimeout(fn, ms); S.timers.push(id); return id; }
  function stopAll() {
    GEN += 1;
    cancelAnimationFrame(S.raf);
    S.raf = 0;
    S.timers.forEach(clearTimeout);
    S.timers = [];
    if (S.abort) { try { S.abort.abort(); } catch (e) {} }
    S.abort = null;
    if (S.video) {
      try { S.video.pause(); S.video.removeAttribute('src'); S.video.load(); } catch (e) {}
      S.video = null;
    }
    S.urls.forEach((u) => URL.revokeObjectURL(u));
    S.urls = [];
    if (S.onResize) { window.removeEventListener('resize', S.onResize); S.onResize = null; }
    S.player = null;
  }

  /* ================= 처음 화면 ================= */
  function iconBox(name) { return h('span', { class: 'lf-icon-box', html: HT.icon(name, 26) }); }
  function statMini(label, val, unit) {
    return h('div', { class: 'lf-mini-stat' }, h('span', { class: 'lf-mini-label' }, label), h('span', { class: 'lf-mini-val num' }, String(val), h('small', null, unit)));
  }
  /** 다음 목표는 어제의 나: "내 최고 기록 N개 — 다음 목표 N+1개" (순위·남과 비교 없음) */
  function nextGoalRow(stats) {
    const best = stats.liftBest || 0;
    if (!best) {
      return h('div', { class: 'lf-next lf-next-empty' },
        h('span', { class: 'ic-wrap', html: HT.icon('target', 22) }),
        h('span', { class: 'lf-next-text' }, h('strong', null, '첫 기록을 남겨 봐요'), h('span', null, '영상을 올리면 연속 개수를 세어 기록해 둬요')));
    }
    return h('div', { class: 'lf-next' },
      h('span', { class: 'ic-wrap lf-next-ic', html: HT.icon('target', 24) }),
      h('span', { class: 'lf-next-text' },
        h('strong', null, '내 최고 기록 ' + best + '개 — 다음 목표 ' + (best + 1) + '개'),
        h('span', null, stats.liftWeakBest ? '약한 발 연속 최고 ' + stats.liftWeakBest + '개' : '약한 발로도 한번 도전해 봐요')));
  }
  function guideArt() {
    // 휴대폰을 옆에 두고 아이 옆모습을 찍는 그림
    return '<svg class="lf-guide-art" viewBox="0 0 300 120" role="img" aria-label="휴대폰을 2~3미터 옆에 세워 아이 옆모습과 공을 찍는 그림">' +
      '<line x1="10" y1="104" x2="290" y2="104" stroke="' + C.ochre + '" stroke-width="3" stroke-linecap="round"/>' +
      '<rect x="30" y="44" width="26" height="46" rx="5" fill="' + C.cream + '" stroke="' + C.navy + '" stroke-width="3"/>' +
      '<circle cx="43" cy="52" r="3" fill="' + C.navy + '"/>' +
      '<line x1="43" y1="90" x2="43" y2="104" stroke="' + C.navy + '" stroke-width="3"/><line x1="33" y1="104" x2="53" y2="104" stroke="' + C.navy + '" stroke-width="3"/>' +
      '<path d="M64 66 L196 40 M64 66 L196 104" stroke="' + C.orange + '" stroke-width="2" stroke-dasharray="5 5" fill="none"/>' +
      '<line x1="66" y1="114" x2="200" y2="114" stroke="' + C.brown + '" stroke-width="1.6"/><path d="M66 110v8M200 110v8" stroke="' + C.brown + '" stroke-width="1.6"/>' +
      '<text x="133" y="111" text-anchor="middle" font-size="11" font-weight="700" fill="' + C.brown + '" font-family="Noto Sans KR, sans-serif">2~3m</text>' +
      // 아이 옆모습
      '<circle cx="228" cy="34" r="9" fill="' + C.cream + '" stroke="' + C.navy + '" stroke-width="3"/>' +
      '<path d="M226 44 L224 72" stroke="' + C.navy + '" stroke-width="5" stroke-linecap="round"/>' +
      '<path d="M224 72 L222 88 L223 102" stroke="' + C.navy + '" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M224 72 L238 84 L246 96 L255 94" stroke="' + C.navy + '" stroke-width="3.5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<path d="M225 50 L212 64 M225 50 L240 60" stroke="' + C.navy + '" stroke-width="3" stroke-linecap="round"/>' +
      '<circle cx="257" cy="78" r="8" fill="' + C.white + '" stroke="' + C.navy + '" stroke-width="2.5"/>' +
      '<path d="M257 66 v-18" stroke="' + C.orange + '" stroke-width="2.4" stroke-dasharray="3 3"/>' +
      '</svg>';
  }
  function sparkline(vals) {
    if (vals.length < 2) return null;
    const w = 120, hh = 34, max = Math.max.apply(null, vals) || 1;
    const pts = vals.map((v, i) => [(i / (vals.length - 1)) * (w - 8) + 4, hh - 4 - (v / max) * (hh - 10)]);
    const last = pts[pts.length - 1];
    return h('span', {
      class: 'lf-spark',
      html: '<svg viewBox="0 0 ' + w + ' ' + hh + '" width="' + w + '" height="' + hh + '" aria-hidden="true">' +
        '<polyline points="' + pts.map((p) => p.map((x) => x.toFixed(1)).join(',')).join(' ') + '" fill="none" stroke="' + C.navy + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
        '<circle cx="' + last[0].toFixed(1) + '" cy="' + last[1].toFixed(1) + '" r="3.5" fill="' + C.orange + '" stroke="' + C.navy + '" stroke-width="1.5"/></svg>',
    });
  }

  function renderHome() {
    stopAll();
    S.view = 'home';
    const root = S.root;
    if (!root) return;
    root.innerHTML = '';
    const stats = HT.stats.get();
    root.appendChild(HT.ui.practiceSwitch('lift'));
    root.appendChild(HT.ui.head('리프팅', '공을 떨어뜨리지 않고 몇 번 이어 찰까요? 영상으로 개수와 자세를 같이 봐요.'));

    // 내 기록
    root.appendChild(h('div', { class: 'card navy lf-record' },
      h('div', { class: 'lf-record-top' },
        h('div', { class: 'lf-record-main' },
          h('span', { class: 'lf-on-navy-label' }, '내 최고 기록'),
          h('span', { class: 'lf-best-num num' }, String(stats.liftBest), h('small', null, '개 연속'))),
        h('div', { class: 'lf-record-side' }, statMini('연습', stats.liftSessions, '번'), statMini('자세 점수', stats.liftBestScore, '점'))
      ),
      nextGoalRow(stats)
    ));

    // 영상 올리기(큰 버튼 하나)
    root.appendChild(h('div', { class: 'card' },
      h('div', { class: 'card-row' }, iconBox('video'), h('div', { class: 'grow' }, h('h2', null, '우리 아이 영상 분석하기'), h('p', { class: 'muted' }, '찍어 둔 리프팅 영상을 올리면 공 차는 소리와 몸 움직임으로 세어 줘요'))),
      window.HT_ARTIFACT ? h('div', { class: 'example-note lf-artifact-note' }, h('span', { html: HT.icon('info', 18) }), h('span', null, '이 미리보기 링크에서는 시범 영상만 돼요. 실제 영상 분석은 공개 주소나 컴퓨터 시범판에서 돼요')) : null,
      h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'button', on: { click: startUpload } }, h('span', { html: HT.icon('upload', 20) }), '영상 올리기'),
      h('p', { class: 'muted small' }, '영상은 이 기기 안에서만 분석해요. 어디에도 보내거나 저장하지 않아요.')
    ));

    // 시범 선수(접힌 줄)
    const profiles = HT.liftSim.list();
    const desc = h('p', { class: 'lf-demo-desc' });
    const chipRow = h('div', { class: 'lf-demo-chips', role: 'group', 'aria-label': '시범 선수 고르기' });
    function paintChips() {
      chipRow.innerHTML = '';
      profiles.forEach((p) => {
        chipRow.appendChild(h('button', {
          class: 'chip' + (S.demoId === p.id ? ' on' : ''), type: 'button', 'aria-pressed': S.demoId === p.id ? 'true' : 'false',
          on: { click: () => { S.demoId = p.id; HT.audio.play('tap'); paintChips(); } },
        }, p.name.replace('시범 선수 ', '선수 ') + ' · ' + p.level));
      });
      const cur = HT.liftSim.PROFILES[S.demoId];
      desc.textContent = cur.desc;
    }
    paintChips();
    root.appendChild(HT.ui.fold('play', '시범 선수로 먼저 보기', [
      h('p', { class: 'muted small' }, '가상의 선수 영상으로 분석이 어떻게 되는지 먼저 봐요. 시범 기록은 우리 아이 기록에 넣지 않아요.'),
      chipRow,
      desc,
      h('button', { class: 'btn btn-accent btn-block', type: 'button', on: { click: () => startDemo(S.demoId) } }, h('span', { html: HT.icon('play', 20) }), '시범 영상 분석하기'),
    ], { badge: '가상 선수', open: !stats.liftSessions }));

    // 촬영 안내(접힌 줄)
    const tips = [
      ['eye', '옆에서 찍어요', '발 모양과 공 높이가 잘 보여요'],
      ['camera', '온몸과 공이 다 나오게', '머리부터 발끝, 공이 올라가는 높이까지'],
      ['footprint', '2~3m 떨어져서, 세로로', '휴대폰은 세워 두거나 어른이 들고'],
      ['sparkle', '밝은 곳에서', '어두우면 공을 놓치기 쉬워요'],
      ['clock', '1분 안으로, 보통 속도로 찍어요', '슬로모션은 안 돼요(가능하면 60fps)'],
      ['soundOn', '소리를 켠 채로', '공 차는 "툭" 소리로 세요. 숫자는 크게 세지 않아도 돼요'],
    ];
    root.appendChild(HT.ui.fold('camera', '이렇게 찍으면 잘 세어요', [
      h('div', { html: guideArt() }),
      h('div', { class: 'lf-guide' }, tips.map((t) => h('div', { class: 'lf-guide-item' },
        h('span', { class: 'list-ic', html: HT.icon(t[0], 20) }),
        h('div', { class: 'grow' }, h('strong', null, t[1]), h('span', { class: 'muted small' }, t[2]))
      ))),
    ]));

    // 최근 기록
    const hist = HT.history.list('lift');
    if (hist.length) {
      const card = h('div', { class: 'card' });
      const counts = hist.slice(0, 10).map((e) => e.count || 0).reverse();
      card.appendChild(h('div', { class: 'section-title' }, h('h2', null, '최근 기록'), sparkline(counts)));
      const list = h('div', { class: 'list' });
      hist.slice(0, 5).forEach((e) => {
        list.appendChild(h('div', { class: 'list-item' },
          h('span', { class: 'list-ic', html: HT.icon('ball', 20) }),
          h('div', { class: 'grow' },
            h('div', { class: 'lf-hist-title' }, h('span', { class: 'num lf-hist-num' }, String(e.count)), '개 연속', e.newBest ? h('span', { class: 'badge' }, '최고') : null),
            h('span', { class: 'muted small' }, HT.fmtDate(e.ts) + ' ' + HT.fmtTime(e.ts) + (e.score ? ' · 자세 ' + e.score + '점' : ''))
          ),
          h('span', { class: 'badge soft' }, e.source === 'video' ? '영상' : e.source === 'manual' ? '직접' : '시범')
        ));
      });
      card.appendChild(list);
      root.appendChild(card);
    }
    root.appendChild(HT.ui.footnote());
  }

  /** 무대 비율 맞추기: 가로 영상이면 폭을 다 쓴다 */
  function setAspect(stage, w, hh) {
    if (!w || !hh) return;
    stage.style.aspectRatio = w + ' / ' + hh;
    stage.style.maxWidth = w > hh ? '100%' : '';
  }

  /* ================= 분석 화면 ================= */
  function renderStage(kind, aspect) {
    const root = S.root;
    root.innerHTML = '';
    S.view = 'analyze';
    S.resultShown = false;
    window.scrollTo(0, 0);
    const title = kind === 'demo' ? HT.liftSim.PROFILES[S.demoId].name + ' 분석' : '우리 아이 영상 분석';
    const sub = kind === 'demo' ? HT.liftSim.PROFILES[S.demoId].level + ' · ' + HT.liftSim.PROFILES[S.demoId].desc : '공 차는 소리와 몸 움직임으로 세어요';
    root.appendChild(HT.ui.head(title, sub, () => renderHome()));

    const stage = h('div', { class: 'lf-stage', style: { aspectRatio: aspect || '9 / 16' } });
    let video = null;
    if (kind === 'video') {
      video = h('video', { class: 'lf-video', playsinline: true, muted: true, preload: 'auto' });
      video.muted = true;
      video.playsInline = true;
      stage.appendChild(video);
    }
    const canvas = h('canvas', { class: 'lf-canvas', 'aria-label': kind === 'demo' ? '시범 영상과 몸의 점' : '영상 위 몸의 점과 공' });
    stage.appendChild(canvas);
    const countNum = h('span', { class: 'lf-count-num num' }, '0');
    const countBox = h('div', { class: 'lf-count' }, h('span', { class: 'lf-count-label' }, '연속'), countNum);
    const bestNum = h('span', { class: 'num' }, '0');
    const hud = h('div', { class: 'lf-hud' }, countBox, h('div', { class: 'lf-hud-best' }, '이번 최고 ', bestNum));
    stage.appendChild(hud);
    const status = h('div', { class: 'lf-status', role: 'status', 'aria-live': 'polite' }, '준비 중');
    stage.appendChild(status);

    const playBtn = h('button', { class: 'icon-btn lf-play', type: 'button', 'aria-label': '재생', html: HT.icon('play', 24) });
    const speedSeg = h('div', { class: 'seg lf-speed', role: 'group', 'aria-label': '빠르기' },
      h('button', { type: 'button', class: 'on', dataset: { sp: '1' } }, '1배'),
      h('button', { type: 'button', dataset: { sp: '2' } }, '2배'));
    const ptsBtn = h('button', { class: 'chip on lf-pts', type: 'button', 'aria-pressed': 'true' }, h('span', { html: HT.icon('eye', 18) }), '점 보기');
    const controls = h('div', { class: 'lf-controls' }, playBtn, speedSeg, ptsBtn);
    const timeline = h('canvas', { class: 'lf-timeline', 'aria-label': '시간 띠: 공 높이, 터치, 떨어진 곳. 눌러서 이동' });
    const skip = h('button', { class: 'link-btn lf-skip', type: 'button' }, '결과 바로 보기');
    const result = h('div', { class: 'stack lf-result' });

    root.appendChild(h('div', { class: 'card lf-stage-card' }, h('div', { class: 'lf-stage-wrap' }, stage), controls, timeline, h('div', { class: 'row-between' }, h('span', { class: 'muted small lf-legend' },
      h('i', { class: 'lf-lg lf-lg-foot' }), '오른발 ', h('i', { class: 'lf-lg lf-lg-thigh' }), '왼발 ', h('i', { class: 'lf-lg lf-lg-drop' }), '떨어짐'), skip)));
    root.appendChild(result);
    S.video = video;
    return { stage, canvas, video, countNum, countBox, bestNum, status, playBtn, speedSeg, ptsBtn, timeline, skip, result };
  }

  /* ---- 그리기: 뼈대·점·공 자취 ---- */
  function drawSkeleton(ctx, pose, w, hh, dpr) {
    if (!pose) return;
    const lw = Math.max(2, 2.4 * dpr);
    ctx.lineCap = 'round';
    BONES.forEach(([a, b]) => {
      const p = pose[a], q = pose[b];
      if (!p || !q) return;
      const alpha = Math.min(p.v == null ? 1 : p.v, q.v == null ? 1 : q.v) < 0.5 ? 0.35 : 0.95;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = C.cream;
      ctx.lineWidth = lw + 2.6 * dpr;
      ctx.beginPath(); ctx.moveTo(p.x * w, p.y * hh); ctx.lineTo(q.x * w, q.y * hh); ctx.stroke();
      ctx.strokeStyle = C.navy;
      ctx.lineWidth = lw;
      ctx.beginPath(); ctx.moveTo(p.x * w, p.y * hh); ctx.lineTo(q.x * w, q.y * hh); ctx.stroke();
    });
    DOTS.forEach((i) => {
      const p = pose[i];
      if (!p) return;
      ctx.globalAlpha = (p.v == null ? 1 : p.v) < 0.5 ? 0.4 : 1;
      ctx.fillStyle = C.orange;
      ctx.strokeStyle = C.navy;
      ctx.lineWidth = 1.4 * dpr;
      ctx.beginPath(); ctx.arc(p.x * w, p.y * hh, 3.6 * dpr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    });
    ctx.globalAlpha = 1;
  }
  function drawBall(ctx, track, idx, w, hh, dpr) {
    const fr = track.frames;
    // 자취(최근 0.5초)
    const n = Math.round(track.fps * 0.5);
    for (let k = n; k >= 1; k--) {
      const f = fr[idx - k];
      if (!f || !f.ball) continue;
      ctx.globalAlpha = 0.5 * (1 - k / (n + 1));
      ctx.fillStyle = C.orange;
      ctx.beginPath(); ctx.arc(f.ball.x * w, f.ball.y * hh, Math.max(2, f.ball.r * w * 0.28), 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    const f = fr[idx];
    if (f && f.ball) {
      ctx.strokeStyle = f.ball.src === 'track' ? C.cream : C.orange;
      ctx.lineWidth = 3 * dpr;
      ctx.setLineDash(f.ball.src === 'track' ? [5 * dpr, 4 * dpr] : []);
      ctx.beginPath(); ctx.arc(f.ball.x * w, f.ball.y * hh, f.ball.r * w + 4 * dpr, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  /* ---- 재생기 ---- */
  function makePlayer(ui, kind) {
    const track = S.track, res = S.res;
    const P = { t: 0, playing: false, speed: 1, showPts: true, firstDone: false, flashes: [], dropShownFor: -1, lastNow: 0, scrubbing: false };
    const dur = track.duration;
    const touches = res.touches.slice().sort((a, b) => a.t - b.t);
    const runs = res.runs;
    const ctx = ui.canvas.getContext('2d');
    const tctx = ui.timeline.getContext('2d');
    let cw = 0, ch = 0, dpr = 1, tw = 0, th = 0;

    function sizeCanvases() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const r = ui.canvas.getBoundingClientRect();
      const ncw = Math.max(10, Math.round(r.width * dpr)), nch = Math.max(10, Math.round(r.height * dpr));
      if (ncw !== cw || nch !== ch) { cw = ncw; ch = nch; ui.canvas.width = cw; ui.canvas.height = ch; }
      const tr = ui.timeline.getBoundingClientRect();
      const ntw = Math.max(10, Math.round(tr.width * dpr)), nth = Math.max(10, Math.round(tr.height * dpr));
      if (ntw !== tw || nth !== th) { tw = ntw; th = nth; ui.timeline.width = tw; ui.timeline.height = th; }
    }
    S.onResize = () => { sizeCanvases(); draw(); };
    window.addEventListener('resize', S.onResize);

    const idxAt = (t) => Math.max(0, Math.min(track.frames.length - 1, Math.round(t * track.fps)));

    /** 지금까지 시작된 마지막 연속 구간(떨어진 뒤에도 다음 구간이 시작될 때까지 그 숫자를 보여 줌) */
    function runAt(t) {
      let ri = -1;
      runs.forEach((r, i) => { if (t >= r.start - 0.05) ri = i; });
      return ri;
    }
    function countAt(t) {
      const ri = runAt(t);
      if (ri < 0) return { count: 0, run: -1 };
      const r = runs[ri];
      let c = 0;
      r.touches.forEach((ti) => { if (res.touches[ti].t <= t + 1e-6) c++; });
      return { count: c, run: ri };
    }
    function bestUntil(t) {
      let b = 0;
      runs.forEach((r, i) => {
        if (r.start > t) return;
        let c = 0;
        r.touches.forEach((ti) => { if (res.touches[ti].t <= t + 1e-6) c++; });
        b = Math.max(b, c);
      });
      return b;
    }
    function paintCounter(t) {
      const c = countAt(t);
      ui.countNum.textContent = c.count;
      ui.bestNum.textContent = bestUntil(t);
      const r = c.run >= 0 ? runs[c.run] : null;
      const dropped = r && t >= r.dropT - 0.02 && r.endReason === 'drop';
      ui.countBox.classList.toggle('lf-dropped', !!dropped);
    }

    function draw() {
      if (!cw) sizeCanvases();
      const idx = idxAt(P.t);
      const f = track.frames[idx];
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cw, ch);
      if (kind === 'demo') HT.liftSim.draw(ctx, f, cw, ch);
      if (P.showPts) {
        drawSkeleton(ctx, f.pose, cw, ch, dpr);
        drawBall(ctx, track, idx, cw, ch, dpr);
      }
      // 터치 반짝
      const now = performance.now();
      P.flashes = P.flashes.filter((fl) => now - fl.t0 < 450);
      P.flashes.forEach((fl) => {
        const k = (now - fl.t0) / 450;
        ctx.globalAlpha = 1 - k;
        ctx.strokeStyle = C.good;
        ctx.lineWidth = 4 * dpr;
        ctx.beginPath(); ctx.arc(fl.x * cw, fl.y * ch, (18 + 40 * k) * dpr, 0, Math.PI * 2); ctx.stroke();
      });
      ctx.globalAlpha = 1;
      drawTimeline();
    }

    function drawTimeline() {
      if (!tw) return;
      const c = tctx;
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, tw, th);
      const pad = 6 * dpr;
      const X = (t) => pad + (t / dur) * (tw - pad * 2);
      const top = 16 * dpr, bot = th - 18 * dpr;
      const Y = (v) => bot - Math.max(0, Math.min(1.3, v)) / 1.3 * (bot - top);
      // 바탕
      c.fillStyle = C.paper;
      roundRect(c, 0, 0, tw, th, 10 * dpr); c.fill();
      // 연속 구간 띠
      runs.forEach((r, i) => {
        c.fillStyle = i === res.bestRun ? 'rgba(242,164,70,.22)' : 'rgba(38,51,91,.07)';
        c.fillRect(X(r.start), top - 10 * dpr, Math.max(2, X(r.dropT) - X(r.start)), bot - top + 10 * dpr);
        c.fillStyle = C.navy;
        c.font = '700 ' + 11 * dpr + 'px "Noto Sans KR", sans-serif';
        c.textBaseline = 'top';
        c.fillText(r.count + '개', X(r.start) + 3 * dpr, 2 * dpr);
      });
      // 공 높이 선
      c.strokeStyle = C.navy;
      c.lineWidth = 1.6 * dpr;
      c.beginPath();
      let pen = false;
      res.timeline.forEach((p) => {
        if (p.y == null) { pen = false; return; }
        const x = X(p.t), y = Y(p.y);
        if (!pen) { c.moveTo(x, y); pen = true; } else c.lineTo(x, y);
      });
      c.stroke();
      // 터치 점
      touches.forEach((tc) => {
        c.fillStyle = tc.surface === 'left' ? C.navy : C.orange; // 오른발 주황 · 왼발 곤색
        c.strokeStyle = C.navy;
        c.lineWidth = 1 * dpr;
        c.beginPath(); c.arc(X(tc.t), th - 9 * dpr, 3.6 * dpr, 0, Math.PI * 2); c.fill(); c.stroke();
      });
      // 떨어짐
      runs.forEach((r) => {
        if (r.endReason !== 'drop') return;
        const x = X(r.dropT), y = th - 9 * dpr, s = 4 * dpr;
        c.strokeStyle = C.alert;
        c.lineWidth = 2 * dpr;
        c.beginPath(); c.moveTo(x - s, y - s); c.lineTo(x + s, y + s); c.moveTo(x + s, y - s); c.lineTo(x - s, y + s); c.stroke();
      });
      // 재생 위치
      const px = X(P.t);
      c.strokeStyle = C.orange;
      c.lineWidth = 2.5 * dpr;
      c.beginPath(); c.moveTo(px, 2 * dpr); c.lineTo(px, th - 2 * dpr); c.stroke();
      c.fillStyle = C.orange;
      c.beginPath(); c.arc(px, 4 * dpr, 4 * dpr, 0, Math.PI * 2); c.fill();
    }
    function roundRect(c, x, y, w, hh, r) {
      c.beginPath();
      c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.quadraticCurveTo(x + w, y, x + w, y + r);
      c.lineTo(x + w, y + hh - r); c.quadraticCurveTo(x + w, y + hh, x + w - r, y + hh);
      c.lineTo(x + r, y + hh); c.quadraticCurveTo(x, y + hh, x, y + hh - r);
      c.lineTo(x, y + r); c.quadraticCurveTo(x, y, x + r, y); c.closePath();
    }

    /** prev → now 사이에 지난 터치·떨어짐에 소리·효과 */
    function crossEvents(prev, now) {
      if (now <= prev) return;
      touches.forEach((tc) => {
        if (tc.t > prev && tc.t <= now) {
          HT.audio.play('count');
          P.flashes.push({ x: tc.x, y: tc.y, t0: performance.now() });
          const r = ui.canvas.getBoundingClientRect();
          const c = countAt(tc.t + 1e-4);
          HT.fx.floatText(r.left + tc.x * r.width, r.top + tc.y * r.height - 30, '+1 ' + (KO[tc.surface] || ''), 'orange');
          ui.countBox.classList.remove('lf-bump');
          void ui.countBox.offsetWidth;
          ui.countBox.classList.add('lf-bump');
          if (c.count > 0 && c.count % 10 === 0) HT.audio.play('star', 0.05);
        }
      });
      runs.forEach((r, i) => {
        if (r.endReason === 'drop' && r.dropT > prev && r.dropT <= now) {
          HT.audio.play('soft');
          HT.fx.shake(ui.countBox);
          ui.status.textContent = '떨어졌어요! 이번 연속은 ' + r.count + '개';
        }
      });
    }

    function setPlaying(on) {
      P.playing = on;
      ui.playBtn.innerHTML = HT.icon(on ? 'pause' : 'play', 24);
      ui.playBtn.setAttribute('aria-label', on ? '멈춤' : '재생');
      if (kind === 'video' && S.video) {
        if (on) {
          S.video.playbackRate = P.speed;
          const pr = S.video.play();
          // 자동 재생이 막히면(휴대폰 절전·인앱 브라우저 등) 멈춘 상태로 두고 결과는 바로 보여 준다
          if (pr && pr.catch) pr.catch(() => {
            if (!S.root || S.view !== 'analyze') return;
            P.playing = false;
            ui.playBtn.innerHTML = HT.icon('play', 24);
            ui.playBtn.setAttribute('aria-label', '재생');
            ui.status.textContent = '재생 버튼을 눌러 결과를 봐요';
            if (!P.firstDone) { P.firstDone = true; onFirstEnd(); }
          });
        } else S.video.pause();
      }
      if (on) {
        P.lastNow = performance.now();
        if (!S.raf) S.raf = requestAnimationFrame(loop);
      }
    }
    function loop(now) {
      S.raf = 0;
      if (!S.root || S.view !== 'analyze') return;
      const prev = P.t;
      if (P.playing) {
        if (kind === 'demo') {
          P.t = Math.min(dur, P.t + ((now - P.lastNow) / 1000) * P.speed);
        } else if (S.video) {
          P.t = Math.min(dur, S.video.currentTime || 0);
        }
        P.lastNow = now;
        crossEvents(prev, P.t);
        paintCounter(P.t);
        if (P.t >= dur - 1e-3 || (kind === 'video' && S.video && S.video.ended)) {
          setPlaying(false);
          if (!P.firstDone) { P.firstDone = true; onFirstEnd(); }
          else ui.status.textContent = '다시 보려면 재생을 눌러요';
        }
      }
      draw();
      if (P.playing || P.flashes.length) S.raf = requestAnimationFrame(loop);
    }

    function seekTo(t) {
      P.t = Math.max(0, Math.min(dur, t));
      if (kind === 'video' && S.video) { try { S.video.currentTime = P.t; } catch (e) {} }
      paintCounter(P.t);
      draw();
    }
    // 결과의 '터치 순서'에서 누르면 그 터치 바로 앞 장면으로(멈춘 채) 보여 준다
    S.seekReplay = (t) => {
      setPlaying(false);
      seekTo(t);
      try { ui.stage.scrollIntoView({ behavior: HT.reducedMotion() ? 'auto' : 'smooth', block: 'center' }); } catch (e) {}
    };

    // 조작
    ui.playBtn.addEventListener('click', () => {
      HT.audio.play('tap');
      if (P.playing) setPlaying(false);
      else {
        if (P.t >= dur - 0.05) seekTo(0);
        ui.status.textContent = P.firstDone ? '다시 보는 중' : '분석 중 · 몸의 점과 공을 따라가요';
        setPlaying(true);
      }
    });
    ui.speedSeg.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-sp]');
      if (!b) return;
      P.speed = Number(b.dataset.sp);
      Array.from(ui.speedSeg.children).forEach((x) => x.classList.toggle('on', x === b));
      if (kind === 'video' && S.video) S.video.playbackRate = P.speed;
      HT.audio.play('tap');
    });
    ui.ptsBtn.addEventListener('click', () => {
      P.showPts = !P.showPts;
      ui.ptsBtn.classList.toggle('on', P.showPts);
      ui.ptsBtn.setAttribute('aria-pressed', P.showPts ? 'true' : 'false');
      draw();
    });
    // 시간 띠 끌기
    function tlTime(e) {
      const r = ui.timeline.getBoundingClientRect();
      const pad = 6;
      return ((e.clientX - r.left - pad) / Math.max(1, r.width - pad * 2)) * dur;
    }
    ui.timeline.addEventListener('pointerdown', (e) => {
      P.scrubbing = true;
      try { ui.timeline.setPointerCapture(e.pointerId); } catch (er) {}
      if (P.playing) setPlaying(false);
      seekTo(tlTime(e));
    });
    ui.timeline.addEventListener('pointermove', (e) => { if (P.scrubbing) seekTo(tlTime(e)); });
    const endScrub = () => { P.scrubbing = false; };
    ui.timeline.addEventListener('pointerup', endScrub);
    ui.timeline.addEventListener('pointercancel', endScrub);
    ui.timeline.tabIndex = 0;
    ui.timeline.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') { seekTo(P.t + 0.5); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { seekTo(P.t - 0.5); e.preventDefault(); }
    });
    ui.skip.addEventListener('click', () => {
      setPlaying(false);
      seekTo(dur);
      if (!P.firstDone) { P.firstDone = true; onFirstEnd(); }
    });

    function onFirstEnd() {
      // 마지막 화면에 터치 반짝임·"+1" 글자가 멈춰 남지 않게 지운다
      P.flashes = [];
      document.querySelectorAll('.fx-float').forEach((el) => el.remove());
      draw();
      ui.status.textContent = '분석 끝! 아래에서 결과를 봐요';
      HT.audio.play('ding');
      showResult(ui);
    }

    sizeCanvases();
    paintCounter(0);
    draw();
    return { play: () => setPlaying(true), pause: () => setPlaying(false), seekTo, P, draw, sizeCanvases };
  }

  /* ================= 결과 ================= */
  function scoreRing(score) {
    const r = 30, c = 2 * Math.PI * r, k = Math.max(0, Math.min(1, score / 100));
    return h('div', {
      class: 'lf-score',
      html: '<svg viewBox="0 0 76 76" width="76" height="76" aria-hidden="true"><circle cx="38" cy="38" r="' + r + '" fill="none" stroke="' + C.paper + '" stroke-width="8"/>' +
        '<circle cx="38" cy="38" r="' + r + '" fill="none" stroke="' + C.orange + '" stroke-width="8" stroke-linecap="round" stroke-dasharray="' + (c * k).toFixed(1) + ' ' + c.toFixed(1) + '" transform="rotate(-90 38 38)"/></svg>' +
        '<span class="lf-score-num num">' + score + '</span>',
    }, h('span', { class: 'lf-score-label' }, '자세 점수'));
  }

  function showResult(ui) {
    if (S.resultShown) return;
    S.resultShown = true;
    const res = S.res;
    const box = ui.result;
    box.innerHTML = '';
    S.confirmCount = res.count;
    if (!res.totalTouches) {
      // 하나도 못 찾음: 다시 찍는 방법 안내 + 부모가 직접 개수 넣기
      S.source = S.source === 'video' ? 'manual' : S.source;
      box.appendChild(h('div', { class: 'card' },
        h('div', { class: 'card-row' }, h('span', { class: 'lf-icon-box', html: HT.icon('info', 26) }),
          h('div', { class: 'grow' }, h('h3', null, '터치를 찾지 못했어요'), h('p', { class: 'muted' }, '옆에서, 온몸과 공이 다 보이게, 밝은 곳에서 다시 찍어 주세요. 직접 센 개수가 있으면 아래에 넣어 저장할 수 있어요.')))));
      box.appendChild(confirmCard());
      box.appendChild(HT.ui.footnote());
      return;
    }

    // 1) 큰 숫자
    const runsTxt = res.runs.length > 1 ? '끊기기 전까지 ' + res.runs.map((r) => r.count + '개').join(', ') : null;
    const best = (HT.stats.get().liftBest || 0);
    const goal = Math.max(best, res.count) + 1;
    const main = h('div', { class: 'card navy lf-result-main' },
      h('div', { class: 'lf-result-top' },
        h('div', { class: 'lf-result-count' },
          h('span', { class: 'lf-on-navy-label' }, '가장 긴 연속'),
          h('span', { class: 'lf-result-num num' }, String(res.count), h('small', null, '개'))),
        res.score ? scoreRing(res.score) : null),
      h('p', { class: 'lf-result-sub' }, '전체 터치 ' + res.totalTouches + '번 · 다음 목표 ' + goal + '개'),
      (runsTxt || res.weakCount >= 2 || res.confidence === 'mid') ? h('div', { class: 'row' },
        runsTxt ? h('span', { class: 'badge soft' }, runsTxt) : null,
        res.weakCount >= 2 ? h('span', { class: 'badge soft' }, '약한 발 연속 ' + res.weakCount + '개') : null,
        res.confidence === 'mid' ? h('span', { class: 'badge' }, '개수를 한 번 확인해 주세요') : null) : null,
      res.confidence === 'low' ? h('p', { class: 'small lf-warn-note' }, res.meta && res.meta.mode === 'sound'
        ? '닿은 순간의 몸이 잘 안 보였어요 — 개수를 확인해 주세요. 온몸이 나오게, 소리를 켜고 다시 찍으면 더 정확해요.'
        : '공이 잘 안 보였어요 — 개수를 확인해 주세요. 옆에서, 밝은 곳에서 다시 찍으면 더 정확해요.') : null
    );
    box.appendChild(main);
    box.appendChild(h('div', { class: 'card lf-surf-card' }, h('h3', null, '닿은 곳'), surfaceBars(res), touchSeq(res)));

    // 2) 잘한 점
    if (res.good) {
      box.appendChild(h('div', { class: 'card lf-good' },
        h('div', { class: 'card-row' },
          h('span', { class: 'lf-good-ic', html: HT.icon('check', 24) }),
          h('div', { class: 'grow' }, h('span', { class: 'lf-kicker' }, '잘했어요'), h('h3', null, res.good.text)))));
    }
    // 3) 고칠 점 — 아이에게는 하나만. 두 번째는 부모님용 자세히 보기에 '다음에 볼 것'으로
    const fixCard = h('div', { class: 'card lf-fix-card' }, h('span', { class: 'lf-kicker' }, '이것만 바꿔 봐요'));
    if (!res.fixes.length) {
      fixCard.appendChild(h('p', null, '고칠 점이 거의 없어요! 다음엔 약한 발로도 도전해 봐요.'));
    } else {
      const fx = res.fixes[0];
      fixCard.appendChild(h('div', { class: 'lf-fix' },
        diagram(fx.id),
        h('div', { class: 'lf-fix-text' }, h('h3', null, fx.title), h('p', null, fx.text))));
    }
    box.appendChild(fixCard);

    // 4) 부모님용 자세히
    const nextFix = res.fixes[1];
    box.appendChild(HT.ui.fold('book', '부모님용 자세히 보기', [
      nextFix ? h('div', { class: 'lf-next-fix' },
        h('span', { class: 'lf-kicker' }, '다음에 볼 것'),
        h('div', { class: 'lf-fix' }, diagram(nextFix.id), h('div', { class: 'lf-fix-text' }, h('h3', null, nextFix.title), h('p', null, nextFix.text))),
        h('p', { class: 'muted small' }, '첫 번째가 익숙해지면 그다음에 말해 주세요.')) : null,
      checksTable(res),
    ], { cls: 'lf-detail' }));

    // 5) 개수 확인 → 저장
    box.appendChild(confirmCard());
    box.appendChild(HT.ui.footnote());
    later(() => { try { main.scrollIntoView({ behavior: HT.reducedMotion() ? 'auto' : 'smooth', block: 'start' }); } catch (e) {} }, 250);
  }

  function surfaceBars(res) {
    const order = ['right', 'left']; // 닿은 곳은 왼발·오른발로만 센다(2026-12-10)
    const s = res.surfaces;
    const max = Math.max(1, ...order.map((k) => s[k] || 0));
    const rows = order.filter((k) => k === 'right' || k === 'left' || s[k] > 0).map((k) =>
      h('div', { class: 'lf-surf-row' },
        h('span', { class: 'lf-surf-label' }, KO[k] + (k === res.strongFoot ? '' : (k === 'left' || k === 'right') ? ' (약한 발)' : '')),
        h('span', { class: 'lf-surf-track' }, h('span', { class: 'lf-surf-bar' + (k === 'left' ? ' thigh' : ''), style: { width: ((s[k] || 0) / max * 100).toFixed(0) + '%' } })),
        h('span', { class: 'lf-surf-num num' }, String(s[k] || 0))));
    return h('div', { class: 'lf-surfaces', 'aria-label': '닿은 곳별 터치 수' }, rows);
  }

  /** 가장 긴 연속의 터치 순서: 1 오른발 · 2 왼발 … (누르면 그 장면으로) */
  function touchSeq(res) {
    const run = res.runs[res.bestRun];
    const list = (run && run.touches ? run.touches.map((k) => res.touches[k]) : res.touches).filter(Boolean);
    if (!list.length) return null;
    const cls = (sf) => (sf === 'left' ? 'thigh' : 'foot'); // 왼발 = 곤색 번호, 오른발 = 주황 번호
    return h('div', { class: 'lf-touch-seq' },
      h('p', { class: 'small muted' }, '가장 긴 연속, 터치 순서예요. 누르면 그 장면을 보여 줘요'),
      h('div', { class: 'lf-touch-strip', role: 'list', 'aria-label': '터치 순서' },
        list.map((tc, k) => h('button', {
          class: 'lf-touch-chip ' + cls(tc.surface), type: 'button', role: 'listitem',
          'aria-label': (k + 1) + '번째 터치 ' + (KO[tc.surface] || '몸') + ', 그 장면 보기',
          on: { click: () => { HT.audio.play('tap'); if (S.seekReplay) S.seekReplay(Math.max(0, tc.t - 0.35)); } },
        }, h('span', { class: 'lf-touch-n num' }, String(k + 1)), KO[tc.surface] || '몸'))));
  }

  function checksTable(res) {
    const list = h('div', { class: 'lf-checks', role: 'list' });
    res.checks.forEach((c) => {
      const val = c.value == null ? '—' : c.unit === '키' ? (c.value * 100).toFixed(c.id === 'drift' ? 1 : 0) + '%' : c.unit === '%' ? (c.value * 100).toFixed(0) + '%' : c.unit === '°' ? Math.round(c.value) + '°' : Number(c.value).toFixed(2);
      list.appendChild(h('div', { class: 'lf-check', role: 'listitem' },
        h('div', { class: 'lf-check-head' },
          h('strong', null, c.name),
          h('span', { class: 'num lf-td-val' }, val),
          c.status === 'ok' ? h('span', { class: 'badge good' }, '좋아요') : c.status === 'warn' ? h('span', { class: 'badge' }, c.relatedTo ? '발목 영향' : '연습해요') : h('span', { class: 'badge soft' }, '못 쟀어요')),
        h('p', { class: 'lf-td-detail' }, c.detail)));
    });
    return h('div', { class: 'stack-8' },
      list,
      h('p', { class: 'muted small' }, res.meta && res.meta.mode === 'sound'
        ? '공 차는 소리로 닿은 순간 ' + res.meta.sounds + '번을 찾고, 그 순간의 몸을 봤어요(몸이 보임 ' + Math.round(res.poseSeenRatio * 100) + '% · 공이 보임 ' + Math.round(res.ballSeenRatio * 100) + '%). 공 높이는 이 방법으로 재지 않아요. 자세 점수는 점검 항목에서 고칠 점만큼 뺀 값이에요(100점 만점, 개수와는 따로).'
        : '공이 보인 시간 ' + Math.round(res.ballSeenRatio * 100) + '% · 몸이 보인 시간 ' + Math.round(res.poseSeenRatio * 100) + '% · 자세 점수는 9가지 점검에서 고칠 점만큼 뺀 값이에요(100점 만점, 개수와는 따로).'),
      h('p', { class: 'muted small' }, LIMIT_NOTE + ' 아이에게는 잘한 점 하나와 고칠 점 하나만 말해 주는 게 좋아요.'));
  }

  function confirmCard() {
    if (S.source === 'demo') {
      // 시범 선수 결과는 우리 아이 기록에 넣지 않는다
      return h('div', { class: 'card lf-confirm' },
        h('p', { class: 'muted lf-demo-note' }, '시범 선수 기록이라 우리 아이 기록에는 넣지 않아요'),
        feedbackNote(),
        h('div', { class: 'grid2' },
          h('button', { class: 'btn btn-primary', type: 'button', on: { click: () => { HT.audio.play('tap'); renderHome(); } } }, '결과 닫기'),
          h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => { HT.audio.play('tap'); startUpload(); } } }, h('span', { html: HT.icon('upload', 20) }), '영상 올리기')),
        shareButton(true));
    }
    const numEl = h('span', { class: 'num' }, String(S.confirmCount));
    // 실수로 너무 큰 숫자가 저장되지 않게 하는 상한(손으로 넣는 경우는 넉넉하게)
    const ai = (S.res && S.res.count) || 0;
    const cap = S.source === 'manual' ? 300 : Math.max(ai * 2, ai + 20, 30);
    const set = (v) => { S.confirmCount = Math.max(0, Math.min(cap, v)); numEl.textContent = S.confirmCount; };
    const card = h('div', { class: 'card lf-confirm' },
      h('h3', null, '개수 확인 (부모)'),
      h('p', { class: 'muted' }, S.source === 'manual' ? '직접 센 개수를 넣어 주세요.' : '앱이 센 개수예요. 직접 본 개수와 다르면 고쳐 주세요.'),
      h('div', { class: 'row-between' },
        h('span', { class: 'stepper' },
          h('button', { type: 'button', 'aria-label': '하나 빼기', html: HT.icon('minus', 22), on: { click: () => { set(S.confirmCount - 1); HT.audio.play('tick'); } } }),
          numEl,
          h('button', { type: 'button', 'aria-label': '하나 더하기', html: HT.icon('plus', 22), on: { click: () => { set(S.confirmCount + 1); HT.audio.play('tick'); } } })),
        h('span', { class: 'muted small' }, '')),
      feedbackNote(),
      h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'button', on: { click: (e) => save(e.currentTarget, card) } }, h('span', { html: HT.icon('check', 20) }), '기록 저장'),
      shareButton(false)
    );
    return card;
  }
  function feedbackNote() {
    return h('p', { class: 'feedback-note' }, '써 보니 어땠어요? 한 줄 의견을 인스타 DM으로 보내 주세요 · ',
      h('a', { href: HT.instagram || 'https://www.instagram.com/halftime.footballtalk/', target: '_blank', rel: 'noopener' }, '@halftime.footballtalk'));
  }

  function save(btn, card) {
    if (S.saved || S.saving) return;
    const res = S.res;
    const count = S.confirmCount;
    S.saved = true;
    const kf = keyframe();
    const rec = HT.progress.record({
      kind: 'lift',
      drill: 'lift',
      count,
      weakCount: Math.min(res.weakCount, count),
      score: res.score,
      surfaces: { left: res.surfaces.left, right: res.surfaces.right },
      source: S.source || 'demo',
      appCount: res.count,
      praise: res.good ? shortText(res.good) : '끝까지 해 본 것만으로도 멋져요',
      tip: res.fixes && res.fixes[0] ? res.fixes[0].text || res.fixes[0].title : '약한 발로도 도전해 봐요',
      keyframe: kf ? { pose: kf.pose, aspect: kf.aspect, ball: kf.ball } : null,
      profile: S.source === 'demo' ? S.demoId : undefined,
    }) || {};
    const r = btn.getBoundingClientRect();
    const best = !!rec.newBest && count > 0;
    if (best) {
      HT.audio.play('fanfare');
      HT.fx.confetti({ x: r.left + r.width / 2, y: r.top, count: 140 });
      HT.fx.floatText(r.left + r.width / 2, r.top - 20, '새 기록!', 'orange');
    } else {
      HT.audio.play('ding');
    }
    card.innerHTML = '';
    card.classList.add('lf-saved');
    card.appendChild(h('div', { class: 'card-row' },
      h('span', { class: 'lf-good-ic', html: HT.icon('check', 24) }),
      h('div', { class: 'grow' },
        h('h3', null, best ? '새 기록! 연속 ' + count + '개' : '저장했어요! 연속 ' + count + '개'),
        h('p', { class: 'muted' }, best ? '내 최고 기록이 바뀌었어요. 다음 목표는 ' + (count + 1) + '개!' : '내 기록에서 지난 기록과 비교해 볼 수 있어요'))));
    const hasRecords = HT.screens && HT.screens.get && HT.screens.get('records');
    card.appendChild(h('div', { class: 'grid2' },
      h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => renderHome() } }, h('span', { html: HT.icon('back', 20) }), '처음으로'),
      hasRecords
        ? h('button', { class: 'btn btn-secondary', type: 'button', on: { click: () => HT.go('records') } }, h('span', { html: HT.icon('chart', 20) }), '내 기록 보기')
        : null));
    const sb = shareButton(false);
    if (sb) card.appendChild(sb);
    card.appendChild(feedbackNote());
  }

  /* ---- 결과 카드(공유) ----
   * 가장 긴 연속 구간의 가운데쯤 터치 순간의 몸 점을 고른다(사진 대신 몸 점만 카드에 들어감). */
  function keyframe() {
    const tr = S.track, res = S.res;
    if (!tr || !tr.frames || !tr.frames.length || !res) return null;
    const run = res.runs && res.runs.length ? (res.runs[res.bestRun] || res.runs[0]) : null;
    // run.touches 는 res.touches 의 번호 목록이다
    const all = res.touches || [];
    const ts = (run && run.touches && run.touches.length ? run.touches.map((k) => (typeof k === 'number' ? all[k] : k)) : all).filter((x) => x && isFinite(x.t));
    const t = ts.length ? ts[Math.floor((ts.length - 1) / 2)].t : tr.frames[Math.floor(tr.frames.length / 2)].t;
    let bestF = null, bd = Infinity;
    for (let i = 0; i < tr.frames.length; i++) {
      const f = tr.frames[i];
      if (!f || !f.pose) continue;
      const d = Math.abs(f.t - t);
      if (d < bd) { bd = d; bestF = f; }
    }
    if (!bestF) return null;
    const pose = bestF.pose.map((p) => (p ? { x: +(+p.x).toFixed(4), y: +(+p.y).toFixed(4), v: p.v == null ? 1 : +(+p.v).toFixed(2) } : null));
    const ball = bestF.ball ? { x: +(+bestF.ball.x).toFixed(4), y: +(+bestF.ball.y).toFixed(4) } : null;
    const aspect = tr.width && tr.height ? tr.width / tr.height : 0.5625;
    return { pose, ball, aspect };
  }
  function shortText(o) {
    if (!o) return '';
    return o.text && o.text.length <= 28 ? o.text : (o.title || o.text || '');
  }
  function openShare(demo) {
    if (!HT.share || !HT.share.result || !S.res) { HT.ui.toast('결과 카드를 만들 수 없어요'); return; }
    const res = S.res;
    const kf = keyframe();
    const count = demo ? res.count : S.saved ? S.confirmCount : (S.confirmCount || res.count);
    const s = res.surfaces || {};
    const fx = res.fixes && res.fixes[0];
    HT.audio.play('tap');
    HT.share.result({
      kind: 'lift',
      title: demo ? '리프팅 점검 (시범 선수)' : '리프팅 점검',
      big: count,
      bigUnit: '개',
      bigLabel: '연속 리프팅',
      chips: [res.score ? '자세 ' + res.score + '점' : null, '오른발 ' + (s.right || 0) + ' · 왼발 ' + (s.left || 0)].filter(Boolean),
      lines: [res.good ? '잘했어요: ' + shortText(res.good) : '끝까지 해 본 것만으로도 멋져요', fx ? '다음 목표: ' + fx.title : '다음 목표: 약한 발로도 도전'],
      pose: kf ? kf.pose : null,
      aspect: kf ? kf.aspect : 0.5625,
      ball: kf ? kf.ball : null,
      marks: {},
      nextGoal: fx ? fx.title : '약한 발로도 도전',
      shareText: demo ? '시범 선수로 하프타임 자세 상담소를 둘러봤어요' : undefined,
    });
  }
  function shareButton(demo) {
    if (!HT.share || !HT.share.result) return null;
    return h('button', { class: 'btn btn-secondary btn-block lf-share-btn', type: 'button', on: { click: () => openShare(demo) } },
      h('span', { html: HT.icon('share', 20) }), '결과 카드');
  }

  /* ---- 고칠 점 그림 (지금 vs 이렇게) ---- */
  function ikMini(hip, ank, a, b) {
    const dx = ank.x - hip.x, dy = ank.y - hip.y;
    const d = Math.min(a + b - 0.1, Math.max(Math.abs(a - b) + 0.1, Math.hypot(dx, dy)));
    const ux = dx / (Math.hypot(dx, dy) || 1), uy = dy / (Math.hypot(dx, dy) || 1);
    const al = Math.acos(Math.max(-1, Math.min(1, (a * a + d * d - b * b) / (2 * a * d))));
    const c = Math.cos(al), s = Math.sin(al);
    const k1 = { x: hip.x + a * (ux * c - uy * s), y: hip.y + a * (ux * s + uy * c) };
    const k2 = { x: hip.x + a * (ux * c + uy * s), y: hip.y + a * (-ux * s + uy * c) };
    return k1.x >= k2.x ? k1 : k2;
  }
  /** 작은 사람 그림. o: {x, lean, standKnee, kick:{x,y}|null, toe, arms, hl:'knee'|'ankle'|'torso'|'arms'|'kick'} */
  function fig(o, tone) {
    const g = 86, a = 17, b = 16;
    const sk = (o.standKnee || 160) * Math.PI / 180;
    const L = Math.sqrt(a * a + b * b - 2 * a * b * Math.cos(sk));
    const hip = { x: o.x, y: g - 3 - L };
    const ln = (o.lean || 0) * Math.PI / 180;
    const sh = { x: hip.x - Math.sin(ln) * 23, y: hip.y - Math.cos(ln) * 23 };
    const head = { x: sh.x - Math.sin(ln) * 9 + 2, y: sh.y - Math.cos(ln) * 9 - 4 };
    const stA = { x: hip.x + 1, y: g - 3 };
    const stK = ikMini(hip, stA, a, b);
    const kA = o.kick || { x: hip.x - 4, y: g - 3 };
    const kK = ikMini(hip, kA, a, b);
    const toe = (o.toe || 0) * Math.PI / 180;
    const kT = { x: kA.x + Math.cos(toe) * 9, y: kA.y - Math.sin(toe) * 9 };
    const ar = (o.arms == null ? 30 : o.arms) * Math.PI / 180;
    const eF = { x: sh.x + Math.sin(ar) * 11, y: sh.y + Math.cos(ar) * 11 }, wF = { x: eF.x + Math.sin(ar + 0.3) * 10, y: eF.y + Math.cos(ar + 0.3) * 10 };
    const eB = { x: sh.x - Math.sin(ar) * 11, y: sh.y + Math.cos(ar) * 11 }, wB = { x: eB.x - Math.sin(ar + 0.3) * 10, y: eB.y + Math.cos(ar + 0.3) * 10 };
    const P = (pts) => pts.map((p) => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ');
    const hlC = tone === 'now' ? C.alert : C.good;
    let hl = '';
    if (o.hl === 'knee') hl = '<circle cx="' + stK.x.toFixed(1) + '" cy="' + stK.y.toFixed(1) + '" r="7" fill="none" stroke="' + hlC + '" stroke-width="2.4"/>';
    if (o.hl === 'ankle') hl = '<circle cx="' + ((kA.x + kT.x) / 2).toFixed(1) + '" cy="' + ((kA.y + kT.y) / 2).toFixed(1) + '" r="9" fill="none" stroke="' + hlC + '" stroke-width="2.4"/>';
    if (o.hl === 'torso') hl = '<line x1="' + hip.x + '" y1="' + (hip.y + 4) + '" x2="' + hip.x + '" y2="' + (sh.y - 18) + '" stroke="' + hlC + '" stroke-width="1.6" stroke-dasharray="3 3"/>';
    return '<g fill="none" stroke="' + C.navy + '" stroke-linecap="round" stroke-linejoin="round">' +
      '<polyline points="' + P([wB, eB, sh, eF, wF]) + '" stroke-width="3"/>' +
      '<polyline points="' + P([hip, stK, stA]) + '" stroke-width="3.6"/>' +
      '<line x1="' + stA.x.toFixed(1) + '" y1="' + stA.y.toFixed(1) + '" x2="' + (stA.x + 9).toFixed(1) + '" y2="' + stA.y.toFixed(1) + '" stroke-width="3.6"/>' +
      '<polyline points="' + P([hip, kK, kA, kT]) + '" stroke-width="3.6" stroke="' + C.navy2 + '"/>' +
      '<line x1="' + hip.x.toFixed(1) + '" y1="' + hip.y.toFixed(1) + '" x2="' + sh.x.toFixed(1) + '" y2="' + sh.y.toFixed(1) + '" stroke-width="5"/>' +
      '<circle cx="' + head.x.toFixed(1) + '" cy="' + head.y.toFixed(1) + '" r="7" fill="' + C.cream + '" stroke-width="2.6"/>' +
      '</g>' + hl;
  }
  const ball = (x, y, r) => '<circle cx="' + x + '" cy="' + y + '" r="' + (r || 6) + '" fill="' + C.white + '" stroke="' + C.navy + '" stroke-width="2"/>';
  const arrow = (x1, y1, x2, y2, col, dash) => {
    const ang = Math.atan2(y2 - y1, x2 - x1), s = 5;
    return '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="' + col + '" stroke-width="2.2" stroke-linecap="round"' + (dash ? ' stroke-dasharray="4 3"' : '') + '/>' +
      '<path d="M' + (x2 - s * Math.cos(ang - 0.5)).toFixed(1) + ' ' + (y2 - s * Math.sin(ang - 0.5)).toFixed(1) + ' L' + x2 + ' ' + y2 + ' L' + (x2 - s * Math.cos(ang + 0.5)).toFixed(1) + ' ' + (y2 - s * Math.sin(ang + 0.5)).toFixed(1) + '" fill="none" stroke="' + col + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>';
  };
  const ground = '<line x1="4" y1="86" x2="116" y2="86" stroke="' + C.ochre + '" stroke-width="2.4" stroke-linecap="round"/>';
  function panel(inner, label, tone) {
    return h('figure', { class: 'lf-diag-panel ' + tone },
      h('span', { html: '<svg viewBox="0 0 120 92" aria-hidden="true">' + ground + inner + '</svg>' }),
      h('figcaption', null, h('i', { class: 'lf-dot ' + tone }), label));
  }
  function diagram(id) {
    let now = '', good = '';
    const kickLow = { x: 66, y: 74 };
    switch (id) {
      case 'ankle':
        now = fig({ x: 44, standKnee: 165, kick: { x: 62, y: 70 }, toe: -40, hl: 'ankle' }, 'now') + ball(74, 56) + arrow(78, 50, 100, 26, C.alert, true);
        good = fig({ x: 44, standKnee: 160, kick: { x: 60, y: 70 }, toe: 0, hl: 'ankle' }, 'good') + ball(66, 56) + arrow(66, 48, 66, 18, C.good, true);
        break;
      case 'knee':
        now = fig({ x: 50, standKnee: 180, kick: kickLow, hl: 'knee' }, 'now') + ball(74, 60);
        good = fig({ x: 50, standKnee: 140, kick: kickLow, hl: 'knee' }, 'good') + ball(74, 62);
        break;
      case 'height':
        now = fig({ x: 44, kick: kickLow }, 'now') + ball(70, 8) + '<path d="M70 66 Q 72 -4 70 14" fill="none" stroke="' + C.alert + '" stroke-width="2" stroke-dasharray="4 3"/>';
        good = fig({ x: 44, kick: kickLow }, 'good') + ball(70, 40) + '<path d="M70 66 Q 71 30 70 46" fill="none" stroke="' + C.good + '" stroke-width="2" stroke-dasharray="4 3"/>';
        break;
      case 'lean':
        now = fig({ x: 54, lean: 22, kick: kickLow, hl: 'torso' }, 'now') + ball(76, 50);
        good = fig({ x: 50, lean: -6, kick: kickLow, hl: 'torso' }, 'good') + ball(74, 50);
        break;
      case 'kick':
        now = fig({ x: 44, kick: { x: 68, y: 46 }, toe: 10 }, 'now') + ball(76, 34) + arrow(60, 80, 66, 54, C.alert, true);
        good = fig({ x: 44, kick: kickLow }, 'good') + ball(72, 62);
        break;
      case 'drift':
        now = fig({ x: 34, lean: 6, kick: { x: 54, y: 72 }, toe: -20 }, 'now') + '<g opacity=".45">' + ball(70, 50) + ball(86, 46) + '</g>' + ball(102, 40) + arrow(64, 58, 98, 30, C.alert, true);
        good = fig({ x: 44, kick: kickLow }, 'good') + ball(70, 46) + arrow(70, 38, 70, 12, C.good, true);
        break;
      case 'balance': {
        const dots = (n, y, col) => Array.from({ length: n }, (_, i) => '<circle cx="' + (44 + i * 10) + '" cy="' + y + '" r="3.6" fill="' + col + '"/>').join('');
        const t = (x, y, s) => '<text x="' + x + '" y="' + y + '" font-size="11" font-weight="700" fill="' + C.navy + '" font-family="Noto Sans KR, sans-serif">' + s + '</text>';
        now = t(6, 34, '강한 발') + dots(7, 30, C.orange) + t(6, 60, '약한 발') + dots(1, 56, C.orange);
        good = t(6, 34, '강한 발') + dots(5, 30, C.orange) + t(6, 60, '약한 발') + dots(3, 56, C.orange);
        break;
      }
      case 'arms':
        now = fig({ x: 54, kick: kickLow, arms: 4 }, 'now') + ball(76, 58);
        good = fig({ x: 54, kick: kickLow, arms: 55 }, 'good') + ball(76, 58);
        break;
      case 'rhythm': {
        const row = (xs, col) => '<line x1="8" y1="46" x2="112" y2="46" stroke="' + C.ochre + '" stroke-width="2"/>' + xs.map((x) => '<circle cx="' + x + '" cy="46" r="5" fill="' + col + '" stroke="' + C.navy + '" stroke-width="1.5"/>').join('');
        now = row([14, 24, 52, 60, 98], C.orange);
        good = row([14, 38, 62, 86, 110], C.orange);
        break;
      }
      default:
        now = fig({ x: 50, kick: kickLow }, 'now');
        good = fig({ x: 50, kick: kickLow }, 'good');
    }
    return h('div', { class: 'lf-diagram' }, panel(now, '지금', 'now'), panel(good, '이렇게', 'good'));
  }

  /* ================= 시작 ================= */
  function startDemo(id) {
    stopAll();
    S.demoId = id;
    S.source = 'demo';
    S.saved = false;
    const track = HT.liftSim.generate(id);
    const res = HT.liftAnalyzer.analyze(track, { strongFoot: track.strongFoot });
    S.track = track;
    S.res = res;
    const ui = renderStage('demo', track.width + ' / ' + track.height);
    S.player = makePlayer(ui, 'demo');
    ui.status.textContent = '곧 시작해요';
    HT.audio.play('whoosh');
    later(() => {
      if (!S.player) return;
      ui.status.textContent = '분석 중 · 몸의 점과 공을 따라가요';
      S.player.play();
    }, 700);
  }

  async function startUpload() {
    const my = GEN;
    const file = await HT.ui.pickFile('video/*');
    if (!file || !S.root || my !== GEN) return;
    if (!/^video\//.test(file.type || 'video/')) { HT.ui.toast('영상 파일을 골라 주세요'); return; }
    if (file.size > 500 * 1024 * 1024) { HT.ui.toast('영상이 너무 커요. 1분 안쪽으로 잘라서 올려 주세요'); return; }
    runVideo(file, null);
  }

  /** 영상 분석. seed = 부모가 눌러 준 공 위치 { t, x, y, r } (없으면 null) */
  async function runVideo(file, seed) {
    stopAll();
    const my = GEN;
    const stale = () => my !== GEN || !S.root || S.view !== 'analyze';
    S.source = 'video';
    S.saved = false;
    const url = URL.createObjectURL(file);
    S.urls.push(url);
    const ui = renderStage('video');
    const video = ui.video;
    video.src = url;
    // 처리하는 동안 덮개
    const pct = h('span', { class: 'num' }, '0');
    const bar = HT.ui.progress(0, 100, '분석 진행');
    const msg = h('p', { class: 'muted' }, '분석 도구를 준비하는 중이에요');
    const found = h('p', { class: 'muted small' }, '');
    const cancel = h('button', { class: 'btn btn-secondary btn-sm', type: 'button' }, '그만하기');
    const over = h('div', { class: 'lf-processing' },
      h('div', { class: 'lf-proc-card' },
        h('div', { class: 'row-between' }, h('strong', null, '분석 중'), h('span', null, pct, '%')),
        bar, msg, found, cancel));
    ui.stage.appendChild(over);
    ui.status.textContent = '영상 분석 중';
    [ui.playBtn, ui.ptsBtn, ui.skip].forEach((b) => (b.disabled = true));
    video.addEventListener('loadedmetadata', () => {
      setAspect(ui.stage, video.videoWidth, video.videoHeight);
    }, { once: true });
    S.abort = new AbortController();
    cancel.addEventListener('click', () => { if (S.abort) S.abort.abort(); renderHome(); });
    const pctx = ui.canvas.getContext('2d');
    let poseN = 0, ballN = 0;
    const onProgress = (k) => {
      if (stale()) return;
      const v = Math.round(k * 100);
      pct.textContent = v;
      bar.firstChild.style.width = v + '%';
      bar.setAttribute('aria-valuenow', String(v));
    };
    const preview = (fr, cvs) => {
      // 지금 보는 장면 + 점 미리 보기
      const r = ui.canvas.getBoundingClientRect();
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(r.width * dpr), hh = Math.round(r.height * dpr);
      if (ui.canvas.width !== w) ui.canvas.width = w;
      if (ui.canvas.height !== hh) ui.canvas.height = hh;
      pctx.drawImage(cvs, 0, 0, w, hh);
      drawSkeleton(pctx, fr.pose, w, hh, dpr);
      if (fr.ball) {
        pctx.strokeStyle = C.orange; pctx.lineWidth = 3 * dpr;
        pctx.beginPath(); pctx.arc(fr.ball.x * w, fr.ball.y * hh, fr.ball.r * w + 4 * dpr, 0, Math.PI * 2); pctx.stroke();
      }
    };
    try {
      // ① 소리 방식(2026-12-10): 공 차는 "툭" 소리로 닿은 순간을 찾고, 그 순간의 장면만 본다 → 휴대폰에서 훨씬 빠르다
      //    (부모가 공을 눌러 준 다시 분석이면 소리 방식은 이미 안 된 것 → 건너뜀)
      let sound = null;
      if (!seed) {
        msg.textContent = '공 차는 소리를 듣고 있어요';
        try {
          const audio = await HT.liftAudio.decode(file);
          if (audio) sound = HT.liftAudio.onsets(audio.data, audio.sr);
        } catch (e) { sound = null; }
      }
      if (stale()) return;
      const MAX_SEC = 60;
      if (sound) sound.onsets = sound.onsets.filter((o) => o.t <= MAX_SEC);
      if (sound && sound.onsets.filter((o) => !o.weak).length >= 2) {
        found.textContent = '공 소리 ' + sound.onsets.length + '번을 찾았어요';
        let fi = 0;
        // 두 번에 나눠 본다: ① 떠 있는 공(포물선) → 소리가 화면보다 얼마나 늦는지 구함 → ② 그 시각에 맞춘 닿는 장면
        const FP = HT.liftAnalyzer.framePlan;
        const aopt = { strongFoot: HT.profile.get().strongFoot, heightM: heightForAge(HT.profile.get().age) };
        let onsets = sound.onsets.slice().sort((a, b) => a.t - b.t);
        const plan = {
          n: onsets.length,
          contactCount: FP.contactCount(onsets.length),
          air: (dur) => FP.air(onsets.map((o) => o.t), dur, sound.interval),
          contact: (air, size) => {
            let lag = null;
            try {
              const pre = HT.liftAnalyzer.analyzeTouches(Object.assign({ fps: 30, onsets, moments: [], air, env: sound.env, interval: sound.interval }, size), aopt).meta;
              if (pre.lagKnown) lag = pre.lag;
              // 소리는 안 들렸지만 공의 길이 위로 꺾인 곳(목소리에 묻힌 터치 등)도 닿는 장면을 본다
              if (pre.silent && pre.silent.length) {
                onsets = onsets.concat(pre.silent.map((t) => ({ t, snr: 0, weak: true, virtual: true, silent: true }))).sort((a, b) => a.t - b.t);
                plan.n = onsets.length;
              }
            } catch (e) {}
            aopt.lag0 = lag;
            return FP.contact(onsets, lag);
          },
        };
        const mt = await HT.pose.analyzeMoments(file, plan, {
          model: 'lite', // 순간 장면만 보니 가벼운 모델로도 어느 발이 들렸는지는 충분히 보인다(속도 우선)
          maxSeconds: MAX_SEC,
          signal: S.abort.signal,
          onStatus: (s) => { if (!stale()) msg.textContent = s; },
          onProgress,
          onFrame: (fr, cvs, i, n) => {
            if (stale()) return;
            if (fr.pose) poseN++;
            if (fr.ball) ballN++;
            fi = i + 1;
            msg.textContent = fr.air ? '떠 있는 공을 보고 있어요' : '공이 닿은 순간의 몸을 보고 있어요';
            found.textContent = '공 소리 ' + sound.onsets.length + '번 · ' + fi + ' / ' + n + ' 장면 · 몸 점 ' + poseN + ' · 공 ' + ballN;
            preview(fr, cvs);
          },
        });
        if (stale()) return;
        const res = HT.liftAnalyzer.analyzeTouches({
          width: mt.width, height: mt.height, duration: mt.duration, fps: 30,
          onsets, moments: mt.moments, air: mt.air, env: sound.env, interval: sound.interval,
        }, aopt);
        if (res.totalTouches) {
          finishVideo(ui, over, momentsTrack(mt), res);
          return;
        }
        // 소리는 났는데 공이 닿은 순간이 확인되지 않음 → 아래 예전 방식으로
      }
      poseN = 0; ballN = 0;
      const note = seed ? null : sound ? '소리로 잘 못 찾아서, 화면으로 공을 따라가요(조금 오래 걸려요)' : '영상에 소리가 없어서, 화면으로 공을 따라가요(조금 오래 걸려요)';
      if (note) msg.textContent = note;
      // ② 예전 방식(소리 없는 영상): 공이 발에 닿는 순간은 아주 짧다 → 초당 20장면(30초 넘는 영상은 15장면), 발·무릎 점이 정확한 full 모델
      const track = await HT.pose.analyzeVideo(file, {
        fps: 20,
        fpsLong: 15,
        longAfter: 30,
        model: 'full',
        maxSeconds: 60,
        seedBall: seed,
        signal: S.abort.signal,
        // 도구 내려받기 안내만 잠깐 보여 주고, 나머지는 "소리가 없어서…" 안내를 그대로 둔다
        onStatus: (s) => { if (!stale()) msg.textContent = note && !/불러오|내려받/.test(s) ? note : s; },
        onProgress,
        onFrame: (fr, cvs, i, n) => {
          if (stale()) return;
          if (fr.pose) poseN++;
          if (fr.ball) ballN++;
          found.textContent = (i + 1) + ' / ' + n + ' 장면 · 몸 점 ' + poseN + ' · 공 ' + ballN;
          preview(fr, cvs);
        },
      });
      if (stale()) return;
      // 공을 거의 못 찾았으면: 정지 화면에서 공을 한 번 눌러 달라고 한다(그 모양을 따라감)
      const detN = track.frames.filter((f) => f.ball && f.ball.src === 'det').length;
      if (!seed && track.snapshot && detN < track.frames.length * 0.2) {
        askBallTap(ui, over, file, track, my);
        return;
      }
      finishVideo(ui, over, track);
    } catch (e) {
      if (e && e.aborted) return;
      if (stale()) return;
      over.innerHTML = '';
      over.appendChild(h('div', { class: 'lf-proc-card' },
        h('span', { class: 'lf-icon-box', html: HT.icon('info', 26) }),
        h('strong', null, '지금은 이 영상을 분석할 수 없어요'),
        h('p', { class: 'muted' }, (e && e.friendly) || '영상을 읽지 못했어요. 다른 영상으로 해 보거나 시범 영상으로 해 보세요'),
        h('button', { class: 'btn btn-accent btn-block', type: 'button', on: { click: () => startDemo(S.demoId) } }, h('span', { html: HT.icon('play', 20) }), '시범 영상으로 해 보기'),
        h('button', { class: 'btn btn-secondary btn-block', type: 'button', on: { click: () => renderHome() } }, '처음으로')));
      ui.status.textContent = '분석하지 못했어요';
    }
  }

  /** 정지 화면에서 공 누르기 → 그 자리부터 공 모양을 따라가며 다시 분석 */
  function askBallTap(ui, over, file, track, my) {
    const snap = track.snapshot;
    over.innerHTML = '';
    over.classList.add('lf-tap-mode');
    ui.status.textContent = '공을 한 번 눌러 주세요';
    const img = h('img', { class: 'lf-tap-img', src: snap.url, alt: '분석할 영상의 한 장면. 공을 눌러 주세요' });
    const ring = h('span', { class: 'lf-tap-ring', hidden: true });
    const layer = h('button', { class: 'lf-tap-layer', type: 'button', 'aria-label': '이 장면에서 공이 있는 곳 누르기' }, img, ring);
    over.appendChild(layer);
    over.appendChild(h('div', { class: 'lf-proc-card lf-tap-card' },
      h('strong', null, '공을 잘 못 찾았어요'),
      h('p', { class: 'muted small' }, '위 장면에서 공을 한 번 눌러 주세요. 그 공 모양을 따라가며 다시 세어요.'),
      h('button', { class: 'btn btn-secondary btn-sm', type: 'button', on: { click: (e) => { if (my !== GEN || e.currentTarget.disabled) return; e.currentTarget.disabled = true; over.classList.remove('lf-tap-mode'); finishVideo(ui, over, track); } } }, '공 없이 결과 보기')));
    layer.addEventListener('click', (e) => {
      if (my !== GEN) return;
      const r = img.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      if (x < 0 || x > 1 || y < 0 || y > 1) return;
      // 공 크기: 키의 약 8%(지름 21cm ÷ 아이 키 1.3m)
      let rr = 0.035;
      const p = snap.pose;
      if (p && p[0] && p[29] && p[30]) {
        const bodyH = (Math.max(p[29].y, p[30].y) - p[0].y) * 1.1 * track.height;
        rr = Math.max(4, bodyH * 0.075) / track.width;
      }
      if (layer.dataset.tapped) return;
      layer.dataset.tapped = '1';
      const lr = layer.getBoundingClientRect();
      ring.hidden = false;
      ring.style.left = (r.left - lr.left + x * r.width) + 'px';
      ring.style.top = (r.top - lr.top + y * r.height) + 'px';
      ring.style.width = ring.style.height = (rr * 2 * r.width) + 'px';
      HT.audio.play('ding');
      later(() => runVideo(file, { t: snap.t, x, y, r: rr }), 450);
    });
  }

  /** 나이 → 대략의 키(m). 공이 떨어지는 빠르기(중력)를 화면 크기로 바꿀 때 쓴다. 조금 틀려도 분석이 스스로 맞춘다. */
  function heightForAge(age) {
    const a = Math.max(5, Math.min(15, +age || 9));
    return 1.09 + (a - 5) * 0.058; // 5살 1.09m … 9살 1.32m … 13살 1.55m
  }

  /** 소리 방식 결과를 재생기에 넣을 수 있게: 30장면/초 틀에, 닿은 순간 앞뒤 0.12초 동안 그 순간의 몸 점을 보여 준다 */
  function momentsTrack(mt) {
    const fps = 30;
    const n = Math.max(1, Math.floor(mt.duration * fps) + 1);
    const frames = [];
    for (let i = 0; i < n; i++) frames.push({ t: i / fps, pose: null, ball: null });
    const near = new Array(n).fill(Infinity);
    mt.moments.concat([{ frames: mt.air || [] }]).forEach((m) => m.frames.forEach((f) => {
      if (!f.pose && !f.ball) return;
      const c = Math.round(f.t * fps);
      for (let i = Math.max(0, c - 4); i <= Math.min(n - 1, c + 4); i++) {
        const d = Math.abs(i / fps - f.t);
        if (f.pose && d < near[i]) { near[i] = d; frames[i].pose = f.pose; }
      }
      if (f.ball && c >= 0 && c < n) frames[c].ball = f.ball;
    }));
    (mt.air || []).forEach((a) => { const c = Math.round(a.t * fps); if (a.ball && c >= 0 && c < n && !frames[c].ball) frames[c].ball = a.ball; });
    return { fps, width: mt.width, height: mt.height, duration: mt.duration, frames, snapshot: mt.snapshot, truncated: mt.truncated, source: 'moments', sound: true };
  }

  function finishVideo(ui, over, track, res0) {
    {
      const res = res0 || HT.liftAnalyzer.analyze(track, { strongFoot: HT.profile.get().strongFoot });
      S.track = track;
      S.res = res;
      over.remove();
      [ui.playBtn, ui.ptsBtn, ui.skip].forEach((b) => (b.disabled = false));
      if (track.truncated) HT.ui.toast('앞쪽 1분만 분석했어요');
      setAspect(ui.stage, track.width, track.height);
      S.player = makePlayer(ui, 'video');
      S.player.sizeCanvases();
      if (!res.totalTouches) {
        ui.status.textContent = '터치를 찾지 못했어요';
        S.player.P.firstDone = true;
        showResult(ui);
        return;
      }
      ui.status.textContent = track.sound ? '공 소리로 세었어요! 다시 보면서 확인해요' : track.seeded ? '눌러 준 공을 따라가며 셌어요' : '분석 끝! 다시 보면서 확인해요';
      try { if (S.video) S.video.currentTime = 0; } catch (e) {}
      S.player.play();
    }
  }

  HT.screens.register('lift', {
    nav: 'home', // 2026-12-10 시안: 자세 점검은 홈 메뉴에서 들어간다(위쪽 전환으로 기본 자세 ↔ 리프팅)
    mount(root, params) {
      fresh();
      S.root = root;
      if (params && params.demo && HT.liftSim.PROFILES[params.demo]) startDemo(params.demo);
      else renderHome();
    },
    unmount() {
      stopAll();
      S.root = null;
      S.view = 'home';
    },
  });

  // 테스트·다른 화면에서 쓰기
  HT.lifting = {
    startDemo: (id) => HT.go('lift', { demo: id || 'A' }),
    diagram,
    /** 점검용: 파일 고르기 없이 영상 파일을 바로 분석(리프팅 화면이 열려 있을 때) */
    analyzeFile(file, seed) { if (!S.root) return false; runVideo(file, seed || null); return true; },
    /** 점검용: 만든 track을 '내 영상' 결과처럼 보여 줌(개수 고치기·어른 확인·저장 흐름 확인) */
    showTrackAsVideo(track) {
      if (!S.root) return false;
      stopAll();
      S.source = 'video';
      S.saved = false;
      S.track = track;
      S.res = HT.liftAnalyzer.analyze(track, { strongFoot: HT.profile.get().strongFoot });
      const ui = renderStage('demo', track.width + ' / ' + track.height);
      S.player = makePlayer(ui, 'demo');
      S.player.P.firstDone = true;
      showResult(ui);
      return true;
    },
  };
})();
