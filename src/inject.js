/*
 * 제타 스토리 노트 — 페이지(MAIN world) 스크립트
 *
 * 제타 웹이 스스로 주고받는 대화 API 응답을 "같이 읽기만" 한다.
 *  - GET  /v1/rooms/{roomId}                 → 플롯(캐릭터) 정보
 *  - GET  /v1/rooms/{roomId}/messages?...    → 대화 기록 (스크롤로 불러오는 이전 기록 포함)
 *  - POST /v1/rooms/{roomId}/messages/stream → 새 답장 (SSE, CHAT_COMPLETE 이벤트)
 * 요청을 새로 보내거나, 토큰·쿠키를 건드리지 않는다. 응답은 clone()으로 복제해서 읽는다.
 */
(() => {
  if (window.__zetaStoryNoteInjected) return;
  window.__zetaStoryNoteInjected = true;

  const ROOM_API = /^https:\/\/api\.zeta-ai\.io\/v\d+\/rooms\/([0-9a-f-]{36})(\/[^?#]*)?/i;
  const TARGET_ORIGIN = window.location.origin;

  const post = (type, payload) => {
    try {
      window.postMessage({ __zetaStoryNote: true, type, payload }, TARGET_ORIGIN);
    } catch (_) { /* noop */ }
  };

  // 응답 JSON 안에서 메시지 객체(id: "MESSAGE-...", contents: [...])를 찾아 모은다.
  const collectMessages = (node, out = [], depth = 0) => {
    if (!node || typeof node !== 'object' || depth > 5) return out;
    if (Array.isArray(node)) {
      for (const item of node) collectMessages(item, out, depth + 1);
      return out;
    }
    if (typeof node.id === 'string' && node.id.startsWith('MESSAGE-') && Array.isArray(node.contents)) {
      out.push(node);
      return out;
    }
    for (const key of Object.keys(node)) {
      const v = node[key];
      if (v && typeof v === 'object') collectMessages(v, out, depth + 1);
    }
    return out;
  };

  const pickRoom = (data) => {
    if (!data || typeof data !== 'object') return null;
    const plot = data.plot || {};
    return {
      title: plot.name || data.title || '',
      plotId: plot.id || null,
      imageUrl: plot.imageUrl || null,
      characters: Array.isArray(plot.characters)
        ? plot.characters.map((c) => ({ name: c.name, imageUrl: c.imageUrl || null }))
        : []
    };
  };

  const readEventStream = async (res, roomId) => {
    if (!res.body) return;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    const flush = (block) => {
      const data = block
        .split(/\r?\n/)
        .filter((l) => l.startsWith('data:'))
        .map((l) => l.slice(5).trimStart())
        .join('\n');
      if (!data) return;
      let evt;
      try { evt = JSON.parse(data); } catch (_) { return; }
      if (evt && evt.event === 'IN_PROGRESS') return; // 스트리밍 중간 조각은 무시, 완성본만 저장
      const messages = collectMessages(evt);
      if (messages.length) post('messages', { roomId, messages, source: 'stream' });
    };
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop();
        blocks.forEach(flush);
      }
      buffer += decoder.decode();
      if (buffer.trim()) flush(buffer);
    } catch (_) { /* 스트림이 끊겨도 본 화면에는 영향 없음 */ }
  };

  const handleResponse = (res, roomId, path, method) => {
    if (!res || !res.ok) return;
    if (method === 'DELETE') {
      const m = /\/messages\/(MESSAGE-[^/]+)$/.exec(path);
      if (m) post('delete', { roomId, id: decodeURIComponent(m[1]) });
      return;
    }
    const type = (res.headers.get('content-type') || '').toLowerCase();
    if (type.includes('text/event-stream')) {
      readEventStream(res.clone(), roomId);
      return;
    }
    if (!type.includes('json')) return;
    res.clone().json().then((data) => {
      if (!path || path === '/') {
        const room = pickRoom(data);
        if (room) post('room', { roomId, room });
        return; // 방 정보의 lastMessage는 일부 필드만 있어서 저장하지 않는다
      }
      const messages = collectMessages(data);
      if (messages.length) post('messages', { roomId, messages, source: path });
    }).catch(() => {});
  };

  const originalFetch = window.fetch;
  if (typeof originalFetch !== 'function') return;

  const patchedFetch = function (input, init) {
    const promise = originalFetch.apply(this, arguments);
    try {
      const url = typeof input === 'string' ? input
        : input instanceof URL ? input.href
        : input && input.url;
      const match = url && ROOM_API.exec(url);
      if (match) {
        const method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
        const roomId = match[1].toLowerCase();
        const path = match[2] || '';
        promise.then((res) => {
          try { handleResponse(res, roomId, path, method); } catch (_) { /* noop */ }
        }, () => {});
      }
    } catch (_) { /* 어떤 경우에도 원래 요청은 그대로 */ }
    return promise;
  };
  try {
    Object.defineProperty(patchedFetch, 'name', { value: 'fetch' });
    patchedFetch.toString = () => originalFetch.toString();
  } catch (_) { /* noop */ }
  window.fetch = patchedFetch;

  post('ready', { href: location.href });
})();
