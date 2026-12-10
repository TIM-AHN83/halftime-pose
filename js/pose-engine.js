/* 하프타임 자세 상담소 — pose-engine.js  (실제 사진·영상·카메라에서 몸 점·공 찾기)
 * Google MediaPipe Tasks Vision을 브라우저에서 돌린다. 사진·영상·카메라 화면은 이 기기 안에서만 처리하고 어디에도 보내지 않는다.
 *  - 몸: PoseLandmarker → 33점(+ world 3D 좌표). 사진·영상 분석은 정확한 full 모델, 실시간은 빠른 lite 모델.
 *  - 공(리프팅): ObjectDetector(EfficientDet-Lite0, 'sports ball') + 크게 잘라 한 번 더 + 색 추적
 *  - 먼저 같은 폴더의 vendor/mediapipe/ 를 찾고, 없으면 인터넷(CDN)에서 불러온다.
 *    (아티팩트처럼 외부 파일을 막는 곳에서는 바로 실패 → 친절한 안내 문구)
 *
 *   HT.pose.load(onStatus)                         → Promise  (리프팅용: lite 영상 모델 + 공 찾기)
 *   HT.pose.analyzeVideo(file, { fps:15, fpsLong, longAfter:30, maxSeconds:60, ball:true, model:'lite'|'full', onProgress(k), onFrame(frame, canvas, i, n), onStatus(text), signal })
 *        → Promise<track>  { fps, width, height, duration, frames:[{t, pose, world, ball}], source:'video' }
 *   HT.pose.analyzeImage(fileOrImageOrCanvas, { onStatus, model:'full' }) → Promise<{ pose, world, width, height }>
 *   HT.pose.live.start(videoEl, { facing:'user'|'environment', stream, model:'lite', fps:20, onResult(frame), onError, onStatus })
 *        → Promise<{ stop(), switchCamera(), facing() }>   frame = { t, pose, world, width, height }
 *   HT.pose.status()                               'idle'|'loading'|'ready'|'error'
 */
