/* 하프타임 자세 상담소 — more.js (안내 · 위쪽 (i) 버튼으로 열림, 탭에는 없음)
 * 잘 찍는 법 · 선수 카드 · 개인정보 · 분석의 한계 · 참고한 자료 · 출처 · 만든 곳 · 기록 지우기
 */
(function () {
  'use strict';
  const HT = window.HT;
  const h = HT.h;

  // 참고한 자료는 stance-analyzer.js 의 HT.stanceAnalyzer.REFS(기본자세_기준조사.md 에서 고른 8개). 없을 때만 아래 최소 목록.
  const REFS_FALLBACK = [
    { t: 'FIFA 11+ Kids (7~13세 준비운동 프로그램)', u: 'https://www.fifamedicalnetwork.com/lessons/prevention-fifa-11-kids/' },
    { t: 'Google MediaPipe Pose Landmarker (몸 점 찾기 기술)', u: 'https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker' },
  ];

  function section(title, ...kids) { return h('section', { class: 'card flat' }, h('h2', null, title), ...kids); }
  function ul(items) { return h('ul', { class: 'note-list' }, items.map((t) => h('li', null, t))); }

  function profileCard() {
    const p = HT.profile.get();
    const num = h('span', { class: 'num' }, String(p.number));
    const age = h('span', { class: 'num' }, String(p.age));
    const setNum = (d) => { p.number = HT.clamp(p.number + d, 1, 99); num.textContent = p.number; HT.profile.set({ number: p.number }); };
    const setAge = (d) => { p.age = HT.clamp(p.age + d, 4, 18); age.textContent = p.age; HT.profile.set({ age: p.age }); };
    const seg = (opts, cur, key) => h('div', { class: 'seg', role: 'radiogroup' }, opts.map(([v, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(cur === v), class: cur === v ? 'on' : '', on: { click: () => { HT.profile.set({ [key]: v }); HT.go('more'); } } }, label)));
    const stepper = (el, fn, name) => h('div', { class: 'stepper' }, h('button', { type: 'button', 'aria-label': name + ' 줄이기', html: HT.icon('minus', 20), on: { click: () => fn(-1) } }), el, h('button', { type: 'button', 'aria-label': name + ' 늘리기', html: HT.icon('plus', 20), on: { click: () => fn(1) } }));
    return section('선수 카드',
      h('p', { class: 'muted small' }, '이름 대신 등번호로 불러요. 나이에 맞춰 목표 범위를 조금 넉넉하게 잡아요.'),
      h('div', { class: 'row-between' }, h('strong', { class: 'li-title' }, '등번호'), stepper(num, setNum, '등번호')),
      h('div', { class: 'row-between' }, h('strong', { class: 'li-title' }, '나이'), stepper(age, setAge, '나이')),
      h('div', { class: 'field' }, h('label', null, '잘 쓰는 발'), seg([['right', '오른발'], ['left', '왼발']], p.strongFoot, 'strongFoot')),
      h('div', { class: 'field' }, h('label', null, '소리'), seg([[true, '켜기'], [false, '끄기']], p.sound !== false, 'sound'))
    );
  }

  function resetAll() {
    HT.ui.sheet({
      title: '모든 기록을 지울까요?',
      body: h('p', { class: 'muted' }, '점수·기록·선수 카드가 이 휴대폰에서 모두 지워져요. 되돌릴 수 없어요.'),
      actions: [
        { label: '그대로 두기', kind: 'secondary' },
        { label: '모두 지우기', kind: 'danger', fn: () => { HT.store.clearAll().then(() => { HT.emit('profile', HT.profile.get()); HT.stats.set(HT.stats.get()); HT.ui.toast('모두 지웠어요'); HT.go('more'); }); } },
      ],
    });
  }

  HT.screens.register('more', {
    nav: 'more',
    mount(root) {
      root.appendChild(HT.ui.head('안내', '잘 찍는 법, 개인정보, 분석의 한계를 정리했어요.', 'home'));

      root.appendChild(h('section', { class: 'card' },
        h('h2', null, '이렇게 찍으면 더 잘 봐요'),
        h('div', { class: 'guide-grid' },
          guide('stance', '기본 자세', ['옆에서 찍어요(무릎·엉덩이 각도)', '앞에서 한 번 더(무릎 모임·발 너비)', '머리부터 발끝까지 다 나오게', '휴대폰은 허리 높이, 2~3m 떨어져서']),
          guide('ball', '리프팅', ['옆에서, 온몸과 공이 다 나오게', '세로로, 밝은 곳에서', '1분 안으로, 보통 속도로', '슬로모션은 안 돼요'])),
        h('p', { class: 'muted small' }, '몸에 붙는 옷을 입으면 무릎·엉덩이 점을 더 잘 찾아요. 배경이 복잡하지 않은 곳이 좋아요.')));
      function guide(icon, title, items) {
        return h('div', { class: 'guide-box' }, h('div', { class: 'row', style: 'gap:6px' }, h('span', { class: 'ic-wrap', html: HT.icon(icon, 22) }), h('strong', { class: 'li-title' }, title)), ul(items));
      }

      root.appendChild(profileCard());

      root.appendChild(section('개인정보',
        ul([
          '사진과 영상은 이 휴대폰 안에서만 분석해요. 어디로도 보내지 않고 저장하지도 않아요.',
          '기록에는 점수·각도 같은 숫자와 몸 점 좌표만 남아요. 이 휴대폰 브라우저에만 저장돼요.',
          '처음 분석할 때 몸 점을 찾는 프로그램 파일을 Google 서버에서 한 번 내려받아요. 이때도 사진·영상은 보내지 않아요.',
          '아이 이름·얼굴·학교는 묻지 않아요. 결과 카드에도 사진 대신 몸 점 그림만 들어가요.',
          '실시간 코치는 카메라를 쓰지만 화면에만 보여 주고 녹화하지 않아요.',
        ])));

      root.appendChild(section('분석의 한계',
        ul([
          '휴대폰 카메라 한 대로 몸 점을 추정해서 각도를 재요. 찍는 방향·거리·옷에 따라 몇 도씩 다를 수 있어요.',
          '옆에서 찍어야 무릎·엉덩이 각도가, 앞에서 찍어야 무릎 모임·발 너비가 정확해요. 앱이 방향을 짐작해서 알려 줘요.',
          '점수는 연습을 돕는 참고값이에요. 진단이나 치료가 아니에요. 아프거나 불편하면 멈추고 코치·전문가와 상의해 주세요.',
          '아이마다 몸이 달라요. 어른 기준을 그대로 적용하지 않고 나이에 맞춰 넉넉하게 봐요.',
        ])));

      const refs = (HT.stanceAnalyzer && HT.stanceAnalyzer.REFS) || REFS_FALLBACK;
      root.appendChild(section('참고한 자료',
        h('ul', { class: 'note-list ref-list' }, refs.map((r) => h('li', null, h('a', { href: r.u, target: '_blank', rel: 'noopener' }, r.t)))),
        h('p', { class: 'muted small' }, '연구는 경향일 뿐이고, 아이에게 꼭 맞는 정답은 아니에요.')));

      root.appendChild(section('소리·기술 출처',
        h('div', { class: 'table-wrap' }, h('table', { class: 'info-table' },
          h('thead', null, h('tr', null, h('th', null, '쓰는 곳'), h('th', null, '출처'), h('th', null, '라이선스'))),
          h('tbody', null,
            h('tr', null, h('td', null, '모든 효과음'), h('td', null, '자체 합성(WebAudio)'), h('td', null, '저작권 문제 없음')),
            h('tr', null, h('td', null, '몸 점·공 찾기'), h('td', null, 'Google MediaPipe Tasks Vision'), h('td', null, 'Apache 2.0')),
            h('tr', null, h('td', null, '글꼴'), h('td', null, 'Noto Sans KR, Barlow Condensed'), h('td', null, 'SIL OFL 1.1')))))));

      root.appendChild(h('section', { class: 'card brand-card' },
        h('h3', null, '만든 곳 · 하프타임 상담소'),
        h('p', { class: 'muted small' }, '잠깐 쉬어 가는 축구 고민 상담소예요. 유소년 축구 선수·부모 누구나, 같은 경기 다른 마음. 써 보고 불편한 점이나 바라는 기능은 인스타 DM으로 알려 주세요.'),
        h('a', { class: 'btn btn-accent btn-block', href: HT.instagram, target: '_blank', rel: 'noopener' }, '@halftime.footballtalk 인스타 열기')));

      root.appendChild(h('button', { class: 'btn btn-danger btn-block', type: 'button', on: { click: resetAll } }, h('span', { html: HT.icon('trash', 20) }), '모든 기록 지우기'));
      root.appendChild(HT.ui.footnote());
      root.appendChild(h('p', { class: 'muted small', style: 'text-align:center' }, HT.appName + ' ' + HT.version + ' · 무료'));
    },
  });
})();
