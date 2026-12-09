/* 하프타임 자세 상담소 — home.js (처음 화면, 2026-12-08 A+C 디자인 S1)
 * 인사 → 큰 카드(오늘의 연습 · 몸 점 그림+화살표 · 큰 버튼 하나) → 숫자 줄 3개(기록 없을 때) / "지난번 N점 → 오늘은 몇 점?"(기록 있을 때)
 * → 코치 노트(선수라면?/부모라면? 한 문장) → 작은 글씨
 */
(function () {
  'use strict';
  const HT = window.HT;
  const h = HT.h;
  let noteTab = 'player';

  const DRILL_NAME = { photo: '사진 한 장', hold: '버티기', move: '옆으로 움직이기', live: '실시간 코치' };
  const dpr = () => Math.min(2, window.devicePixelRatio || 1);

  function greeting(num) {
    const hr = new Date().getHours();
    const head = hr < 11 ? '좋은 아침이에요' : hr < 17 ? '오늘도 한 걸음' : '오늘 하루도 수고했어요';
    return head + ', ' + num + '번 선수!';
  }

  const NOTES = {
    player: [
      '무릎을 굽히고 엉덩이를 살짝 뒤로 빼면 몸이 용수철처럼 준비돼요. 공이 어디로 와도 바로 출발할 수 있어요.',
      '수비할 때 낮게 버티면 상대가 쉽게 지나가지 못해요. 옆으로 움직일 때도 머리 높이가 오르내리지 않게!',
      '발뒤꿈치는 살짝 가볍게, 무릎은 발끝 방향으로. 무릎이 안쪽으로 모이지 않게 해요.',
    ],
    parent: [
      '낮은 기본 자세는 출발·방향 바꾸기·수비·착지 같은 거의 모든 동작의 준비 자세예요. 코치님들이 계속 강조하는 이유예요.',
      '무릎과 발끝을 같은 방향으로 맞추는 습관은 유소년 준비운동 프로그램(FIFA 11+ Kids)에서도 중요하게 다뤄요.',
      '"더 낮게!"보다 "바닥을 꾹 밀어 봐", "의자에 앉듯이"처럼 몸 밖을 가리키는 말이 아이에게 더 잘 통해요.',
    ],
  };
  function dayIndex(n) {
    const d = new Date();
    const start = new Date(d.getFullYear(), 0, 0);
    return Math.floor((d - start) / 86400000) % n;
  }

  /** 바른 자세 그림 + 화살표(살짝 앉기 · 엉덩이 뒤로 · 무릎은 발끝 방향) */
  function drawHeroFig(cv) {
    if (!cv.isConnected || !HT.coach) return;
    const W = Math.max(240, Math.min(440, cv.parentElement.clientWidth || 300)), H = 190;
    cv.width = Math.round(W * dpr()); cv.height = Math.round(H * dpr());
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr(), 0, 0, dpr(), 0, 0);
    ctx.clearRect(0, 0, W, H);
    const id = HT.coach.ideal('side');
    if (!id) return;
    // 바닥선
    ctx.strokeStyle = 'rgba(38,51,91,.2)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(16, H - 14); ctx.lineTo(W - 16, H - 14); ctx.stroke();
    const m = HT.coach.fig(ctx, id.pose, id.aspect, { x: W * 0.36, y: 6, w: W * 0.5, h: H - 18, pad: 0.06 }, { theme: 'light', line: 5, dot: 4.6 });
    HT.coach.draw(ctx, HT.coach.intro(m, { dir: 1 }), { theme: 'light', bounds: { w: W, h: H }, scale: 0.95 });
  }

  /** 지난번 기록 작은 그림 */
  function lastFig(e) {
    const W = 56, H = 64;
    const cv = h('canvas', { class: 'last-fig', width: W * dpr(), height: H * dpr(), style: { width: W + 'px', height: H + 'px' }, 'aria-hidden': 'true' });
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr(), 0, 0, dpr(), 0, 0);
    const kf = e.keyframe;
    if (kf && kf.pose && HT.coach) HT.coach.fig(ctx, kf.pose, kf.aspect || 0.75, { x: 0, y: 2, w: W, h: H - 4, pad: 0.08 }, { theme: 'light', line: 3, dot: 2.6, marks: kf.marks || {} });
    else cv.style.display = 'none';
    return cv;
  }

  function lastCard(e) {
    const isLift = e.kind === 'lift';
    const big = isLift ? e.count : e.score;
    const unit = isLift ? '개' : '점';
    const sub = HT.fmtDate(e.ts) + ' · ' + (isLift ? '리프팅' : DRILL_NAME[e.drill] || '기본 자세');
    return h('button', { class: 'card last-card', type: 'button', on: { click: () => { HT.audio.play('tap'); HT.go(isLift ? 'lift' : 'stance'); } } },
      isLift ? h('span', { class: 'last-ic', html: HT.icon('ball', 30) }) : lastFig(e),
      h('span', { class: 'last-text' },
        h('span', { class: 'stat-label' }, '지난번'),
        h('span', { class: 'stat-value' }, String(big), h('small', null, unit)),
        h('span', { class: 'muted small' }, sub)),
      h('span', { class: 'last-arrow', html: HT.icon('next', 22) }),
      h('span', { class: 'last-q' }, h('strong', { class: 'num' }, '?'), h('span', null, isLift ? '오늘은 몇 개?' : '오늘은 몇 점?')));
  }

  HT.screens.register('home', {
    nav: 'home',
    mount(root) {
      const p = HT.profile.get();
      const s = HT.stats.get();

      root.appendChild(h('p', { class: 'home-greet' }, greeting(p.number)));

      /* 큰 카드: 오늘의 연습 */
      const fig = h('canvas', { class: 'home-fig-cv', role: 'img', 'aria-label': '기본 자세 그림: 살짝 앉기, 엉덩이 뒤로, 무릎은 발끝 방향' });
      root.appendChild(h('section', { class: 'card home-hero' },
        h('span', { class: 'badge' }, '오늘의 연습'),
        h('h1', null, '코치님이 말하는 ‘낮은 자세’, 집에서 점검해요'),
        h('div', { class: 'fig-box' }, fig),
        h('button', { class: 'btn btn-primary btn-block btn-lg', type: 'button', on: { click: () => { HT.audio.play('tap'); HT.go('stance', { mode: 'live' }); } } },
          h('span', { html: HT.icon('camera', 22) }), '기본 자세 점검 시작'),
        h('p', { class: 'muted small center' }, '폰을 세워 두면 초록색이 될 때까지 한마디씩 알려 줘요'),
        h('button', { class: 'demo-link', type: 'button', on: { click: () => { HT.audio.play('tap'); HT.go('stance', { demo: 'LIVE' }); } } }, '시범 선수로 먼저 보기')));
      requestAnimationFrame(() => drawHeroFig(fig));

      /* 기록: 없으면 숫자 줄 3개, 있으면 지난번 카드 */
      const last = HT.history.list().filter((e) => e.kind === 'stance' || e.kind === 'lift')[0];
      if (last) root.appendChild(lastCard(last));
      else {
        root.appendChild(h('section', { class: 'stat-row', 'aria-label': '내 숫자' },
          stat('기본 자세 최고', s.stanceBest, '점'),
          stat('리프팅 최고', s.liftBest, '개'),
          stat('연습한 날', (s.activeDays || []).length, '일')));
      }
      function stat(label, v, unit) {
        return h('div', { class: 'stat' }, h('span', { class: 'stat-label' }, label), h('span', { class: 'stat-value' }, String(v || 0), h('small', null, unit)));
      }

      /* 코치 노트: 한 문장(날마다 바뀜) */
      const line = h('p', { class: 'coach-note-text' }, NOTES[noteTab][dayIndex(3)]);
      const seg = h('div', { class: 'seg seg-sm', role: 'tablist', 'aria-label': '누구 시선으로' });
      [['player', '선수라면?'], ['parent', '부모라면?']].forEach(([k, label]) => {
        const b = h('button', { type: 'button', role: 'tab', 'aria-selected': String(noteTab === k), class: noteTab === k ? 'on' : '' }, label);
        b.addEventListener('click', () => {
          noteTab = k;
          HT.$$('button', seg).forEach((x) => { const on = x === b; x.classList.toggle('on', on); x.setAttribute('aria-selected', String(on)); });
          line.textContent = NOTES[k][dayIndex(3)];
        });
        seg.appendChild(b);
      });
      root.appendChild(h('section', { class: 'card coach-note', 'aria-label': '코치 노트' },
        h('div', { class: 'coach-note-head' }, h('h2', null, '코치 노트 · 왜 낮은 자세일까요?')),
        seg, line,
        h('p', { class: 'muted small' }, '참고한 자료는 오른쪽 위 (i) 안내에 있어요.')));

      root.appendChild(h('p', { class: 'footnote' },
        '휴대폰 카메라로 추정한 참고값이에요. 진단이 아니에요. 영상과 사진은 이 휴대폰 안에서만 분석해요 · ',
        h('a', { href: HT.instagram, target: '_blank', rel: 'noopener' }, '@halftime.footballtalk'),
        ' · ' + HT.appName + ' ' + HT.version));
    },
  });
})();
