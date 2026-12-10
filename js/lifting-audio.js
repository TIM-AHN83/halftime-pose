/* 하프타임 자세 상담소 — lifting-audio.js  (소리로 공이 닿은 순간 찾기)
 * 공이 발·허벅지·머리에 닿으면 짧고 날카로운 "툭" 소리가 난다. 영상의 소리만 먼저 훑어서 그 순간들을 찾는다.
 * 그다음 pose-engine.analyzeMoments 가 그 순간의 장면만 몸 점으로 보고, lifting-analyzer.analyzeTouches 가 어디에 닿았는지 정한다.
 * (300장면을 다 보던 예전 방식보다 휴대폰에서 훨씬 빠르다. 화면(DOM)을 쓰지 않는 onsets 는 node 시험에서도 돈다.)
 *
 *   HT.liftAudio.decode(file)              → { sr, data:Float32Array(모노), duration } | null(소리 없음·못 읽음)
 *   HT.liftAudio.onsets(data, sr, opts)    → { onsets:[{ t, snr, decay, rise, weak }], env:[{ t, y }], interval }
 *
 * 찾는 방법
 *   1) 소리를 잘게(약 43Hz 칸 160개) 나눠 5ms마다 칸별 크기(dB)를 잰다.
 *   2) 15ms 앞보다 새로 커진 칸이 많은 곳 = 후보. 공 소리는 1~2칸(5~10ms) 만에 확 커진다.
 *   3) 새로 커진 칸이 넓고(낮은 칸 포함), 그 칸들 대부분이 50~80ms 뒤 빨리 작아져야 공 소리로 본다.
 *      말소리("하나! 둘!")·음악은 배음 칸만 커지고 오래 울려서 빠지고, 말소리 위에 겹친 공 소리는 찾는다.
 *   4) 0.14초 안에 둘이면 큰 것 하나만.
 *   5) 박자 메우기: 터치 사이가 보통 간격의 2배쯤 비어 있으면, 가운데에서 조금 작은 소리도 다시 찾아본다
 *      (허벅지 터치는 소리가 작다). 이렇게 찾은 것은 weak:true — 몸 자세로 한 번 더 확인한다.
 */
