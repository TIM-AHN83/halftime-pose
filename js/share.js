/* 하프타임 자세 상담소 — share.js  (결과 카드 만들기·공유)
 * 아이 사진·영상은 카드에 넣지 않는다. 몸 점(뼈대) 그림과 숫자만 들어간다.
 *
 *   HT.share.result({
 *     kind: 'stance' | 'lift',
 *     title: '기본 자세 점검',          // 카드 맨 위 제목
 *     big: '82', bigUnit: '점',          // 가장 큰 숫자
 *     bigLabel: '기본 자세 점수',
 *     chips: ['무릎 128°', '상체 34°'],  // 작은 숫자 칩(최대 3)
 *     lines: ['잘했어요: 무릎을 잘 굽혔어요', '다음 목표: 허리를 곧게'], // 최대 3줄
 *     pose: [33 x {x,y,v}] | null,       // 정규화 좌표(0~1)
 *     aspect: 0.5625,                    // 원본 가로/세로 비 (세로 영상 9:16이면 0.5625)
 *     marks: {25:'good', 26:'warn'},     // 강조할 관절
 *     ball: {x,y} | null,
 *   })  → 시트를 띄우고 카드 그림을 보여 준다(공유·저장·글 복사)
 *   HT.share.render(opts) → Promise<canvas>   카드만 만들기(시험·미리보기용)
 */
