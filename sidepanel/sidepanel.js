/*
 * 제타 스토리 노트 — 사이드 패널
 */
(() => {
  const ZSN = globalThis.ZSN;
  const { renderCard, THEMES, RATIOS } = globalThis.ZSNCard;
  const SETTINGS_KEY = 'zsn:settings';
  const roomKey = (id) => `room:${id}`;
  const favKey = (id) => `fav:${id}`;
  const ROOM_URL = /^https:\/\/zeta-ai\.io\/(?:[a-z]{2}(?:-[A-Za-z]+)?\/)?rooms\/([0-9a-f-]{36})/i;

  const $ = (sel, el = document) => el.querySelector(sel);
  const view = $('#view');

  const ui = {
    tab: 'now',
    expanded: new Set(),
    query: '',
    speaker: null,
    favOnly: false,
    limit: 150,
    clearArmed: false
  };
  const data = {
    mode: 'loading', // loading | not-zeta | no-room | empty | ready
    roomId: null,
    record: null,
    story: null,
    favorites: [],
    settings: { sceneToast: true, launcher: true }
  };

  // ---------- helpers ----------
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hue = (name) => {
    let h = 0;
    for (const ch of String(name)) h = (h * 31 + ch.codePointAt(0)) % 360;
    return h;
  };
  const spColor = (sp) => (sp && sp.isUser ? '#9a93a8' : `hsl(${hue(sp ? sp.name : '')} 85% 76%)`);
  const speakerByName = (name) => data.story && data.story.speakers.find((s) => s.name === name);
  const colorOf = (name) => spColor(speakerByName(name) || { name });

  const avatarUrl = (name) => {
    const chars = (data.record && data.record.plot && data.record.plot.characters) || [];
    const hit = chars.find((c) => c.name === name) || chars.find((c) => name && c.name && (name.includes(c.name) || c.name.includes(name)));
    return hit ? hit.imageUrl : null;
  };
  const avatar = (name, cls = '') => {
    const url = avatarUrl(name);
    const sp = speakerByName(name);
    if (url) return `<span class="avatar ${cls}" style="background-image:url('${esc(url)}')"></span>`;
    return `<span class="avatar ${cls}" style="background:${sp && sp.isUser ? '#3a3445' : `hsl(${hue(name)} 45% 32%)`}">${esc(String(name || '?').slice(0, 1))}</span>`;
  };
  const sceneLabel = (i) => {
    const s = data.story && data.story.scenes[i];
    return s ? ZSN.sceneTitle(s) : '';
  };
  const isFav = (key) => data.favorites.some((f) => f.key === key);
  const findLine = (key) => data.story && data.story.lines.find((l) => l.key === key);

  let snackTimer = null;
  const snack = (msg) => {
    const el = $('#snackbar');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(snackTimer);
    snackTimer = setTimeout(() => el.classList.remove('show'), 2200);
  };

  const download = (blob, filename) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };
  const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|#&']/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) || '제타';

  // ---------- data ----------
  async function detectRoom() {
    // 미리보기용: sidepanel.html?room=<대화방ID> 로 열면 그 대화방을 바로 보여준다
    const forced = new URLSearchParams(location.search).get('room');
    if (forced && /^[0-9a-f-]{36}$/i.test(forced)) return { mode: 'room', roomId: forced.toLowerCase() };
    let tab = null;
    try {
      [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    } catch (_) { /* noop */ }
    const url = (tab && (tab.url || tab.pendingUrl)) || '';
    const m = ROOM_URL.exec(url);
    if (m) return { mode: 'room', roomId: m[1].toLowerCase() };
    if (/^https:\/\/zeta-ai\.io\//.test(url)) return { mode: 'no-room' };
    return { mode: 'not-zeta' };
  }

  async function load() {
    const where = await detectRoom();
    const keys = [SETTINGS_KEY];
    if (where.roomId) keys.push(roomKey(where.roomId), favKey(where.roomId));
    const store = await chrome.storage.local.get(keys);
    data.settings = { ...data.settings, ...(store[SETTINGS_KEY] || {}) };
    if (where.roomId !== data.roomId) {
      ui.expanded.clear();
      ui.query = '';
      ui.speaker = null;
      ui.favOnly = false;
      ui.limit = 150;
    }
    data.roomId = where.roomId || null;
    if (where.mode !== 'room') {
      data.mode = where.mode;
      data.record = null;
      data.story = null;
      data.favorites = [];
    } else {
      data.record = store[roomKey(where.roomId)] || null;
      data.favorites = store[favKey(where.roomId)] || [];
      data.story = data.record ? ZSN.buildStory(data.record) : null;
      data.mode = data.story && data.story.messageCount ? 'ready' : 'empty';
    }
    render();
  }

  let reloadTimer = null;
  const scheduleLoad = () => {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(load, 200);
  };

  // ---------- render ----------
  function renderHeader() {
    const plot = data.record && data.record.plot;
    const cover = $('#cover');
    if (plot && plot.imageUrl) {
      cover.style.backgroundImage = `url('${plot.imageUrl.replace(/'/g, '%27')}')`;
      cover.classList.remove('empty');
      cover.textContent = '';
    } else {
      cover.style.backgroundImage = '';
      cover.classList.add('empty');
      cover.textContent = '📖';
    }
    $('#title').textContent = (plot && plot.title) || '제타 스토리 노트';
    const s = data.story;
    $('#meta').textContent = s && s.messageCount
      ? `메시지 ${s.messageCount} · ${s.chaptered ? '챕터' : '장면'} ${s.scenes.length} · 대사 ${s.lines.length}`
      : '대화를 장면·인물·대사로 정리해요';
    $('#btn-export').disabled = data.mode !== 'ready';
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === ui.tab));
  }

  function emptyState(glyph, title, body) {
    return `<div class="empty-state"><div class="glyph">${glyph}</div><h2>${title}</h2><p>${body}</p></div>`;
  }

  function render() {
    renderHeader();
    const focused = document.activeElement && document.activeElement.id === 'q';
    const caret = focused ? document.activeElement.selectionStart : null;

    if (data.mode === 'loading') view.innerHTML = '';
    else if (data.mode === 'not-zeta') view.innerHTML = emptyState('🌙', '제타 대화방에서 열어주세요', '<b>zeta-ai.io</b>에서 캐릭터와 대화를 시작하면, 여기에 스토리 노트가 자동으로 만들어져요.');
    else if (data.mode === 'no-room') view.innerHTML = emptyState('💬', '대화방에 들어가면 시작돼요', '캐릭터 대화방을 열면 대화 내용을 읽어서 장면·인물·대사로 정리해 둘게요.');
    else if (data.mode === 'empty') view.innerHTML = emptyState('✨', '아직 정리된 대화가 없어요', '확장 프로그램을 설치하기 전에 열어둔 대화방이라면 <kbd>F5</kbd>로 새로고침해 주세요. 지금까지의 대화를 불러와 정리해요.');
    else {
      const fn = { now: renderNow, timeline: renderTimeline, people: renderPeople, lines: renderLines }[ui.tab];
      view.innerHTML = fn();
    }

    if (focused) {
      const q = $('#q');
      if (q) { q.focus(); try { q.setSelectionRange(caret, caret); } catch (_) { /* noop */ } }
    }
  }

  function lineTools(line, compact = false) {
    const fav = isFav(line.key);
    if (compact) {
      return `<div class="line-tools">
        <button data-action="fav" data-key="${esc(line.key)}" class="${fav ? 'on' : ''}" title="${fav ? '즐겨찾기 해제' : '즐겨찾기'}">${fav ? '★' : '☆'}</button>
        <button data-action="card" data-key="${esc(line.key)}" title="명대사 카드 만들기">🃏</button>
        <button data-action="copy" data-key="${esc(line.key)}" title="복사">⧉</button>
      </div>`;
    }
    return `<div class="tools">
      <button class="btn small ${fav ? 'on' : ''}" data-action="fav" data-key="${esc(line.key)}">${fav ? '★ 즐겨찾음' : '☆ 즐겨찾기'}</button>
      <button class="btn small" data-action="card" data-key="${esc(line.key)}">🃏 카드 만들기</button>
      <button class="btn small ghost" data-action="copy" data-key="${esc(line.key)}">복사</button>
    </div>`;
  }

  function renderNow() {
    const s = data.story;
    const scene = s.scenes[s.scenes.length - 1];
    const plot = data.record.plot || {};
    const heroImg = plot.imageUrl ? `--hero-img:url('${esc(plot.imageUrl)}')` : '';
    const facts = [];
    if (s.current.day) facts.push(['📅', s.current.day]);
    if (s.current.place) facts.push(['📍', s.current.place]);
    if (s.current.time) facts.push(['⏰', s.current.time]);
    if (s.current.situation) facts.push(['🎬', s.current.situation]);
    if (scene && scene.extra) scene.extra.slice(0, 3).forEach((e) => facts.push(['•', `${e.label} ${e.value}`]));

    const castNames = scene ? [...scene.speakers] : [];
    const cast = castNames.map((n) => speakerByName(n)).filter((sp) => sp && !sp.isNarrator);
    const lastLine = [...s.lines].reverse().find((l) => !l.isUser);
    const myTurns = s.messages.filter((m) => m.sender === 'USER').length;
    const prev = s.scenes.slice(0, -1).slice(-3).reverse();

    return `
      <section class="hero" style="${heroImg}">
        <div class="scene-no">${s.chaptered ? 'CHAPTER' : 'SCENE'} ${s.scenes.length}</div>
        <h2>${esc(scene ? ZSN.sceneTitle(scene) : '프롤로그')}</h2>
        <div class="facts">
          ${facts.length ? facts.map(([i, v]) => `<div class="fact"><span>${i}</span><b>${esc(v)}</b></div>`).join('')
            : '<div class="fact"><span>ℹ️</span><span>이 대화방은 상황창(📅·📍·🎬)이 없어서, 대화 흐름대로 챕터를 나눠 정리해요.</span></div>'}
        </div>
        <div class="stats">
          <div class="stat"><b>${s.scenes.length}</b><span>${s.chaptered ? '챕터' : '장면'}</span></div>
          <div class="stat"><b>${s.lines.filter((l) => !l.isUser).length}</b><span>캐릭터 대사</span></div>
          <div class="stat"><b>${myTurns}</b><span>내 턴</span></div>
        </div>
      </section>

      ${cast.length ? `<section>
        <div class="section-title">이 장면의 인물</div>
        <div class="chips">${cast.map((sp) => `<button class="chip" data-action="person-lines" data-name="${esc(sp.name)}">${avatar(sp.name)}${esc(sp.name)}${sp.isUser ? ' <span class="count">나</span>' : ''}</button>`).join('')}</div>
      </section>` : ''}

      ${lastLine ? `<section>
        <div class="section-title">방금 나온 대사 <small>${esc(sceneLabel(lastLine.scene))}</small></div>
        <div class="quote" style="--sp:${colorOf(lastLine.speaker)}">
          <div class="who">${esc(lastLine.speaker)}</div>
          <div class="what">${esc(lastLine.text)}</div>
          ${lineTools(lastLine)}
        </div>
      </section>` : ''}

      ${prev.length ? `<section>
        <div class="section-title">지난 장면 <small>눌러서 타임라인에서 보기</small></div>
        <div class="mini-list">${prev.map((sc) => `
          <button class="mini" data-action="goto-scene" data-scene="${sc.index}">
            <span class="no">${String(sc.index + 1).padStart(2, '0')}</span>
            <div><div class="t">${esc(ZSN.sceneTitle(sc))}</div>
            <div class="s">${esc(sc.beats.length ? `🎬 ${sc.beats[sc.beats.length - 1].text}` : sc.firstLine ? `${sc.firstLine.speaker}: ${sc.firstLine.text}` : `메시지 ${sc.messageIds.length}개`)}</div></div>
          </button>`).join('')}</div>
      </section>` : ''}
    `;
  }

  function renderTimeline() {
    const s = data.story;
    const lastIdx = s.scenes.length - 1;
    return `
      <div class="section-title">${s.chaptered ? '챕터' : '장면'} ${s.scenes.length}개 <small>${s.chaptered ? '유저 턴 8번마다 나눠요' : '일차·장소가 바뀔 때마다 나눠요'}</small></div>
      <div class="timeline">
        ${s.scenes.map((sc) => {
          const open = ui.expanded.has(sc.index);
          const sceneLines = open ? s.lines.filter((l) => l.scene === sc.index) : [];
          const speakers = [...sc.speakers].filter((n) => { const sp = speakerByName(n); return sp && !sp.isUser; });
          return `
          <div class="t-item ${sc.index === lastIdx ? 'current' : ''}" id="scene-${sc.index}">
            <div class="t-card">
              <button class="t-head" data-action="toggle-scene" data-scene="${sc.index}" aria-expanded="${open}">
                <div class="no">${sc.chapter ? 'CHAPTER' : 'SCENE'} ${String(sc.index + 1).padStart(2, '0')}${sc.index === lastIdx ? ' · 지금' : ''}</div>
                <div class="t">${esc(ZSN.sceneTitle(sc))}</div>
                <div class="m">메시지 ${sc.messageIds.length} · 대사 ${sc.lineCount}${speakers.length ? ` · ${esc(speakers.join(', '))}` : ''}${sc.time ? ` · ⏰ ${esc(sc.time)}` : ''}</div>
              </button>
              ${sc.beats.length ? `<ul class="beats">${sc.beats.map((b) => `<li><span>🎬</span><span>${esc(b.text)}</span></li>`).join('')}</ul>` : ''}
              ${!open && sc.firstLine ? `<div class="t-quote" style="--sp:${colorOf(sc.firstLine.speaker)}"><b>${esc(sc.firstLine.speaker)}</b>${esc(sc.firstLine.text)}</div>` : ''}
              ${open ? `<div class="t-transcript">${sceneLines.length ? sceneLines.map((l) => `<div class="t-line ${l.isUser ? 'me' : ''}" style="--sp:${colorOf(l.speaker)}"><b>${esc(l.speaker)}</b>${esc(l.text)}</div>`).join('') : '<div class="t-line me">이 장면에는 지문만 있어요.</div>'}</div>` : ''}
            </div>
          </div>`;
        }).join('')}
      </div>`;
  }

  function renderPeople() {
    const s = data.story;
    const people = s.speakers.filter((sp) => !sp.isNarrator).sort((a, b) => (a.isUser - b.isUser) || (b.lineCount - a.lineCount));
    const max = Math.max(1, ...people.map((p) => p.lineCount));
    const narrator = s.speakers.find((sp) => sp.isNarrator);
    const plotChars = ((data.record.plot && data.record.plot.characters) || []).map((c) => c.name);
    const notYet = plotChars.filter((n) => n && !people.some((p) => p.name === n || p.name.includes(n)) && !/설정|세계관|시스템|가이드/.test(n));

    return `
      <div class="section-title">등장인물 ${people.length}명 <small>대사가 많은 순</small></div>
      <div class="people">
        ${people.map((p) => `
          <div class="person" style="--sp:${spColor(p)}">
            ${avatar(p.name, 'lg')}
            <div>
              <div class="name">${esc(p.name)}${p.isUser ? '<span class="tag">나</span>' : ''}</div>
              <div class="sub">대사 ${p.lineCount}줄 · ${p.scenes.size}개 장면 · 첫 등장 ${esc(sceneLabel(p.firstScene))}</div>
              <div class="bar"><i style="width:${Math.round((p.lineCount / max) * 100)}%"></i></div>
              ${p.lastLine ? `<div class="last">“${esc(p.lastLine.text)}”</div>` : ''}
              <div class="row">
                <button class="btn small" data-action="person-lines" data-name="${esc(p.name)}">대사 모아보기</button>
                ${p.lastLine && !p.isUser ? `<button class="btn small ghost" data-action="card" data-key="${esc(p.lastLine.key)}">🃏 최근 대사 카드</button>` : ''}
              </div>
            </div>
          </div>`).join('')}
      </div>
      ${narrator ? `<p class="muted-note">📜 내레이터 지문 ${narrator.messageCount}번은 인물 목록에서 뺐어요.</p>` : ''}
      ${notYet.length ? `<p class="muted-note">아직 대사가 없는 캐릭터: ${notYet.map(esc).join(', ')}</p>` : ''}
    `;
  }

  function highlight(text, q) {
    if (!q) return esc(text);
    const lower = text.toLowerCase();
    const needle = q.toLowerCase();
    let out = '';
    let i = 0;
    for (;;) {
      const j = lower.indexOf(needle, i);
      if (j < 0) break;
      out += `${esc(text.slice(i, j))}<mark>${esc(text.slice(j, j + needle.length))}</mark>`;
      i = j + needle.length;
    }
    return out + esc(text.slice(i));
  }

  function filteredLines() {
    const q = ui.query.trim().toLowerCase();
    const favs = new Set(data.favorites.map((f) => f.key));
    return data.story.lines.filter((l) =>
      (!ui.speaker || l.speaker === ui.speaker) &&
      (!ui.favOnly || favs.has(l.key)) &&
      (!q || l.text.toLowerCase().includes(q) || l.speaker.toLowerCase().includes(q)));
  }

  function renderLines() {
    const s = data.story;
    const list = filteredLines();
    const shown = list.slice(-ui.limit);
    const hidden = list.length - shown.length;
    const people = s.speakers.filter((sp) => !sp.isNarrator && sp.lineCount > 0);
    let lastScene = -1;
    const rows = shown.map((l) => {
      let head = '';
      if (l.scene !== lastScene) {
        lastScene = l.scene;
        head = `<div class="line-group">${String(l.scene + 1).padStart(2, '0')} · ${esc(sceneLabel(l.scene))}</div>`;
      }
      return `${head}<div class="line ${l.isUser ? 'me' : ''}" style="--sp:${colorOf(l.speaker)}">
        <div><div class="who">${esc(l.speaker)}</div><div class="what">${highlight(l.text, ui.query.trim())}</div></div>
        ${lineTools(l, true)}
      </div>`;
    }).join('');

    return `
      <label class="search">
        <svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="m13.2 13.2 3.3 3.3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>
        <input id="q" type="search" placeholder="대사 검색 (예: 보고싶었어요)" value="${esc(ui.query)}" autocomplete="off">
      </label>
      <div class="chips filter-row">
        <button class="chip text-only ${!ui.speaker && !ui.favOnly ? 'active' : ''}" data-action="filter-all">전체 <span class="count">${s.lines.length}</span></button>
        <button class="chip text-only ${ui.favOnly ? 'active' : ''}" data-action="filter-fav">★ 즐겨찾기 <span class="count">${data.favorites.length}</span></button>
        ${people.map((p) => `<button class="chip ${ui.speaker === p.name ? 'active' : ''}" data-action="filter-speaker" data-name="${esc(p.name)}">${avatar(p.name)}${esc(p.name)} <span class="count">${p.lineCount}</span></button>`).join('')}
      </div>
      ${hidden > 0 ? `<button class="btn ghost more" data-action="more">이전 대사 ${hidden}개 더 보기</button>` : ''}
      ${rows || `<div class="empty-state"><div class="glyph">${ui.favOnly ? '☆' : '🔍'}</div><p>${ui.favOnly ? '마음에 드는 대사 옆 ☆를 누르면 여기에 모여요.' : '찾는 대사가 없어요.'}</p></div>`}
    `;
  }

  // ---------- actions ----------
  async function toggleFav(key) {
    const line = findLine(key);
    if (!line || !data.roomId) return;
    const k = favKey(data.roomId);
    const cur = (await chrome.storage.local.get(k))[k] || [];
    const exists = cur.some((f) => f.key === key);
    const next = exists ? cur.filter((f) => f.key !== key)
      : [...cur, { key, msgId: line.msgId, speaker: line.speaker, text: line.text, scene: sceneLabel(line.scene), savedAt: Date.now() }];
    data.favorites = next;
    await chrome.storage.local.set({ [k]: next });
    snack(exists ? '즐겨찾기에서 뺐어요' : '★ 즐겨찾기에 담았어요');
    render();
  }

  async function copyLine(key) {
    const line = findLine(key);
    if (!line) return;
    try {
      await navigator.clipboard.writeText(`${line.speaker}: ${line.text}`);
      snack('대사를 복사했어요');
    } catch (_) {
      snack('복사하지 못했어요');
    }
  }

  function exportMarkdown() {
    if (data.mode !== 'ready') return;
    const md = ZSN.toMarkdown(data.record, data.story, data.favorites);
    const title = safeName(data.record.plot && data.record.plot.title);
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
    download(new Blob([md], { type: 'text/markdown;charset=utf-8' }), `${title} 스토리노트 ${stamp}.md`);
    snack('스토리 노트를 내보냈어요');
  }

  // ---------- card modal ----------
  const cardState = { line: null, theme: 'night', ratio: '4:5' };
  const cardCanvas = $('#card-canvas');

  async function drawCard() {
    const l = cardState.line;
    if (!l) return;
    const plot = (data.record && data.record.plot) || {};
    await renderCard(cardCanvas, {
      text: l.text,
      speaker: l.speaker,
      sceneTitle: sceneLabel(l.scene),
      plotTitle: plot.title,
      avatarUrl: avatarUrl(l.speaker),
      coverUrl: plot.imageUrl || avatarUrl(l.speaker),
      theme: cardState.theme,
      ratio: cardState.ratio
    });
  }

  function renderCardOptions() {
    $('#card-themes').innerHTML = Object.entries(THEMES).map(([k, t]) =>
      `<button class="chip text-only ${cardState.theme === k ? 'active' : ''}" data-card-theme="${k}">${t.label}</button>`).join('');
    $('#card-ratios').innerHTML = Object.keys(RATIOS).map((k) =>
      `<button class="chip text-only ${cardState.ratio === k ? 'active' : ''}" data-card-ratio="${k}">${k === '9:16' ? '9:16 스토리' : k === '1:1' ? '1:1 정사각' : '4:5 피드'}</button>`).join('');
  }

  async function openCard(key) {
    const line = findLine(key);
    if (!line) return;
    cardState.line = line;
    const plot = (data.record && data.record.plot) || {};
    if (!THEMES[cardState.theme]) cardState.theme = 'night';
    if (cardState.theme === 'photo' && !(plot.imageUrl || avatarUrl(line.speaker))) cardState.theme = 'night';
    renderCardOptions();
    $('#card-modal').hidden = false;
    await drawCard();
  }

  const canvasBlob = () => new Promise((res) => cardCanvas.toBlob(res, 'image/png'));

  $('#card-modal').addEventListener('click', async (e) => {
    const t = e.target.closest('button, .modal');
    if (!t) return;
    if (t.matches('[data-close]') || t === e.currentTarget && e.target === e.currentTarget) { $('#card-modal').hidden = true; return; }
    if (t.dataset.cardTheme) { cardState.theme = t.dataset.cardTheme; renderCardOptions(); await drawCard(); }
    if (t.dataset.cardRatio) { cardState.ratio = t.dataset.cardRatio; renderCardOptions(); await drawCard(); }
    if (t.id === 'card-save') {
      const blob = await canvasBlob();
      if (!blob) return snack('이미지를 만들지 못했어요');
      download(blob, `${safeName(cardState.line.speaker)} 명대사.png`);
      snack('카드를 저장했어요');
    }
    if (t.id === 'card-copy') {
      try {
        const blob = await canvasBlob();
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        snack('카드 이미지를 복사했어요 — 붙여넣기로 공유하세요');
      } catch (_) {
        snack('복사가 막혀 있어요. PNG 저장을 써주세요');
      }
    }
  });

  // ---------- settings modal ----------
  function openSettings() {
    $('#set-toast').checked = !!data.settings.sceneToast;
    $('#set-launcher').checked = !!data.settings.launcher;
    ui.clearArmed = false;
    const clear = $('#btn-clear');
    clear.textContent = '이 대화방 기록 지우기';
    clear.disabled = !data.roomId || data.mode !== 'ready';
    $('#settings-modal').hidden = false;
  }
  const saveSettings = () => chrome.storage.local.set({
    [SETTINGS_KEY]: { sceneToast: $('#set-toast').checked, launcher: $('#set-launcher').checked }
  });
  $('#set-toast').addEventListener('change', saveSettings);
  $('#set-launcher').addEventListener('change', saveSettings);
  $('#settings-modal').addEventListener('click', async (e) => {
    if (e.target === e.currentTarget || e.target.closest('[data-close]')) { $('#settings-modal').hidden = true; return; }
    if (e.target.closest('#btn-clear') && data.roomId) {
      const btn = $('#btn-clear');
      if (!ui.clearArmed) {
        ui.clearArmed = true;
        btn.textContent = '한 번 더 누르면 지워져요';
        return;
      }
      await chrome.storage.local.remove([roomKey(data.roomId), favKey(data.roomId)]);
      $('#settings-modal').hidden = true;
      snack('이 대화방 기록을 지웠어요');
    }
  });

  // ---------- events ----------
  document.querySelector('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    ui.tab = b.dataset.tab;
    render();
    window.scrollTo(0, 0);
  });
  $('#btn-export').addEventListener('click', exportMarkdown);
  $('#btn-settings').addEventListener('click', openSettings);

  view.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const { action, key, name } = el.dataset;
    const scene = Number(el.dataset.scene);
    switch (action) {
      case 'fav': toggleFav(key); break;
      case 'card': openCard(key); break;
      case 'copy': copyLine(key); break;
      case 'toggle-scene':
        if (ui.expanded.has(scene)) ui.expanded.delete(scene); else ui.expanded.add(scene);
        render();
        break;
      case 'goto-scene':
        ui.tab = 'timeline';
        ui.expanded.add(scene);
        render();
        requestAnimationFrame(() => { const t = document.getElementById(`scene-${scene}`); if (t) t.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
        break;
      case 'person-lines':
        ui.tab = 'lines'; ui.speaker = name; ui.favOnly = false; ui.limit = 150;
        render(); window.scrollTo(0, 0);
        break;
      case 'filter-all': ui.speaker = null; ui.favOnly = false; ui.limit = 150; render(); break;
      case 'filter-fav': ui.favOnly = !ui.favOnly; ui.limit = 150; render(); break;
      case 'filter-speaker': ui.speaker = ui.speaker === name ? null : name; ui.limit = 150; render(); break;
      case 'more': ui.limit += 150; render(); break;
      default: break;
    }
  });

  let searchTimer = null;
  view.addEventListener('input', (e) => {
    if (e.target.id !== 'q') return;
    ui.query = e.target.value;
    ui.limit = 150;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(render, 120);
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { $('#card-modal').hidden = true; $('#settings-modal').hidden = true; }
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const keys = Object.keys(changes);
    if (keys.includes(SETTINGS_KEY) || (data.roomId && (keys.includes(roomKey(data.roomId)) || keys.includes(favKey(data.roomId))))) scheduleLoad();
  });
  chrome.tabs.onActivated.addListener(scheduleLoad);
  chrome.tabs.onUpdated.addListener((_id, info, tab) => { if (tab.active && (info.url || info.status === 'complete')) scheduleLoad(); });
  if (chrome.windows && chrome.windows.onFocusChanged) chrome.windows.onFocusChanged.addListener(scheduleLoad);

  // 테스트용: ?tab=... 로 처음 탭 지정
  const initialTab = new URLSearchParams(location.search).get('tab');
  if (initialTab && ['now', 'timeline', 'people', 'lines'].includes(initialTab)) ui.tab = initialTab;

  load();
})();
