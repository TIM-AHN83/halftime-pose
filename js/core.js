/* 하프타임 자세 상담소 — core.js
 * 모든 모듈이 같이 쓰는 기반: 저장소, 이벤트, 기록(progress), 화면 이동(router), 아이콘, 작은 UI 도우미.
 * 전역 이름공간은 window.HT 하나만 쓴다. (ES 모듈 대신 classic script — 아티팩트 한 파일로 묶기 쉽게)
 *
 * 다른 모듈이 쓰는 약속(API)
 *   HT.h(tag, attrs, ...children)       요소 만들기
 *   HT.store.get/set/remove(key)          localStorage(try/catch, 실패하면 메모리)
 *   HT.idb.put/get/del(key)               사진 같은 큰 값(IndexedDB, 실패하면 메모리)
 *   HT.on/off/emit(name, data)            이벤트
 *   HT.stats.get()                        누적 기록
 *   HT.progress.record(evt)               기록 남기기 → 별 계산 → 'progress' 이벤트 → 선물 상자 점검
 *   HT.history.list(kind?)                최근 기록
 *   HT.screens.register(id, def)          화면 등록  def = { nav, mount(root, params), unmount() }
 *   HT.go(id, params)                     화면 이동 (#home #lift #tidy #gifts #parent)
 *   HT.icon(name, size?)                  선 아이콘 SVG 문자열
 *   HT.ui.toast(msg, opts)                짧은 알림
 *   HT.ui.sheet({title, body, actions})   아래에서 올라오는 시트(확인창 대신)
 */