(function () {
  'use strict';
  const HT = (window.HT = window.HT || {});

  const HOP_S = 0.005;
  const NFFT = 512;

  /* ---------- 작은 FFT (길이 512 고정) ---------- */
  const FFT = (function () {
    const n = NFFT, rev = new Uint16Array(n), cos = new Float32Array(n / 2), sin = new Float32Array(n / 2), win = new Float32Array(n);
    const bits = Math.log2(n);
    for (let i = 0; i < n; i++) { let r = 0; for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b); rev[i] = r; }
    for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = -Math.sin((2 * Math.PI * i) / n); }
    for (let i = 0; i < n; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1));
    const re = new Float32Array(n), im = new Float32Array(n);
    /** x[o..o+n) 의 크기 스펙트럼(0..n/2) → out */
    function mag(x, o, out) {
      for (let i = 0; i < n; i++) { const j = rev[i]; re[j] = (x[o + i] || 0) * win[i]; im[j] = 0; }
      for (let size = 2; size <= n; size <<= 1) {
        const half = size >> 1, step = n / size;
        for (let st = 0; st < n; st += size) {
          for (let k = 0; k < half; k++) {
            const c = cos[k * step], s2 = sin[k * step];
            const a = st + k, b = a + half;
            const tr = re[b] * c - im[b] * s2, ti = re[b] * s2 + im[b] * c;
            re[b] = re[a] - tr; im[b] = im[a] - ti;
            re[a] += tr; im[a] += ti;
          }
        }
      }
      for (let k = 0; k <= n / 2; k++) out[k] = Math.hypot(re[k], im[k]);
    }
    return { mag };
  })();

  function medianOf(arr) {
    if (!arr.length) return null;
    const b = Array.from(arr).sort((p, q) => p - q);
    const m = b.length >> 1;
    return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
  }
  /** 구간 가운데값(빠르게: 큰 창은 띄엄띄엄 뽑아서) */
  function runningMedian(L, half, step) {
    const K = L.length;
    const out = new Float32Array(K);
    const st = Math.max(1, step || 1);
    let lastK = -1e9, lastV = 0;
    for (let k = 0; k < K; k++) {
      if (k - lastK >= st) {
        const a = Math.max(0, k - half), b = Math.min(K - 1, k + half);
        const sample = [];
        const jump = Math.max(1, Math.floor((b - a + 1) / 120));
        for (let j = a; j <= b; j += jump) sample.push(L[j]);
        lastV = medianOf(sample);
        lastK = k;
      }
      out[k] = lastV;
    }
    return out;
  }

  /* 소리를 잘게(약 43Hz 칸 160개) 나눠 5ms마다 칸별 크기(dB)를 잰다.
   * 공이 닿는 소리 = 거의 모든 칸이 한꺼번에 확 커졌다가(낮은 칸 포함) 50~80ms 안에 빨리 작아짐.
   * 말소리 = 목소리 배음 칸만 커지고 오래 울림 / "둘"의 ㄷ 같은 터지는 소리 = 높은 칸만 잠깐.
   * 그래서 "새로 커진 칸이 넓고, 낮은 칸도 커졌고, 커진 칸 대부분이 빨리 작아짐"을 본다.
   * 말소리 위에 공 소리가 겹쳐도, 배음 사이 칸들이 새로 커졌다 작아져서 찾을 수 있다. */
  function onsets(data, sr, opts) {
    opts = opts || {};
    const hop = Math.max(1, Math.round(sr * HOP_S));
    const kLo = Math.max(1, Math.ceil((100 * NFFT) / sr));
    const kHi = Math.min(NFFT / 2 - 1, Math.floor((Math.min(7000, sr * 0.45) * NFFT) / sr));
    const kLowEnd = Math.floor((700 * NFFT) / sr);
    const nb = kHi - kLo + 1, nLow = Math.max(1, kLowEnd - kLo + 1);
    const T = Math.max(0, Math.floor((data.length - NFFT) / hop) + 1);
    const LM = new Float32Array(T * nb);
    const Lt = new Float32Array(T);
    const mag = new Float32Array(NFFT / 2 + 1);
    for (let t = 0; t < T; t++) {
      FFT.mag(data, t * hop, mag);
      let e = 0;
      const o = t * nb;
      for (let k = kLo; k <= kHi; k++) { const m = mag[k]; e += m * m; LM[o + k - kLo] = 20 * Math.log10(m + 1e-7); }
      Lt[t] = 10 * Math.log10(e + 1e-14);
    }
    const at = (t) => (t * hop + NFFT / 2) / sr; // 창 가운데 시각
    // 새로 커진 정도(superflux): 15ms 앞, 옆 칸까지 본 가장 큰 값보다 얼마나 커졌나(칸 평균, dB)
    const LAG = 3;
    const SF = new Float32Array(T);
    const refAt = (t, j) => {
      const o = t * nb;
      let m = LM[o + j];
      if (j > 0 && LM[o + j - 1] > m) m = LM[o + j - 1];
      if (j < nb - 1 && LM[o + j + 1] > m) m = LM[o + j + 1];
      return m;
    };
    for (let t = LAG; t < T; t++) {
      let s = 0;
      const o = t * nb;
      for (let j = 0; j < nb; j++) { const d = LM[o + j] - refAt(t - LAG, j); if (d > 0) s += d; }
      SF[t] = s / nb;
    }
    const bg = runningMedian(Lt, Math.round(1 / HOP_S), 10); // ±1초 보통 소리

    function measure(t) {
      let tp = t, peak = -1e9;
      for (let j = t; j <= Math.min(T - 1, t + 3); j++) if (Lt[j] > peak) { peak = Lt[j]; tp = j; }
      const t0 = Math.max(0, t - LAG - 1);
      let rose = 0, roseLow = 0, decayed = 0, riseSum = 0;
      const tailA = Math.min(T - 1, tp + 10), tailB = Math.min(T - 1, tp + 14);
      for (let j = 0; j < nb; j++) {
        const r = LM[tp * nb + j] - refAt(t0, j);
        if (r < 6) continue;
        rose++; riseSum += r;
        if (j < nLow) roseLow++;
        let tail = 0;
        for (let q = tailA; q <= tailB; q++) tail += LM[q * nb + j];
        tail /= tailB - tailA + 1;
        if (LM[tp * nb + j] - tail >= 6) decayed++;
      }
      return {
        k: t, kp: tp, on: SF[t],
        snr: peak - bg[t],
        rise: rose ? riseSum / rose : 0,
        broad: rose / nb, low: roseLow / nLow, decay: rose ? decayed / rose : 0,
      };
    }
    function pick(t0, t1, th) {
      const out = [];
      for (let t = Math.max(LAG + 1, t0); t <= Math.min(T - 2, t1); t++) {
        if (SF[t] < th.on) continue;
        let isMax = true;
        for (let j = Math.max(0, t - 8); j <= Math.min(T - 1, t + 8); j++) if (SF[j] > SF[t] || (SF[j] === SF[t] && j < t)) { isMax = false; break; }
        if (!isMax) continue;
        const m = measure(t);
        // 낮은 칸 조건은 말소리의 'ㄷ·ㅌ' 같은 터지는 소리를 거르려는 것 → 아주 빨리 사라지는 소리(0.95 이상)면 낮은 칸이 말소리에 덮여도 받는다
        if (m.snr < th.snr || m.broad < th.broad || (m.low < th.low && m.decay < 0.95) || m.decay < th.decay) continue;
        out.push(m);
      }
      return out;
    }
    // 빨리 작아지는 칸 비율: 공 소리는 보통 0.95 넘음, 말소리는 0.45~0.8.
    // 체육관처럼 울리는 곳이라 0.85를 넘는 소리가 거의 없으면 0.6으로 낮춘다(실제 영상으로 다시 맞출 값).
    const strong = { on: opts.minOn || 3, snr: opts.minSnr == null ? 3 : opts.minSnr, broad: 0.25, low: 0.15, decay: 0.85 };
    let cands = pick(0, T - 1, strong);
    let echo = false;
    if (cands.length < 4) {
      const loose = pick(0, T - 1, Object.assign({}, strong, { decay: 0.6 }));
      if (loose.length >= 4) { cands = loose; echo = true; }
    }
    function thin(list) {
      const gap = Math.round(0.14 / HOP_S);
      // 겹치면 더 큰 소리(공 소리가 발소리보다 크다)를 남긴다
      const byStr = list.slice().sort((a, b) => Lt[b.kp] + b.on * 0.5 - (Lt[a.kp] + a.on * 0.5));
      const keep = [];
      byStr.forEach((c) => { if (!keep.some((q) => Math.abs(q.k - c.k) < gap)) keep.push(c); });
      return keep.sort((a, b) => a.k - b.k);
    }
    cands = thin(cands);
    // 아주 작은 것(멀리서 난 소리·발소리): 큰 소리들보다 12dB 넘게 작으면 뺀다(작은 허벅지 소리는 아래 박자 메우기에서 다시 찾음)
    if (cands.length >= 3) {
      const s = cands.map((c) => c.kp).map((k) => Lt[k]).sort((a, b) => a - b);
      const ref = s[Math.floor(s.length * 0.8)];
      cands = cands.filter((c) => Lt[c.kp] >= ref - (opts.floorDb || 12));
    }
    /* 메아리(2026-12-10, 실제 영상에서 확인): 건물 벽 앞·체육관에서는 공 소리가 0.1~0.4초 뒤에 한 번 더 들린다.
       같은 시간 차(D)로 따라오는 '외따로 떨어진 쌍'이 3번 넘게 나오면 메아리가 있는 곳으로 보고, 쌍의 뒤 소리에 echoOf 표시를 한다.
       (빠른 연속 터치는 D, D, D…로 이어지므로 '긴 간격 - D - 긴 간격' 꼴만 센다. 지우지는 않는다: 진짜인지는 화면이 정한다.)
       메아리가 본 소리보다 크게 녹음돼 본 소리가 빠진 곳은, D만큼 앞을 느슨한 기준으로 다시 찾아 넣는다(rescued). */
    let echoDelay = null;
    (function markEchoes() {
      const ts = cands.map((c) => at(c.k));
      const pairs = [];
      for (let i = 0; i + 1 < cands.length; i++) { const d = ts[i + 1] - ts[i]; if (d >= 0.09 && d <= 0.4) pairs.push({ i, d }); }
      if (pairs.length < 3) return;
      let best = [];
      pairs.forEach((p) => { const grp = pairs.filter((q) => Math.abs(q.d - p.d) <= 0.025); if (grp.length > best.length) best = grp; });
      const D = medianOf(best.map((q) => q.d));
      const iso = pairs.filter((q) => {
        if (Math.abs(q.d - D) > 0.03) return false;
        const prev = q.i > 0 ? ts[q.i] - ts[q.i - 1] : Infinity, next = q.i + 2 < cands.length ? ts[q.i + 2] - ts[q.i + 1] : Infinity;
        return prev >= D * 1.6 && next >= D * 1.6;
      });
      if (iso.length < 3) return;
      echoDelay = D;
      iso.forEach((q) => { cands[q.i + 1].echoOf = cands[q.i].k; cands[q.i].hasEcho = true; });
      const w = Math.round(0.03 / HOP_S), dk = Math.round(D / HOP_S);
      const add = [];
      cands.forEach((c) => {
        if (c.echoOf != null || c.hasEcho) return;
        // 본 소리는 메아리보다 '갑자기 커지는 정도'가 크다(실제 영상 4곳 모두). 그보다 약한 것은 발 디디는 소리라 넣지 않는다
        const found = pick(c.k - dk - w, c.k - dk + w, { on: Math.max(2.5, c.on), snr: 3, broad: 0.4, low: 0, decay: 0.3 })
          .filter((f) => !cands.some((q) => Math.abs(q.k - f.k) < Math.round(0.07 / HOP_S)) && !add.some((q) => Math.abs(q.k - f.k) < Math.round(0.07 / HOP_S)));
        if (!found.length) return;
        found.sort((p, q) => q.on - p.on);
        add.push(Object.assign(found[0], { weak: true, rescued: true, hasEcho: true }));
        c.echoOf = found[0].k;
      });
      if (add.length) cands = cands.concat(add).sort((p, q) => p.k - q.k);
    })();
    const echoes = cands.filter((c) => c.echoOf != null);
    cands = cands.filter((c) => c.echoOf == null); // 박자 계산·메우기는 메아리를 빼고 한다(맨 끝에 다시 넣음)
    // 박자 메우기
    function typicalInterval(list) {
      const iv = [];
      for (let i = 1; i < list.length; i++) {
        const d = at(list[i].k) - at(list[i - 1].k);
        if (d >= 0.22 && d <= 1.3) iv.push(d);
      }
      return iv.length >= 3 ? medianOf(iv) : null;
    }
    let interval = typicalInterval(cands);
    if (interval && opts.fill !== false) {
      const weakTh = { on: 1.5, snr: 0, broad: 0.08, low: 0, decay: echo ? 0.4 : 0.5 };
      for (let pass = 0; pass < 2; pass++) {
        const add = [];
        for (let i = 1; i < cands.length; i++) {
          const a = cands[i - 1], b = cands[i];
          const g = at(b.k) - at(a.k);
          if (g < interval * 1.6 || g > Math.min(2.6, interval * 2.7)) continue;
          const mid = (a.k + b.k) / 2, w = Math.round((interval * 0.3) / HOP_S);
          const found = pick(Math.round(mid - w), Math.round(mid + w), weakTh).filter((c) => Math.abs(c.k - a.k) > 30 && Math.abs(c.k - b.k) > 30);
          if (found.length) {
            found.sort((p, q) => q.on * (0.5 + q.decay) - p.on * (0.5 + p.decay));
            add.push(Object.assign(found[0], { weak: true }));
            continue;
          }
          // 소리가 다른 소리에 묻힘: 박자상 있어야 할 자리(가운데 근처에서 가장 갑자기 커진 곳)를 '확인할 곳'으로 넘긴다.
          // 몸 자세(허벅지·발 들림)나 공으로 확인될 때만 터치로 센다.
          let bk = Math.round(mid);
          for (let t = Math.max(LAG + 1, Math.round(mid - w)); t <= Math.min(T - 2, Math.round(mid + w)); t++) if (SF[t] > SF[bk]) bk = t;
          add.push(Object.assign(measure(bk), { weak: true, virtual: true }));
        }
        if (!add.length) break;
        cands = cands.concat(add).sort((p, q) => p.k - q.k);
      }
      interval = typicalInterval(cands) || interval;
    }
    if (echoes.length) cands = cands.concat(echoes).sort((p, q) => p.k - q.k);
    // 그래프용 소리 크기(20ms마다, 보통 소리 위로 얼마나 큰지 0~1.2)
    const env = [];
    for (let t = 0; t < T; t += 4) {
      let m = -1e9;
      for (let j = t; j < Math.min(T, t + 4); j++) m = Math.max(m, Lt[j] - bg[j]);
      env.push({ t: at(t), y: Math.max(0, Math.min(1.2, m / 30)) });
    }
    // 점검용: 주어진 시각 근처(±25ms)에서 가장 뚜렷한 곳의 값
    const probe = (opts.probe || []).map((tt) => {
      const c = Math.round((tt * sr - NFFT / 2) / hop);
      let best = null;
      for (let t = Math.max(LAG + 1, c - 5); t <= Math.min(T - 2, c + 5); t++) if (!best || SF[t] > SF[best]) best = t;
      if (best == null) return null;
      const m = measure(best);
      return { t: +at(best).toFixed(3), on: +m.on.toFixed(1), broad: +m.broad.toFixed(2), low: +m.low.toFixed(2), decay: +m.decay.toFixed(2), snr: +m.snr.toFixed(1) };
    });
    return {
      probe,
      onsets: cands.map((c) => ({ t: +at(c.k).toFixed(4), snr: +(Lt[c.kp] - bg[c.k]).toFixed(1), on: +c.on.toFixed(1), broad: +c.broad.toFixed(2), decay: +c.decay.toFixed(2), weak: !!c.weak, virtual: !!c.virtual, echoOf: c.echoOf != null ? +at(c.echoOf).toFixed(4) : null, rescued: !!c.rescued })),
      env,
      interval,
      echo,
      echoDelay,
      duration: data.length / sr,
    };
  }

  /** 영상 파일의 소리를 모노로 꺼내기. 소리가 없거나 못 읽으면 null */
  async function decode(file, opts) {
    opts = opts || {};
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OAC || !file) return null;
    if (file.size > (opts.maxBytes || 350 * 1024 * 1024)) return null; // 너무 큰 파일은 휴대폰 메모리 때문에 건너뜀
    const readBuf = () => (file.arrayBuffer ? file.arrayBuffer() : new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = () => rej(fr.error);
      fr.readAsArrayBuffer(file);
    }));
    const work = (async () => {
      const buf = await readBuf();
      const ctx = new OAC(1, 2, 22050);
      const ab = await new Promise((res, rej) => {
        try {
          const p = ctx.decodeAudioData(buf, res, rej);
          if (p && p.then) p.then(res, rej);
        } catch (e) { rej(e); }
      });
      if (!ab || !ab.length) return null;
      const n = ab.length, ch = ab.numberOfChannels;
      const data = new Float32Array(n);
      for (let c = 0; c < ch; c++) {
        const d = ab.getChannelData(c);
        for (let i = 0; i < n; i++) data[i] += d[i] / ch;
      }
      // 완전히 조용한 소리(소리 끈 녹화)는 없는 것으로
      let peak = 0;
      for (let i = 0; i < n; i += 7) peak = Math.max(peak, Math.abs(data[i]));
      if (peak < 1e-4) return null;
      return { sr: ab.sampleRate, data, duration: ab.duration };
    })();
    const timeout = new Promise((res) => setTimeout(() => res(null), opts.timeoutMs || 25000));
    try { return await Promise.race([work, timeout]); } catch (e) { return null; }
  }

  HT.liftAudio = { decode, onsets };
})();
