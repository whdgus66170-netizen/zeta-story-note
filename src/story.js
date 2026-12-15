/*
 * 제타 스토리 노트 — 대화 → 스토리 정리 로직 (content script와 사이드 패널이 같이 사용)
 */
(function (root) {
  const ZSN = {};

  // ---------- 메시지 정규화 ----------

  // "2026-12-14T11:19:53.023Z" 처럼 소수점 자릿수가 달라도 문자열 비교로 정렬되도록 맞춘다.
  ZSN.timeKey = (iso) => {
    if (!iso || typeof iso !== 'string') return '0000';
    const m = /^(.*T\d{2}:\d{2}:\d{2})(?:\.(\d+))?Z?$/.exec(iso);
    if (!m) return iso;
    return `${m[1]}.${(m[2] || '').padEnd(9, '0').slice(0, 9)}`;
  };

  ZSN.normalizeMessage = (raw) => {
    if (!raw || typeof raw.id !== 'string') return null;
    const sender = (raw.sender && raw.sender.type) || 'BOT';
    const parts = [];
    for (const c of raw.contents || []) {
      if (!c || typeof c !== 'object') continue;
      if (c.type === 'TEXT' && typeof c.text === 'string') {
        parts.push({
          type: 'TEXT',
          speaker: c.speakerName || (sender === 'USER' ? '나' : ''),
          position: c.position || (sender === 'USER' ? 'RIGHT' : 'LEFT'),
          text: c.text
        });
      } else if (c.type === 'INFO_BOX') {
        parts.push({
          type: 'INFO',
          scenes: (c.scenes || []).filter((s) => s && s.value != null)
            .map((s) => ({ label: String(s.label || ''), value: String(s.value) })),
          characters: Array.isArray(c.characters) ? c.characters : []
        });
      } else if (c.type === 'IMAGE' && c.url) {
        parts.push({ type: 'IMAGE', url: c.url });
      }
    }
    return {
      id: raw.id,
      time: raw.messageTime || raw.createdAt || '',
      sender,
      intro: !!raw.isIntro,
      parts
    };
  };

  ZSN.sortMessages = (messagesById) =>
    Object.values(messagesById || {}).sort((a, b) => {
      const ka = ZSN.timeKey(a.time);
      const kb = ZSN.timeKey(b.time);
      if (ka !== kb) return ka < kb ? -1 : 1;
      return a.id < b.id ? -1 : 1;
    });

  // ---------- 상황창(일차/장소/상황) 해석 ----------

  const stripEmoji = (s) => String(s)
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{20E3}]/gu, '')
    .replace(/[\[\]【】<>「」:：|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  ZSN.labelKind = (label) => {
    const l = stripEmoji(label).toLowerCase();
    if (/일차|날짜|일자|day|date|d\+/.test(l)) return 'day';
    if (/장소|위치|place|location|배경/.test(l)) return 'place';
    if (/상황|사건|scene|situation|현재/.test(l)) return 'situation';
    if (/시간|시각|time/.test(l)) return 'time';
    if (/날씨|weather/.test(l)) return 'weather';
    return 'other';
  };

  // 크리에이터들이 본문에 쓰는 상태창 줄도 읽는다. 예) "📍 장소  검은 숲", "[장소: 학교 옥상]", "📅 날짜: 3일차"
  const TEXT_INFO_LINE = /^\s*[\[【]?\s*([\p{Extended_Pictographic}\u{FE0F}]+)?\s*(날짜|일차|일자|장소|위치|상황|시간|시각|날씨)\s*([:：]|\s{1,})\s*(.+?)\s*[\]】]?\s*$/u;

  ZSN.infoFromText = (text) => {
    const found = [];
    for (const line of String(text || '').split(/\r?\n/)) {
      if (line.length > 120) continue;
      const m = TEXT_INFO_LINE.exec(line.replace(/\*/g, ''));
      if (!m) continue;
      const hasMarker = !!m[1] || /[:：]/.test(m[3]) || /^\s*[\[【]/.test(line);
      if (!hasMarker) continue; // "장소 이동을 하자" 같은 일반 문장은 제외
      const value = m[4].replace(/^[-–·\s]+/, '').trim();
      if (value) found.push({ label: `${m[1] || ''} ${m[2]}`.trim(), value });
    }
    return found;
  };

  ZSN.messageInfo = (msg) => {
    const info = {};
    const extra = [];
    const apply = (label, value) => {
      const kind = ZSN.labelKind(label);
      if (kind === 'other') extra.push({ label: stripEmoji(label), value });
      else if (!info[kind]) info[kind] = value;
    };
    for (const p of msg.parts) {
      if (p.type === 'INFO') p.scenes.forEach((s) => apply(s.label, s.value));
      else if (p.type === 'TEXT' && msg.sender !== 'USER') ZSN.infoFromText(p.text).forEach((s) => apply(s.label, s.value));
    }
    if (extra.length) info.extra = extra;
    return info;
  };

  // ---------- 대사 추출 ----------

  // *지문* 을 걷어내고 실제로 말한 대사만 남긴다. 지문 표시가 없고 따옴표가 있으면 따옴표 안만 대사로 본다.
  ZSN.spokenLines = (text) => {
    const src = String(text || '');
    const out = [];
    const push = (s) => {
      const t = s.replace(/\s+/g, ' ').trim();
      if (t && /[\p{L}\p{N}]/u.test(t)) out.push(t);
    };
    if (src.includes('*')) {
      src.replace(/\*[^*]*\*/g, '\n').split(/\r?\n/).forEach(push);
    } else if (/["“”]/.test(src)) {
      const re = /["“]([^"“”]+)["”]/g;
      let m;
      while ((m = re.exec(src))) push(m[1]);
    } else {
      src.split(/\r?\n/).forEach(push);
    }
    return out.filter((l) => !TEXT_INFO_LINE.test(l));
  };

  ZSN.narrationText = (text) => {
    const src = String(text || '');
    const pieces = [];
    src.replace(/\*([^*]+)\*/g, (_, inner) => { pieces.push(inner.trim()); return ''; });
    return pieces.join(' ');
  };

  // ---------- 스토리 만들기 ----------

  const isNarrator = (part) => part.position === 'NARRATOR' || /내레이터|나레이터|narrator/i.test(part.speaker || '');

  ZSN.buildStory = (record) => {
    const messages = ZSN.sortMessages(record && record.messages);
    const scenes = [];
    const lines = [];
    const speakers = new Map();
    let cur = { day: null, place: null, time: null };
    let hasAnyInfo = false;

    const newScene = (info, msg) => {
      const scene = {
        index: scenes.length,
        day: info.day || cur.day,
        place: info.place || cur.place,
        time: info.time || null,
        beats: [],
        messageIds: [],
        lineCount: 0,
        userTurns: 0,
        speakers: new Set(),
        firstLine: null,
        startTime: msg.time
      };
      scenes.push(scene);
      return scene;
    };

    for (const msg of messages) {
      const info = ZSN.messageInfo(msg);
      const hasInfo = !!(info.day || info.place || info.situation);
      if (hasInfo) hasAnyInfo = true;

      let scene = scenes[scenes.length - 1];
      const dayChanged = info.day && info.day !== cur.day;
      const placeChanged = info.place && info.place !== cur.place;
      if (!scene || dayChanged || placeChanged) {
        // 상황창이 첫 대사 뒤에 따로 오는 경우(제타 소개 메시지가 이렇게 옴), 아직 일차·장소가 없는 장면에 채워 넣는다
        if (scene && !scene.day && !scene.place) {
          scene.day = info.day || scene.day;
          scene.place = info.place || scene.place;
        } else {
          scene = newScene(info, msg);
        }
      }
      if (info.day) cur.day = info.day;
      if (info.place) cur.place = info.place;
      if (info.time) { cur.time = info.time; scene.time = info.time; }
      if (info.situation) {
        const last = scene.beats[scene.beats.length - 1];
        if (!last || last.text !== info.situation) scene.beats.push({ text: info.situation, msgId: msg.id, time: info.time || null });
      }
      if (info.extra) scene.extra = info.extra;
      scene.messageIds.push(msg.id);
      if (msg.sender === 'USER') scene.userTurns += 1;

      for (const part of msg.parts) {
        if (part.type !== 'TEXT') continue;
        const narrator = isNarrator(part);
        const speaker = msg.sender === 'USER' ? (part.speaker || '나') : (narrator ? '내레이터' : (part.speaker || '캐릭터'));
        const said = narrator ? [] : ZSN.spokenLines(part.text);
        if (!speakers.has(speaker)) {
          speakers.set(speaker, {
            name: speaker,
            isUser: msg.sender === 'USER',
            isNarrator: narrator,
            lineCount: 0,
            messageCount: 0,
            firstScene: scene.index,
            lastScene: scene.index,
            lastLine: null,
            scenes: new Set()
          });
        }
        const sp = speakers.get(speaker);
        sp.messageCount += 1;
        sp.lastScene = scene.index;
        sp.scenes.add(scene.index);
        if (!narrator) scene.speakers.add(speaker);
        said.forEach((text, i) => {
          const line = {
            key: `${msg.id}#${msg.parts.indexOf(part)}#${i}`,
            msgId: msg.id,
            speaker,
            isUser: msg.sender === 'USER',
            text,
            scene: scene.index,
            time: msg.time,
            intro: msg.intro
          };
          lines.push(line);
          sp.lineCount += 1;
          sp.lastLine = line;
          scene.lineCount += 1;
          if (!scene.firstLine && !line.isUser) scene.firstLine = line;
        });
      }
    }

    // 상황창이 한 번도 없는 대화방: 유저 턴 8번마다 "챕터"로 나눈다
    let chaptered = false;
    if (!hasAnyInfo && scenes.length === 1 && scenes[0].userTurns > 8) {
      chaptered = true;
      const all = scenes.pop();
      const byId = new Map(messages.map((m) => [m.id, m]));
      let chunk = null;
      let turns = 0;
      for (const id of all.messageIds) {
        const msg = byId.get(id);
        if (!chunk || (msg.sender === 'USER' && turns >= 8)) {
          chunk = { index: scenes.length, day: null, place: null, time: null, beats: [], messageIds: [], lineCount: 0, userTurns: 0, speakers: new Set(), firstLine: null, startTime: msg.time, chapter: true };
          scenes.push(chunk);
          turns = 0;
        }
        if (msg.sender === 'USER') { turns += 1; chunk.userTurns += 1; }
        chunk.messageIds.push(id);
      }
      const sceneOf = new Map();
      scenes.forEach((s) => s.messageIds.forEach((id) => sceneOf.set(id, s.index)));
      for (const sp of speakers.values()) { sp.scenes = new Set(); sp.firstScene = Infinity; sp.lastScene = 0; }
      for (const line of lines) {
        line.scene = sceneOf.get(line.msgId) || 0;
        const s = scenes[line.scene];
        s.lineCount += 1;
        if (!line.isUser) s.speakers.add(line.speaker);
        if (!s.firstLine && !line.isUser) s.firstLine = line;
        const sp = speakers.get(line.speaker);
        sp.scenes.add(line.scene);
        sp.firstScene = Math.min(sp.firstScene, line.scene);
        sp.lastScene = Math.max(sp.lastScene, line.scene);
      }
      for (const sp of speakers.values()) if (sp.firstScene === Infinity) sp.firstScene = 0;
    }

    const current = {
      day: cur.day,
      place: cur.place,
      time: cur.time,
      situation: null
    };
    const lastScene = scenes[scenes.length - 1];
    if (lastScene && lastScene.beats.length) current.situation = lastScene.beats[lastScene.beats.length - 1].text;

    return {
      messages,
      scenes,
      lines,
      speakers: [...speakers.values()],
      current,
      hasAnyInfo,
      chaptered,
      messageCount: messages.length
    };
  };

  ZSN.sceneTitle = (scene) => {
    if (scene.chapter) return `챕터 ${scene.index + 1}`;
    const bits = [];
    if (scene.day) bits.push(scene.day);
    if (scene.place) bits.push(scene.place);
    return bits.length ? bits.join(' · ') : (scene.index === 0 ? '프롤로그' : `장면 ${scene.index + 1}`);
  };

  // ---------- 마크다운 내보내기 ----------

  ZSN.toMarkdown = (record, story, favorites) => {
    const title = (record.plot && record.plot.title) || '제타 대화';
    const favKeys = new Set((favorites || []).map((f) => f.key));
    const out = [`# ${title} — 스토리 노트`, ''];
    out.push(`- 정리한 메시지: ${story.messageCount}개 / 장면 ${story.scenes.length}개`);
    if (story.current.day || story.current.place) {
      out.push(`- 현재: ${[story.current.day, story.current.place].filter(Boolean).join(' · ')}${story.current.situation ? ` — ${story.current.situation}` : ''}`);
    }
    out.push('', '## 등장인물', '');
    story.speakers.filter((s) => !s.isNarrator).forEach((s) => {
      out.push(`- **${s.name}**${s.isUser ? ' (나)' : ''} — 대사 ${s.lineCount}줄, ${s.firstScene + 1}번째 장면 첫 등장`);
    });
    story.scenes.forEach((scene) => {
      out.push('', `## ${scene.index + 1}. ${ZSN.sceneTitle(scene)}`, '');
      scene.beats.forEach((b) => out.push(`- 🎬 ${b.text}`));
      if (scene.beats.length) out.push('');
      story.lines.filter((l) => l.scene === scene.index).forEach((l) => {
        out.push(`- **${l.speaker}**: ${l.text}${favKeys.has(l.key) ? ' ★' : ''}`);
      });
    });
    if (favorites && favorites.length) {
      out.push('', '## ★ 즐겨찾은 대사', '');
      favorites.forEach((f) => out.push(`- **${f.speaker}**: ${f.text}`));
    }
    out.push('', `_제타 스토리 노트로 정리함 · ${new Date().toLocaleString('ko-KR')}_`, '');
    return out.join('\n');
  };

  root.ZSN = ZSN;
  if (typeof module !== 'undefined' && module.exports) module.exports = ZSN;
})(typeof globalThis !== 'undefined' ? globalThis : this);
