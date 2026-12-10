/* 하프타임 자세 상담소 — home.js (처음 화면, 2026-12-10 시안 A '메뉴판')
 * 인사 → 제목 한 줄 → [매일 연습] 볼 마스터리 → [자세 점검] 기본 자세 · 리프팅 → 곧 나와요 → 지난번 카드 → 코치 노트 → 작은 글씨
 * 메뉴 한 줄 = 그림 + 이름 + 한 줄 설명 + 배지(내 최고·연속) + 화살표. 누르면 그 화면으로 간다.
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

  /** 메뉴 한 줄 */
  function menuRow(o) {
    return h('button', { class: 'card menu-row', type: 'button', on: { click: () => { HT.audio.play('tap'); o.go(); } } },
      h('span', { class: 'menu-thumb' }, o.thumb),
      h('span', { class: 'menu-text' },
        h('span', { class: 'menu-name-row' }, h('strong', { class: 'menu-name' }, o.name), o.badge ? h('span', { class: 'badge' + (o.tone ? ' ' + o.tone : '') }, o.badge) : null),
        h('span', { class: 'menu-desc' }, o.desc)),
      h('span', { class: 'ic-wrap menu-chev', html: HT.icon('next', 22) }));
  }
  /** 기본 자세 작은 그림 */
  function stanceThumb() {
    const W = 64, H = 64;
    const cv = h('canvas', { width: W * dpr(), height: H * dpr(), style: { width: W + 'px', height: H + 'px' }, 'aria-hidden': 'true' });
    const ctx = cv.getContext('2d');
    ctx.setTransform(dpr(), 0, 0, dpr(), 0, 0);
    const id = HT.coach && HT.coach.ideal('side');
    if (id) HT.coach.fig(ctx, id.pose, id.aspect, { x: 2, y: 3, w: W - 4, h: H - 8, pad: 0.08 }, { theme: 'light', line: 3.2, dot: 2.8 });
    return cv;
  }

  HT.screens.register('home', {
    nav: 'home',
    mount(root) {
      const p = HT.profile.get();
      const s = HT.stats.get();
      const bm = HT.mastery ? HT.mastery.state() : { doneToday: false, streak: 0 };

      root.appendChild(h('div', { class: 'page-head' },
        h('p', { class: 'home-greet' }, greeting(p.number)),
        h('h1', null, '오늘은 무엇을 해 볼까요?'),
        h('p', null, '무료 · 영상은 휴대폰 밖으로 안 나가요')));

      /* 매일 연습 */
      root.appendChild(h('p', { class: 'sec-label' }, '매일 연습'));
      root.appendChild(menuRow({
        name: '볼 마스터리', desc: '하루 5분, 그림 보며 따라 하는 발 연습',
        badge: bm.doneToday ? '오늘 완료' : bm.streak ? bm.streak + '일 연속' : '약 5분',
        tone: bm.doneToday ? 'good' : bm.streak ? '' : 'soft',
        thumb: HT.mastery ? HT.mastery.thumb(64) : h('span', { html: HT.icon('ball', 30) }),
        go: () => HT.go('mastery'),
      }));

      /* 자세 점검 */
      root.appendChild(h('p', { class: 'sec-label' }, '자세 점검'));
      root.appendChild(h('div', { class: 'menu-group' },
        menuRow({
          name: '기본 자세', desc: '낮게 버티는 준비 자세를 실시간으로 봐요',
          badge: s.stanceBest ? '최고 ' + s.stanceBest + '점' : '첫 점검 전', tone: s.stanceBest ? '' : 'soft',
          thumb: stanceThumb(), go: () => HT.go('stance'),
        }),
        menuRow({
          name: '리프팅', desc: '공 차는 소리와 몸 움직임으로 개수를 세요',
          badge: s.liftBest ? '최고 ' + s.liftBest + '개' : '첫 점검 전', tone: s.liftBest ? '' : 'soft',
          thumb: h('span', { class: 'menu-ic', html: HT.icon('ball', 34) }), go: () => HT.go('lift'),
        })));

      /* 곧 나와요 */
      root.appendChild(h('p', { class: 'sec-label' }, '곧 나와요'));
      root.appendChild(h('div', { class: 'soon-row' }, ['디딤발 버티기', '빠른 발 10초', '슈팅 자세'].map((t) => h('span', { class: 'soon-chip' }, t))));

      /* 지난번 기록 */
      const last = HT.history.list().filter((e) => e.kind === 'stance' || e.kind === 'lift')[0];
      if (last) root.appendChild(lastCard(last));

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
