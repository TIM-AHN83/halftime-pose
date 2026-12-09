/* 하프타임 자세 상담소 — stance-analyzer.js  (기본 자세 분석, 화면 없음·순수 계산)
 * 근거: 작업/기본자세_기준조사.md (7장 점검 10가지·가중치·판정 규칙, 4장 나이별 조정, 5장 정확도)
 *  - 점수는 2D 화면 좌표로 계산한다(옆모습 = 굽힘 각, 앞모습 = 무릎 정렬·발 너비). x는 반드시 가로/세로 비(aspect)를 곱해서 쓴다.
 *  - world(3D) 좌표는 잡음이 커서 부모용 참고값과 몸 방향 짐작에만 쓴다.
 *  - "(제안)" 표시가 붙은 숫자는 연구 수치가 없어 조사 문서가 정한 값이다. 실제 아이 영상으로 다시 맞춰야 한다.
 *  - 진단이 아니다. "부상 위험" 같은 말은 쓰지 않는다.
 *
 *   HT.stanceAnalyzer.analyzePhoto({ pose, world, aspect, age, standing })        → 결과
 *   HT.stanceAnalyzer.analyzeSequence(frames, { drill:'hold'|'move', aspect, age, fps }) → 결과 + 시간 흐름
 *   HT.stanceAnalyzer.liveInit({ aspect, age, target }) / liveStep(state, frame)  → 실시간 코치 한 걸음
 *   HT.stanceAnalyzer.metricsOf(pose, aspect, standing)                           → 기본 측정값
 *   HT.stanceAnalyzer.detectView(pose, aspect, world)                             → 'side'|'front'|'oblique'
 *   HT.stanceAnalyzer.CHECKS / METRICS / REFS
 */
