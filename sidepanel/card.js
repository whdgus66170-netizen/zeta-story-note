/*
 * 명대사 카드 그리기 (canvas)
 */
(function (root) {
  const FONT = "Pretendard, 'Pretendard Variable', 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif";

  const THEMES = {
    night: { label: '밤보라', bg: ['#1b1330', '#3a2470', '#12101a'], text: '#ffffff', sub: '#cfc3f5', accent: '#b9a6ff', mark: 'rgba(185,166,255,.35)', photo: false },
    rose: { label: '로즈', bg: ['#2a0f19', '#6e2140', '#1a0a10'], text: '#fff6f8', sub: '#f3c2cf', accent: '#ff9db5', mark: 'rgba(255,157,181,.35)', photo: false },
    paper: { label: '종이', bg: ['#f5efe4', '#efe6d6', '#e7dcc8'], text: '#231d17', sub: '#6f6152', accent: '#8a5a2b', mark: 'rgba(138,90,43,.22)', photo: false },
    photo: { label: '캐릭터 사진', bg: ['#111', '#111', '#111'], text: '#ffffff', sub: '#e3dcef', accent: '#ffffff', mark: 'rgba(255,255,255,.3)', photo: true }
  };
  const RATIOS = { '1:1': [1080, 1080], '4:5': [1080, 1350], '9:16': [1080, 1920] };

  const imageCache = new Map();
  const loadImage = (url) => {
    if (!url) return Promise.resolve(null);
    if (!imageCache.has(url)) {
      imageCache.set(url, fetch(url)
        .then((r) => (r.ok ? r.blob() : null))
        .then((b) => (b ? createImageBitmap(b) : null))
        .catch(() => null));
    }
    return imageCache.get(url);
  };

  const wrap = (ctx, text, maxWidth) => {
    const lines = [];
    for (const para of String(text).split(/\n/)) {
      const tokens = para.split(/(\s+)/).filter((t) => t.length);
      let line = '';
      for (const tok of tokens) {
        if (ctx.measureText(line + tok).width <= maxWidth) { line += tok; continue; }
        if (line.trim()) { lines.push(line.trimEnd()); line = ''; }
        if (!tok.trim()) continue;
        if (ctx.measureText(tok).width <= maxWidth) { line = tok; continue; }
        // 한 단어가 너무 길면 글자 단위로 자른다
        for (const ch of tok) {
          if (line && ctx.measureText(line + ch).width > maxWidth) { lines.push(line); line = ch; }
          else line += ch;
        }
      }
      if (line.trim()) lines.push(line.trimEnd());
    }
    return lines;
  };

  const drawCover = (ctx, img, w, h, focusY = 0.25) => {
    const scale = Math.max(w / img.width, h / img.height);
    const dw = img.width * scale;
    const dh = img.height * scale;
    ctx.drawImage(img, (w - dw) / 2, Math.min(0, (h - dh) * focusY), dw, dh);
  };

  const roundRectPath = (ctx, x, y, w, h, r) => {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  };

  async function renderCard(canvas, opts) {
    const theme = THEMES[opts.theme] || THEMES.night;
    const [W, H] = RATIOS[opts.ratio] || RATIOS['4:5'];
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const [avatar, cover] = await Promise.all([loadImage(opts.avatarUrl), loadImage(opts.coverUrl || opts.avatarUrl)]);

    // 배경
    if (theme.photo && cover) {
      drawCover(ctx, cover, W, H);
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(10,8,14,.25)');
      g.addColorStop(0.45, 'rgba(10,8,14,.55)');
      g.addColorStop(1, 'rgba(10,8,14,.92)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
    } else {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, theme.bg[0]);
      g.addColorStop(0.55, theme.bg[1]);
      g.addColorStop(1, theme.bg[2]);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      // 은은한 빛 번짐
      const glow = ctx.createRadialGradient(W * 0.85, H * 0.12, 0, W * 0.85, H * 0.12, W * 0.7);
      glow.addColorStop(0, theme.photo ? 'rgba(0,0,0,0)' : 'rgba(255,255,255,.10)');
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
    }

    const pad = 96;
    // 상단 라벨
    ctx.fillStyle = theme.sub;
    ctx.font = `700 26px ${FONT}`;
    ctx.textBaseline = 'top';
    ctx.fillText('ZETA  ·  STORY NOTE', pad, pad);

    // 따옴표 장식
    ctx.fillStyle = theme.mark;
    ctx.font = `800 260px Georgia, serif`;
    ctx.fillText('“', pad - 18, pad + 40);

    // 본문 대사: 영역에 맞을 때까지 글자 크기를 줄인다
    const textTop = pad + 230;
    const footerH = 300;
    const areaH = H - textTop - footerH;
    const maxW = W - pad * 2;
    let size = 68;
    let lines = [];
    for (; size >= 30; size -= 2) {
      ctx.font = `700 ${size}px ${FONT}`;
      lines = wrap(ctx, opts.text, maxW);
      if (lines.length * size * 1.5 <= areaH) break;
    }
    const lh = size * 1.5;
    const maxLines = Math.max(1, Math.floor(areaH / lh));
    if (lines.length > maxLines) {
      lines = lines.slice(0, maxLines);
      lines[maxLines - 1] = lines[maxLines - 1].replace(/.{0,2}$/, '…');
    }
    ctx.fillStyle = theme.text;
    ctx.font = `700 ${size}px ${FONT}`;
    const blockH = lines.length * lh;
    let y = textTop + Math.max(0, (areaH - blockH) / 2 - lh * 0.4);
    if (theme.photo) { ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 18; }
    for (const line of lines) { ctx.fillText(line, pad, y); y += lh; }
    ctx.shadowBlur = 0;

    // 화자
    const footY = H - footerH + 40;
    const av = 88;
    if (avatar) {
      ctx.save();
      roundRectPath(ctx, pad, footY, av, av, av / 2);
      ctx.clip();
      ctx.translate(pad, footY);
      drawCover(ctx, avatar, av, av, 0);
      ctx.restore();
      ctx.save();
      roundRectPath(ctx, pad, footY, av, av, av / 2);
      ctx.lineWidth = 4;
      ctx.strokeStyle = theme.accent;
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillStyle = theme.accent;
      ctx.beginPath();
      ctx.arc(pad + av / 2, footY + av / 2, av / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = theme.bg[0];
      ctx.font = `800 40px ${FONT}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText((opts.speaker || '?').slice(0, 1), pad + av / 2, footY + av / 2 + 2);
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
    }
    const nameX = pad + av + 26;
    ctx.fillStyle = theme.text;
    ctx.font = `800 40px ${FONT}`;
    ctx.fillText(opts.speaker || '', nameX, footY + 4);
    ctx.fillStyle = theme.sub;
    ctx.font = `500 27px ${FONT}`;
    const sceneLine = opts.sceneTitle ? `📍 ${opts.sceneTitle}` : '';
    const fit = (s, w) => {
      if (ctx.measureText(s).width <= w) return s;
      while (s.length > 1 && ctx.measureText(`${s}…`).width > w) s = s.slice(0, -1);
      return `${s}…`;
    };
    if (sceneLine) ctx.fillText(fit(sceneLine, W - nameX - pad), nameX, footY + 54);

    // 하단 구분선 + 작품 제목
    ctx.fillStyle = theme.mark;
    ctx.fillRect(pad, H - pad - 52, W - pad * 2, 2);
    ctx.fillStyle = theme.sub;
    ctx.font = `600 26px ${FONT}`;
    ctx.fillText(fit(opts.plotTitle ? `『${opts.plotTitle}』 에서` : 'zeta-ai.io', W - pad * 2 - 200), pad, H - pad - 28);
    ctx.textAlign = 'right';
    ctx.fillText('zeta-ai.io', W - pad, H - pad - 28);
    ctx.textAlign = 'left';
  }

  root.ZSNCard = { renderCard, THEMES, RATIOS, loadImage };
})(globalThis);