(function () {
  'use strict';
  const HT = (window.HT = window.HT || {});
  HT.version = '2.3.0';
  HT.appName = '하프타임 자세 상담소';
  HT.appSub = '자세 상담소';
  HT.instagram = 'https://www.instagram.com/halftime.footballtalk/';

  /* ---------------- 작은 도우미 ---------------- */
  HT.$ = (sel, root) => (root || document).querySelector(sel);
  HT.$$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  HT.clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  HT.lerp = (a, b, t) => a + (b - a) * t;
  HT.sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  HT.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  HT.esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  HT.reducedMotion = () => {
    try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (e) { return false; }
  };
  HT.today = (d) => {
    d = d || new Date();
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
  };
  HT.fmtDate = (ts) => {
    const d = new Date(ts);
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  };
  HT.fmtTime = (ts) => {
    const d = new Date(ts);
    const h = d.getHours();
    return (h < 12 ? '오전 ' : '오후 ') + ((h % 12) || 12) + ':' + String(d.getMinutes()).padStart(2, '0');
  };

  /**
   * 요소 만들기. attrs: class, style(문자열/객체), on:{click:fn}, html(innerHTML), dataset 등
   * children: 문자열(텍스트), 노드, 배열, null(무시)
   */
  HT.h = function (tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const k in attrs) {
        const v = attrs[k];
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
        else if (k === 'html') el.innerHTML = v;
        else if (k === 'on') for (const ev in v) el.addEventListener(ev, v[ev]);
        else if (k === 'dataset') Object.assign(el.dataset, v);
        else if (k in el && typeof v !== 'string') el[k] = v;
        else el.setAttribute(k, v === true ? '' : v);
      }
    }
    const add = (c) => {
      if (c == null || c === false) return;
      if (Array.isArray(c)) c.forEach(add);
      else if (c instanceof Node) el.appendChild(c);
      else el.appendChild(document.createTextNode(String(c)));
    };
    children.forEach(add);
    return el;
  };

  /* ---------------- 저장소 ---------------- */
  const PREFIX = 'htc.';
  const mem = {};
  // 저장한 값과 돌려주는 값은 늘 복사본(메모리 대체 저장소에서 같은 객체를 나눠 쓰다 생기는 버그 방지)
  const copy = (v) => (v == null || typeof v !== 'object' ? v : JSON.parse(JSON.stringify(v)));
  HT.store = {
    get(key, fallback) {
      try {
        const raw = window.localStorage.getItem(PREFIX + key);
        if (raw == null) return key in mem ? copy(mem[key]) : fallback;
        return JSON.parse(raw);
      } catch (e) {
        return key in mem ? copy(mem[key]) : fallback;
      }
    },
    set(key, val) {
      mem[key] = copy(val);
      try { window.localStorage.setItem(PREFIX + key, JSON.stringify(val)); } catch (e) { /* 메모리만 */ }
      return val;
    },
    remove(key) {
      delete mem[key];
      try { window.localStorage.removeItem(PREFIX + key); } catch (e) {}
    },
    clearAll() {
      for (const k in mem) delete mem[k];
      try {
        const keys = [];
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i);
          if (k && k.indexOf(PREFIX) === 0) keys.push(k);
        }
        keys.forEach((k) => window.localStorage.removeItem(k));
      } catch (e) {}
      return HT.idb.clear();
    },
  };

  /* IndexedDB: 사진(데이터 URL)처럼 큰 값 */
  const idbMem = new Map();
  let dbPromise = null;
  function openDb() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open('htc', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('kv');
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
    return dbPromise;
  }
  function idbTx(mode, fn) {
    return openDb().then(
      (db) =>
        new Promise((resolve) => {
          if (!db) return resolve(undefined);
          try {
            const tx = db.transaction('kv', mode);
            const st = tx.objectStore('kv');
            const req = fn(st);
            tx.oncomplete = () => resolve(req && req.result);
            tx.onerror = () => resolve(undefined);
            tx.onabort = () => resolve(undefined);
          } catch (e) {
            resolve(undefined);
          }
        })
    );
  }
  HT.idb = {
    async put(key, value) {
      idbMem.set(key, value);
      await idbTx('readwrite', (st) => st.put(value, key));
      return value;
    },
    async get(key) {
      const v = await idbTx('readonly', (st) => st.get(key));
      if (v !== undefined) return v;
      return idbMem.get(key);
    },
    async del(key) {
      idbMem.delete(key);
      await idbTx('readwrite', (st) => st.delete(key));
    },
    async clear() {
      idbMem.clear();
      await idbTx('readwrite', (st) => st.clear());
    },
  };

  /* ---------------- 이벤트 ---------------- */
  const listeners = {};
  HT.on = (name, fn) => ((listeners[name] = listeners[name] || []).push(fn), fn);
  HT.off = (name, fn) => {
    const a = listeners[name];
    if (a) listeners[name] = a.filter((f) => f !== fn);
  };
  HT.emit = (name, data) => {
    (listeners[name] || []).slice().forEach((fn) => {
      try { fn(data); } catch (e) { console.error('[HT] listener error', name, e); }
    });
  };

  /* ---------------- 선수 정보 (이름·사진은 받지 않음) ---------------- */
  const DEFAULT_PROFILE = { number: 7, kit: 'navy', strongFoot: 'right', sound: true, age: 8, showTimer: false };
  HT.profile = {
    get() { return Object.assign({}, DEFAULT_PROFILE, HT.store.get('profile', {})); },
    set(patch) {
      const p = Object.assign(HT.profile.get(), patch);
      HT.store.set('profile', p);
      HT.emit('profile', p);
      return p;
    },
  };

  /* ---------------- 누적 기록 ---------------- */
  const DEFAULT_STATS = {
    stars: 0,
    liftBest: 0,        // 가장 긴 연속 리프팅
    liftWeakBest: 0,    // 약한 발만으로 연속
    liftSessions: 0,    // 리프팅 기록 저장 횟수
    liftBestScore: 0,   // 가장 높은 자세 점수
    liftTotal: 0,       // 모든 기록의 개수 합
    tidyClears: 0,      // 제자리 찾기 완료(그림+사진)
    tidyPhotoClears: 0, // 우리 집 사진으로 완료
    tidyStreak: 0,      // 정리한 날 연속
    tidyLastDay: '',
    activeDays: [],     // 무엇이든 한 날짜(최근 400개)
    stanceSessions: 0,  // 기본 자세 점검 횟수
    stanceBest: 0,      // 기본 자세 최고 점수(모든 방식)
    stanceBestBy: {},   // 방식별 최고 점수 {photo, hold, move, live}
  };
  HT.stats = {
    get() {
      const s = Object.assign({}, DEFAULT_STATS, HT.store.get('stats', {}));
      // 하루 넘게 정리를 쉬면 연속은 0으로 보인다(기록할 때 다시 1부터)
      if (s.tidyStreak && dayDiff(s.tidyLastDay, HT.today()) > 1) s.tidyStreak = 0;
      return s;
    },
    set(s) { HT.store.set('stats', s); HT.emit('stats', s); return s; },
  };

  HT.history = {
    list(kind) {
      const all = HT.store.get('history', []);
      return kind ? all.filter((e) => e.kind === kind) : all;
    },
    add(entry) {
      const all = HT.store.get('history', []);
      all.unshift(entry);
      HT.store.set('history', all.slice(0, 200));
    },
    get(id) { return HT.store.get('history', []).find((e) => e.id === id) || null; },
    remove(id) {
      HT.store.set('history', HT.store.get('history', []).filter((e) => e.id !== id));
      HT.emit('history');
    },
  };

  function dayDiff(a, b) {
    if (!a || !b) return Infinity;
    const da = new Date(a + 'T00:00:00');
    const db = new Date(b + 'T00:00:00');
    return Math.round((db - da) / 86400000);
  }

  /**
   * 기록 남기기. 모듈은 이것만 부르면 별·통계·선물 상자 점검이 따라온다.
   *  리프팅: { kind:'lift', count, weakCount, score, surfaces:{left,right,thigh,head,chest}, source:'demo'|'video'|'manual' }
   *  정리:   { kind:'tidy', mode:'sim'|'photo', level:'room', levelName:'내 방', stars:0~3, perfect:bool, items:n, seconds }
   *  자세:   { kind:'stance', drill:'photo'|'hold'|'move'|'live', score, metrics:{…}, view:'side'|'front', keyframe:{pose, aspect}, source:'photo'|'video'|'live' }
 *  별:     { kind:'stars', n, reason }
   * 돌려주는 값: { starsGained, newBest, stats }
   */
  HT.progress = {
    record(evt) {
      const s = HT.stats.get();
      // 시범 선수·예시 사진은 우리 아이 기록이 아니므로 별·통계·선물 상자에 넣지 않는다
      if (evt && (evt.source === 'demo' || evt.example)) {
        return { starsGained: 0, newBest: false, stats: s, evt, ignored: true };
      }
      const day = HT.today();
      let starsGained = 0;
      let newBest = false;

      if (evt.kind === 'lift') {
        const count = Math.max(0, Math.round(evt.count || 0));
        const weak = Math.max(0, Math.round(evt.weakCount || 0));
        const score = Math.max(0, Math.round(evt.score || 0));
        s.liftSessions += 1;
        s.liftTotal += count;
        if (count > s.liftBest) { s.liftBest = count; newBest = true; }
        if (weak > s.liftWeakBest) s.liftWeakBest = weak;
        if (score > s.liftBestScore) s.liftBestScore = score;
        starsGained = evt.stars != null ? evt.stars : 1 + (newBest ? 2 : 0) + Math.min(5, Math.floor(count / 10));
      } else if (evt.kind === 'tidy') {
        s.tidyClears += 1;
        // 예시 사진으로 끝낸 것은 '우리 방 정리(사진)' 상자에 넣지 않는다(정리 횟수에는 들어감)
        if (evt.mode === 'photo' && !evt.example) s.tidyPhotoClears += 1;
        const gap = dayDiff(s.tidyLastDay, day);
        if (gap === 0) { /* 같은 날: 연속 유지 */ }
        else if (gap === 1) s.tidyStreak += 1;
        else s.tidyStreak = 1;
        s.tidyLastDay = day;
        starsGained = evt.stars != null ? evt.stars + (evt.mode === 'photo' && !evt.example ? 2 : 0) : 2;
      } else if (evt.kind === 'stance') {
        const score = Math.max(0, Math.round(evt.score || 0));
        s.stanceSessions += 1;
        if (score > s.stanceBest) { s.stanceBest = score; newBest = true; }
        const by = Object.assign({}, s.stanceBestBy);
        const key = evt.drill || 'photo';
        if (score > (by[key] || 0)) by[key] = score;
        s.stanceBestBy = by;
        starsGained = evt.stars != null ? evt.stars : 1 + (newBest ? 2 : 0);
      } else if (evt.kind === 'stars') {
        starsGained = evt.n || 0;
      }

      s.stars += starsGained;
      if (s.activeDays.indexOf(day) < 0) s.activeDays = [day].concat(s.activeDays).slice(0, 400);
      HT.stats.set(s);

      if (evt.kind !== 'stars') {
        HT.history.add(Object.assign({ id: HT.uid(), ts: Date.now(), starsGained, newBest }, evt));
      }
      const result = { starsGained, newBest, stats: s, evt };
      HT.emit('progress', result);
      return result;
    },
  };

  /* ---------------- 화면 이동 ---------------- */
  const screens = {};
  let current = null;
  let currentId = null;
  let pendingParams = null;
  HT.screens = {
    register(id, def) { screens[id] = def; },
    get(id) { return screens[id]; },
    currentId() { return currentId; },
  };
  HT.go = function (id, params) {
    pendingParams = params || null;
    if (location.hash === '#' + id) render(id);
    else location.hash = id;
  };
  function render(id) {
    if (!screens[id]) id = 'home';
    const root = HT.$('#screen');
    if (!root) return;
    if (current && current.unmount) {
      try { current.unmount(); } catch (e) { console.error(e); }
    }
    root.innerHTML = '';
    root.scrollTop = 0;
    // 화면이 바뀌면 열려 있던 시트를 닫는다(뒤로 가기 때 아래 화면만 바뀌는 일 방지)
    const ov = HT.$('#overlay-root');
    if (ov) ov.innerHTML = '';
    window.scrollTo(0, 0);
    current = screens[id];
    currentId = id;
    HT.$$('.tabbar [data-nav]').forEach((b) => {
      const on = b.dataset.nav === (current.nav || id);
      b.classList.toggle('on', on);
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    const params = pendingParams;
    pendingParams = null;
    try {
      current.mount(root, params || {});
    } catch (e) {
      console.error('[HT] mount error', id, e);
      root.appendChild(HT.h('div', { class: 'card' }, HT.h('h2', null, '화면을 열지 못했어요'), HT.h('p', { class: 'muted' }, String(e && e.message))));
    }
    HT.emit('screen', id);
  }
  HT.startRouter = function () {
    window.addEventListener('hashchange', () => render((location.hash || '#home').slice(1)));
    render((location.hash || '#home').slice(1));
  };

  /* ---------------- 아이콘 (같은 굵기 선 아이콘) ---------------- */
  const P = {
    home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-5h4v5"/>',
    ball: '<circle cx="12" cy="12" r="9"/><path d="m12 7.2 4 2.9-1.5 4.7h-5L8 10.1z"/><path d="M12 3v4.2M16 10.1l4.3-1.4M14.5 14.8l2.6 3.7M9.5 14.8l-2.6 3.7M8 10.1 3.7 8.7"/>',
    tidy: '<path d="M4 10h16v10H4z"/><path d="M2.5 10 5 5h14l2.5 5"/><path d="M9.5 14h5"/>',
    gift: '<rect x="3.5" y="9" width="17" height="11.5" rx="1.5"/><path d="M2.5 9h19V6.5h-19z"/><path d="M12 6.5v14"/><path d="M12 6.5C10.5 3 7 3 7 5s3 1.5 5 1.5c2 0 5 .5 5-1.5s-3.5-2-5 1.5"/>',
    parent: '<circle cx="9" cy="7.5" r="3"/><path d="M3.5 20c0-3.6 2.5-6 5.5-6s5.5 2.4 5.5 6"/><circle cx="17" cy="10" r="2.2"/><path d="M15 20c.2-2.6 1.3-4.3 3.3-4.3 1.6 0 2.5 1 2.9 2.6"/>',
    star: '<path d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
    unlock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 7.6-1.8"/>',
    camera: '<path d="M4 7.5h3.5L9 5h6l1.5 2.5H20v12H4z"/><circle cx="12" cy="13.2" r="3.6"/>',
    video: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10.5 5-3v9l-5-3z"/>',
    upload: '<path d="M12 15.5V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/><path d="M4 15v4.5h16V15"/>',
    play: '<path d="M7 4.5v15l12-7.5z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    check: '<path d="m4.5 12.5 4.5 4.5 10.5-10.5"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4v4.5H15"/>',
    back: '<path d="M15 5 8 12l7 7"/>',
    next: '<path d="m9 5 7 7-7 7"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    minus: '<path d="M5 12h14"/>',
    trash: '<path d="M4.5 7h15"/><path d="M9.5 7V4.5h5V7"/><path d="M6.5 7l1 13h9l1-13"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3 5.5 5.5"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.3v.2"/>',
    soundOn: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.5 4.5 0 0 1 0 6"/><path d="M18 6.5a8 8 0 0 1 0 11"/>',
    soundOff: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="m16 9.5 5 5M21 9.5l-5 5"/>',
    bulb: '<path d="M9 17.5h6"/><path d="M10 20.5h4"/><path d="M8.2 14.5A6 6 0 1 1 15.8 14.5c-.8.7-1.3 1.6-1.3 3H9.5c0-1.4-.5-2.3-1.3-3z"/>',
    trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H4.5c0 3 1.5 4.5 3.7 4.8M16 6h3.5c0 3-1.5 4.5-3.7 4.8"/><path d="M12 13v4M8.5 20.5h7M9.5 17h5v3.5h-5z"/>',
    flame: '<path d="M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-3.5 2.6-5.6 3.6-8.8 2.3 1.3 3.2 3.4 3.2 5 1-.5 1.8-1.7 2-3.1 2 1.7 4.2 4.3 4.2 7C18.5 18.4 15.9 21 12 21z"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="3"/>',
    shirt: '<path d="M8.5 3.5 4 6l-1.5 4.5 3.5 1.2V20.5h12V11.7l3.5-1.2L20 6l-4.5-2.5c-.6 1.6-2 2.5-3.5 2.5s-2.9-.9-3.5-2.5z"/>',
    bag: '<path d="M5 8h14l-1 12.5H6z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
    chart: '<path d="M4 4v16h16"/><path d="m7.5 14.5 3.5-4 3 2.5 4.5-6"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
    sparkle: '<path d="M12 3v5M12 16v5M3 12h5M16 12h5"/><path d="m6 6 2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
    shield: '<path d="M12 3 4.5 6v5.5c0 4.5 3.2 8.2 7.5 9.5 4.3-1.3 7.5-5 7.5-9.5V6z"/><path d="m8.8 12 2.3 2.3 4.2-4.3"/>',
    stance: '<circle cx="12.5" cy="4.2" r="2"/><path d="M11.5 7.5 9 12.5l3.5 1.5"/><path d="M11.5 7.5l3 4 3 .5"/><path d="M9 12.5 6 15.5l1.5 4.5"/><path d="M12.5 14 15.5 16l-1 4"/><path d="M4.5 21h15"/>',
    camera2: '<path d="M3 8h3l1.5-2.5h9L18 8h3v11H3z"/><circle cx="12" cy="13.5" r="3.5"/><path d="M12 3v1.5"/>',
    live: '<circle cx="12" cy="12" r="3"/><path d="M6.3 6.3a8 8 0 0 0 0 11.4M17.7 6.3a8 8 0 0 1 0 11.4"/><path d="M8.8 8.8a4.5 4.5 0 0 0 0 6.4M15.2 8.8a4.5 4.5 0 0 1 0 6.4"/>',
    share: '<circle cx="18" cy="5.5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="18.5" r="2.5"/><path d="m8.2 10.8 7.6-4M8.2 13.2l7.6 4"/>',
    book: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5"/>',
    footprint: '<path d="M8 3.5c2 0 3 2 3 4.5s-.7 5-2.7 5S6 10.8 6 8.3 6.2 3.5 8 3.5z"/><path d="M7 15.5h3.2v2.2a1.6 1.6 0 0 1-3.2 0z"/><path d="M16 7.5c1.8 0 2.4 2.8 2.4 5.3s-1.1 4.3-3 4.3-2.5-2.2-2.5-4.7.9-4.9 3.1-4.9z"/><path d="M13.6 19h3.2v1a1.6 1.6 0 0 1-3.2 0z"/>',
  };
  HT.icon = function (name, size) {
    const s = size || 22;
    return (
      '<svg class="ic" width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (P[name] || P.info) +
      '</svg>'
    );
  };
  HT.iconEl = (name, size) => HT.h('span', { class: 'ic-wrap', html: HT.icon(name, size) });

  /* ---------------- 작은 UI ---------------- */
  HT.ui = {};
  let toastTimer = null;
  HT.ui.toast = function (msg, opts) {
    opts = opts || {};
    const el = HT.$('#toast');
    if (!el) return;
    el.innerHTML = '';
    el.className = 'toast show' + (opts.tone ? ' ' + opts.tone : '');
    el.appendChild(HT.h('span', null, msg));
    if (opts.action) {
      el.appendChild(
        HT.h('button', { class: 'toast-btn', type: 'button', on: { click: () => { hide(); opts.action.fn(); } } }, opts.action.label)
      );
    }
    function hide() { el.className = 'toast'; }
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hide, opts.ms || 2600);
  };

  /** 아래에서 올라오는 시트. actions: [{label, kind:'primary'|'accent'|'secondary'|'danger', fn}] — fn이 false를 돌려주면 닫지 않음 */
  HT.ui.sheet = function (o) {
    const root = HT.$('#overlay-root');
    const veil = HT.h('div', { class: 'veil', on: { click: (e) => { if (e.target === veil && o.dismiss !== false) close(); } } });
    const sheet = HT.h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': o.title || '' });
    if (o.title) sheet.appendChild(HT.h('h2', { class: 'sheet-title' }, o.title));
    if (o.body) sheet.appendChild(typeof o.body === 'string' ? HT.h('div', { class: 'sheet-body', html: o.body }) : o.body);
    if (o.actions && o.actions.length) {
      const row = HT.h('div', { class: 'sheet-actions' });
      o.actions.forEach((a) => {
        row.appendChild(
          HT.h('button', {
            class: 'btn btn-' + (a.kind || 'secondary'),
            type: 'button',
            on: { click: () => { if (closed) return; const r = a.fn ? a.fn() : undefined; if (r !== false) close(); } },
          }, a.label)
        );
      });
      sheet.appendChild(row);
    }
    veil.appendChild(sheet);
    root.appendChild(veil);
    requestAnimationFrame(() => veil.classList.add('show'));
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      veil.style.pointerEvents = 'none';
      veil.classList.remove('show');
      setTimeout(() => veil.remove(), 220);
      if (o.onClose) o.onClose();
    }
    return { close, el: sheet };
  };

  /** 화면 머리: 제목 + (뒤로) + (오른쪽 버튼 하나, 예: 공유) */
  HT.ui.head = function (title, sub, backTo, extra) {
    return HT.h('div', { class: 'screen-head' },
      backTo ? HT.h('button', { class: 'icon-btn', type: 'button', 'aria-label': '뒤로', html: HT.icon('back'), on: { click: () => (typeof backTo === 'function' ? backTo() : HT.go(backTo)) } }) : null,
      HT.h('div', { class: 'screen-head-text' }, HT.h('h1', null, title), sub ? HT.h('p', { class: 'muted' }, sub) : null),
      extra ? HT.h('div', { class: 'screen-head-extra' }, extra) : null
    );
  };
  /** 모든 화면 끝 작은 글씨(참고값 안내) */
  HT.ui.footnote = function (more) {
    return HT.h('p', { class: 'footnote' }, '휴대폰 카메라로 추정한 참고값이에요. 진단이 아니에요.' + (more ? ' ' + more : ''));
  };
  /** 접힌 줄: 아이콘 + 굵은 글자 (+배지) + 아래 화살표. 펼치면 body */
  HT.ui.fold = function (icon, title, body, o) {
    o = o || {};
    return HT.h('details', { class: 'fold' + (o.cls ? ' ' + o.cls : ''), open: o.open ? '' : null },
      HT.h('summary', null,
        HT.h('span', { class: 'ic-wrap fold-ic', html: HT.icon(icon, 20) }),
        HT.h('span', { class: 'grow' }, title),
        o.badge ? HT.h('span', { class: 'badge soft' }, o.badge) : null,
        HT.h('span', { class: 'ic-wrap chev', html: HT.icon('next', 18) })),
      HT.h('div', { class: 'fold-body' }, body));
  };
  /** 연습 탭 맨 위 전환: 기본 자세 | 리프팅 */
  HT.ui.practiceSwitch = function (active) {
    return HT.h('div', { class: 'seg practice-seg', role: 'tablist', 'aria-label': '연습 고르기' },
      [['stance', '기본 자세'], ['lift', '리프팅']].map(([id, label]) => HT.h('button', {
        type: 'button', role: 'tab', 'aria-selected': String(active === id), class: active === id ? 'on' : '',
        on: { click: () => { if (active === id) return; HT.audio.play('tap'); HT.go(id); } },
      }, label)));
  };

  /** 진행 막대 */
  HT.ui.progress = function (cur, target, label) {
    const pct = target > 0 ? HT.clamp(cur / target, 0, 1) : 0;
    return HT.h('div', { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(target), 'aria-valuenow': String(Math.min(cur, target)), 'aria-label': label || '' },
      HT.h('div', { class: 'progress-fill', style: { width: (pct * 100).toFixed(1) + '%' } })
    );
  };

  /** 숫자 늘어나는 애니메이션 */
  HT.ui.countUp = function (el, to, ms) {
    const from = Number(el.textContent) || 0;
    if (HT.reducedMotion() || from === to) { el.textContent = to; return; }
    const t0 = performance.now();
    ms = ms || 700;
    (function step(t) {
      const k = HT.clamp((t - t0) / ms, 0, 1);
      const e = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(from + (to - from) * e);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  };

  /** 파일 고르기(사진·영상). capture: 'environment'면 휴대폰에서 카메라가 바로 열림 */
  HT.ui.pickFile = function (accept, capture) {
    return new Promise((resolve) => {
      const inp = HT.h('input', { type: 'file', accept: accept, style: 'position:fixed;left:-9999px;opacity:0' });
      if (capture) inp.setAttribute('capture', capture);
      let done = false;
      const finish = (f) => { if (done) return; done = true; resolve(f); inp.remove(); };
      inp.addEventListener('change', () => finish(inp.files && inp.files[0] ? inp.files[0] : null));
      inp.addEventListener('cancel', () => finish(null));
      document.body.appendChild(inp);
      inp.click();
    });
  };

  /** 이미지 파일 → 줄인 데이터 URL (긴 변 maxSide) */
  HT.ui.fileToImage = function (file, maxSide) {
    maxSide = maxSide || 1280;
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const sc = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * sc);
        c.height = Math.round(img.naturalHeight * sc);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        resolve(c.toDataURL('image/jpeg', 0.86));
      };
      img.onerror = (e) => { URL.revokeObjectURL(url); reject(e); };
      img.src = url;
    });
  };

  HT.loadImage = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
})();