(function () {
  'use strict';
  const HT = (window.HT = window.HT || {});
  const DEG = 180 / Math.PI;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const I = { nose: 0, lEar: 7, rEar: 8, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnk: 27, rAnk: 28, lHeel: 29, rHeel: 30, lToe: 31, rToe: 32 };
  const SCORE = { good: 100, ok: 60, fix: 20 };   // 0점을 주지 않아 아이가 덜 좌절(제안)
  const MIN_V = 0.5;                               // 쓸 점의 보이는 정도(제안, Yue 2026은 0.3으로 거름)

  /* ---------- 점검 10가지 (조사 7-1, 7-2) ---------- */
  const CHECKS = {
    C1: { id: 'C1', name: '살짝 앉기', weight: 15, views: ['side'], joints: [25, 26],
      praise: '의자에 앉듯 무릎을 알맞게 굽혔어요',
      cue: { low: '보이지 않는 의자에 살짝 앉아요', high: '의자에 털썩 말고 살짝만 앉아요' },
      parent: { low: '무릎을 조금 더 굽혀야 어느 쪽으로든 빨리 출발해요.', high: '너무 깊게 앉으면 오히려 출발이 느려져요(골키퍼 연구에서 무릎 90°는 더 느렸어요).' },
      caption: '무릎 안쪽 각도 · 곧게 서면 180°',
      why: '무릎을 적당히 굽혀야 어느 쪽으로든 빨리 출발해요. 너무 깊으면 오히려 느려져요.' },
    C2: { id: 'C2', name: '엉덩이 뒤로', weight: 15, views: ['side'], joints: [23, 24],
      praise: '엉덩이를 뒤로 쏙 잘 뺐어요',
      cue: { knees: '엉덩이로 뒤에 있는 문을 살짝 닫아요', lean: '가슴 로고가 앞을 보게 해요' },
      names: { lean: '가슴 들기' },
      caption: '상체·정강이 기울기 차이 · 0°면 나란해요(−는 엉덩이가 덜 빠짐, +는 상체 숙임)',
      parent: { knees: '무릎만 앞으로 나가고 엉덩이가 덜 빠졌어요. 엉덩이를 뒤로 빼면 엉덩이 큰 근육을 써요.', lean: '상체가 많이 숙여졌어요. 가슴을 조금 들면 상체와 정강이가 나란해져요.' },
      why: '엉덩이를 뒤로 빼면 무릎만 쓰지 않고 엉덩이 근육도 함께 써요. 옆에서 볼 때 상체와 정강이가 나란한지가 기준이에요.' },
    C3: { id: 'C3', name: '발 앞쪽에 무게', weight: 8, views: ['side'], joints: [27, 28, 29, 30],
      praise: '발 앞쪽에 무게를 잘 실었어요',
      cue: { back: '뒤꿈치 밑으로 종이 한 장이 지나가게 해요', front: '발바닥 전체로 바닥을 꾹 눌러요' },
      parent: { back: '몸무게가 뒤꿈치 쪽에 있어요. 발 가운데~앞쪽에 실리면 첫발이 빨라요.', front: '몸이 발끝 쪽으로 쏠렸어요. 뒤꿈치가 바닥에 살짝 닿게 해 주세요.' },
      caption: '뒤꿈치 0% ~ 발끝 100%',
      why: '무게가 발 앞쪽에 있어야 첫발이 빨라요. 코치들이 많이 쓰는 기준이고 발 점은 오차가 커서 비중을 낮췄어요.' },
    C4: { id: 'C4', name: '눈은 앞으로', weight: 6, views: ['side'], joints: [0],
      praise: '고개를 들고 앞을 잘 봤어요',
      cue: { down: '앞에 있는 벽을 봐요' },
      caption: '처음 똑바로 섰을 때보다 고개를 숙인 각도',
      parent: { down: '바닥을 내려다보고 있어요. 고개를 들어야 공과 상대를 보며 반응해요.' },
      why: '고개를 들어야 공과 상대를 보며 반응해요. FIFA 11+ Kids도 바닥을 보는 것을 고칠 점으로 꼽아요.' },
    C5: { id: 'C5', name: '무릎은 발끝 방향', weight: 15, views: ['front'], joints: [25, 26],
      praise: '무릎이 발끝 쪽을 잘 보고 있어요',
      cue: { in: '두 발로 바닥을 양옆으로 쫙 찢어요' },
      parent: { in: '무릎이 안쪽으로 모였어요. 엉덩이·무릎·발이 일직선이 되게 연습해 주세요.' },
      caption: '무릎이 엉덩이-발목 선에서 안쪽으로 꺾인 정도',
      why: '무릎이 안쪽으로 모이지 않게 하는 습관은 유소년 준비운동(FIFA 11+ Kids)에서도 중요하게 다뤄요. 진단이 아니라 습관 점검이에요.' },
    C6: { id: 'C6', name: '발 너비', weight: 8, views: ['front'], joints: [27, 28],
      praise: '발 너비가 딱 좋아요',
      cue: { narrow: '두 발 사이에 축구공 하나가 쏙 들어가게 서요', wide: '공 하나 들어갈 만큼만 발을 모아요' },
      parent: { narrow: '발이 붙어 있어요. 어깨너비 정도로 벌리면 덜 흔들려요.', wide: '발을 너무 벌렸어요. 너무 넓으면 바닥을 밀 힘이 줄어요.' },
      caption: '발목 사이 거리 ÷ 어깨너비',
      why: '발이 너무 좁으면 흔들리고, 너무 넓으면 힘을 못 써요. 어깨너비의 1~1.6배를 참고 범위로 봐요.' },
    C7: { id: 'C7', name: '골반 수평', weight: 5, views: ['front'], joints: [23, 24],
      praise: '골반이 반듯해요',
      cue: { tilt: '바지 허리선을 바닥과 나란하게 해요' },
      parent: { tilt: '골반이 한쪽으로 기울거나 한 다리에 기대고 있어요.' },
      caption: '양쪽 엉덩이 높이 차이(기울기)',
      why: '골반이 기울면 한쪽 다리에만 힘이 실려요.' },
    C8: { id: 'C8', name: '움직여도 낮게', weight: 15, views: ['front', 'side'], joints: [23, 24], video: true,
      praise: '움직일 때도 낮게 잘 버텼어요',
      cue: { rise: '낮은 천장 밑으로 다녀요', riseHold: '끝까지 낮은 천장 밑에서 버텨요' },
      names: { riseHold: '끝까지 낮게' },
      caption: '처음 낮은 자세보다 엉덩이가 올라간 정도(선 키 대비)',
      parent: { rise: '움직이기 시작하면 몸이 올라가요. 코치님들이 강조하는 "낮게 유지"가 바로 이 부분이에요.', riseHold: '버티는 동안 조금씩 일어섰어요. 처음 높이를 끝까지 지키는 연습을 해 주세요.' },
      why: '움직일 때 일어서면 다시 내려앉느라 반 박자 늦어요. 방향을 바꾸는 순간 몸 중심이 낮을수록 좋았다는 연구가 있어요.' },
    C9: { id: 'C9', name: '통통 튀지 않기', weight: 8, views: ['front', 'side'], joints: [23, 24], video: true,
      praise: '미끄러지듯 부드럽게 움직였어요',
      cue: { bob: '머리 위 물컵, 안 쏟아지게 가요' },
      caption: '걸음마다 엉덩이가 위아래로 움직인 폭(선 키 대비)',
      parent: { bob: '걸음마다 위아래로 튀어요. 머리 높이가 같게 미끄러지듯 움직이면 힘이 덜 새요.' },
      why: '위아래로 튀면 힘이 새고 느려져요. 출발 전 작은 바운스는 괜찮아서 움직이는 동안만 봐요.' },
    C10: { id: 'C10', name: '발 부딪치지 않기', weight: 5, views: ['front'], joints: [27, 28], video: true,
      praise: '두 발이 부딪치지 않게 잘 움직였어요',
      cue: { cross: '두 발이 닿지 않게 옆으로 가요' },
      caption: '옆으로 갈 때 두 발이 꼬인 횟수',
      parent: { cross: '옆으로 갈 때 발이 붙거나 꼬여요. 짧은 거리는 발을 모으지 않고 미끄러지듯, 먼 거리는 뛰어가도 돼요.' },
      why: '발이 붙거나 꼬이면 반대쪽으로 바로 못 움직여요. 짧은 셔플 연습에만 적용해요.' },
  };
  const ORDER = ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7', 'C8', 'C9', 'C10'];

  /* ---------- 기록 화면용 측정값 정보 ---------- */
  const METRICS = {
    knee: { label: '무릎 각도', unit: '°', range: [100, 140] },
    hip: { label: '엉덩이 각도', unit: '°', range: [100, 140] },
    trunk: { label: '상체 기울기', unit: '°', range: [20, 45] },
    shin: { label: '정강이 기울기', unit: '°', range: [15, 45] },          // (제안)
    parallel: { label: '상체·정강이 차이', unit: '°', better: 'lower', range: [0, 10] },
    depth: { label: '엉덩이 내려간 정도', unit: '%', range: [6, 23] },
    weight: { label: '무게 위치(발 앞쪽)', unit: '%', range: [35, 75] },
    head: { label: '고개 숙임', unit: '°', better: 'lower', range: [0, 20] },
    width: { label: '발 너비(어깨의 배)', unit: '배', range: [1.0, 1.6] },
    valgus: { label: '무릎 모임', unit: '°', better: 'lower', range: [0, 8] },
    pelvis: { label: '골반 기울기', unit: '°', better: 'lower', range: [0, 5] },
    hold: { label: '가장 오래 버틴 시간', unit: '초', better: 'higher' },
    lowRatio: { label: '낮은 자세 유지', unit: '%', better: 'higher', range: [80, 100] },
    rise: { label: '움직일 때 올라간 정도', unit: '%', better: 'lower', range: [0, 3] },
    bob: { label: '위아래 흔들림', unit: '%', better: 'lower', range: [0, 4] },
    cross: { label: '발 엇갈림', unit: '번', better: 'lower', range: [0, 0] },
  };

  const REFS = [
    { t: 'FIFA 11+ Kids — 7~13세 준비운동 프로그램(엉덩이·무릎·발 일직선 기준)', u: 'https://pubmed.ncbi.nlm.nih.gov/29273936/' },
    { t: '골키퍼 준비 자세: 무릎 약 60° 굽힘, 90°는 더 느림 (Ibrahim 2019)', u: 'https://www.frontiersin.org/journals/sports-and-active-living/articles/10.3389/fspor.2019.00015/full' },
    { t: '방향 바꿀 때 몸 중심이 낮을수록 좋음 (Shimokochi 2013)', u: 'https://pubmed.ncbi.nlm.nih.gov/23085969/' },
    { t: '스쿼트 평가: 옆에서 상체와 정강이가 나란히 (Myer 2014, NSCA)', u: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC4262933/' },
    { t: '옆모습 상체-정강이 각도와 엉덩이·무릎 근육 사용 (Straub 2021)', u: 'https://pubmed.ncbi.nlm.nih.gov/34474399/' },
    { t: '스마트폰 MediaPipe 무릎 각 오차 약 15° (Yue 2026)', u: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC13730411/' },
    { t: '아이 운동 배우기: 몸 밖을 가리키는 말이 더 잘 통함 (Wulf 2010)', u: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC3153799/' },
    { t: '어린이 생리적 X자 다리: 11세까지 최대 12° 정상 (Heath & Staheli 1993)', u: 'https://pubmed.ncbi.nlm.nih.gov/8459023/' },
  ];

  /* ---------- 기하 도우미 ---------- */
  function P(pose, i, aspect) {
    const p = pose && pose[i];
    if (!p) return null;
    return { x: p.x * aspect, y: p.y, v: p.v == null ? 1 : p.v };
  }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, v: Math.min(a.v, b.v) });
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function ang3(a, b, c) {
    const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
    const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
    if (!d) return NaN;
    return Math.acos(clamp((v1x * v2x + v1y * v2y) / d, -1, 1)) * DEG;
  }
  function ang3d(a, b, c) {
    const v1 = [a.x - b.x, a.y - b.y, a.z - b.z], v2 = [c.x - b.x, c.y - b.y, c.z - b.z];
    const d = Math.hypot(v1[0], v1[1], v1[2]) * Math.hypot(v2[0], v2[1], v2[2]);
    if (!d) return NaN;
    return Math.acos(clamp((v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / d, -1, 1)) * DEG;
  }
  /** from→to 선이 위쪽 수직에서 기운 각(앞쪽 +). 화면 y는 아래로 커진다. */
  function lean(from, to, dir) { return Math.atan2((to.x - from.x) * dir, -(to.y - from.y)) * DEG; }
  function median(arr) {
    const a = arr.filter((v) => v != null && isFinite(v)).sort((x, y) => x - y);
    if (!a.length) return NaN;
    const m = a.length >> 1;
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  }
  function pct(arr, q) {
    const a = arr.filter((v) => v != null && isFinite(v)).sort((x, y) => x - y);
    if (!a.length) return NaN;
    const k = clamp((a.length - 1) * q, 0, a.length - 1);
    const lo = Math.floor(k), hi = Math.ceil(k);
    return a[lo] + (a[hi] - a[lo]) * (k - lo);
  }
  const vis = (p) => p && p.v >= MIN_V;

  /* ---------- 보는 방향 ---------- */
  function detectView(pose, aspect, world) {
    if (!pose) return 'unknown';
    aspect = aspect || 1;
    const ls = P(pose, I.lSh, aspect), rs = P(pose, I.rSh, aspect), lh = P(pose, I.lHip, aspect), rh = P(pose, I.rHip, aspect);
    if (!ls || !rs || !lh || !rh) return 'unknown';
    const torso = dist(mid(ls, rs), mid(lh, rh)) || 1e-6;
    const ratio = (Math.abs(ls.x - rs.x) + Math.abs(lh.x - rh.x)) / 2 / torso;
    let view = ratio < 0.22 ? 'side' : ratio > 0.45 ? 'front' : 'oblique';
    // 애매하면 3D(어깨선의 깊이 차이)로 한 번 더 본다 — 잡음이 커서 애매할 때만
    if (view === 'oblique' && world && world[I.lSh] && world[I.rSh]) {
      const a = world[I.lSh], b = world[I.rSh];
      const yaw = Math.atan2(Math.abs((a.z || 0) - (b.z || 0)), Math.abs(a.x - b.x) || 1e-6) * DEG;
      if (yaw > 62) view = 'side';
      else if (yaw < 28) view = 'front';
    }
    return view;
  }
  const VIEW_TEXT = { side: '옆에서', front: '앞에서', oblique: '비스듬히', unknown: '알 수 없음' };

  /* ---------- 기본 측정값 ---------- */
  /**
   * standing(선 자세 기준값): { hipH, valgus:{l,r}, head, order, shW } (같은 화면 단위: 세로 높이=1)
   */
  function metricsOf(pose, aspect, standing, world, forceView) {
    aspect = aspect || 1;
    const m = { view: forceView || detectView(pose, aspect, world), ok: {}, pts: {} };
    if (!pose) return m;
    const g = (i) => P(pose, i, aspect);
    const L = { sh: g(I.lSh), hip: g(I.lHip), knee: g(I.lKnee), ank: g(I.lAnk), heel: g(I.lHeel), toe: g(I.lToe), ear: g(I.lEar) };
    const R = { sh: g(I.rSh), hip: g(I.rHip), knee: g(I.rKnee), ank: g(I.rAnk), heel: g(I.rHeel), toe: g(I.rToe), ear: g(I.rEar) };
    const nose = g(I.nose);
    const vsum = (S) => ['hip', 'knee', 'ank', 'heel', 'toe', 'sh'].reduce((s, k) => s + (S[k] ? S[k].v : 0), 0);
    const near = vsum(R) >= vsum(L) ? R : L;
    m.side = near === R ? 'right' : 'left';
    // 바닥선: 뒤꿈치·발끝 중 가장 아래(화면 y 최대)
    const feet = [L.heel, L.toe, R.heel, R.toe, L.ank, R.ank].filter(Boolean);
    m.floorY = feet.length ? Math.max(...feet.map((p) => p.y)) : NaN;
    const hipC = L.hip && R.hip ? mid(L.hip, R.hip) : near.hip;
    const shC = L.sh && R.sh ? mid(L.sh, R.sh) : near.sh;
    m.hipC = hipC; m.shC = shC;
    m.hipH = hipC ? m.floorY - hipC.y : NaN;
    m.hipX = hipC ? hipC.x : NaN;
    m.shW = L.sh && R.sh ? Math.abs(L.sh.x - R.sh.x) : NaN;
    // 다리 길이(2D): 허벅지+정강이+발목 높이 — 선 자세 엉덩이 높이 짐작용
    const legLen = (S) => (S.hip && S.knee && S.ank ? dist(S.hip, S.knee) + dist(S.knee, S.ank) + Math.max(0, m.floorY - S.ank.y) : NaN);
    m.legEst = Math.max(legLen(L) || 0, legLen(R) || 0) || NaN;

    // 보는 쪽(얼굴 방향): 발끝-뒤꿈치 → 코-귀 → 무릎-발목
    let dir = 0;
    [near, near === R ? L : R].forEach((S) => { if (!dir && S.toe && S.heel && vis(S.toe) && vis(S.heel) && Math.abs(S.toe.x - S.heel.x) > 0.004) dir = Math.sign(S.toe.x - S.heel.x); });
    if (!dir && nose && (near.ear || L.ear)) dir = Math.sign(nose.x - (near.ear || L.ear).x) || 0;
    if (!dir && near.knee && near.ank) dir = Math.sign(near.knee.x - near.ank.x) || 1;
    m.dir = dir || 1;

    // ----- 옆모습 값 -----
    const S = near;
    if (S.hip && S.knee && S.ank) {
      m.kneeIn = ang3(S.hip, S.knee, S.ank);
      m.kneeFlex = 180 - m.kneeIn;
      m.shin = lean(S.ank, S.knee, m.dir);
      m.ok.knee = vis(S.hip) && vis(S.knee) && vis(S.ank);
    }
    const shSide = S.sh || shC;
    if (shSide && S.hip && S.knee) {
      m.hipIn = ang3(shSide, S.hip, S.knee);
      m.hipFlex = 180 - m.hipIn;
      m.ok.hip = vis(shSide) && vis(S.hip) && vis(S.knee);
    }
    if (shC && hipC) {
      m.trunk = lean(hipC, shC, m.dir);
      m.ok.trunk = vis(shC) && vis(hipC);
    }
    if (isFinite(m.trunk) && isFinite(m.shin)) m.parallel = m.trunk - m.shin;
    // 무게 위치(몸 중심 어림): 0.68 × (엉덩이→어깨 37% 지점) + 0.20 × 허벅지 가운데 + 0.12 × 정강이 가운데 (제안, 성인 질량 비율)
    if (shSide && S.hip && S.knee && S.ank && S.heel && S.toe) {
      const trunkPt = { x: S.hip.x + (shSide.x - S.hip.x) * 0.37 };
      const comX = 0.68 * trunkPt.x + 0.2 * ((S.hip.x + S.knee.x) / 2) + 0.12 * ((S.knee.x + S.ank.x) / 2);
      const footLen = (S.toe.x - S.heel.x) * m.dir;
      if (footLen > 1e-4) {
        m.weight = ((comX - S.heel.x) * m.dir) / footLen;
        m.heelLift = Math.max(0, m.floorY - S.heel.y) / Math.max(footLen, 1e-4);
        m.ok.weight = vis(S.heel) && vis(S.toe) && vis(S.ank);
      }
    }
    // 고개: 귀→코 선이 아래로 기운 각(+ = 숙임)
    const ear = near.ear && vis(near.ear) ? near.ear : (L.ear && R.ear ? mid(L.ear, R.ear) : near.ear || L.ear || R.ear);
    if (nose && ear) {
      m.headDown = Math.atan2(nose.y - ear.y, Math.abs(nose.x - ear.x) || 1e-6) * DEG;
      m.ok.head = vis(nose) && vis(ear);
    }

    // ----- 앞모습 값 -----
    if (L.ank && R.ank && isFinite(m.shW) && m.shW > 1e-4) {
      m.width = Math.abs(L.ank.x - R.ank.x) / m.shW;
      m.order = Math.sign(L.ank.x - R.ank.x);
      m.ankGap = Math.abs(L.ank.x - R.ank.x) / m.shW;
      m.ok.width = vis(L.ank) && vis(R.ank) && vis(L.sh) && vis(R.sh);
    }
    const midX = hipC ? hipC.x : NaN;
    const fppa = (Sd) => {
      if (!Sd.hip || !Sd.knee || !Sd.ank) return NaN;
      const dev = 180 - ang3(Sd.hip, Sd.knee, Sd.ank);
      const f = (Sd.knee.y - Sd.hip.y) / ((Sd.ank.y - Sd.hip.y) || 1e-6);
      const lineX = Sd.hip.x + (Sd.ank.x - Sd.hip.x) * f;
      const inward = Math.abs(Sd.knee.x - midX) < Math.abs(lineX - midX);
      return inward ? dev : -dev;
    };
    m.fppaL = fppa(L);
    m.fppaR = fppa(R);
    m.ok.valgus = [L.hip, L.knee, L.ank, R.hip, R.knee, R.ank].every(vis);
    if (L.hip && R.hip) {
      m.pelvisTilt = Math.abs(Math.atan2(L.hip.y - R.hip.y, Math.abs(L.hip.x - R.hip.x) || 1e-6) * DEG);
      if (L.ank && R.ank) {
        const base = Math.max(Math.abs(L.ank.x - R.ank.x), m.shW || 0, 1e-4);
        m.pelvisShift = (Math.abs(midX - (L.ank.x + R.ank.x) / 2) / base) * 100;
      }
      m.ok.pelvis = vis(L.hip) && vis(R.hip);
    }

    // ----- 선 자세 기준과 비교 -----
    const H0 = standing && standing.hipH ? standing.hipH : m.legEst;
    m.H0 = H0;
    m.H0src = standing && standing.hipH && !standing.est ? 'standing' : 'estimate';
    if (isFinite(m.hipH) && isFinite(H0) && H0 > 0) m.depth = (1 - m.hipH / H0) * 100;
    if (standing && standing.valgus) {
      m.valgus = Math.max((m.fppaL || 0) - (standing.valgus.l || 0), (m.fppaR || 0) - (standing.valgus.r || 0), 0);
      m.valgusRel = true;
    } else {
      m.valgus = Math.max(m.fppaL || 0, m.fppaR || 0, 0);
      m.valgusRel = false;
    }
    m.headRel = !!(standing && isFinite(standing.head) && isFinite(m.headDown));
    if (m.headRel) m.headDelta = m.headDown - standing.head;
    else if (isFinite(m.headDown)) m.headDelta = m.headDown - 12; // 똑바로 볼 때 귀→코 선은 보통 10~15° 아래(제안) — 점수에는 쓰지 않음

    // ----- 3D 참고값 -----
    if (world && world[I.lHip] && world[I.lKnee]) {
      const w = (i) => world[i] && { x: world[i].x, y: world[i].y, z: world[i].z || 0 };
      const nearIdx = m.side === 'right' ? { sh: I.rSh, hip: I.rHip, knee: I.rKnee, ank: I.rAnk } : { sh: I.lSh, hip: I.lHip, knee: I.lKnee, ank: I.lAnk };
      const k3 = ang3d(w(nearIdx.hip), w(nearIdx.knee), w(nearIdx.ank));
      const h3 = ang3d(w(nearIdx.sh), w(nearIdx.hip), w(nearIdx.knee));
      m.world = { knee: k3, hip: h3 };
    }
    // 쓰는 점 보이는 정도
    const sideIdx = m.side === 'right' ? [I.rSh, I.rHip, I.rKnee, I.rAnk, I.rHeel, I.rToe] : [I.lSh, I.lHip, I.lKnee, I.lAnk, I.lHeel, I.lToe];
    const frontIdx = [I.lSh, I.rSh, I.lHip, I.rHip, I.lKnee, I.rKnee, I.lAnk, I.rAnk];
    const used = m.view === 'front' ? frontIdx : sideIdx;
    const vs = used.map((i) => (pose[i] ? (pose[i].v == null ? 1 : pose[i].v) : 0));
    m.visMin = Math.min(...vs);
    m.visMean = vs.reduce((a, b) => a + b, 0) / vs.length;
    return m;
  }

  /* ---------- 판정 ---------- */
  /** good:[a,b] 안 = 좋음, ok:[c,d] 밖으로 margin 넘게 = 고쳐요, 나머지 = 괜찮음 (조사 7-3 경계 여유) */
  function band(v, good, ok, margin) {
    if (!isFinite(v)) return null;
    if (v >= good[0] && v <= good[1]) return { status: 'good', dir: null };
    const lowSide = v < good[0];
    const fix = lowSide ? v < ok[0] - margin : v > ok[1] + margin;
    return { status: fix ? 'fix' : 'ok', dir: lowSide ? 'low' : 'high' };
  }
  const worse = (a, b) => (!a ? b : !b ? a : SCORE[a.status] <= SCORE[b.status] ? a : b);
  const down1 = (r) => (r && r.status === 'good' ? { status: 'ok', dir: r.dir } : r && r.status === 'ok' ? { status: 'fix', dir: r.dir } : r);

  function ageBand(age) { return age <= 8 ? 'young' : age >= 12 ? 'teen' : 'mid'; }
  const r1 = (v) => (isFinite(v) ? Math.round(v) : null);

  /** 사진(한 장면) 점검: 방향에 맞는 점검만 판정한다 */
  function judgeStill(m, opts) {
    const ab = ageBand(opts.age || 9);
    const out = {};
    const view = m.view;
    const sideLike = view === 'side' || view === 'oblique';
    // C1 살짝 앉기 — 옆: 무릎 굽힘, 앞: 선 자세 기준이 있으면 엉덩이 내려간 정도
    if (sideLike && m.ok.knee && isFinite(m.kneeFlex)) {
      const good = ab === 'young' ? [30, 90] : [40, 80];        // 6~8세 넓힘(제안)
      const ok = ab === 'young' ? [20, 105] : [25, 100];
      let r = band(m.kneeFlex, good, ok, 5);
      if (ab === 'teen' && r.status === 'fix' && r.dir === 'low' && m.kneeFlex >= 15) r = { status: 'ok', dir: 'low' };
      out.C1 = Object.assign(r, { value: m.kneeFlex, show: r1(m.kneeIn) + '°', target: (180 - good[1]) + '~' + (180 - good[0]) + '°', metric: 'knee' });
    } else if (view === 'front' && m.H0src === 'standing' && isFinite(m.depth)) {
      const r = band(m.depth, [6, 23], [2, 36], 1);
      out.C1 = Object.assign(r, { value: m.depth, show: r1(m.depth) + '%', target: '6~23%', metric: 'depth' });
    }
    // C2 엉덩이 뒤로 — 상체·정강이 차이(±10 좋음, ±20 괜찮음), 상체 55° 넘게 숙이면 숙임
    if (sideLike && m.ok.trunk && m.ok.knee && isFinite(m.parallel)) {
      const d = m.parallel;
      let r = band(Math.abs(d), [0, 10], [0, 20], 5);
      r.dir = d < 0 ? 'knees' : 'lean';
      if (r.status === 'good') r.dir = null;
      if (isFinite(m.trunk) && m.trunk > 55) {
        const r2 = { status: m.trunk > 60 ? 'fix' : 'ok', dir: 'lean' };
        r = worse(r, r2);
      }
      out.C2 = Object.assign(r, { value: d, show: (d > 0 ? '+' : '') + r1(d) + '°', target: '±10°', metric: 'parallel' });
    }
    // C3 발 앞쪽에 무게 — 비율 0.35~0.75 좋음(제안), 뒤꿈치가 발 길이 15% 넘게 뜨면 한 단계 내림
    if (sideLike && m.ok.weight && isFinite(m.weight)) {
      let r = band(m.weight, [0.35, 0.75], [0.2, 0.9], 0.03);
      if (r.dir === 'low') r.dir = 'back';
      if (r.dir === 'high') r.dir = 'front';
      if (ab !== 'teen' && m.heelLift > 0.15) { r = down1(r); r.dir = 'front'; }
      out.C3 = Object.assign(r, { value: m.weight * 100, show: r1(m.weight * 100) + '%', target: '35~75%', metric: 'weight' });
    }
    // C4 눈은 앞으로 — 기준 대비 숙임 20° 안 좋음, 35° 넘으면(+5) 고쳐요(제안)
    // 사진 한 장(선 자세 기준 없음)에서는 고개를 점수에 넣지 않는다 — 절대 각도로는 똑바로 선 아이도 감점됨
    if (sideLike && m.ok.head && m.headRel && isFinite(m.headDelta)) {
      const d = m.headDelta;
      let r = d <= 20 ? { status: 'good', dir: null } : d <= 40 ? { status: 'ok', dir: 'down' } : { status: 'fix', dir: 'down' };
      out.C4 = Object.assign(r, { value: d, show: (d > 0 ? '아래 ' : '위 ') + r1(Math.abs(d)) + '°', target: '아래 20° 안', metric: 'head' });
    }
    if (view === 'front') {
      // C5 무릎 모임 — ≤8 좋음, ≤15 괜찮음, >20 고쳐요(경계 여유 5). 선 자세 기준이 없으면 나이 여유(9세 이하 +4°, 생리적 X자 다리)
      if (m.ok.valgus && isFinite(m.valgus)) {
        const allow = !m.valgusRel && (opts.age || 9) <= 9 ? 4 : 0;
        const r = band(m.valgus, [0, 8 + allow], [0, 15 + allow], 5);
        if (r.status !== 'good') r.dir = 'in';
        out.C5 = Object.assign(r, { value: m.valgus, show: r1(m.valgus) + '°', target: (8 + allow) + '° 안', metric: 'valgus', rel: m.valgusRel });
      }
      // C6 발 너비 — 어깨의 1.0~1.6배 좋음
      if (m.ok.width && isFinite(m.width)) {
        const r = band(m.width, [1.0, 1.6], [0.8, 2.0], 0.05);
        if (r.dir) r.dir = r.dir === 'low' ? 'narrow' : 'wide';
        out.C6 = Object.assign(r, { value: m.width, show: (Math.round(m.width * 10) / 10).toFixed(1) + '배', target: '1.0~1.6배', metric: 'width' });
      }
      // C7 골반 수평 — 기울기 ≤5°·치우침 ≤15% 좋음
      if (m.ok.pelvis && isFinite(m.pelvisTilt)) {
        const a = band(m.pelvisTilt, [0, 5], [0, 10], 2);
        const b = isFinite(m.pelvisShift) ? band(m.pelvisShift, [0, 15], [0, 30], 3) : null;
        const r = worse(a, b);
        if (r.status !== 'good') r.dir = 'tilt';
        out.C7 = Object.assign(r, { value: m.pelvisTilt, show: r1(m.pelvisTilt) + '°', target: '5° 안', metric: 'pelvis' });
      }
    }
    return out;
  }

  /** 점검 결과 묶음 → 점수·잘한 점·고칠 점 */
  function summarize(judged, opts, extra) {
    const ab = ageBand(opts.age || 9);
    const checks = ORDER.map((id) => {
      const def = CHECKS[id];
      const j = judged[id];
      if (!j || !j.status) return { id, name: def.name, weight: def.weight, status: 'na', score: null };
      return Object.assign({ id, name: def.name, weight: def.weight, score: SCORE[j.status] }, j);
    });
    const measured = checks.filter((c) => c.status !== 'na');
    const wsum = measured.reduce((s, c) => s + c.weight, 0);
    let score = wsum ? Math.round(measured.reduce((s, c) => s + c.weight * c.score, 0) / wsum) : null;
    // 고칠 점이 있는데 점수가 너무 높아 보이지 않게: '이것부터'가 있으면 79점, '조금만 더'가 있으면 94점까지(제안)
    if (score != null && measured.some((c) => c.status === 'fix')) score = Math.min(score, 79);
    else if (score != null && measured.some((c) => c.status === 'ok')) score = Math.min(score, 94);
    // 고칠 점: 가중치 × (100 − 점수) 큰 순서, 단 C5가 "고쳐요"면 항상 먼저 (조사 7-3)
    const failing = measured.filter((c) => c.status !== 'good').sort((a, b) => {
      if (a.id === 'C5' && a.status === 'fix') return -1;
      if (b.id === 'C5' && b.status === 'fix') return 1;
      return b.weight * (100 - b.score) - a.weight * (100 - a.score);
    });
    const maxFix = ab === 'young' ? 1 : 2;
    const fixes = failing.slice(0, maxFix).map((c) => {
      const def = CHECKS[c.id];
      const key = c.dir && def.cue[c.dir] ? c.dir : Object.keys(def.cue)[0];
      const cueKey = (extra && extra.drill === 'hold' && c.id === 'C8') ? 'riseHold' : key;
      const nm = (def.names && (def.names[cueKey] || def.names[key])) || def.name;
      return { id: c.id, name: nm, status: c.status, dir: c.dir, cue: def.cue[cueKey] || def.cue[key], parent: (def.parent[cueKey] || def.parent[key]), why: def.why };
    });
    // 잘한 점: "좋음" 중 가중치 가장 큰 것
    const goods = measured.filter((c) => c.status === 'good').sort((a, b) => b.weight - a.weight);
    const praise = goods.length
      ? { id: goods[0].id, text: CHECKS[goods[0].id].praise }
      : { id: null, text: measured.length ? '끝까지 자세를 잡아 봤어요. 한 가지씩 고쳐 봐요!' : '몸 점을 더 잘 보이게 다시 찍어 볼까요?' };
    const marks = {};
    measured.forEach((c) => {
      const tone = c.status === 'good' ? 'good' : c.status === 'ok' ? 'warn' : 'bad';
      CHECKS[c.id].joints.forEach((jt) => {
        if (!marks[jt] || (marks[jt] === 'good' && tone !== 'good') || (marks[jt] === 'warn' && tone === 'bad')) marks[jt] = tone;
      });
    });
    return { score, checks, measured: measured.map((c) => c.id), fixes, fix: fixes[0] || null, nextFix: fixes[1] || null, praise, marks };
  }

  function confidenceOf(m, measuredCount) {
    if (!measuredCount) return { level: 'low', why: '몸 점이 잘 안 보여서 잴 수 있는 것이 없어요' };
    if (m.view === 'oblique') return { level: 'low', why: '몸이 비스듬히 찍혀서 각도가 틀릴 수 있어요. 옆이나 앞에서 다시 찍어 주세요' };
    if (!(m.visMin >= 0.3) || !(m.visMean >= 0.55)) return { level: 'low', why: '몸 점이 흐릿하게 잡혔어요. 밝은 곳에서 몸에 붙는 옷으로 다시 찍으면 정확해요' };
    if (m.visMean >= 0.75 && m.visMin >= 0.5) return { level: 'high', why: '몸 점이 잘 보였어요' };
    return { level: 'mid', why: '몸 점 일부가 흐릿해요' };
  }

  function arcsFor(m, judged) {
    const arcs = [];
    if (m.view === 'front') return arcs;
    const s = m.side === 'right' ? { sh: I.rSh, hip: I.rHip, knee: I.rKnee, ank: I.rAnk } : { sh: I.lSh, hip: I.lHip, knee: I.lKnee, ank: I.lAnk };
    const tone = (j) => (!j ? 'warn' : j.status === 'good' ? 'good' : j.status === 'ok' ? 'warn' : 'bad');
    if (isFinite(m.kneeIn)) arcs.push({ a: s.hip, b: s.knee, c: s.ank, label: Math.round(m.kneeIn) + '°', tone: tone(judged.C1) });
    if (isFinite(m.hipIn)) arcs.push({ a: s.sh, b: s.hip, c: s.knee, label: Math.round(m.hipIn) + '°', tone: tone(judged.C2) });
    return arcs;
  }

  function metricPack(m) {
    const o = {};
    const put = (k, v, d) => { if (isFinite(v)) o[k] = Math.round(v * (d || 1)) / (d || 1); };
    if (m.view !== 'front') {
      put('knee', m.kneeIn); put('hip', m.hipIn); put('trunk', m.trunk); put('shin', m.shin);
      if (isFinite(m.parallel)) put('parallel', Math.abs(m.parallel));
      if (isFinite(m.weight)) put('weight', m.weight * 100);
      if (m.headRel && isFinite(m.headDelta)) put('head', Math.max(0, m.headDelta));
    } else {
      put('width', m.width, 10); put('valgus', m.valgus); put('pelvis', m.pelvisTilt);
    }
    if (m.H0src === 'standing' || m.view !== 'front') put('depth', m.depth);
    return o;
  }

  function suggestFor(view) {
    if (view === 'side') return '앞에서 한 장 더 찍으면 무릎 모임과 발 너비도 볼 수 있어요';
    if (view === 'front') return '옆에서 한 장 더 찍으면 무릎 굽힘과 엉덩이 위치도 볼 수 있어요';
    return '옆이나 앞에서 똑바로 찍으면 더 정확해요';
  }
  function naNote(view) {
    return view === 'front' ? '옆에서 찍으면 볼 수 있어요' : view === 'side' ? '앞에서 찍으면 볼 수 있어요' : '옆이나 앞에서 찍으면 볼 수 있어요';
  }

  /* ---------- 사진 ---------- */
  function analyzePhoto(o) {
    o = o || {};
    const aspect = o.aspect || 1;
    if (!o.pose) return { ok: false, reason: 'no-pose', message: '몸을 찾지 못했어요. 머리부터 발끝까지 다 나오게 다시 찍어 주세요' };
    const m = metricsOf(o.pose, aspect, o.standing, o.world);
    const judged = judgeStill(m, o);
    const sum = summarize(judged, o);
    const conf = confidenceOf(m, sum.measured.length);
    sum.checks.forEach((c) => {
      if (c.status === 'na') {
        const needs = CHECKS[c.id].video ? '영상으로 볼 수 있어요' : CHECKS[c.id].views.indexOf(m.view) >= 0 ? '몸 점이 잘 안 보였어요' : naNote(m.view);
        c.note = needs;
      }
    });
    return Object.assign(sum, {
      ok: sum.score != null,
      kind: 'photo',
      view: m.view,
      viewText: VIEW_TEXT[m.view],
      dir: m.dir,
      side: m.side,
      confidence: conf.level,
      confidenceWhy: conf.why,
      metrics: metricPack(m),
      world3d: m.world || null,
      raw: m,
      arcs: arcsFor(m, judged),
      suggest: suggestFor(m.view),
      message: sum.score == null ? '몸 점이 잘 안 보여서 점수를 낼 수 없어요. 밝은 곳에서 온몸이 나오게 다시 찍어 주세요' : null,
    });
  }

  /* ---------- 영상(버티기·옆으로 움직이기) ---------- */
  // 앞모습은 2D로 무릎 굽힘을 못 보므로 3D 무릎 각으로 "다리가 펴졌는지"만 본다(3D가 없으면 통과)
  function frontStraight(m) { return !(m.world && isFinite(m.world.knee)) || m.world.knee > 160; }
  function frontLow(m) { return !!(m.world && isFinite(m.world.knee) && m.world.knee < 155); }
  function standingFrom(frames, aspect, upTo, floorY) {
    // 처음 upTo초 안에서 가장 곧게 선 장면들(무릎이 거의 펴짐)의 중앙값. 엉덩이 높이는 전체 영상의 같은 바닥선으로 잰다.
    const cand = [];
    frames.forEach((f) => {
      if (f.t > upTo || !f.pose) return;
      const m = metricsOf(f.pose, aspect, null, f.world);
      if (isFinite(floorY) && m.hipC) m.hipH = floorY - m.hipC.y;
      const straight = m.view === 'front'
        ? Math.max(Math.abs(m.fppaL || 0), Math.abs(m.fppaR || 0)) < 25 && isFinite(m.hipH) && frontStraight(m)
        : isFinite(m.kneeFlex) && m.kneeFlex < 20;
      if (straight && isFinite(m.hipH)) cand.push({ f, m });
    });
    if (cand.length < 3) return null;
    // 그중 엉덩이가 가장 높은 쪽 60%만(내려가기 시작한 장면 제외)
    const hs = cand.map((c) => c.m.hipH).sort((a, b) => b - a);
    const cut = hs[Math.floor((hs.length - 1) * 0.6)];
    const use = cand.filter((c) => c.m.hipH >= cut);
    return {
      hipH: median(use.map((c) => c.m.hipH)),
      valgus: { l: median(use.map((c) => c.m.fppaL)), r: median(use.map((c) => c.m.fppaR)) },
      head: median(use.map((c) => c.m.headDown)),
      order: Math.sign(median(use.map((c) => c.m.order || 0))) || 1,
      shW: median(use.map((c) => c.m.shW)),
      t1: Math.max(...use.map((c) => c.f.t)),
      frames: use.length,
    };
  }

  function persist(statuses) {
    const n = statuses.length;
    if (!n) return null;
    const cnt = { good: 0, ok: 0, fix: 0 };
    statuses.forEach((s) => { if (cnt[s] != null) cnt[s]++; });
    if (cnt.fix / n >= 0.6) return 'fix';
    if (cnt.good / n >= 0.6) return 'good';
    return 'ok';
  }

  function analyzeSequence(frames, o) {
    o = o || {};
    const aspect = o.aspect || 1;
    const fps = o.fps || 15;
    const drill = o.drill === 'move' ? 'move' : 'hold';
    const fr = (frames || []).filter((f) => f && f.pose);
    if (fr.length < Math.max(6, fps)) return { ok: false, reason: 'short', message: '몸이 잡힌 장면이 너무 적어요. 온몸이 나오게 3초 넘게 찍어 주세요' };
    // 방향: 다수결
    const views = fr.map((f) => detectView(f.pose, aspect, f.world));
    const cnt = {};
    views.forEach((v) => (cnt[v] = (cnt[v] || 0) + 1));
    const view = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
    // 바닥선: 전체 장면 바닥점의 95% 지점(발이 들려도·발 점이 흔들려도 같은 선)
    const all0 = fr.map((f) => metricsOf(f.pose, aspect, null, f.world, view));
    const floorY = pct(all0.map((m) => m.floorY), 0.95);
    // 선 자세 기준
    let standing = standingFrom(fr, aspect, 2.2, floorY);
    const est = !standing;
    if (!standing) {
      const legs = all0.map((m) => m.legEst);
      standing = { hipH: pct(legs, 0.9), valgus: null, head: NaN, order: Math.sign(median(all0.map((m) => m.order || 0))) || 1, shW: median(all0.map((m) => m.shW)), t1: 0, est: true };
    }
    // 앞모습인데 처음에 선 장면이 없으면 엉덩이 높이 기준을 믿을 수 없다 → 높이로 재는 값은 빼고 안내
    const noDepth = est && view === 'front';
    const H0 = standing.hipH;
    const ms = fr.map((f) => {
      const m = metricsOf(f.pose, aspect, standing, f.world, view);
      if (isFinite(floorY) && m.hipC) { m.hipH = floorY - m.hipC.y; m.depth = (1 - m.hipH / H0) * 100; }
      return m;
    });
    const T = fr.map((f) => f.t);
    const depth = ms.map((m) => m.depth);
    const calibEnd = est ? T[0] : standing.t1;
    // 자세를 잡은 구간: 선 자세 뒤 처음으로 6% 넘게 내려간 곳부터 끝까지
    let s0 = ms.findIndex((m, i) => T[i] > calibEnd && m.depth >= 6);
    if (s0 < 0) s0 = ms.findIndex((m, i) => T[i] > calibEnd);
    if (s0 < 0) s0 = 0;
    const idx = [];
    for (let i = s0; i < ms.length; i++) idx.push(i);
    const lowGood = (i) => depth[i] >= 6 && depth[i] <= 36 && (view === 'front' || !isFinite(ms[i].kneeFlex) || ms[i].kneeFlex >= 25);
    const goodN = idx.filter(lowGood).length;
    const lowRatio = idx.length ? (goodN / idx.length) * 100 : 0;
    let run = 0, best = 0;
    idx.forEach((i) => { run = lowGood(i) ? run + 1 : 0; best = Math.max(best, run); });
    const holdSec = best / fps;

    // 움직임 구간(엉덩이 가로 속도)
    const hx = ms.map((m) => m.hipX / (H0 || 1));
    const vel = hx.map((x, i) => {
      const a = Math.max(0, i - 2), b = Math.min(hx.length - 1, i + 2);
      return (hx[b] - hx[a]) / ((T[b] - T[a]) || 1e-6);
    });
    // 0.4초 안의 최대 속도로 걸음 사이 멈춤을 메운다
    const moving = vel.map((_, i) => {
      let mx = 0;
      for (let j = Math.max(0, i - Math.round(fps * 0.2)); j <= Math.min(vel.length - 1, i + Math.round(fps * 0.2)); j++) mx = Math.max(mx, Math.abs(vel[j]));
      return mx > 0.3;
    });
    const firstMove = idx.find((i) => moving[i]);
    const lastMove = idx.slice().reverse().find((i) => moving[i]);
    const moveIdx = drill === 'move' && firstMove != null ? idx.filter((i) => i >= firstMove && i <= lastMove) : [];
    const holdIdx = drill === 'move' && firstMove != null ? idx.filter((i) => i < firstMove && depth[i] >= 2) : idx;

    // ----- 점검 -----
    const judged = {};
    // 사진 점검을 장면마다 하고 60% 규칙으로 정한다(움직이기 영상은 움직이는 구간, 버티기 영상은 자세 잡은 구간)
    const useIdx = drill === 'move' ? (moveIdx.length ? moveIdx : idx) : idx;
    const per = useIdx.map((i) => judgeStill(ms[i], o));
    const stillIds = drill === 'move' ? ['C1', 'C5'] : ['C1', 'C2', 'C3', 'C4', 'C5', 'C6', 'C7'];
    stillIds.forEach((id) => {
      const list = per.map((p) => p[id]).filter(Boolean);
      if (list.length < Math.max(3, useIdx.length * 0.3)) return;
      const st = persist(list.map((x) => x.status));
      const vals = list.map((x) => x.value);
      const dirs = {};
      list.forEach((x) => { if (x.dir) dirs[x.dir] = (dirs[x.dir] || 0) + 1; });
      const dir = Object.keys(dirs).sort((a, b) => dirs[b] - dirs[a])[0] || null;
      const med = median(vals);
      const any = list[0];
      judged[id] = { status: st, dir: st === 'good' ? null : dir, value: med, show: any.show && med != null ? fmtShow(any.metric, med, ms) : any.show, target: any.target, metric: any.metric };
    });
    // C8 움직여도 낮게 / 버티는 동안 낮게
    let rise = NaN;
    if (noDepth) { /* 기준 없음: 재지 않음 */ }
    else if (drill === 'move') {
      const hd = median(holdIdx.map((i) => depth[i]));
      const md = median(moveIdx.map((i) => depth[i]));
      if (moveIdx.length >= fps) {
        rise = isFinite(hd) && holdIdx.length >= fps * 0.4 ? hd - md : Math.max(0, 13 - md);
        let r = band(Math.max(0, rise), [0, 3], [0, 7], 1);
        if (md < 2) r = { status: 'fix', dir: 'high' };
        judged.C8 = { status: r.status, dir: r.status === 'good' ? null : 'rise', value: rise, show: r1(Math.max(0, rise)) + '%', target: '3% 안', metric: 'rise' };
      }
    } else if (idx.length >= fps * 1.5) {
      const third = Math.max(1, Math.floor(idx.length / 3));
      const a = median(idx.slice(0, third).map((i) => depth[i]));
      const b = median(idx.slice(-third).map((i) => depth[i]));
      rise = a - b;
      const r = band(Math.max(0, rise), [0, 3], [0, 7], 1);
      judged.C8 = { status: r.status, dir: r.status === 'good' ? null : 'rise', value: rise, show: r1(Math.max(0, rise)) + '%', target: '3% 안', metric: 'rise' };
    }
    // C9 통통 튀지 않기(움직이는 동안 엉덩이 높이 흔들림, 1초 이동 중앙값을 뺀 뒤 5~95% 폭)
    let bob = NaN;
    if (drill === 'move' && moveIdx.length >= fps) {
      const hh = moveIdx.map((i) => ms[i].hipH);
      const w = Math.max(2, Math.round(fps * 0.5));
      const det = hh.map((v, k) => v - median(hh.slice(Math.max(0, k - w), Math.min(hh.length, k + w + 1))));
      bob = ((pct(det, 0.95) - pct(det, 0.05)) / (H0 || 1)) * 100;
      const r = band(bob, [0, 4], [0, 8], 1);
      judged.C9 = { status: r.status, dir: r.status === 'good' ? null : 'bob', value: bob, show: r1(bob) + '%', target: '4% 안', metric: 'bob' };
    }
    // C10 발 부딪치지 않기(앞모습, 발목 간격 ÷ 선 자세 어깨너비, 좌우 순서가 뒤집히면 꼼)
    let crossings = 0, crossT = [];
    if (drill === 'move' && moveIdx.length >= fps && view !== 'side') {
      const shW = standing.shW || median(ms.map((m) => m.shW));
      const gaps = [];
      let flipped = 0, state = 0;
      // 진짜 꼬임은 두 발이 가까이 스쳐 지나간다. 모델이 왼발·오른발 이름만 바꿔 붙인 경우(간격이 그대로 넓음)는 세지 않는다.
      moveIdx.forEach((i) => {
        const p = fr[i].pose;
        const la = P(p, I.lAnk, aspect), ra = P(p, I.rAnk, aspect);
        if (!la || !ra) return;
        const sgn = Math.sign(la.x - ra.x);
        const gap = Math.abs(la.x - ra.x) / (shW || 1);
        gaps.push(gap);
        if (sgn && sgn !== standing.order) {
          flipped++;
          const recent = gaps.slice(-5);
          if (flipped >= 2 && state === 0 && Math.min(...recent) < 0.35) { crossings++; crossT.push(T[i]); state = 1; }
        } else { flipped = 0; state = 0; }
      });
      const minGap = pct(gaps, 0.05);
      // 한 번은 '조금만 더'(모델이 잠깐 헷갈렸을 수도), 두 번 넘게 꼬이면 '이것부터'
      let r = crossings >= 2 ? { status: 'fix', dir: 'cross' } : crossings === 1 ? { status: 'ok', dir: 'cross' } : band(minGap, [0.6, 99], [0.35, 99], 0.03);
      if (r.status !== 'good') r.dir = 'cross';
      judged.C10 = { status: r.status, dir: r.dir, value: crossings, show: crossings ? crossings + '번 꼬였어요' : (Math.round(minGap * 10) / 10).toFixed(1) + '배', target: '꼬이지 않기', metric: 'cross' };
    }

    const sum = summarize(judged, o, { drill });
    // 가장 좋은 장면: 자세를 잡은 구간에서 한 장면 점수가 가장 높은 곳(같으면 가운데)
    let bestI = idx[Math.floor(idx.length / 2)] != null ? idx[Math.floor(idx.length / 2)] : 0;
    let bestScore = -1;
    idx.forEach((i) => {
      if (!lowGood(i)) return;
      const s = summarize(judgeStill(ms[i], o), o).score;
      if (s != null && s > bestScore + 0.5) { bestScore = s; bestI = i; }
    });
    const mBest = ms[bestI];
    const conf = confidenceOf(Object.assign({}, mBest, { view, visMean: median(ms.map((m) => m.visMean)), visMin: pct(ms.map((m) => m.visMin), 0.2) }), sum.measured.length);
    const metrics = Object.assign({}, metricPack(Object.assign({}, mBest, { view })));
    if (!noDepth) {
      metrics.hold = Math.round(holdSec * 10) / 10;
      metrics.lowRatio = Math.round(lowRatio);
    }
    if (isFinite(rise)) metrics.rise = Math.round(Math.max(0, rise) * 10) / 10;
    if (isFinite(bob)) metrics.bob = Math.round(bob * 10) / 10;
    if (drill === 'move') metrics.cross = crossings;
    sum.checks.forEach((c) => {
      if (c.status !== 'na') return;
      if (noDepth && (c.id === 'C8' || c.id === 'C1')) c.note = '영상 처음 2초는 똑바로 서 있어 주세요';
      else c.note = CHECKS[c.id].video && drill !== 'move' ? '옆으로 움직이기 영상에서 볼 수 있어요' : naNote(view);
    });
    // 지금/이렇게 그림용: 가장 많이 올라간 장면(움직이기 = 움직이는 동안, 버티기 = 마지막 1/3)
    let worstI = null;
    const pool = drill === 'move' ? moveIdx : idx.slice(-Math.max(1, Math.floor(idx.length / 3)));
    pool.forEach((i) => { if (isFinite(depth[i]) && (worstI == null || depth[i] < depth[worstI])) worstI = i; });
    return Object.assign(sum, {
      ok: sum.score != null,
      kind: 'video', drill, view, viewText: VIEW_TEXT[view],
      confidence: est && conf.level === 'high' ? 'mid' : conf.level,
      confidenceWhy: est ? '처음에 똑바로 선 장면이 없어서 선 키를 짐작했어요. 처음 2초 똑바로 서면 더 정확해요' : conf.why,
      metrics,
      lowRatio: noDepth ? null : lowRatio, holdSec: noDepth ? null : holdSec, rise, bob, crossings, crossT,
      noDepth, depthNote: noDepth ? '영상 처음 2초는 똑바로 서 있어 주세요. 그래야 엉덩이 높이를 잴 수 있어요' : null,
      worst: worstI != null ? { i: worstI, t: T[worstI], pose: fr[worstI].pose } : null,
      standing: { found: !est, t1: est ? null : standing.t1 },
      calibEnd,
      series: { t: T, depth, knee: ms.map((m) => m.kneeIn), moving: moving.slice(), stanceStart: T[s0], moveStart: firstMove != null ? T[firstMove] : null, moveEnd: lastMove != null ? T[lastMove] : null },
      best: { i: bestI, t: T[bestI], pose: fr[bestI].pose, frameIndex: frames.indexOf(fr[bestI]) },
      arcs: arcsFor(Object.assign({}, mBest, { view }), judged),
      dir: mBest.dir, side: mBest.side,
      suggest: drill === 'move' ? '버티기 영상도 옆에서 찍어 보면 무릎·엉덩이 각도를 볼 수 있어요' : suggestFor(view),
      message: sum.score == null ? '몸 점이 잘 안 보여서 점수를 낼 수 없어요. 온몸이 나오게 다시 찍어 주세요' : null,
    });
  }
  function fmtShow(metric, v) {
    if (!isFinite(v)) return '-';
    if (metric === 'knee') return Math.round(180 - v) + '°';
    if (metric === 'width') return (Math.round(v * 10) / 10).toFixed(1) + '배';
    if (metric === 'parallel') return (v > 0 ? '+' : '') + Math.round(v) + '°';
    if (metric === 'head') return (v > 0 ? '아래 ' : '위 ') + Math.round(Math.abs(v)) + '°';
    if (metric === 'depth' || metric === 'weight' || metric === 'rise' || metric === 'bob') return Math.round(v) + '%';
    return Math.round(v) + '°';
  }

  /* ---------- 실시간 코치 ---------- */
  function liveInit(o) {
    o = o || {};
    return {
      phase: 'calibrate', aspect: o.aspect || 0.5625, age: o.age || 9, target: o.target || 3,
      buf: [], calib: [], standing: null, t0: null, holdStart: null, holdT: 0, longest: 0, rounds: 0,
      best: null, cue: null, cueAt: -9, successAt: null, lastView: null,
    };
  }
  function smoothPose(buf) {
    const n = buf.length;
    if (!n) return null;
    const out = [];
    for (let i = 0; i < 33; i++) {
      const xs = [], ys = [], vs = [];
      buf.forEach((p) => { if (p[i]) { xs.push(p[i].x); ys.push(p[i].y); vs.push(p[i].v == null ? 1 : p[i].v); } });
      out.push(xs.length ? { x: median(xs), y: median(ys), v: median(vs) } : null);
    }
    return out;
  }
  function liveStep(state, frame) {
    const t = frame.t;
    if (state.t0 == null) state.t0 = t;
    // 멈춤·다른 앱에 갔다 오면(0.5초 넘게 끊김) 버틴 시간을 이어 세지 않는다
    if (state.lastT != null && t - state.lastT > 0.5) {
      state.buf = []; state.floors = []; state.calib = [];
      state.holdStart = null; state.holdT = 0;
      if (state.phase === 'hold') state.phase = 'getlow';
      if (state.phase === 'calibrate') state.t0 = t;
    }
    state.lastT = t;
    if (frame.aspect) state.aspect = frame.aspect;
    const res = { phase: state.phase, cue: '', tone: 'warn', holdT: state.holdT, target: state.target, longest: state.longest, rounds: state.rounds, view: state.lastView, score: null, marks: {}, checks: [], depth: null };
    if (!frame.pose) {
      state.buf = [];
      state.holdStart = null; state.holdT = 0;
      res.cue = '몸이 화면에 다 나오게 서요';
      res.tone = 'warn';
      return res;
    }
    state.buf.push({ t, pose: frame.pose });
    while (state.buf.length && t - state.buf[0].t > 0.45) state.buf.shift();
    const sp = smoothPose(state.buf.map((b) => b.pose));
    const m = metricsOf(sp, state.aspect, state.standing, frame.world);
    // 바닥선은 최근 3초 바닥점의 90% 지점(발 점이 흔들려도 엉덩이 높이가 튀지 않게)
    if (isFinite(m.floorY)) { state.floors = (state.floors || []).concat([{ t, y: m.floorY }]).filter((f) => t - f.t < 3); }
    const floorY = state.floors && state.floors.length ? pct(state.floors.map((f) => f.y), 0.9) : m.floorY;
    if (isFinite(floorY) && m.hipC) {
      m.hipH = floorY - m.hipC.y;
      const H0 = state.standing && state.standing.hipH ? state.standing.hipH : m.legEst;
      if (isFinite(H0) && H0 > 0) m.depth = (1 - m.hipH / H0) * 100;
    }
    state.lastView = m.view;
    res.view = m.view;
    // 발·머리가 다 보이는지
    const need = [0, 11, 12, 23, 24, 25, 26, 27, 28];
    const visible = need.every((i) => sp[i] && sp[i].v >= 0.4 && sp[i].y > 0.01 && sp[i].y < 0.99);
    if (!visible) {
      res.cue = '머리부터 발끝까지 화면에 다 나오게 서요';
      state.holdStart = null; state.holdT = 0;
      return res;
    }
    if (state.phase === 'calibrate') {
      const straight = m.view === 'front' ? Math.max(Math.abs(m.fppaL || 0), Math.abs(m.fppaR || 0)) < 25 && frontStraight(m) : isFinite(m.kneeFlex) && m.kneeFlex < 18;
      if (straight) state.calib.push({ t, m });
      else state.calib = [];
      while (state.calib.length && t - state.calib[0].t > 2.5) state.calib.shift();
      const span = state.calib.length ? t - state.calib[0].t : 0;
      res.calib = Math.min(1, span / 1.5);
      if (span >= 1.5) {
        const c = state.calib;
        state.standing = { hipH: median(c.map((x) => x.m.hipH)), valgus: { l: median(c.map((x) => x.m.fppaL)), r: median(c.map((x) => x.m.fppaR)) }, head: median(c.map((x) => x.m.headDown)), order: Math.sign(median(c.map((x) => x.m.order || 0))) || 1, shW: median(c.map((x) => x.m.shW)) };
        state.phase = 'getlow';
        res.phase = 'getlow';
        res.cue = '좋아요! 이제 낮은 자세를 잡아요';
        res.tone = 'good';
        return res;
      }
      if (t - state.t0 > 6) { state.phase = 'getlow'; } // 선 자세 없이 시작(키는 다리 길이로 짐작)
      else { res.cue = '먼저 똑바로 서요'; res.tone = 'warn'; return res; }
    }
    // getlow / hold / success
    if (state.phase === 'success' && t - state.successAt < 2) {
      res.phase = 'success'; res.cue = '성공! ' + state.target + '초 버텼어요'; res.tone = 'good'; res.holdT = state.target;
      return res;
    }
    if (state.phase === 'success') { state.phase = 'getlow'; state.holdStart = null; state.holdT = 0; }
    const judged = judgeStill(m, { age: state.age });
    const sum = summarize(judged, { age: state.age });
    res.checks = sum.checks; res.score = sum.score; res.marks = sum.marks; res.depth = m.depth;
    const inStance = m.view === 'front' ? (state.standing ? m.depth >= 6 : frontLow(m)) : isFinite(m.kneeFlex) && m.kneeFlex >= 30;
    const hasFix = sum.checks.some((c) => c.status === 'fix');
    const allOk = inStance && !hasFix && sum.score != null;
    if (allOk) {
      if (state.holdStart == null) state.holdStart = t;
      state.holdT = t - state.holdStart;
      state.phase = 'hold';
      if (state.holdT >= state.target) {
        state.phase = 'success'; state.successAt = t; state.rounds++;
        state.longest = Math.max(state.longest, state.holdT);
        res.phase = 'success'; res.cue = '성공! ' + state.target + '초 버텼어요'; res.tone = 'good'; res.holdT = state.target; res.rounds = state.rounds; res.longest = state.longest;
        res.justSucceeded = true;
        return res;
      }
    } else {
      state.holdStart = null; state.holdT = 0; state.phase = 'getlow';
    }
    state.longest = Math.max(state.longest, state.holdT);
    if (sum.score != null && inStance && (!state.best || sum.score > state.best.score)) {
      state.best = { score: sum.score, t, pose: sp.map((p) => (p ? { x: p.x, y: p.y, v: p.v } : p)), checks: sum.checks, metrics: metricPack(m), view: m.view, dir: m.dir, marks: sum.marks, praise: sum.praise, fix: sum.fix };
    }
    // 한마디(바뀌면 1.2초는 유지 — 같은 말 반복 원칙)
    let cue, tone;
    if (!inStance) { cue = m.view === 'front' && !state.standing ? '무릎을 굽혀 낮게 앉아요' : CHECKS.C1.cue.low; tone = 'warn'; }
    else if (allOk) { cue = '좋아요! 그대로 버텨요'; tone = 'good'; }
    else { cue = sum.fix ? sum.fix.cue : '조금만 더 낮게!'; tone = hasFix ? 'bad' : 'warn'; }
    if (state.cue && cue !== state.cue && t - state.cueAt < 1.2 && !allOk) { cue = state.cue; }
    else if (cue !== state.cue) { state.cue = cue; state.cueAt = t; }
    res.phase = state.phase; res.cue = cue; res.tone = tone; res.holdT = state.holdT; res.longest = state.longest; res.rounds = state.rounds;
    return res;
  }

  HT.stanceAnalyzer = {
    CHECKS, ORDER, METRICS, REFS, VIEW_TEXT,
    detectView, metricsOf, judgeStill, summarize,
    analyzePhoto, analyzeSequence, liveInit, liveStep,
    score: (judged, o) => summarize(judged, o || {}).score,
    _util: { median, pct, ang3, lean, band },
  };
})();
