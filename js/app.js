/* 하프타임 자세 상담소 — app.js (시작)
 * 탭바(홈·연습·내 기록)·위쪽 소리·(i) 안내 버튼을 붙이고 화면 이동을 시작한다.
 * 2026-12-08 A+C 디자인: '연습한 날'은 홈 숫자 줄로, 안내는 탭에서 빼서 위쪽 (i)로 옮김.
 */
(function () {
  'use strict';
  const HT = window.HT;

  function paintStatic() {
    HT.$$('[data-ic]').forEach((el) => (el.innerHTML = HT.icon(el.dataset.ic, 24)));
    paintSound();
  }
  function paintSound() {
    const b = HT.$('#sound-btn');
    if (!b) return;
    const on = HT.audio.enabled();
    b.innerHTML = HT.icon(on ? 'soundOn' : 'soundOff', 22);
    b.setAttribute('aria-label', on ? '소리 끄기' : '소리 켜기');
    b.setAttribute('aria-pressed', on ? 'false' : 'true');
  }
  function paintInfo(id) {
    const b = HT.$('#info-btn');
    if (!b) return;
    const on = id === 'more';
    b.classList.toggle('on', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }

  function boot() {
    paintStatic();
    HT.$$('.tabbar [data-nav]').forEach((b) => b.addEventListener('click', () => { HT.audio.play('tap'); HT.go(b.dataset.nav); }));
    // 로고 링크는 주소 이동 대신 화면 이동으로(아티팩트 틀 안에서 페이지가 바뀌지 않게)
    const wm = HT.$('.wordmark');
    if (wm) wm.addEventListener('click', (e) => { e.preventDefault(); HT.go('home'); });
    HT.$('#sound-btn').addEventListener('click', () => {
      HT.audio.setEnabled(!HT.audio.enabled());
      paintSound();
      HT.audio.play('tap');
    });
    HT.$('#info-btn').addEventListener('click', () => { HT.audio.play('tap'); HT.go('more'); });
    HT.on('profile', paintSound);
    HT.on('screen', paintInfo); // live-mode 는 stance 화면이 닫힐 때(stopAll) 스스로 지운다
    HT.startRouter();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
