/* 하프타임 자세 상담소 — fx.js  (화면 효과)
 *   HT.fx.confetti({x, y, count, spread, power})   종이 꽃가루 (x,y는 화면 px, 없으면 가운데)
 *   HT.fx.burst(x, y)                               작은 반짝 터짐
 *   HT.fx.circle(target, opts) → Promise            손으로 그린 듯한 동그라미(○). target = 요소 또는 {x,y,w,h}(화면 px)
 *        opts: { color:'good'|'orange'|'navy', width, duration, pad, keep:true(남겨 두기), container }
 *   HT.fx.cross(target, opts)                       부드러운 × 표시(잠깐)
 *   HT.fx.floatText(x, y, text, tone)               위로 떠오르는 글자(+1 같은)
 *   HT.fx.starsTo(fromX, fromY, n)                  별이 위쪽 별 개수로 날아감
 *   HT.fx.shake(el)                                 흔들기
 */
(function () {
  'use strict';
  const HT = window.HT;
  const COLORS = ['#26335B', '#F2A446', '#B77E48', '#FAF3E4', '#38A86B', '#3A4A7A'];
  let canvas, cx, parts = [], running = false;

  function ensureCanvas() {
    if (canvas) return;
    canvas = document.getElementById('fx-canvas');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.id = 'fx-canvas';
      document.body.appendChild(canvas);
    }
    cx = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
  }
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    canvas.style.width = window.innerWidth + 'px';
    canvas.style.height = window.innerHeight + 'px';
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  let lastT = 0;
  function loop() {
    running = true;
    cx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    const now = performance.now();
    // 실제 흐른 시간으로 움직인다(120Hz 화면에서 두 배로 빨라지지 않게)
    const dt = HT.clamp((now - (lastT || now - 16.7)) / 1000, 0.004, 0.05);
    const k60 = dt * 60;
    lastT = now;
    parts = parts.filter((p) => now - p.t0 < p.life);
    for (const p of parts) {
      p.vy += p.g * dt;
      const dragK = Math.pow(p.drag, k60);
      p.vx *= dragK;
      p.vy *= dragK;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      const k = (now - p.t0) / p.life;
      const alpha = k > 0.75 ? (1 - k) / 0.25 : 1;
      cx.save();
      cx.globalAlpha = Math.max(0, alpha);
      cx.translate(p.x, p.y);
      cx.rotate(p.rot);
      cx.fillStyle = p.color;
      if (p.shape === 'rect') {
        const w = p.size, hgt = p.size * 0.55 * Math.abs(Math.cos(p.rot * 1.7));
        cx.fillRect(-w / 2, -hgt / 2, w, Math.max(1, hgt));
      } else if (p.shape === 'star') {
        drawStar(cx, 0, 0, p.size, p.color);
      } else {
        cx.beginPath();
        cx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        cx.fill();
      }
      cx.restore();
    }
    if (parts.length) requestAnimationFrame(loop);
    else { running = false; lastT = 0; cx.clearRect(0, 0, window.innerWidth, window.innerHeight); }
  }
  function drawStar(c, x, y, r, color) {
    c.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5;
      const rr = i % 2 ? r * 0.45 : r;
      c.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    c.closePath();
    c.fillStyle = color;
    c.fill();
  }
  function kick() { if (!running) { running = true; lastT = 0; requestAnimationFrame(loop); } }

  HT.fx = {};
  HT.fx.confetti = function (o) {
    o = o || {};
    ensureCanvas();
    const x = o.x != null ? o.x : window.innerWidth / 2;
    const y = o.y != null ? o.y : window.innerHeight * 0.45;
    const n = HT.reducedMotion() ? 18 : o.count || 120;
    const power = o.power || 900;
    const spread = o.spread || Math.PI * 2;
    const base = o.angle != null ? o.angle : -Math.PI / 2;
    for (let i = 0; i < n; i++) {
      const a = base + (Math.random() - 0.5) * spread;
      const sp = power * (0.35 + Math.random() * 0.75);
      parts.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        g: 1500,
        drag: 0.965,
        rot: Math.random() * 6,
        vr: (Math.random() - 0.5) * 14,
        size: 7 + Math.random() * 8,
        color: COLORS[(Math.random() * COLORS.length) | 0],
        shape: Math.random() < 0.7 ? 'rect' : Math.random() < 0.5 ? 'dot' : 'star',
        t0: performance.now(),
        life: 1800 + Math.random() * 1400,
      });
    }
    kick();
  };
  HT.fx.burst = function (x, y, color) {
    ensureCanvas();
    const n = HT.reducedMotion() ? 6 : 16;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = 220 + Math.random() * 160;
      parts.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 300, drag: 0.9, rot: 0, vr: 0,
        size: 5 + Math.random() * 4, color: color || (i % 2 ? '#F2A446' : '#38A86B'),
        shape: i % 3 === 0 ? 'star' : 'dot', t0: performance.now(), life: 650,
      });
    }
    kick();
  };

  /* ---- 손으로 그린 동그라미 ---- */
  const TONE = { good: '#38A86B', orange: '#F2A446', navy: '#26335B', alert: '#E0533D' };
  function rectOf(target) {
    if (target && target.getBoundingClientRect) {
      const r = target.getBoundingClientRect();
      return { x: r.left, y: r.top, w: r.width, h: r.height };
    }
    return target;
  }
  function wobblyEllipsePath(w, h, seed) {
    // 시작점에서 한 바퀴 조금 넘게 돌아 겹치는 손글씨 느낌
    const cxp = w / 2, cyp = h / 2;
    const rx = w / 2, ry = h / 2;
    let rnd = seed || 1;
    const rand = () => ((rnd = (rnd * 9301 + 49297) % 233280) / 233280);
    const pts = [];
    const turns = 1.12;
    const steps = 44;
    const start = -Math.PI * 0.62;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = start + t * Math.PI * 2 * turns;
      const wob = 1 + (rand() - 0.5) * 0.05 + (t > 1 / turns ? 0.06 * (t - 1 / turns) * 8 : 0) * 0.3;
      pts.push([cxp + Math.cos(a) * rx * wob, cyp + Math.sin(a) * ry * wob]);
    }
    let d = 'M' + pts[0][0].toFixed(1) + ' ' + pts[0][1].toFixed(1);
    for (let i = 1; i < pts.length - 1; i++) {
      const mx = (pts[i][0] + pts[i + 1][0]) / 2;
      const my = (pts[i][1] + pts[i + 1][1]) / 2;
      d += ' Q' + pts[i][0].toFixed(1) + ' ' + pts[i][1].toFixed(1) + ' ' + mx.toFixed(1) + ' ' + my.toFixed(1);
    }
    return d;
  }
  /**
   * container를 주면 그 안에 절대 위치로 붙는다(스크롤해도 따라감). 없으면 화면 위 고정 레이어.
   * target이 {x,y,w,h}이고 container가 있으면 좌표는 container 기준.
   */
  HT.fx.circle = function (target, o) {
    o = o || {};
    const pad = o.pad == null ? 10 : o.pad;
    let r = rectOf(target);
    let host = o.container;
    if (host && target && target.getBoundingClientRect) {
      const hr = host.getBoundingClientRect();
      r = { x: r.x - hr.left + host.scrollLeft, y: r.y - hr.top + host.scrollTop, w: r.w, h: r.h };
    }
    if (!host) host = ensureLayer();
    const w = r.w + pad * 2, h = r.h + pad * 2;
    const stroke = o.width || Math.max(4, Math.min(12, Math.min(w, h) * 0.06));
    const svgNS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'fx-circle');
    svg.setAttribute('width', w + stroke * 2);
    svg.setAttribute('height', h + stroke * 2);
    svg.setAttribute('viewBox', [-stroke, -stroke, w + stroke * 2, h + stroke * 2].join(' '));
    svg.style.left = (r.x - pad - stroke) + 'px';
    svg.style.top = (r.y - pad - stroke) + 'px';
    const path = document.createElementNS(svgNS, 'path');
    path.setAttribute('d', wobblyEllipsePath(w, h, o.seed || ((Math.random() * 1000) | 0) + 7));
    path.setAttribute('fill', 'none');
    path.setAttribute('stroke', TONE[o.color] || o.color || TONE.good);
    path.setAttribute('stroke-width', stroke);
    path.setAttribute('stroke-linecap', 'round');
    svg.appendChild(path);
    host.appendChild(svg);
    const len = path.getTotalLength();
    const dur = HT.reducedMotion() ? 1 : o.duration || 520;
    path.style.strokeDasharray = len + ' ' + len;
    path.style.strokeDashoffset = len;
    path.getBoundingClientRect();
    path.style.transition = 'stroke-dashoffset ' + dur + 'ms cubic-bezier(.55,.1,.35,1)';
    requestAnimationFrame(() => (path.style.strokeDashoffset = '0'));
    return new Promise((resolve) => {
      setTimeout(() => {
        if (!o.keep) {
          svg.style.transition = 'opacity .4s';
          svg.style.opacity = '0';
          setTimeout(() => svg.remove(), 450);
        }
        resolve(svg);
      }, dur + (o.hold || 0));
    });
  };
  HT.fx.cross = function (target, o) {
    o = o || {};
    let r = rectOf(target);
    const host = ensureLayer();
    const s = Math.min(r.w, r.h) * 0.6;
    const el = document.createElement('div');
    el.className = 'fx-cross';
    el.style.left = r.x + r.w / 2 - s / 2 + 'px';
    el.style.top = r.y + r.h / 2 - s / 2 + 'px';
    el.style.width = el.style.height = s + 'px';
    el.innerHTML = HT.icon('x', s);
    host.appendChild(el);
    setTimeout(() => el.remove(), o.ms || 700);
  };
  let layer = null;
  function ensureLayer() {
    if (layer && document.body.contains(layer)) return layer;
    layer = document.createElement('div');
    layer.className = 'fx-layer';
    document.body.appendChild(layer);
    return layer;
  }
  HT.fx.clearLayer = () => { if (layer) layer.innerHTML = ''; };

  HT.fx.floatText = function (x, y, text, tone) {
    const host = ensureLayer();
    const el = document.createElement('div');
    el.className = 'fx-float ' + (tone || '');
    el.textContent = text;
    el.style.left = x + 'px';
    el.style.top = y + 'px';
    host.appendChild(el);
    setTimeout(() => el.remove(), 1100);
  };

  HT.fx.starsTo = function (fromX, fromY, n) {
    const target = document.querySelector('[data-star-target]');
    if (!target) return;
    const tr = target.getBoundingClientRect();
    const host = ensureLayer();
    const count = Math.min(n || 1, 8);
    for (let i = 0; i < count; i++) {
      const el = document.createElement('div');
      el.className = 'fx-star';
      el.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="m12 2.5 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 16.8l-5.6 2.9 1.1-6.2L3 9.1l6.2-.9z" fill="#F2A446" stroke="#26335B" stroke-width="1.4" stroke-linejoin="round"/></svg>';
      el.style.left = fromX - 13 + 'px';
      el.style.top = fromY - 13 + 'px';
      host.appendChild(el);
      const dx = tr.left + tr.width / 2 - fromX;
      const dy = tr.top + tr.height / 2 - fromY;
      const delay = i * 90;
      const anim = el.animate(
        [
          { transform: 'translate(0,0) scale(.6)', opacity: 0 },
          { transform: 'translate(' + ((Math.random() - 0.5) * 80) + 'px,' + (-40 - Math.random() * 40) + 'px) scale(1.15)', opacity: 1, offset: 0.35 },
          { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.5)', opacity: 0.9 },
        ],
        { duration: 900, delay, easing: 'cubic-bezier(.5,0,.4,1)', fill: 'forwards' }
      );
      anim.onfinish = () => {
        el.remove();
        target.classList.remove('bump');
        void target.offsetWidth;
        target.classList.add('bump');
      };
    }
  };

  HT.fx.shake = function (el) {
    if (!el) return;
    el.classList.remove('shake');
    void el.offsetWidth;
    el.classList.add('shake');
    setTimeout(() => el.classList.remove('shake'), 520);
  };
})();
