/* 하프타임 자세 상담소 — audio.js
 * 효과음은 모두 WebAudio로 직접 합성한다(저작권 문제 없음, sound-rules 5번 방식).
 * 출처 기록: 작업/credits.csv · 앱 안 부모 화면 > 정보.
 * 소리마다 크기가 들쭉날쭉하지 않게, 모든 소리는 같은 마스터(컴프레서) 뒤에서 peak ≈ -6dBFS 근처로 맞췄다.
 *
 *   HT.audio.play('tap' | 'pop' | 'ding' | 'soft' | 'star' | 'fanfare' | 'rattle' | 'count' | 'whoosh' | 'snap' | 'unlock' | 'tick')
 *   HT.audio.setEnabled(bool) / HT.audio.enabled()
 */
(function () {
  'use strict';
  const HT = window.HT;
  let ctx = null;
  let master = null;
  let noiseBuf = null;

  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
    } catch (e) {
      return null;
    }
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -12;
    comp.knee.value = 8;
    comp.ratio.value = 4;
    comp.attack.value = 0.003;
    comp.release.value = 0.15;
    master = ctx.createGain();
    master.gain.value = 0.55;
    master.connect(comp);
    comp.connect(ctx.destination);
    const len = ctx.sampleRate * 1.2;
    noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return ctx;
  }

  // 첫 손가락 터치 때 오디오를 깨운다(브라우저 자동재생 규칙)
  function unlock() {
    const c = ensure();
    if (c && c.state === 'suspended') c.resume();
  }
  window.addEventListener('pointerdown', unlock, { passive: true });
  window.addEventListener('keydown', unlock);

  function tone(freq, t0, dur, opts) {
    opts = opts || {};
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = opts.type || 'sine';
    o.frequency.setValueAtTime(freq, t0);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, t0 + dur);
    const peak = opts.gain == null ? 0.5 : opts.gain;
    const a = opts.attack == null ? 0.006 : opts.attack;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(opts.dest || master);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }

  function noise(t0, dur, opts) {
    opts = opts || {};
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = opts.filter || 'bandpass';
    f.frequency.setValueAtTime(opts.freq || 1800, t0);
    if (opts.freqTo) f.frequency.exponentialRampToValueAtTime(opts.freqTo, t0 + dur);
    f.Q.value = opts.q || 0.8;
    const g = ctx.createGain();
    const peak = opts.gain == null ? 0.4 : opts.gain;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(peak, t0 + (opts.attack || 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f);
    f.connect(g);
    g.connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  const SOUNDS = {
    tap(t) { tone(880, t, 0.06, { type: 'triangle', gain: 0.25 }); },
    tick(t) { tone(1400, t, 0.035, { type: 'square', gain: 0.08 }); },
    count(t) { tone(1046, t, 0.09, { type: 'triangle', gain: 0.32 }); tone(1568, t + 0.01, 0.07, { gain: 0.12 }); },
    snap(t) { noise(t, 0.05, { freq: 3200, q: 2, gain: 0.3 }); tone(660, t, 0.08, { type: 'triangle', gain: 0.25 }); },
    ding(t) { // 제자리! 밝은 두 음
      tone(1046.5, t, 0.35, { type: 'sine', gain: 0.42 });
      tone(1568, t + 0.09, 0.5, { type: 'sine', gain: 0.36 });
      tone(3136, t + 0.09, 0.25, { type: 'sine', gain: 0.06 });
    },
    soft(t) { // 아쉬워요(겁주지 않는 부드러운 소리)
      tone(392, t, 0.16, { type: 'sine', gain: 0.32, to: 330 });
      tone(330, t + 0.13, 0.22, { type: 'sine', gain: 0.26, to: 294 });
    },
    star(t) {
      [1318.5, 1568, 2093, 2637].forEach((f, i) => tone(f, t + i * 0.055, 0.22, { type: 'triangle', gain: 0.18 }));
    },
    rattle(t) { // 상자 흔들기
      for (let i = 0; i < 5; i++) noise(t + i * 0.045, 0.04, { freq: 900 + Math.random() * 900, q: 3, gain: 0.32 });
      tone(180, t, 0.12, { type: 'sine', gain: 0.3, to: 120 });
    },
    unlock(t) { tone(784, t, 0.09, { type: 'triangle', gain: 0.3 }); tone(1175, t + 0.08, 0.16, { type: 'triangle', gain: 0.3 }); },
    whoosh(t) { noise(t, 0.38, { filter: 'bandpass', freq: 400, freqTo: 2600, q: 0.7, gain: 0.32, attack: 0.12 }); },
    pop(t) { // 선물 상자가 팡!
      tone(150, t, 0.22, { type: 'sine', gain: 0.75, to: 48 });
      noise(t, 0.16, { filter: 'highpass', freq: 1500, gain: 0.5 });
      noise(t + 0.02, 0.5, { filter: 'bandpass', freq: 6000, freqTo: 2500, q: 0.5, gain: 0.18 });
    },
    fanfare(t) {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, i) => tone(f, t + i * 0.11, 0.28, { type: 'triangle', gain: 0.3 }));
      [523.25, 659.25, 783.99, 1046.5].forEach((f) => tone(f, t + 0.48, 0.9, { type: 'triangle', gain: 0.17 }));
      tone(2093, t + 0.48, 0.7, { type: 'sine', gain: 0.07 });
    },
  };

  HT.audio = {
    enabled() { return HT.profile.get().sound !== false; },
    setEnabled(on) { HT.profile.set({ sound: !!on }); },
    play(name, delay) {
      if (!HT.audio.enabled()) return;
      const c = ensure();
      if (!c || !SOUNDS[name]) return;
      if (c.state === 'suspended') c.resume();
      try { SOUNDS[name](c.currentTime + 0.01 + (delay || 0)); } catch (e) { /* 소리 실패는 무시 */ }
    },
    list: Object.keys(SOUNDS),
  };
})();
