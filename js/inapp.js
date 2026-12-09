/* 하프타임 자세 상담소 — inapp.js
 * 인스타그램·페이스북·카카오톡·네이버 등 앱 안 브라우저로 들어오면 카메라 허용·이미지 저장이 막히는 경우가 많다.
 * 그럴 때 화면 맨 위에 "다른 브라우저로 열기" 안내 띠를 보여 준다. 닫으면 이번 방문 동안 다시 안 보인다.
 *   HT.inApp            → 'instagram' | 'facebook' | 'kakao' | 'naver' | 'line' | null
 *   HT.inAppHint()      → 카메라·저장이 안 될 때 보여 줄 한 문장
 */
(function () {
  'use strict';
  const HT = window.HT;
  const ua = (navigator.userAgent || '');
  let kind = null;
  if (/Instagram/i.test(ua)) kind = 'instagram';
  else if (/FBAN|FBAV|FB_IAB/i.test(ua)) kind = 'facebook';
  else if (/KAKAOTALK/i.test(ua)) kind = 'kakao';
  else if (/NAVER\(inapp|NAVER/i.test(ua) && /inapp/i.test(ua)) kind = 'naver';
  else if (/\bLine\//i.test(ua)) kind = 'line';
  HT.inApp = kind;

  const NAME = { instagram: '인스타그램', facebook: '페이스북', kakao: '카카오톡', naver: '네이버', line: '라인' };
  HT.inAppHint = function () {
    if (!kind) return '';
    return kind === 'kakao'
      ? '카카오톡 안에서는 카메라·저장이 막힐 수 있어요. 오른쪽 아래 ⋯(또는 위 ⋮)를 눌러 "다른 브라우저로 열기"를 골라 주세요.'
      : NAME[kind] + ' 앱 안에서는 카메라·저장이 막힐 수 있어요. 오른쪽 위 ⋯를 눌러 "외부 브라우저로 열기"(또는 Safari·Chrome으로 열기)를 골라 주세요.';
  };

  function show() {
    if (!kind) return;
    try { if (sessionStorage.getItem('htc.inappClosed')) return; } catch (e) {}
    const app = document.getElementById('app');
    if (!app || document.querySelector('.inapp-bar')) return;
    const bar = HT.h('div', { class: 'inapp-bar', role: 'note' },
      HT.h('span', { class: 'ic-wrap', html: HT.icon('info', 20) }),
      HT.h('p', null, HT.inAppHint()),
      HT.h('button', { class: 'icon-btn', type: 'button', 'aria-label': '안내 닫기', html: HT.icon('x', 20), on: { click: () => { bar.remove(); try { sessionStorage.setItem('htc.inappClosed', '1'); } catch (e) {} } } }));
    app.insertBefore(bar, app.firstChild);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show);
  else show();
})();