(function () {
  'use strict';
  const HT = (window.HT = window.HT || {});
  const VER = '0.10.14';
  const CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@' + VER;
  const MODELS = {
    lite: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
    full: 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task',
    det: 'https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite',
  };
  const LOCAL_NAMES = { lite: 'pose_landmarker_lite.task', full: 'pose_landmarker_full.task', det: 'efficientdet_lite0.tflite' };
  const FRIENDLY = '지금은 이 휴대폰에서 분석 도구를 열 수 없어요. 인터넷 연결을 확인하거나 시범 선수로 먼저 해 보세요' +
    (window.HT_ARTIFACT ? '. 미리보기 링크에서는 막혀 있고, 공개 주소에서는 실제 사진·영상 분석이 돼요' : '');

  const st = { status: 'idle', pose: null, det: null, src: null, error: null, vision: null, fileset: null, urls: null, inst: {} };
  let loading = null;
  let visionLoading = null;
  // VIDEO 모드는 시각(ms)이 계속 커져야 한다. 영상을 두 번째로 분석할 때도 이어지게 한 곳에서 센다.
  let lastTs = 0;
  const nextTs = (tMs) => (lastTs = Math.max(lastTs + 1, Math.round(tMs)));

  async function exists(url) {
    try {
      const r = await fetch(url, { method: 'HEAD', cache: 'no-store' });
      return r.ok;
    } catch (e) {
      return false;
    }
  }
  function friendlyError(cause) {
    const e = new Error(FRIENDLY);
    e.friendly = FRIENDLY;
    e.cause = cause;
    return e;
  }
  async function create(Cls, fileset, opts) {
    try {
      return await Cls.createFromOptions(fileset, Object.assign({}, opts, { baseOptions: Object.assign({}, opts.baseOptions, { delegate: 'GPU' }) }));
    } catch (e) {
      return await Cls.createFromOptions(fileset, Object.assign({}, opts, { baseOptions: Object.assign({}, opts.baseOptions, { delegate: 'CPU' }) }));
    }
  }

  const LOAD_TIMEOUT_MS = 30000;
  const FIRST_LOAD_TIMEOUT_MS = 60000; // 처음 한 번은 모델(약 20MB)을 내려받아서 더 기다린다
  /** 불러오기에만 시간 제한(분석 시간은 제한하지 않음). 시간이 지나도 뒤에서 끝나면 다음 번에는 바로 쓴다. */
  function withTimeout(promise, ms) {
    ms = ms || LOAD_TIMEOUT_MS;
    let timer = null;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('load timeout ' + ms + 'ms')), ms); });
    return Promise.race([promise, timeout]).then((v) => { clearTimeout(timer); return v; }, (e) => { clearTimeout(timer); throw e; });
  }
  /** MediaPipe 묶음 + WASM(공용). 아티팩트 안에서는 바로 실패. */
  function ensureVision(say) {
    if (st.vision && st.fileset) return Promise.resolve(st);
    if (window.HT_ARTIFACT) return Promise.reject(friendlyError(new Error('artifact sandbox blocks model downloads')));
    if (visionLoading) return visionLoading;
    visionLoading = (async () => {
      let base = CDN + '/vision_bundle.mjs', wasm = CDN + '/wasm';
      const urls = { lite: MODELS.lite, full: MODELS.full, det: MODELS.det };
      st.src = 'cdn';
      try {
        const lh = location.hostname;
        const local = new URL('vendor/mediapipe/', document.baseURI).href;
        // 공개 주소(GitHub Pages)에서는 vendor/ 를 확인하지 않는다(콘솔에 404가 남지 않게)
        if ((lh === 'localhost' || lh === '127.0.0.1') && await exists(local + 'vision_bundle.mjs')) {
          base = local + 'vision_bundle.mjs';
          wasm = local + 'wasm';
          Object.keys(LOCAL_NAMES).forEach((k) => { urls[k] = local + LOCAL_NAMES[k]; });
          st.src = 'local';
        }
      } catch (e) { /* 로컬 확인 실패 → CDN */ }
      say('분석 도구를 불러오는 중이에요');
      const vision = await import(base);
      const fileset = await vision.FilesetResolver.forVisionTasks(wasm);
      st.vision = vision; st.fileset = fileset; st.urls = urls;
      return st;
    })();
    visionLoading.catch(() => { visionLoading = null; });
    return visionLoading;
  }
  /** 몸 점 모델(용도별 따로: 'VIDEO:lite' 리프팅, 'VIDEO:full' 자세 영상, 'IMAGE:full' 사진, 'LIVE:lite' 카메라)
   *  같은 모델을 동시에 두 번 만들지 않고(기다리던 것을 나눠 씀), 휴대폰 그래픽 메모리를 아끼려고 몸 점 모델은 최근 2개만 남긴다. */
  const MAX_POSE_INST = 2;
  st.pending = {};
  st.used = {};
  function landmarker(mode, model, say) {
    const key = mode + ':' + model;
    st.used[key] = Date.now();
    if (st.inst[key]) return Promise.resolve(st.inst[key]);
    if (st.pending[key]) return st.pending[key];
    const p = (async () => {
      await ensureVision(say);
      say(st.firstDone ? '몸 점 찾는 도구를 불러오는 중이에요' : '처음 한 번 분석 도구를 내려받는 중이에요(약 20MB)');
      const lm = await create(st.vision.PoseLandmarker, st.fileset, {
        baseOptions: { modelAssetPath: st.urls[model] || st.urls.lite },
        runningMode: mode === 'IMAGE' ? 'IMAGE' : 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.4,
        minPosePresenceConfidence: 0.4,
        minTrackingConfidence: 0.4,
      });
      st.inst[key] = lm;
      st.firstDone = true;
      // 오래 안 쓴 몸 점 모델 닫기(지금 쓰는 것은 남김)
      const keys = Object.keys(st.inst).filter((k) => k !== key && st.inst[k]);
      while (keys.length >= MAX_POSE_INST) {
        keys.sort((a, b) => (st.used[a] || 0) - (st.used[b] || 0));
        const old = keys.shift();
        try { st.inst[old].close(); } catch (e) {}
        delete st.inst[old];
      }
      return lm;
    })();
    st.pending[key] = p;
    p.then(() => { delete st.pending[key]; }, () => { delete st.pending[key]; });
    return p;
  }
  async function detector(say) {
    if (st.det) return st.det;
    if (st.pendingDet) return st.pendingDet;
    st.pendingDet = (async () => {
    await ensureVision(say);
    say('공 찾는 모델을 불러오는 중이에요');
    st.det = await create(st.vision.ObjectDetector, st.fileset, {
      baseOptions: { modelAssetPath: st.urls.det },
      runningMode: 'IMAGE',
      scoreThreshold: 0.2,
      maxResults: 5,
      categoryAllowlist: ['sports ball'],
    });
    return st.det;
    })();
    st.pendingDet.then(() => { st.pendingDet = null; }, () => { st.pendingDet = null; });
    return st.pendingDet;
  }
  /** 필요한 것만 준비(30초 제한, 실패하면 친절한 오류) */
  function prepare(need, onStatus) {
    const say = (s) => { try { onStatus && onStatus(s); } catch (e) {} };
    if (window.HT_ARTIFACT) { st.status = 'error'; return Promise.reject(friendlyError(new Error('artifact sandbox blocks model downloads'))); }
    if (st.status !== 'ready') st.status = 'loading';
    const work = (async () => {
      const out = {};
      out.pose = await landmarker(need.mode || 'VIDEO', need.model || 'lite', say);
      if (need.ball) out.det = await detector(say);
      return out;
    })();
    return withTimeout(work, st.firstDone ? LOAD_TIMEOUT_MS : FIRST_LOAD_TIMEOUT_MS).then((v) => { st.status = 'ready'; return v; }, (e) => {
      // 시간 초과 직후 마침 끝났으면 그대로 쓴다
      const key = (need.mode || 'VIDEO') + ':' + (need.model || 'lite');
      if (st.inst[key] && (!need.ball || st.det)) { st.status = 'ready'; return { pose: st.inst[key], det: st.det }; }
      st.status = 'error'; st.error = e;
      console.warn('[pose] load failed', e);
      throw e && e.friendly ? e : friendlyError(e);
    });
  }
  /** 리프팅(예전 그대로): lite 영상 모델 + 공 찾기 */
  function load(onStatus) {
    if (st.inst['VIDEO:lite'] && st.det) { st.used['VIDEO:lite'] = Date.now(); return Promise.resolve(st); }
    if (loading) return loading;
    loading = prepare({ mode: 'VIDEO', model: 'lite', ball: true }, onStatus).then((o) => { st.pose = o.pose; loading = null; return st; }, (e) => { loading = null; throw e; });
    return loading;
  }
  function mapPose(lm) { return lm.map((p) => ({ x: p.x, y: p.y, v: p.visibility == null ? 1 : p.visibility })); }
  function mapWorld(lm) { return lm ? lm.map((p) => ({ x: p.x, y: p.y, z: p.z, v: p.visibility == null ? 1 : p.visibility })) : null; }

  /* ---------- 공 추적기 ----------
   * ① 검출기(전체 화면) ② 검출기(예상 위치·아랫몸을 크게 잘라서) ③ 색 추적:
   * 공 안쪽 색과 공 둘레(배경) 색을 비교한 "공일 확률" 표를 만들어, 예상 위치 둘레에서 그 확률이 가장 높은 동그라미를 찾는다.
   * 색은 공이 돌거나 흐려져도 크게 안 바뀌어서 모양 비교보다 잘 따라간다(CAMShift와 같은 생각).
   * 색 표는 부모가 눌러 준 공(seed) 또는 검출기가 확실히 찾은 공에서 만든다.
   */
  const QB = 4; // 채널당 16단계 → 4096칸
  const binOf = (r, g, b) => ((r >> QB) << 8) | ((g >> QB) << 4) | (b >> QB);

  function BallTracker(cw, ch) {
    this.cw = cw;
    this.ch = ch;
    this.hist = [];      // 최근 공 [{t,x,y,r}]
    this.color = null;   // { ratio:Float32Array(4096), r, self }
    this.misses = 0;     // 연속으로 못 찾은 장면 수
    this.frameNo = 0;
    this.crop = document.createElement('canvas');
    this.crop.width = this.crop.height = 320;
    this.cropCtx = this.crop.getContext('2d', { willReadFrequently: true });
  }
  /** 예상 위치 두 가지: 그대로 날아감 / 방금 차서 튀어 오름 */
  BallTracker.prototype.predict = function (t) {
    const h = this.hist;
    if (!h.length || t - h[h.length - 1].t > 0.8) return null;
    const a = h[h.length - 1];
    if (h.length === 1) return { x: a.x, y: a.y, r: a.r, alt: null };
    const b = h[h.length - 2];
    const dt = a.t - b.t || 1 / 15;
    const vx = (a.x - b.x) / dt, vy = (a.y - b.y) / dt;
    let ay = 0;
    if (h.length >= 3) {
      const c = h[h.length - 3];
      const dt2 = b.t - c.t || dt;
      ay = (vy - (b.y - c.y) / dt2) / ((dt + dt2) / 2);
      if (!isFinite(ay) || ay < 0) ay = 0;
    }
    const d = t - a.t;
    const main = { x: a.x + vx * d, y: a.y + vy * d + 0.5 * ay * d * d, r: a.r };
    // 떨어지던 공이면: 발에 맞고 위로 튄 경우도 본다
    main.alt = vy > 0 ? { x: a.x + vx * d, y: a.y - vy * d * 0.9 } : null;
    return main;
  };
  function toBall(det, ox, oy, sx, sy) {
    const bb = det.boundingBox;
    const w = bb.width * sx, hh = bb.height * sy;
    const score = det.categories && det.categories[0] ? det.categories[0].score : 0.3;
    return { x: ox + (bb.originX + bb.width / 2) * sx, y: oy + (bb.originY + bb.height / 2) * sy, r: (w + hh) / 4, score };
  }
  /** 공 색 표 만들기: 안쪽(0.85r) vs 둘레(1.35r~2.2r) */
  BallTracker.prototype.buildColor = function (ctx, x, y, r) {
    const R = Math.ceil(r * 2.2);
    const x0 = Math.max(0, Math.floor(x - R)), y0 = Math.max(0, Math.floor(y - R));
    const x1 = Math.min(this.cw, Math.ceil(x + R)), y1 = Math.min(this.ch, Math.ceil(y + R));
    const w = x1 - x0, hh = y1 - y0;
    if (w < 4 || hh < 4) return false;
    const d = ctx.getImageData(x0, y0, w, hh).data;
    const fg = new Float32Array(4096), bg = new Float32Array(4096);
    let nf = 0, nb = 0;
    for (let j = 0; j < hh; j++) {
      for (let i = 0; i < w; i++) {
        const dist = Math.hypot(x0 + i - x, y0 + j - y);
        const k = (j * w + i) * 4;
        const bn = binOf(d[k], d[k + 1], d[k + 2]);
        if (dist < r * 0.85) { fg[bn]++; nf++; } else if (dist > r * 1.35 && dist < r * 2.2) { bg[bn]++; nb++; }
      }
    }
    if (nf < 8) return false;
    const ratio = new Float32Array(4096);
    for (let i = 0; i < 4096; i++) {
      const pf = fg[i] / nf, pb = nb ? bg[i] / nb : 0;
      ratio[i] = pf > 0.002 ? pf / (pf + pb) : 0;
    }
    this.color = { ratio, r, self: 0 };
    // 스스로 점수(이 정도는 나와야 공)
    const s = this.colorScore(ctx, x, y, r, 0);
    this.color.self = s ? s.mean : 0.5;
    return true;
  };
  /** (cx,cy) 둘레 win 안에서 "공일 확률" 평균이 가장 높은 곳 */
  BallTracker.prototype.colorScore = function (ctx, cx, cy, r, win) {
    const cw = this.cw, ch = this.ch, ratio = this.color.ratio;
    const a = Math.max(2, Math.round(r * 0.7));
    const x0 = Math.max(0, Math.floor(cx - win - a)), y0 = Math.max(0, Math.floor(cy - win - a));
    const x1 = Math.min(cw, Math.ceil(cx + win + a + 1)), y1 = Math.min(ch, Math.ceil(cy + win + a + 1));
    const w = x1 - x0, hh = y1 - y0;
    if (w < 2 * a + 1 || hh < 2 * a + 1) return null;
    const d = ctx.getImageData(x0, y0, w, hh).data;
    // 적분 영상
    const I = new Float32Array((w + 1) * (hh + 1));
    for (let j = 0; j < hh; j++) {
      let row = 0;
      for (let i = 0; i < w; i++) {
        const k = (j * w + i) * 4;
        row += ratio[binOf(d[k], d[k + 1], d[k + 2])];
        I[(j + 1) * (w + 1) + i + 1] = I[j * (w + 1) + i + 1] + row;
      }
    }
    const box = (i0, j0, i1, j1) => I[j1 * (w + 1) + i1] - I[j0 * (w + 1) + i1] - I[j1 * (w + 1) + i0] + I[j0 * (w + 1) + i0];
    const area = (2 * a + 1) * (2 * a + 1);
    const step = Math.max(1, Math.round(r / 6));
    let best = null;
    for (let yy = Math.max(a, Math.round(cy - win) - y0); yy <= Math.min(hh - a - 1, Math.round(cy + win) - y0); yy += step) {
      for (let xx = Math.max(a, Math.round(cx - win) - x0); xx <= Math.min(w - a - 1, Math.round(cx + win) - x0); xx += step) {
        const m = box(xx - a, yy - a, xx + a + 1, yy + a + 1) / area;
        if (!best || m > best.mean) best = { x: x0 + xx, y: y0 + yy, mean: m };
      }
    }
    return best;
  };
  BallTracker.prototype.colorFind = function (ctx, centers, win, r, minFrac) {
    let best = null;
    centers.forEach((c) => {
      if (!c) return;
      const s = this.colorScore(ctx, c.x, c.y, r, win);
      if (s && (!best || s.mean > best.mean)) best = s;
    });
    const need = Math.max(0.3, this.color.self * minFrac);
    return best && best.mean >= need ? Object.assign(best, { v: best.mean / (this.color.self || 1) }) : null;
  };
  /** 부모가 눌러 준 공 위치로 시작(px) */
  BallTracker.prototype.seed = function (ctx, x, y, r, t) {
    if (!this.buildColor(ctx, x, y, r)) return false;
    this.hist = [{ t, x, y, r }];
    this.misses = 0;
    return true;
  };
  BallTracker.prototype.step = function (canvas, ctx, pose, t, detect) {
    const cw = this.cw, ch = this.ch;
    const pred = this.predict(t);
    const cands = [];
    // 공 찾기 모델은 한 번에 0.1초 가까이 걸린다(가장 느린 부분). 초당 30장면을 보므로,
    // 공을 잘 따라가는 중이면 잘라 보기는 2장면에 한 번, 전체 화면은 6장면에 한 번만 하고 그 사이는 색으로 따라간다.
    this.frameNo++;
    const tracking = !!(pred && this.misses === 0 && this.color);
    const doCrop = !tracking || this.frameNo % 2 === 0;
    const doFull = !pred || this.misses > 0 || this.frameNo % 6 === 0;
    // ① 전체 화면
    if (doFull) {
      try {
        const res = detect(canvas);
        (res.detections || []).forEach((d) => cands.push(toBall(d, 0, 0, 1, 1)));
      } catch (e) {}
    }
    // ② 잘라서 크게: 예상 위치 주변, 없으면 아랫몸
    let box = null;
    if (pose && pose[23] && pose[24]) {
      const hipY = ((pose[23].y + pose[24].y) / 2) * ch;
      const hipX = ((pose[23].x + pose[24].x) / 2) * cw;
      const footY = Math.max(pose[29] ? pose[29].y : 0, pose[30] ? pose[30].y : 0) * ch;
      const s = Math.max(footY - hipY, ch * 0.18) * 2.2;
      box = { x: hipX - s / 2, y: hipY - s * 0.6, s };
    }
    const cropBox = pred ? { x: pred.x - Math.max(pred.r * 9, ch * 0.22) / 2, y: pred.y - Math.max(pred.r * 9, ch * 0.22) / 2, s: Math.max(pred.r * 9, ch * 0.22) } : box;
    if (cropBox && doCrop) {
      const s = Math.min(cropBox.s, cw, ch);
      const x0 = Math.max(0, Math.min(cw - s, cropBox.x)), y0 = Math.max(0, Math.min(ch - s, cropBox.y));
      this.cropCtx.drawImage(canvas, x0, y0, s, s, 0, 0, 320, 320);
      try {
        const res = detect(this.crop);
        (res.detections || []).forEach((d) => cands.push(toBall(d, x0, y0, s / 320, s / 320)));
      } catch (e) {}
    }
    // 겹치는 후보 합치기
    cands.sort((a, b) => b.score - a.score);
    const merged = [];
    cands.forEach((c) => { if (!merged.some((m) => Math.hypot(m.x - c.x, m.y - c.y) < Math.max(m.r, c.r))) merged.push(c); });
    let best = null, bestScore = -1;
    merged.forEach((c) => {
      let sc = c.score;
      if (pred) {
        const gate = Math.max(pred.r * 6, ch * 0.15);
        const d = Math.min(Math.hypot(c.x - pred.x, c.y - pred.y), pred.alt ? Math.hypot(c.x - pred.alt.x, c.y - pred.alt.y) : Infinity);
        if (d > gate && c.score < 0.5) return;
        sc -= Math.min(0.4, (d / gate) * 0.3);
      }
      if (c.r < 3 || c.r > ch * 0.2) return;
      if (sc > bestScore) { bestScore = sc; best = c; }
    });
    let out = null;
    if (best) {
      out = { x: best.x, y: best.y, r: best.r, score: best.score, src: 'det' };
      if (best.score > 0.45 && !this.color) this.buildColor(ctx, best.x, best.y, best.r);
    } else if (this.color) {
      // ③ 색 추적
      const r = (pred && pred.r) || this.color.r;
      let found = null;
      if (pred) {
        const base = this.hist.length < 2 ? r * 6 : r * 3.5;
        const win = Math.min(r * 10, base + r * 1.5 * this.misses);
        found = this.colorFind(ctx, [pred, pred.alt], win, r, 0.55);
      }
      if (!found && box) {
        const s = Math.min(box.s, cw, ch);
        found = this.colorFind(ctx, [{ x: box.x + s / 2, y: box.y + s / 2 }], s / 2, r, 0.7);
      }
      if (found) out = { x: found.x, y: found.y, r, score: Math.min(0.6, found.v * 0.5), src: 'track' };
    }
    if (out) {
      this.hist.push({ t, x: out.x, y: out.y, r: out.r });
      if (this.hist.length > 6) this.hist.shift();
      this.misses = 0;
    } else {
      this.misses++;
    }
    return out ? { x: out.x / cw, y: out.y / ch, r: out.r / cw, score: out.score, src: out.src } : null;
  };

  /* ---------- 영상 → track ---------- */
  const VIDEO_FORMAT_MSG = '이 영상 형식은 열 수 없어요. 휴대폰 기본 카메라로 찍은 영상(mp4)으로 해 주세요';
  function once(el, ev, ms, rejectOnTimeout) {
    return new Promise((resolve, reject) => {
      let to = null;
      const ok = () => { clean(); resolve(); };
      const bad = () => { clean(); const e = new Error(VIDEO_FORMAT_MSG); e.friendly = VIDEO_FORMAT_MSG; reject(e); };
      function clean() { el.removeEventListener(ev, ok); el.removeEventListener('error', bad); clearTimeout(to); }
      el.addEventListener(ev, ok, { once: true });
      el.addEventListener('error', bad, { once: true });
      if (ms) to = setTimeout(() => { clean(); if (rejectOnTimeout) bad(); else resolve(); }, ms);
    });
  }
  function seek(video, t) {
    return new Promise((resolve) => {
      let done = false;
      const fin = () => { if (done) return; done = true; video.removeEventListener('seeked', fin); clearTimeout(to); resolve(); };
      const to = setTimeout(fin, 2500);
      video.addEventListener('seeked', fin);
      try { video.currentTime = t; } catch (e) { fin(); }
    });
  }

  /** 잠깐 쉬어 화면을 그리게 한다. setTimeout은 다른 탭에 가 있으면 1분까지 늦어져서 MessageChannel을 쓴다. */
  function breathe() {
    return new Promise((r) => {
      try {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => { ch.port1.close(); r(); };
        ch.port2.postMessage(0);
      } catch (e) { setTimeout(r, 0); }
    });
  }

  /**
   * 장면마다 같은 처리: 몸 점(PoseLandmarker) → (리프팅이면) 공(검출기 + 크게 잘라 한 번 더 + 모양 추적).
   * drawAt(t) 가 canvas 에 t초 장면을 그려 놓으면 된다(영상이든 그림이든).
   */
  async function runFrames(eng, canvas, ctx, n, fps, drawAt, opts, yieldEvery) {
    const cw = canvas.width, ch = canvas.height;
    const frames = [];
    const useBall = opts.ball !== false && !!eng.det;
    const tracker = useBall ? new BallTracker(cw, ch) : null;
    const tsBase = lastTs + 1000;
    const sb = useBall ? opts.seedBall || null : null;   // { t, x, y, r } (0~1) — 부모가 눌러 준 공
    let seeded = !sb;
    let snap = null;                     // 공 표시용 정지 화면
    for (let i = 0; i < n; i++) {
      if (opts.signal && opts.signal.aborted) { const e = new Error('취소했어요'); e.aborted = true; throw e; }
      const t = i / fps;
      await drawAt(t, i);
      if (!seeded && t >= sb.t - 1e-3) seeded = tracker.seed(ctx, sb.x * cw, sb.y * ch, Math.max(4, sb.r * cw), t) || true;
      let pose = null, world = null;
      try {
        const res = eng.pose.detectForVideo(canvas, nextTs(tsBase + t * 1000));
        if (res && res.landmarks && res.landmarks[0]) {
          pose = mapPose(res.landmarks[0]);
          world = res.worldLandmarks && res.worldLandmarks[0] ? mapWorld(res.worldLandmarks[0]) : null;
        }
      } catch (e) { /* 이 장면은 건너뜀 */ }
      let ball = null;
      if (tracker) { try { ball = tracker.step(canvas, ctx, pose, t, (img) => eng.det.detect(img)); } catch (e) {} }
      const frame = { t, pose, world, ball };
      frames.push(frame);
      if (!snap && (pose || i === n - 1)) { try { snap = { t, url: canvas.toDataURL('image/jpeg', 0.82), pose }; } catch (e) {} }
      if (opts.onFrame) { try { opts.onFrame(frame, canvas, i, n); } catch (e) {} }
      if (opts.onProgress) opts.onProgress((i + 1) / n);
      if (i % (yieldEvery || 2) === 0) await breathe(); // 화면이 멈추지 않게
    }
    return { fps, frames, snapshot: snap, seeded: !!sb };
  }

  async function engineFor(opts) {
    if (opts.ball !== false && (opts.model || 'lite') === 'lite') { await load(opts.onStatus); return { pose: st.inst['VIDEO:lite'], det: st.det }; }
    return prepare({ mode: 'VIDEO', model: opts.model || 'lite', ball: opts.ball !== false }, opts.onStatus);
  }

  /** 점검·시범용: 그림 함수로 만든 장면들을 실제 엔진에 그대로 넣기. draw(ctx, t) */
  async function analyzeFrames(draw, opts) {
    opts = opts || {};
    const eng = await engineFor(opts);
    const fps = opts.fps || 15;
    const canvas = document.createElement('canvas');
    canvas.width = opts.width || 360;
    canvas.height = opts.height || 640;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const n = Math.max(1, Math.floor((opts.duration || 5) * fps));
    const out = await runFrames(eng, canvas, ctx, n, fps, (t) => draw(ctx, t), opts, opts.yieldEvery || 10);
    return Object.assign(out, { width: canvas.width, height: canvas.height, duration: opts.duration || 5, source: 'frames' });
  }

  /** 장면 한 장에서 공 찾기: 몸 전체를 감싸게 잘라 크게 → 못 찾으면 아랫몸만 더 크게 → 몸이 없으면 화면 전체.
   *  up = 머리 위로 얼마나 더 볼지(키 기준). 닿는 순간은 0.35, 공이 떠 있는 장면은 0.9.
   *  → { x, y, r, score, src, balls:[후보 최대 3개] } | null  (후보를 여러 개 주는 까닭: 바닥에 놓인 다른 공을 분석 쪽에서 걸러 내려고) */
  function ballAt(det, canvas, pose, crop, cropCtx, up) {
    const cw = canvas.width, ch = canvas.height;
    const cands = [];
    const run = (x, y, s) => {
      s = Math.min(s, cw, ch);
      const x0 = Math.max(0, Math.min(cw - s, x)), y0 = Math.max(0, Math.min(ch - s, y));
      cropCtx.drawImage(canvas, x0, y0, s, s, 0, 0, 320, 320);
      try { (det.detect(crop).detections || []).forEach((d) => cands.push(toBall(d, x0, y0, s / 320, s / 320))); } catch (e) {}
    };
    let Hb = ch * 0.6;
    if (pose && pose[0] && pose[29] && pose[30]) {
      const xs = pose.filter(Boolean).map((q) => q.x * cw);
      const foot = Math.max(pose[29].y, pose[30].y, pose[31] ? pose[31].y : 0, pose[32] ? pose[32].y : 0) * ch;
      Hb = Math.max(ch * 0.15, (foot - pose[0].y * ch) * 1.1);
      const x0 = Math.min.apply(null, xs) - Hb * 0.3, x1 = Math.max.apply(null, xs) + Hb * 0.3;
      const y0 = pose[0].y * ch - Hb * (up || 0.35), y1 = foot + Hb * 0.06;
      const s = Math.max(x1 - x0, y1 - y0);
      run((x0 + x1) / 2 - s / 2, y1 - s, s);
      if (!cands.length && pose[23] && pose[24] && !(up > 0.5)) {
        const hipY = ((pose[23].y + pose[24].y) / 2) * ch, hipX = ((pose[23].x + pose[24].x) / 2) * cw;
        const s2 = Math.max(foot - hipY, ch * 0.15) * 1.8;
        run(hipX - s2 / 2, hipY - s2 * 0.35, s2);
      }
      if (!cands.length && up > 0.5) { try { (det.detect(canvas).detections || []).forEach((d) => cands.push(toBall(d, 0, 0, 1, 1))); } catch (e) {} }
    } else {
      try { (det.detect(canvas).detections || []).forEach((d) => cands.push(toBall(d, 0, 0, 1, 1))); } catch (e) {}
    }
    const rr = Hb * 0.075; // 공 반지름 ≈ 키의 7.5%
    const ok = cands.filter((c) => c.r > rr * 0.35 && c.r < rr * 2.6).sort((a, b) => b.score - a.score);
    const picked = [];
    ok.forEach((c) => { if (picked.length < 3 && !picked.some((m) => Math.hypot(m.x - c.x, m.y - c.y) < Math.max(m.r, c.r))) picked.push(c); });
    if (!picked.length) return null;
    const norm = (b) => ({ x: b.x / cw, y: b.y / ch, r: b.r / cw, score: +b.score.toFixed(2), src: 'det' });
    const out = norm(picked[0]);
    out.balls = picked.map(norm);
    return out;
  }

  /** 영상 열기(길이·크기 읽기). analyzeVideo·analyzeMoments 가 같이 쓴다 */
  async function openVideo(file, maxSec, maxSide) {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';
    video.src = url;
    const box = { video, url, broken: null };
    box.onErr = () => { box.broken = new Error(VIDEO_FORMAT_MSG); box.broken.friendly = VIDEO_FORMAT_MSG; };
    video.addEventListener('error', box.onErr);
    box.close = () => {
      video.removeEventListener('error', box.onErr);
      video.removeAttribute('src');
      try { video.load(); } catch (e) {}
      URL.revokeObjectURL(url);
    };
    try {
      await once(video, 'loadedmetadata', 15000, true);
      await once(video, 'loadeddata', 3000);
      const vw = video.videoWidth, vh = video.videoHeight;
      if (!vw || !vh) throw new Error('영상 크기를 읽지 못했어요');
      // 브라우저로 녹화한 webm 등은 길이가 Infinity로 나올 때가 있다 → 끝으로 한 번 보내서 진짜 길이를 읽는다
      if (!isFinite(video.duration)) {
        await new Promise((resolve) => {
          const on = () => { if (isFinite(video.duration)) { video.removeEventListener('durationchange', on); resolve(); } };
          video.addEventListener('durationchange', on);
          try { video.currentTime = 1e9; } catch (e) { resolve(); }
          setTimeout(resolve, 3000);
        });
        await seek(video, 0);
      }
      box.dur = Math.min(isFinite(video.duration) ? video.duration : maxSec, maxSec);
      box.truncated = video.duration > maxSec;
      const sc = Math.min(1, (maxSide || 720) / Math.max(vw, vh));
      box.cw = Math.round(vw * sc);
      box.ch = Math.round(vh * sc);
      return box;
    } catch (e) {
      box.close();
      throw e;
    }
  }

  /**
   * 리프팅 소리 방식(2026-12-10, 두 번에 나눠 보기): 영상에서 "원하는 시각의 장면"만 골라 본다.
   *   plan = { n, air(dur) → [초], contact(airFrames, size) → [{ t, m, ball }] }   (HT.liftAnalyzer.framePlan 으로 만든다)
   *   ① 떠 있는 장면(air): 몸 점 + 공(머리 위 넓게). 떠 있는 공은 느려서 또렷하다 → 분석 쪽에서 포물선을 맞춰
   *      "어디서 꺾였나 · 소리가 화면보다 얼마나 늦나"를 먼저 구한다.
   *   ② 닿는 장면(contact): 소리 시각 + 늦음에 맞춘 장면의 몸 점(m = 몇 번째 소리) + 가운데 장면의 공
   *   각 단계는 시간 순서대로 한 번에 지나간다(영상을 앞으로만 넘기면 훨씬 빠르다).
   *   opts.dense = true 면(점검용) 모든 장면(1/30초)을 본다 → { frames }
   * → { width, height, duration, fps:30, moments:[{ frames:[{ t, pose, world, ball, balls }] }], air:[{ t, pose, ball, balls }], snapshot, truncated }
   */
  async function analyzeMoments(file, plan, opts) {
    opts = opts || {};
    const maxSec = opts.maxSeconds || 60;
    const eng = await prepare({ mode: 'VIDEO', model: opts.model || 'lite', ball: opts.ball !== false }, opts.onStatus);
    const box = await openVideo(file, maxSec, opts.maxSide || 1280);
    try {
      const { video, cw, ch, dur } = box;
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const crop = document.createElement('canvas');
      crop.width = crop.height = 320;
      const cropCtx = crop.getContext('2d', { willReadFrequently: true });
      const tsBase = lastTs + 1000;
      let snap = null, lastPose = null, done = 0, total = 1;
      const tick = (fr) => {
        done++;
        if (opts.onFrame) { try { opts.onFrame(fr, canvas, done - 1, total); } catch (e) {} }
        if (opts.onProgress) opts.onProgress(Math.min(1, done / total));
      };
      // jobs = [{ t, ball, up }] → 시간 순서로 장면을 보고 job 에 결과(fr)를 붙인다
      const grab = async (jobs) => {
        const order = jobs.slice().sort((a, b) => a.t - b.t);
        for (const job of order) {
          if (opts.signal && opts.signal.aborted) { const e = new Error('취소했어요'); e.aborted = true; throw e; }
          const tc = Math.max(0, Math.min(dur - 0.02, job.t));
          await seek(video, tc);
          if (box.broken) throw box.broken;
          ctx.drawImage(video, 0, 0, cw, ch);
          let pose = null, world = null;
          try {
            const res = eng.pose.detectForVideo(canvas, nextTs(tsBase + (done + 1) * 34));
            if (res && res.landmarks && res.landmarks[0]) {
              pose = mapPose(res.landmarks[0]);
              world = res.worldLandmarks && res.worldLandmarks[0] ? mapWorld(res.worldLandmarks[0]) : null;
            }
          } catch (e) {}
          if (pose) lastPose = pose;
          const ball = job.ball && eng.det ? ballAt(eng.det, canvas, pose || lastPose, crop, cropCtx, job.up || 0.35) : null;
          job.fr = { t: job.t, pose, world, ball, balls: ball ? ball.balls : [] };
          if (job.air) job.fr.air = true;
          if (!snap && pose && !job.air) { try { snap = { t: job.t, url: canvas.toDataURL('image/jpeg', 0.82), pose }; } catch (e) {} }
          tick(job.fr);
          await breathe();
        }
        return jobs.map((j) => j.fr);
      };
      const size = { width: cw, height: ch, duration: dur };
      if (opts.dense) {
        const jobs = [];
        for (let t = opts.from || 0; t < Math.min(dur, opts.to || dur) - 0.02; t += 1 / 30) jobs.push({ t: +t.toFixed(4), ball: true, up: 1.2, air: true });
        total = jobs.length;
        const frames = await grab(jobs);
        return Object.assign({ fps: 30, frames: frames.map((f) => ({ t: f.t, pose: f.pose, ball: f.ball, balls: f.balls })), source: 'dense' }, size);
      }
      const airJobs = (eng.det && opts.air !== false ? plan.air(dur) : []).map((t) => ({ t, ball: true, up: 1.2, air: true }));
      total = airJobs.length + (plan.contactCount || plan.n * 3);
      const air = (await grab(airJobs)).map((f) => ({ t: f.t, pose: f.pose, ball: f.ball, balls: f.balls }));
      const cJobs = plan.contact(air, size).filter((q) => q.t <= dur);
      total = airJobs.length + cJobs.length;
      const moments = [];
      for (let i = 0; i < plan.n; i++) moments.push({ frames: [] }); // plan.n 은 contact() 안에서 늘 수 있다(소리 없는 닿음)
      (await grab(cJobs.map((q) => ({ t: q.t, m: q.m, ball: !!q.ball && !!eng.det, up: 0.35 })))).forEach((fr, i) => { if (moments[cJobs[i].m]) moments[cJobs[i].m].frames.push(fr); });
      return Object.assign({ fps: 30, moments, air, snapshot: snap, truncated: box.truncated, source: 'moments' }, size);
    } finally {
      box.close();
    }
  }

  async function analyzeVideo(file, opts) {
    opts = opts || {};
    let fps = opts.fps || 15;
    const maxSec = opts.maxSeconds || 60;
    const eng = await engineFor(opts);
    const box = await openVideo(file, maxSec);
    try {
      const { video, cw, ch, dur } = box;
      if (opts.fpsLong && dur > (opts.longAfter || 30)) fps = opts.fpsLong; // 긴 영상은 조금 듬성듬성(분석 시간)
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const n = Math.max(1, Math.floor(dur * fps));
      if (opts.onStatus) opts.onStatus(opts.ball === false ? '몸의 점을 찾고 있어요' : '몸과 공의 점을 찾고 있어요');
      const out = await runFrames(eng, canvas, ctx, n, fps, (t) => seek(video, t + 0.25 / fps).then(() => { if (box.broken) throw box.broken; ctx.drawImage(video, 0, 0, cw, ch); }), opts, 2);
      return Object.assign(out, { width: cw, height: ch, duration: dur, source: 'video', truncated: box.truncated });
    } finally {
      box.close();
    }
  }

  /** 사진 한 장(파일·이미지·캔버스) → 몸 점. 큰 사진은 긴 변 1280px로 줄여서 본다. */
  async function analyzeImage(src, opts) {
    opts = opts || {};
    const eng = await prepare({ mode: 'IMAGE', model: opts.model || 'full' }, opts.onStatus);
    let img = src, url = null;
    if (src instanceof Blob) {
      url = URL.createObjectURL(src);
      img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('사진을 열 수 없어요')); i.src = url; });
    }
    try {
      const w = img.naturalWidth || img.videoWidth || img.width, h = img.naturalHeight || img.videoHeight || img.height;
      if (!w || !h) throw new Error('사진 크기를 읽지 못했어요');
      const sc = Math.min(1, 1280 / Math.max(w, h));
      const c = document.createElement('canvas');
      c.width = Math.round(w * sc); c.height = Math.round(h * sc);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      if (opts.onStatus) opts.onStatus('몸의 점을 찾고 있어요');
      await breathe();
      const res = eng.pose.detect(c);
      const lm = res && res.landmarks && res.landmarks[0];
      return { pose: lm ? mapPose(lm) : null, world: lm && res.worldLandmarks && res.worldLandmarks[0] ? mapWorld(res.worldLandmarks[0]) : null, width: c.width, height: c.height };
    } finally {
      if (url) URL.revokeObjectURL(url);
    }
  }

  /* ---------- 실시간 카메라 ---------- */
  function camError(e) {
    const name = e && e.name;
    let msg = '카메라를 켤 수 없어요. 사진이나 영상으로 해 볼까요?' + (HT.inApp && HT.inAppHint ? ' ' + HT.inAppHint() : '');
    if (window.HT_ARTIFACT) msg = '미리보기 링크에서는 카메라가 막혀 있어요. 공개 주소에서 열면 실시간 코치를 쓸 수 있어요';
    else if (name === 'NotAllowedError' || name === 'PermissionDeniedError') msg = HT.inApp && HT.inAppHint ? '카메라 사용이 막혀 있어요. ' + HT.inAppHint() : '카메라 사용을 허락해 주세요. 주소창 옆 자물쇠(설정)에서 카메라를 허용으로 바꿀 수 있어요';
    else if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') msg = '카메라를 찾지 못했어요. 사진이나 영상으로 해 볼까요?';
    else if (name === 'NotReadableError' || name === 'TrackStartError') msg = '다른 앱이 카메라를 쓰고 있어요. 그 앱을 닫고 다시 해 주세요';
    else if (name === 'SecurityError' || (typeof location !== 'undefined' && location.protocol === 'http:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1')) msg = '이 주소에서는 카메라를 쓸 수 없어요. https 주소에서 열어 주세요';
    const err = new Error(msg);
    err.friendly = msg; err.cause = e; err.camera = true;
    return err;
  }
  async function getStream(facing) {
    if (window.HT_ARTIFACT) throw camError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw camError({ name: 'SecurityError' });
    try {
      return await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: facing, width: { ideal: 720 }, height: { ideal: 1280 } } });
    } catch (e) {
      if (e && e.name === 'OverconstrainedError') {
        try { return await navigator.mediaDevices.getUserMedia({ audio: false, video: true }); } catch (e2) { throw camError(e2); }
      }
      throw camError(e);
    }
  }
  const live = {
    async start(videoEl, o) {
      o = o || {};
      let facing = o.facing || 'user';
      const injected = !!o.stream;
      let stream = o.stream || null;
      if (!injected) stream = await getStream(facing);   // 카메라 허락을 먼저 받고(사용자 눌림 직후) 모델을 불러온다
      let eng;
      try { eng = await prepare({ mode: 'LIVE', model: o.model || 'lite' }, o.onStatus); }
      catch (e) { if (!injected && stream) stream.getTracks().forEach((t) => t.stop()); throw e; }
      videoEl.muted = true; videoEl.playsInline = true; videoEl.setAttribute('playsinline', '');
      videoEl.srcObject = stream;
      try { await videoEl.play(); } catch (e) { /* 자동 재생이 막히면 다음 눌림에 */ }
      let raf = 0, alive = true, lastRun = 0, paused = false, switching = false;
      // VIDEO 모드 시각은 계속 커져야 한다: 앞서 영상 분석에서 쓴 시각보다 크게 이어 붙인다
      const tsOffset = Math.max(0, lastTs + 1 - performance.now());
      const minGap = 1000 / (o.fps || 20);
      const track = () => stream && stream.getVideoTracks ? stream.getVideoTracks()[0] : null;
      const realFacing = () => {
        const tr = track();
        try { const f = tr && tr.getSettings && tr.getSettings().facingMode; if (f === 'user' || f === 'environment') return f; } catch (e) {}
        return facing;
      };
      const watchEnd = () => {
        const tr = track();
        if (tr && !injected) tr.addEventListener('ended', () => { if (alive && !switching && o.onEnded) try { o.onEnded(); } catch (e) {} }, { once: true });
      };
      watchEnd();
      const loop = (now) => {
        if (!alive) return;
        raf = requestAnimationFrame(loop);
        if (paused || switching || now - lastRun < minGap || videoEl.readyState < 2 || !videoEl.videoWidth || videoEl.paused) return;
        const tr = track();
        if (tr && (tr.readyState !== 'live' || tr.muted)) return;   // 카메라가 멈췄거나(다른 앱·화면 꺼짐) 끝난 장면은 건너뜀
        lastRun = now;
        let frame = { t: now / 1000, pose: null, world: null, width: videoEl.videoWidth, height: videoEl.videoHeight };
        try {
          const res = eng.pose.detectForVideo(videoEl, nextTs(now + tsOffset));
          if (res && res.landmarks && res.landmarks[0]) {
            frame.pose = mapPose(res.landmarks[0]);
            frame.world = res.worldLandmarks && res.worldLandmarks[0] ? mapWorld(res.worldLandmarks[0]) : null;
          }
        } catch (e) { if (o.onError) try { o.onError(e); } catch (e2) {} }
        if (o.onResult) try { o.onResult(frame); } catch (e) { console.error(e); }
      };
      raf = requestAnimationFrame(loop);
      const stopTracks = (st) => { if (!injected && st) st.getTracks().forEach((t) => t.stop()); };
      return {
        stop() { alive = false; cancelAnimationFrame(raf); stopTracks(stream); try { videoEl.pause(); } catch (e) {} videoEl.srcObject = null; },
        pause(v) { paused = v !== false; },
        resume() { paused = false; const p = videoEl.play(); if (p && p.catch) p.catch(() => {}); },
        alive: () => alive,
        ended: () => { const tr = track(); return !tr || tr.readyState === 'ended'; },
        facing: realFacing,
        stream: () => stream,
        async switchCamera() {
          if (injected || switching || !alive) return realFacing();
          switching = true;
          const prev = facing;
          const next = facing === 'user' ? 'environment' : 'user';
          // 같은 카메라를 두 번 열지 못하는 휴대폰이 있어 먼저 끈다
          stopTracks(stream);
          let ns = null;
          try {
            ns = await getStream(next);
            facing = next;
          } catch (e) {
            try { ns = await getStream(prev); facing = prev; } catch (e2) { switching = false; throw e; }
            if (!alive) { stopTracks(ns); switching = false; return prev; }
            stream = ns; videoEl.srcObject = stream; try { await videoEl.play(); } catch (e3) {}
            watchEnd();
            switching = false;
            throw e;
          }
          if (!alive) { stopTracks(ns); switching = false; return facing; }
          stream = ns;
          videoEl.srcObject = stream;
          try { await videoEl.play(); } catch (e) {}
          watchEnd();
          switching = false;
          return realFacing();
        },
      };
    },
  };

  /** 점검용: 그림 한 장(캔버스·이미지·영상)에서 바로 찾아보기. 오류도 그대로 돌려준다. */
  async function probe(img) {
    await load();
    const out = { pose: null, dets: [], errors: [] };
    try {
      const r = st.inst['VIDEO:lite'].detectForVideo(img, nextTs(lastTs + 33));
      out.pose = r && r.landmarks && r.landmarks[0] ? r.landmarks[0].length : 0;
    } catch (e) { out.errors.push('pose: ' + (e && e.message)); }
    try {
      const r = st.det.detect(img);
      out.dets = (r.detections || []).map((d) => ({ cat: d.categories[0] && d.categories[0].categoryName, score: +(d.categories[0] && d.categories[0].score || 0).toFixed(2), box: d.boundingBox }));
    } catch (e) { out.errors.push('det: ' + (e && e.message)); }
    return out;
  }

  HT.pose = {
    load,
    prepare,
    analyzeVideo,
    analyzeMoments,
    analyzeFrames,
    analyzeImage,
    live,
    probe,
    status: () => st.status,
    source: () => st.src,
    FRIENDLY,
  };
})();
