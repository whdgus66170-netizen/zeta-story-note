/*
 * 스토리 노트 content script (격리된 world)
 * inject.js가 보내준 대화 데이터를 대화방별로 chrome.storage.local에 쌓고,
 * 페이지에 스토리 노트 버튼과 장면 전환 알림을 띄운다.
 */
(() => {
  const ZSN = globalThis.ZSN;
  const SETTINGS_KEY = 'zsn:settings';
  const roomKey = (id) => `room:${id}`;
  const DEFAULT_SETTINGS = { sceneToast: true, launcher: true };

  let settings = { ...DEFAULT_SETTINGS };
  const alive = () => {
    try { return !!chrome.runtime && !!chrome.runtime.id; } catch (_) { return false; }
  };

  chrome.storage.local.get(SETTINGS_KEY).then((v) => {
    settings = { ...DEFAULT_SETTINGS, ...(v[SETTINGS_KEY] || {}) };
    syncLauncher();
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[SETTINGS_KEY]) {
      settings = { ...DEFAULT_SETTINGS, ...(changes[SETTINGS_KEY].newValue || {}) };
      syncLauncher();
    }
  });

  // ---------- 저장 (방마다 순서대로 처리) ----------

  let queue = Promise.resolve();
  const enqueue = (job) => {
    queue = queue.then(job).catch((e) => console.debug('[스토리 노트]', e));
    return queue;
  };

  const loadRecord = async (roomId) => {
    const key = roomKey(roomId);
    const v = await chrome.storage.local.get(key);
    return v[key] || { roomId, plot: null, messages: {}, lastInfo: null, createdAt: Date.now(), updatedAt: 0 };
  };

  const saveRecord = (record) => {
    record.updatedAt = Date.now();
    return chrome.storage.local.set({ [roomKey(record.roomId)]: record });
  };

  const handleMessages = (roomId, rawMessages, source) => enqueue(async () => {
    if (!alive()) return;
    const record = await loadRecord(roomId);
    const fresh = [];
    let changed = false;
    for (const raw of rawMessages) {
      const msg = ZSN.normalizeMessage(raw);
      if (!msg) continue;
      const prev = record.messages[msg.id];
      if (!prev) fresh.push(msg);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(msg)) {
        record.messages[msg.id] = msg;
        changed = true;
      }
    }
    if (!changed) return;

    // 장면 전환 감지: 가장 최근 상황창 기준으로 일차/장소가 바뀌었는지
    const story = ZSN.buildStory(record);
    const now = { day: story.current.day, place: story.current.place };
    const before = record.lastInfo;
    record.lastInfo = now;
    await saveRecord(record);

    const isLive = source === 'stream';
    if (isLive && before && fresh.length && (now.day !== before.day || now.place !== before.place)) {
      const scene = story.scenes[story.scenes.length - 1];
      showSceneToast(scene, story.scenes.length);
    }
  });

  const handleRoom = (roomId, room) => enqueue(async () => {
    if (!alive()) return;
    const record = await loadRecord(roomId);
    record.plot = { ...(record.plot || {}), ...room };
    await saveRecord(record);
  });

  const handleDelete = (roomId, id) => enqueue(async () => {
    if (!alive()) return;
    const record = await loadRecord(roomId);
    if (!record.messages[id]) return;
    delete record.messages[id];
    await saveRecord(record);
  });

  window.addEventListener('message', (e) => {
    if (e.source !== window || !e.data || e.data.__zetaStoryNote !== true) return;
    const { type, payload } = e.data;
    if (!payload) return;
    if (type === 'messages' && payload.roomId && Array.isArray(payload.messages)) handleMessages(payload.roomId, payload.messages, payload.source);
    else if (type === 'room' && payload.roomId) handleRoom(payload.roomId, payload.room);
    else if (type === 'delete' && payload.roomId) handleDelete(payload.roomId, payload.id);
  });

  // ---------- 페이지 UI (버튼 + 알림) ----------

  let host = null;
  let shadow = null;

  const ensureUI = () => {
    if (host || !document.body) return !!host;
    host = document.createElement('div');
    host.id = 'zeta-story-note-root';
    host.style.cssText = 'position:fixed;inset:auto 0 0 auto;z-index:2147483000;';
    shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = `
      <style>
        :host { all: initial; }
        .launcher {
          position: fixed; right: 18px; bottom: 96px;
          display: flex; align-items: center; gap: 6px;
          padding: 9px 14px 9px 11px; border-radius: 999px;
          background: #24212c; color: #f3efff;
          border: 1px solid rgba(255, 255, 255, .14);
          box-shadow: 0 6px 24px rgba(0,0,0,.35);
          font: 600 13px/1 Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif;
          cursor: pointer;
          transition: background .15s ease;
        }
        .launcher:hover { background: #2e2a38; }
        .launcher[hidden] { display: none; }
        .toast {
          position: fixed; left: 50%; top: 72px; transform: translate(-50%, -12px);
          min-width: 240px; max-width: min(420px, 86vw);
          padding: 12px 16px; border-radius: 14px;
          background: #24212c;
          color: #fff; border: 1px solid rgba(255, 255, 255, .12);
          box-shadow: 0 10px 30px rgba(0,0,0,.4);
          font: 500 13px/1.45 Pretendard, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif;
          opacity: 0; pointer-events: none; transition: opacity .25s ease, transform .25s ease;
        }
        .toast.show { opacity: 1; transform: translate(-50%, 0); pointer-events: auto; }
        .toast b { display: block; font-size: 12px; font-weight: 500; color: #a9a2b8; margin-bottom: 2px; }
        .toast .title { font-size: 15px; font-weight: 700; }
        .toast .sub { color: #d9d2ee; margin-top: 2px; }
      </style>
      <button class="launcher" type="button" hidden title="스토리 노트 열기"><svg width="15" height="15" viewBox="0 0 20 20" aria-hidden="true"><path d="M3 4.5c2.5-1 5-1 7 .8v10.5c-2-1.6-4.5-1.6-7-.6zM17 4.5c-2.5-1-5-1-7 .8v10.5c2-1.6 4.5-1.6 7-.6z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>스토리 노트</button>
      <div class="toast" role="status" aria-live="polite"></div>
    `;
    shadow.querySelector('.launcher').addEventListener('click', openPanel);
    document.documentElement.appendChild(host);
    return true;
  };

  const inRoom = () => /\/rooms\/[0-9a-f-]{36}/i.test(location.pathname);

  function syncLauncher() {
    if (!ensureUI()) return;
    shadow.querySelector('.launcher').hidden = !(inRoom() && settings.launcher);
  }

  let toastTimer = null;
  const toast = (html, ms = 4200) => {
    if (!ensureUI()) return;
    const el = shadow.querySelector('.toast');
    el.innerHTML = html;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function showSceneToast(scene, count) {
    if (!settings.sceneToast || !scene) return;
    const sub = scene.beats.length ? scene.beats[scene.beats.length - 1].text : '';
    toast(`<b>장면이 바뀌었어요 (${count})</b><div class="title">${esc(ZSN.sceneTitle(scene))}</div>${sub ? `<div class="sub">${esc(sub)}</div>` : ''}`);
  }

  async function openPanel() {
    try {
      const res = await chrome.runtime.sendMessage({ type: 'zsn:openPanel' });
      if (!res || !res.ok) throw new Error(res && res.error);
    } catch (_) {
      toast('<div class="sub">주소창 오른쪽 확장 프로그램 버튼에서 스토리 노트를 눌러 주세요.</div>', 5200);
    }
  }

  // 제타는 화면 전환을 새로고침 없이 하므로 주소 변화를 지켜본다
  let lastHref = '';
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      syncLauncher();
    }
  }, 700);
  document.addEventListener('DOMContentLoaded', syncLauncher);
})();