(function () {
  'use strict';
  const HT = window.HT;
  const h = HT.h;
  const W = 1080, H = 1350;
  const C = { navy: '#26335B', navy2: '#3A4A7A', orange: '#F2A446', ochre: '#B77E48', brown: '#70583C', paper: '#F5ECD9', cream: '#FAF3E4', ink: '#1B2333', line: 'rgba(38,51,91,.14)', good: '#38A86B' };
  const FONT = '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  const NUM = '"Barlow Condensed", "Noto Sans KR", sans-serif';

  function rr(ctx, x, y, w, hh, r) {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, hh, r);
    else { ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + hh, r); ctx.arcTo(x + w, y + hh, x, y + hh, r); ctx.arcTo(x, y + hh, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  }
  // 띄어쓰기 단위로 줄을 나눈다(낱말 중간에서 끊지 않음). 한 낱말이 너무 길 때만 글자 단위로.
  function wrapText(ctx, text, maxW) {
    const out = [];
    let line = '';
    String(text).split(/\s+/).forEach((word) => {
      const t = line ? line + ' ' + word : word;
      if (ctx.measureText(t).width <= maxW) { line = t; return; }
      if (line) out.push(line);
      if (ctx.measureText(word).width <= maxW) { line = word; return; }
      let part = '';
      for (const ch of word) {
        if (ctx.measureText(part + ch).width > maxW && part) { out.push(part); part = ch; } else part += ch;
      }
      line = part;
    });
    if (line) out.push(line);
    return out;
  }

  async function render(o) {
    try { if (document.fonts && document.fonts.ready) await document.fonts.ready; } catch (e) {}
    const cv = document.createElement('canvas');
    cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d');
    // 바탕
    ctx.fillStyle = C.paper;
    ctx.fillRect(0, 0, W, H);
    // 위: 워드마크
    ctx.fillStyle = C.navy;
    ctx.font = '900 52px ' + FONT;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText('하프타임', 72, 118);
    const wmW = ctx.measureText('하프타임').width;
    ctx.beginPath(); ctx.arc(72 + wmW + 14, 104, 9, 0, Math.PI * 2); ctx.fillStyle = C.orange; ctx.fill();
    ctx.fillStyle = C.ochre;
    ctx.font = '800 30px ' + FONT;
    ctx.fillText(HT.appSub || '자세 상담소', 74, 160);
    // 오른쪽 위 날짜
    ctx.fillStyle = C.brown;
    ctx.font = '700 28px ' + FONT;
    ctx.textAlign = 'right';
    const d = new Date();
    ctx.fillText(d.getFullYear() + '. ' + (d.getMonth() + 1) + '. ' + d.getDate(), W - 72, 118);
    ctx.textAlign = 'left';

    // 제목
    ctx.fillStyle = C.navy;
    ctx.font = '900 64px ' + FONT;
    ctx.fillText(o.title || '오늘의 점검', 72, 262);

    // 왼쪽: 뼈대 카드
    const bx = 72, by = 312, bw = 520, bh = 700;
    ctx.save();
    ctx.shadowColor = 'rgba(38,51,91,.12)'; ctx.shadowBlur = 36; ctx.shadowOffsetY = 12;
    rr(ctx, bx, by, bw, bh, 28); ctx.fillStyle = C.cream; ctx.fill();
    ctx.restore();
    // 바닥선
    ctx.strokeStyle = C.line; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(bx + 40, by + bh - 70); ctx.lineTo(bx + bw - 40, by + bh - 70); ctx.stroke();
    if (o.pose && HT.skel) {
      const mapped = HT.skel.drawFit(ctx, o.pose, { x: bx, y: by, w: bw, h: bh - 40, pad: 0.12, aspect: o.aspect || 1 }, { line: 12, dot: 13, marks: o.marks || {}, minV: 0.2 });
      if (o.ball) {
        const f = HT.skel.fit(o.pose, bw, bh - 40, 0.12, o.aspect || 1);
        const x = bx + f.ox + o.ball.x * f.sx, y = by + f.oy + o.ball.y * f.sy;
        ctx.beginPath(); ctx.arc(x, y, 26, 0, Math.PI * 2); ctx.fillStyle = '#FFFFFF'; ctx.fill(); ctx.lineWidth = 6; ctx.strokeStyle = C.navy; ctx.stroke();
      }
      if (o.arcs && mapped) {
        o.arcs.forEach((a) => {
          const pa = mapped[a.a], pb = mapped[a.b], pc = mapped[a.c];
          if (pa && pb && pc) HT.skel.arc(ctx, pa, pb, pc, { r: 46, tone: a.tone || 'warn', label: a.label, font: 34, labelGap: 34, line: 6 });
        });
      }
    } else {
      ctx.fillStyle = C.brown; ctx.font = '700 32px ' + FONT; ctx.textAlign = 'center';
      ctx.fillText('몸 점 그림 없음', bx + bw / 2, by + bh / 2); ctx.textAlign = 'left';
    }
    ctx.fillStyle = C.brown; ctx.font = '700 24px ' + FONT;
    ctx.fillText('사진 대신 몸 점만 담았어요', bx + 40, by + bh - 30);

    // 오른쪽: 큰 숫자
    const rx = 640;
    ctx.fillStyle = C.brown; ctx.font = '800 32px ' + FONT;
    ctx.fillText(o.bigLabel || '', rx, 380);
    ctx.fillStyle = C.navy; ctx.font = '700 230px ' + NUM;
    const big = String(o.big == null ? '-' : o.big);
    ctx.fillText(big, rx - 6, 590);
    const bigW = ctx.measureText(big).width;
    ctx.fillStyle = C.ochre; ctx.font = '900 56px ' + FONT;
    ctx.fillText(o.bigUnit || '', rx + bigW + 6, 590);
    // 칩
    let cy = 650;
    (o.chips || []).slice(0, 3).forEach((t) => {
      ctx.font = '800 32px ' + FONT;
      const tw = ctx.measureText(t).width + 44;
      rr(ctx, rx, cy, Math.min(tw, W - 72 - rx), 62, 31); ctx.fillStyle = C.cream; ctx.fill();
      ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = C.navy; ctx.fillText(t, rx + 22, cy + 42);
      cy += 78;
    });

    // 아래: 한 줄 평
    let ly = 1080;
    (o.lines || []).slice(0, 3).forEach((t, i) => {
      ctx.font = (i === 0 ? '900 ' : '800 ') + '38px ' + FONT;
      const rows = wrapText(ctx, t, W - 144 - 40);
      ctx.fillStyle = i === 0 ? C.navy : C.brown;
      rows.slice(0, 2).forEach((row) => { ctx.fillText(row, 72, ly); ly += 50; });
      ly += 12;
    });

    // 맨 아래 띠
    ctx.fillStyle = C.navy;
    ctx.fillRect(0, H - 96, W, 96);
    ctx.fillStyle = C.cream; ctx.font = '800 32px ' + FONT;
    ctx.fillText('@halftime.footballtalk', 72, H - 36);
    ctx.textAlign = 'right'; ctx.fillStyle = C.orange; ctx.font = '800 28px ' + FONT;
    ctx.fillText('프로필 링크에서 무료로 점검해요', W - 72, H - 38);
    ctx.textAlign = 'left';
    return cv;
  }

  function appUrl() {
    if (window.HT_ARTIFACT) return '';
    try { return location.origin + location.pathname; } catch (e) { return ''; }
  }

  async function result(o) {
    const body = h('div', { class: 'sheet-body' });
    const img = h('img', { class: 'share-img', alt: (o.title || '결과') + ' 카드 미리보기' });
    body.appendChild(h('p', { class: 'muted small' }, '카드에는 아이 사진 대신 몸 점 그림과 숫자만 들어가요.'));
    body.appendChild(img);
    const text = (o.shareText || ((o.title || '오늘의 점검') + ' 완료!' + (o.nextGoal ? ' 다음 목표: ' + o.nextGoal : ''))) +
      '\n@halftime.footballtalk 무료 자세 점검' + (appUrl() ? '\n' + appUrl() : '') + '\n#하프타임상담소 #유소년축구 #축구기본자세';
    const ta = h('textarea', { class: 'input', id: 'share-text', rows: '3', readonly: true }, text);
    let blob = null, file = null, url = null;
    const shareBtn = h('button', { class: 'btn btn-primary', type: 'button', disabled: true }, '공유하기');
    const saveBtn = h('a', { class: 'btn btn-secondary', href: '#', download: 'halftime_' + (o.kind || 'result') + '.png', role: 'button' }, '이미지 저장');
    const copyBtn = h('button', { class: 'btn btn-ghost btn-sm', type: 'button' }, '글 복사');
    body.append(h('div', { class: 'row' }, shareBtn, saveBtn), h('div', { class: 'field' }, h('label', { for: 'share-text' }, '같이 올릴 글'), ta, copyBtn));
    if (window.HT_ARTIFACT) body.appendChild(h('p', { class: 'muted small' }, '미리보기 링크에서는 저장·공유가 막혀 있을 수 있어요. 공개 주소에서는 바로 돼요.'));
    let closed = false;
    saveBtn.addEventListener('click', (e) => { if (!url) { e.preventDefault(); HT.ui.toast('카드를 만드는 중이에요. 잠깐만요'); } });
    const sh = HT.ui.sheet({ title: '결과 카드', body, actions: [{ label: '닫기', kind: 'secondary' }], onClose: () => { closed = true; if (url) setTimeout(() => URL.revokeObjectURL(url), 2000); } });

    copyBtn.addEventListener('click', () => {
      const done = () => HT.ui.toast('글을 복사했어요');
      try { navigator.clipboard.writeText(ta.value).then(done, () => { ta.select(); HT.ui.toast('글을 길게 눌러 복사해 주세요'); }); }
      catch (e) { ta.select(); HT.ui.toast('글을 길게 눌러 복사해 주세요'); }
    });

    const cv = await render(o);
    cv.toBlob((b) => {
      blob = b;
      if (!b) { img.src = cv.toDataURL('image/png'); return; }
      url = URL.createObjectURL(b);
      img.src = url;
      if (closed) { setTimeout(() => URL.revokeObjectURL(url), 2000); return; }
      saveBtn.href = url;
      try { file = new File([b], 'halftime_' + (o.kind || 'result') + '.png', { type: 'image/png' }); } catch (e) { file = null; }
      const can = file && navigator.canShare && navigator.canShare({ files: [file] });
      shareBtn.disabled = false;
      shareBtn.addEventListener('click', async () => {
        try {
          if (can) await navigator.share({ files: [file], text: ta.value });
          else if (navigator.share) await navigator.share({ text: ta.value, url: appUrl() || undefined });
          else { HT.ui.toast('이 브라우저는 바로 공유가 안 돼요. 이미지를 저장해서 올려 주세요'); }
        } catch (e) { /* 사용자가 취소 */ }
      });
    }, 'image/png');
    return sh;
  }

  HT.share = { render, result, appUrl };
})();
