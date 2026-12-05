/* sechan IELTS — 호주 이민 영어 4영역 훈련 웹앱
 *  - Supabase board_state id='ielts' 양방향 동기화 (sechan-study의 id='study'와 분리)
 *  - 홈: 목표·D-day · 오늘의 루틴 · 제미나이 공부방 3곳 · 오늘 복습·약점 · 최근 모의고사
 *  - 탭: 리스닝 / 스피킹 / 리딩 / 라이팅 / 단어·메모(어휘장·모의고사·자유 메모)
 *  - PIN 잠금, 다크 테마, 삭제 tombstone으로 기기 간 병합에서도 삭제 유지
 */
(function () {
  'use strict';

  const CFG = window.IELTS_CONFIG || {};
  const SKEY = 'sechan-ielts-v1';
  const PKEY = 'sechan-ielts-pin';
  const TKEY = 'sechan-ielts-theme';
  const DEFAULT_PIN = '0823';

  const AREAS = [
    {
      key: 'listening', label: '리스닝', en: 'Listening', icon: '🎧', color: '#0e7490',
      room: 'gemini-ls', routine: '1세트 듣고 오답 기록',
      sub: 'Section 1~4 · 숫자·철자·말 바꾸기',
      tips: ['정답 직전 신호어(however, actually, so)를 표시하며 듣기', '숫자·이름은 들은 즉시 받아 적기', '답안지에 옮겨 적을 때 철자·단수/복수 확인']
    },
    {
      key: 'speaking', label: '스피킹', en: 'Speaking', icon: '🗣️', color: '#9d174d',
      room: 'gemini-ls', routine: 'Part 1 3문 + Part 2 1개',
      sub: 'Part 1·2·3 · 유창성·표현',
      tips: ['Part 1은 두 문장 이상으로, 이유를 붙여 답하기', 'Part 2는 1분 메모 → 도입-본문-마무리로 끊지 않기', '막히면 "What I mean is…"로 되돌리기']
    },
    {
      key: 'reading', label: '리딩', en: 'Reading', icon: '📖', color: '#1d4ed8',
      room: 'gemini-r', routine: '1지문 20분 타이머',
      sub: '지문별 오답(T/F/NG·빈칸) · 시간 기록',
      tips: ['T/F/NG는 본문 근거 문장에 밑줄부터', '빈칸은 품사부터 확인하고 지문에서 같은 품사 찾기', '지문당 20분 타이머 — 못 푼 문제는 과감히 넘기기']
    },
    {
      key: 'writing', label: '라이팅', en: 'Writing', icon: '✍️', color: '#b45309',
      room: 'gemini-w', routine: 'Task 1·2 중 1개 첨삭',
      sub: 'Task 1·2 · 첨삭 전/후',
      tips: ['Task 2는 입장을 첫 문단에 분명히', '문단마다 주장-근거-예시 한 세트', '제출 전 관사·수일치·철자만 다시 훑기']
    }
  ];
  const AREA_MAP = {};
  AREAS.forEach((a) => { AREA_MAP[a.key] = a; });

  const DEFAULT_ROOMS = [
    { id: 'gemini-ls', area: 'listening,speaking', no: '①', title: '리스닝 · 스피킹', desc: '받아쓰기·Part 1~3 답변 교정', url: 'https://gemini.google.com/app/62731dc305e22794' },
    { id: 'gemini-r', area: 'reading', no: '②', title: '리딩', desc: 'T/F/NG·빈칸·시간 단축 훈련', url: 'https://gemini.google.com/app/5f16ee8f957a8c1c' },
    { id: 'gemini-w', area: 'writing', no: '③', title: 'Writing', desc: 'Task 1·2 첨삭과 표현 교정', url: 'https://gemini.google.com/app/a56d7c099499bde9' }
  ];

  const KINDS = { wrong: '오답', correction: '첨삭', feedback: '피드백', note: '메모' };
  const KIND_KEYS = Object.keys(KINDS);

  /* ── 상태 ─────────────────────────────────────────── */
  const state = {
    data: defaultData(),
    unlocked: false,
    sync: 'idle',
    dirty: false,
    filter: 'all',
    vocabFilter: 'all',
    delArm: null,
    delTimer: null,
    area: null
  };

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const nowISO = () => new Date().toISOString();
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

  function todayStr(d) {
    const t = d ? new Date(d) : new Date();
    return t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0') + '-' + String(t.getDate()).padStart(2, '0');
  }
  function dayDiff(a, b) {
    const A = new Date(a + 'T00:00:00'), B = new Date(b + 'T00:00:00');
    return Math.round((A - B) / 86400000);
  }
  function fmtDay(at) {
    if (!at) return '';
    const s = String(at);
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s.slice(5).replace('-', '/');
    const d = new Date(s);
    if (isNaN(d)) return s;
    const t = new Date();
    const same = d.toDateString() === t.toDateString();
    const y = new Date(t.getTime() - 86400000);
    const yest = d.toDateString() === y.toDateString();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    if (same) return '오늘 ' + hm;
    if (yest) return '어제 ' + hm;
    return (String(d.getMonth() + 1).padStart(2, '0')) + '/' + String(d.getDate()).padStart(2, '0') + ' ' + hm;
  }
  function ts(v) {
    if (!v) return 0;
    const t = Date.parse(v);
    return isNaN(t) ? 0 : t;
  }
  function uid(p) { return (p || 'x') + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function debounce(fn, ms) {
    let h;
    return function () {
      const args = arguments, ctx = this;
      clearTimeout(h);
      h = setTimeout(() => fn.apply(ctx, args), ms);
    };
  }
  function toast(msg) {
    const t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { t.hidden = true; }, 2400);
  }
  function band(v) {
    return 'Band ' + (Math.round(v * 2) / 2).toFixed(1);
  }
  function overallOf(m) {
    const xs = [m.listening, m.reading, m.writing, m.speaking].filter((x) => typeof x === 'number' && x > 0);
    if (!xs.length) return 0;
    const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
    return Math.round(avg * 2) / 2;
  }

  /* ── 데이터 ───────────────────────────────────────── */
  function defaultData() {
    return {
      v: 1,
      settings: { target: 7, examDate: '', updatedAt: null },
      rooms: DEFAULT_ROOMS.map((r) => Object.assign({}, r)),
      items: [],
      vocab: [],
      mocks: [],
      memo: { text: '', updatedAt: null },
      routine: {},
      deleted: {},
      savedAt: null
    };
  }

  function normArea(a) {
    const s = String(a || '').trim().toLowerCase();
    if (AREA_MAP[s]) return s;
    const al = { l: 'listening', s: 'speaking', r: 'reading', w: 'writing', '리스닝': 'listening', '듣기': 'listening', '스피킹': 'speaking', '말하기': 'speaking', '리딩': 'reading', '읽기': 'reading', '라이팅': 'writing', '쓰기': 'writing' };
    return al[s] || 'listening';
  }
  function tagsOf(v) {
    if (Array.isArray(v)) return v.map((x) => String(x).trim()).filter(Boolean).slice(0, 12);
    return String(v || '').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 12);
  }
  function normItem(it) {
    if (!isObj(it)) return null;
    const at = String(it.at || nowISO());
    return {
      id: String(it.id || uid('it')),
      area: normArea(it.area),
      kind: KINDS[it.kind] ? it.kind : 'note',
      title: String(it.title || ''),
      q: String(it.q || ''),
      mine: String(it.mine || ''),
      correct: String(it.correct || ''),
      explain: String(it.explain || ''),
      tags: tagsOf(it.tags),
      mins: Number(it.mins) > 0 ? Number(it.mins) : 0,
      at,
      done: !!it.done,
      doneAt: it.doneAt ? String(it.doneAt) : null,
      source: String(it.source || '')
    };
  }
  function normVocab(v) {
    if (!isObj(v) || !String(v.word || '').trim()) return null;
    return {
      id: String(v.id || uid('vo')),
      word: String(v.word).trim(),
      meaning: String(v.meaning || ''),
      example: String(v.example || ''),
      area: normArea(v.area),
      at: String(v.at || nowISO()),
      done: !!v.done,
      doneAt: v.doneAt ? String(v.doneAt) : null
    };
  }
  function normMock(m) {
    if (!isObj(m)) return null;
    const out = {
      id: String(m.id || uid('mk')),
      date: String(m.date || todayStr()),
      listening: Number(m.listening) || 0,
      reading: Number(m.reading) || 0,
      writing: Number(m.writing) || 0,
      speaking: Number(m.speaking) || 0,
      note: String(m.note || ''),
      at: String(m.at || nowISO())
    };
    out.overall = overallOf(out);
    return out;
  }
  function normRoom(r, i) {
    if (!isObj(r) || !r.url) return null;
    return {
      id: String(r.id || 'room-' + i),
      area: String(r.area || ''),
      no: String(r.no || '①②③④⑤⑥'[i] || '·'),
      title: String(r.title || '공부방'),
      desc: String(r.desc || ''),
      url: String(r.url)
    };
  }
  function normRoutine(r) {
    const out = {};
    if (!isObj(r)) return out;
    Object.keys(r).forEach((d) => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(d) && isObj(r[d])) {
        const day = {};
        AREAS.forEach((a) => { if (r[d][a.key]) day[a.key] = String(r[d][a.key]); });
        if (Object.keys(day).length) out[d] = day;
      }
    });
    return out;
  }
  function normalize(d) {
    const base = defaultData();
    const src = isObj(d) ? d : {};
    const out = Object.assign(base, src);
    out.settings = Object.assign({ target: 7, examDate: '', updatedAt: null }, isObj(src.settings) ? src.settings : {});
    out.settings.target = Math.min(9, Math.max(1, Number(out.settings.target) || 7));
    out.settings.examDate = String(out.settings.examDate || '');
    out.rooms = (Array.isArray(src.rooms) ? src.rooms : []).map(normRoom).filter(Boolean);
    if (!out.rooms.length) out.rooms = DEFAULT_ROOMS.map((r) => Object.assign({}, r));
    DEFAULT_ROOMS.forEach((dr) => {
      if (!out.rooms.some((r) => r.url === dr.url)) out.rooms.push(Object.assign({}, dr));
    });
    out.items = (Array.isArray(src.items) ? src.items : []).map(normItem).filter(Boolean);
    out.vocab = (Array.isArray(src.vocab) ? src.vocab : []).map(normVocab).filter(Boolean);
    out.mocks = (Array.isArray(src.mocks) ? src.mocks : []).map(normMock).filter(Boolean);
    out.memo = isObj(src.memo) ? { text: String(src.memo.text || ''), updatedAt: src.memo.updatedAt || null }
      : (typeof src.memo === 'string' ? { text: src.memo, updatedAt: null } : { text: '', updatedAt: null });
    out.routine = normRoutine(src.routine);
    out.deleted = isObj(src.deleted) ? src.deleted : {};
    return out;
  }

  /* ── 병합 ─────────────────────────────────────────── */
  function mergeDone(l, r) {
    // doneAt이 있는 쪽(취소 포함)을 따르고, 둘 다 없으면 OR
    if (l.doneAt && r.doneAt) return ts(l.doneAt) >= ts(r.doneAt) ? { done: l.done, doneAt: l.doneAt } : { done: r.done, doneAt: r.doneAt };
    if (l.doneAt) return { done: l.done, doneAt: l.doneAt };
    if (r.doneAt) return { done: r.done, doneAt: r.doneAt };
    return { done: !!(l.done || r.done), doneAt: null };
  }
  function mergeList(localArr, remoteArr, norm, idPrefix) {
    const map = {};
    const add = (raw, side) => {
      const x = norm(raw);
      if (!x) return;
      const cur = map[x.id];
      if (!cur) { map[x.id] = x; return; }
      const newer = ts(x.at) >= ts(cur.at) ? x : cur;
      const older = newer === x ? cur : x;
      const m = Object.assign({}, older, newer);
      if ('done' in newer) Object.assign(m, mergeDone(older, newer));
      map[x.id] = m;
    };
    (localArr || []).forEach((x) => add(x, 'l'));
    (remoteArr || []).forEach((x) => add(x, 'r'));
    return Object.keys(map).map((k) => map[k]);
  }

  function mergeData(local, remote) {
    const l = normalize(local), r = normalize(remote);
    const out = normalize(local);
    // 삭제 표시: 둘 중 최신 시각 유지
    out.deleted = Object.assign({}, r.deleted);
    Object.keys(l.deleted || {}).forEach((k) => {
      if (!out.deleted[k] || ts(l.deleted[k]) > ts(out.deleted[k])) out.deleted[k] = l.deleted[k];
    });

    out.items = mergeList(l.items, r.items, normItem);
    out.vocab = mergeList(l.vocab, r.vocab, normVocab);
    out.mocks = mergeList(l.mocks, r.mocks, normMock);
    out.items = out.items.filter((x) => !(out.deleted[x.id] && ts(out.deleted[x.id]) >= ts(x.at))).sort((a, b) => ts(b.at) - ts(a.at));
    out.vocab = out.vocab.filter((x) => !(out.deleted[x.id] && ts(out.deleted[x.id]) >= ts(x.at))).sort((a, b) => ts(b.at) - ts(a.at));
    out.mocks = out.mocks.filter((x) => !(out.deleted[x.id] && ts(out.deleted[x.id]) >= ts(x.at))).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : ts(b.at) - ts(a.at)));

    // 자유 메모: updatedAt 최신
    const lm = l.memo, rm = r.memo;
    out.memo = (!rm.updatedAt || (lm.updatedAt && ts(lm.updatedAt) >= ts(rm.updatedAt))) ? lm : rm;

    // 설정: updatedAt 최신, 없으면 로컬
    const ls = l.settings, rs = r.settings;
    out.settings = (!rs.updatedAt || (ls.updatedAt && ts(ls.updatedAt) >= ts(rs.updatedAt))) ? ls : rs;

    // 루틴: 날짜별 합집합(체크는 유지)
    out.routine = Object.assign({}, r.routine);
    Object.keys(l.routine).forEach((d) => {
      out.routine[d] = Object.assign({}, out.routine[d] || {}, l.routine[d]);
    });

    // 공부방: URL 기준, 로컬 우선 + 원격 추가
    const rooms = [];
    l.rooms.concat(r.rooms).forEach((rm2) => { if (!rooms.some((x) => x.url === rm2.url)) rooms.push(rm2); });
    out.rooms = rooms;

    out.savedAt = l.savedAt || r.savedAt || null;
    return out;
  }

  /* ── Supabase ─────────────────────────────────────── */
  function setSync(s) {
    state.sync = s;
    const b = $('#sync-badge');
    if (!b) return;
    b.dataset.state = s;
    b.textContent = ({ idle: '○', saving: '↻ 저장 중', saved: '✓ 저장됨', error: '! 연결 안 됨', offline: '· 로컬' })[s] || '○';
    b.title = '동기화: ' + s;
  }
  function loadLocal() {
    try {
      const raw = localStorage.getItem(SKEY);
      if (raw) state.data = normalize(JSON.parse(raw));
    } catch (e) { /* ignore */ }
  }
  const saveLocal = debounce(() => {
    try { localStorage.setItem(SKEY, JSON.stringify(state.data)); } catch (e) { }
  }, 200);

  async function fetchRemote() {
    if (!CFG.url || !CFG.rowId) return null;
    const res = await fetch(`${CFG.url}/rest/v1/${CFG.table}?id=eq.${encodeURIComponent(CFG.rowId)}&select=data,updated_at`, {
      headers: { apikey: CFG.anonKey, Authorization: `Bearer ${CFG.anonKey}` }
    });
    if (!res.ok) throw new Error('http ' + res.status);
    const rows = await res.json();
    if (!rows.length) return null;
    return { data: rows[0].data || {}, updatedAt: rows[0].updated_at };
  }

  async function pull(force) {
    if (!CFG.url || !CFG.rowId) { setSync('offline'); return; }
    try {
      const row = await fetchRemote();
      if (!row) { setSync('saved'); return; }
      const remoteAt = ts(row.data.savedAt || row.updatedAt);
      const localAt = ts(state.data.savedAt);
      if (force || (!state.dirty && remoteAt > localAt)) {
        const editing = document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName);
        state.data = mergeData(state.data, row.data);
        state.data.savedAt = row.data.savedAt || row.updatedAt;
        saveLocal();
        if (!editing) renderAll();
      }
      setSync('saved');
    } catch (e) { setSync('error'); }
  }

  const push = debounce(async () => {
    if (!CFG.url) { setSync('offline'); return; }
    state.dirty = true;
    setSync('saving');
    try {
      let merged = state.data;
      try {
        const row = await fetchRemote();
        if (row) merged = mergeData(state.data, row.data);
      } catch (e) { /* 원격을 못 읽으면 로컬 그대로 */ }
      const at = nowISO();
      const body = { id: CFG.rowId, data: Object.assign({}, merged, { savedAt: at }), updated_at: at };
      const res = await fetch(`${CFG.url}/rest/v1/${CFG.table}`, {
        method: 'POST',
        headers: {
          apikey: CFG.anonKey,
          Authorization: `Bearer ${CFG.anonKey}`,
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal'
        },
        body: JSON.stringify(body)
      });
      if (!res.ok) throw new Error('http ' + res.status);
      merged.savedAt = at;
      state.data = merged;
      state.dirty = false;
      saveLocal();
      setSync('saved');
    } catch (e) { setSync('error'); }
  }, 900);

  function commit() { saveLocal(); push(); }

  /* ── 계산 ─────────────────────────────────────────── */
  function itemsOf(area) { return state.data.items.filter((x) => x.area === area); }
  function openItems() { return state.data.items.filter((x) => !x.done).sort((a, b) => ts(a.at) - ts(b.at)); }
  function statsOf(area) {
    const items = itemsOf(area);
    return {
      total: items.length,
      open: items.filter((x) => !x.done).length,
      wrong: items.filter((x) => x.kind === 'wrong').length,
      vocab: state.data.vocab.filter((v) => v.area === area).length
    };
  }
  function weakTags(n) {
    const cnt = {};
    state.data.items.filter((x) => !x.done).forEach((x) => x.tags.forEach((t) => { cnt[t] = (cnt[t] || 0) + 1; }));
    return Object.keys(cnt).map((k) => ({ tag: k, n: cnt[k] })).sort((a, b) => b.n - a.n).slice(0, n || 6);
  }
  function lastByArea() {
    const out = {};
    AREAS.forEach((a) => { out[a.key] = 0; });
    state.data.items.forEach((x) => { out[x.area] = Math.max(out[x.area] || 0, ts(x.at)); });
    return out;
  }
  function nextArea() {
    const last = lastByArea();
    let best = AREAS[0].key, bestAt = last[AREAS[0].key];
    AREAS.forEach((a) => {
      const hasRoom = state.data.rooms.some((r) => (r.area || '').split(',').includes(a.key));
      if (!hasRoom) return;
      if ((last[a.key] || 0) < bestAt) { best = a.key; bestAt = last[a.key] || 0; }
    });
    return best;
  }
  function roomFor(area) {
    return state.data.rooms.find((r) => (r.area || '').split(',').map((x) => x.trim()).includes(area)) || state.data.rooms[0];
  }
  function routineDone(date) {
    const r = state.data.routine[date] || {};
    return AREAS.filter((a) => r[a.key]).length;
  }

  /* ── 공통 UI ──────────────────────────────────────── */
  function areaBadge(key) {
    const a = AREA_MAP[key] || AREAS[0];
    return `<span class="area-badge ${a.key}">${a.icon} ${a.label}</span>`;
  }
  function bar(pct) {
    return `<span class="bar"><i style="width:${Math.max(0, Math.min(100, pct || 0))}%"></i></span>`;
  }
  function syncNote() {
    return state.sync === 'error'
      ? '<span style="color:var(--bad)">서버 저장이 막혀 있어 이 기기에만 저장 중입니다. 잠시 뒤 다시 시도합니다.</span>'
      : '';
  }

  /* ── 홈 ───────────────────────────────────────────── */
  function goalBar() {
    const s = state.data.settings;
    let dday = '<span class="dday">시험일을 정하면 D-day가 표시됩니다</span>';
    if (/^\d{4}-\d{2}-\d{2}$/.test(s.examDate)) {
      const d = dayDiff(s.examDate, todayStr());
      dday = `<span class="dday">${d >= 0 ? 'D-' + d : 'D+' + Math.abs(d)} · ${s.examDate}</span>`;
    }
    return `<section class="card goal-bar">
      <b>🇦🇺 목표</b>
      <label>Overall <input type="number" id="target-band" min="1" max="9" step="0.5" value="${esc(s.target)}"> band</label>
      <label>시험일 <input type="date" id="exam-date" value="${esc(s.examDate)}"></label>
      ${dday}
      <span class="chip">최근 모의 <b>${state.data.mocks.length ? band(state.data.mocks[0].overall) : '기록 없음'}</b></span>
    </section>`;
  }

  function routineCard() {
    const t = todayStr();
    const r = state.data.routine[t] || {};
    const done = routineDone(t);
    return `<section class="card">
      <div class="sec-title" style="margin:0 0 10px"><h2>오늘의 루틴 <span style="font-weight:600;color:var(--muted);font-size:12px">${done}/4</span></h2><span>눌러서 체크 — 날마다 새로 시작합니다</span></div>
      <div class="routine">
        ${AREAS.map((a) => `<button type="button" class="rt ${r[a.key] ? 'on' : ''}" data-act="routine" data-k="${a.key}" aria-pressed="${r[a.key] ? 'true' : 'false'}">
          <span class="rt-box">✓</span>
          <span><b>${a.icon} ${a.label}</b><small>${esc(a.routine)}</small></span>
        </button>`).join('')}
      </div>
      <div class="routine-foot">${bar(done / 4 * 100)}<span style="font-size:12px;color:var(--muted)">${done === 4 ? '오늘 4영역 완료 🎉' : (done ? '좋아요, 이어서' : '하나씩 시작해 볼까요')}</span></div>
    </section>`;
  }

  function roomsSection() {
    const next = nextArea();
    return `<div class="sec-title"><h2>제미나이 공부방 3곳</h2><span>영역을 고르면 그 방이 열립니다</span></div>
      <div class="rooms">
        ${state.data.rooms.map((r) => {
          const areas = (r.area || '').split(',').map((x) => x.trim());
          const on = areas.includes(next);
          const label = areas.map((k) => AREA_MAP[k] ? AREA_MAP[k].label : '').filter(Boolean).join(' · ');
          return `<a class="room ${on ? 'next' : ''}" href="${esc(r.url)}" target="_blank" rel="noopener">
            <span class="room-top"><span class="room-no">${esc(r.no)}</span><span class="room-ico">${areas.map((k) => AREA_MAP[k] ? AREA_MAP[k].icon : '').join('')}</span><span class="room-name">${esc(r.title)}</span></span>
            <span class="room-desc">${esc(r.desc || label)}</span>
            <span class="room-go">${on ? '오늘 가장 오래 쉰 영역 — 지금 열기 →' : '공부방 열기 ↗'}</span>
          </a>`;
        }).join('')}
      </div>`;
  }

  function dueCard() {
    const list = openItems();
    const top = list.slice(0, 4);
    return `<section class="card">
      <div class="sec-title" style="margin:0 0 6px"><h2>오늘 복습할 것</h2><span>${list.length ? '미복습 ' + list.length + '개' : '모두 복습 완료'}</span></div>
      ${top.length ? top.map((it) => `<div class="due-row">
          ${areaBadge(it.area)}
          <div class="dr-body"><b>${esc(it.title || it.q || it.explain || KINDS[it.kind])}</b><small>${esc(KINDS[it.kind])} · ${esc(fmtDay(it.at))}${it.mins ? ' · ' + it.mins + '분' : ''}</small></div>
          <a class="dr-go" href="#/${it.area}">열기 →</a>
        </div>`).join('') : `<div class="empty"><b>복습할 기록이 없습니다</b>각 영역에서 오답·첨삭을 남기면 여기 쌓입니다.</div>`}
    </section>`;
  }

  function weakCard() {
    const tags = weakTags(8);
    const last = lastByArea();
    const oldest = AREAS.slice().sort((a, b) => (last[a.key] || 0) - (last[b.key] || 0))[0];
    return `<section class="card">
      <div class="sec-title" style="margin:0 0 8px"><h2>오늘의 약점</h2><span>미복습 기록에 붙은 태그</span></div>
      ${tags.length ? `<div class="tag-cloud">${tags.map((x) => `<span class="tg">#${esc(x.tag)} <b>${x.n}</b></span>`).join('')}</div>` : `<p style="font-size:12.5px;color:var(--muted);margin:0">아직 태그가 없습니다. 기록에 <b>#tfng #spelling #grammar</b>처럼 붙여 보세요.</p>`}
      <div style="margin-top:12px;font-size:12.5px;color:var(--ink-2);border-top:1px solid var(--line);padding-top:10px">
        가장 오래 쉰 영역: <b>${oldest.icon} ${oldest.label}</b> — <a href="#/${oldest.key}">지금 열기</a><br>
        <span style="color:var(--muted);font-size:11.5px">${esc(oldest.tips[0])}</span>
      </div>
    </section>`;
  }

  function scoreSpark(mocks) {
    if (mocks.length < 2) return '';
    const list = mocks.slice().sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-8);
    const w = 300, h = 56, pad = 6;
    const min = 4, max = 9;
    const pts = list.map((m, i) => {
      const x = pad + (list.length === 1 ? 0 : i * (w - pad * 2) / (list.length - 1));
      const y = h - pad - (Math.max(min, Math.min(max, m.overall)) - min) / (max - min) * (h - pad * 2);
      return x.toFixed(1) + ',' + y.toFixed(1);
    }).join(' ');
    return `<svg viewBox="0 0 ${w} ${h}" style="width:100%;max-width:300px;height:56px;display:block" aria-label="모의고사 추이">
      <line x1="${pad}" y1="${h - pad - (7 - min) / (max - min) * (h - pad * 2)}" x2="${w - pad}" y2="${h - pad - (7 - min) / (max - min) * (h - pad * 2)}" stroke="var(--line-strong)" stroke-dasharray="3 3" stroke-width="1"/>
      <polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2"/>
      ${list.map((m, i) => {
        const x = pad + (list.length === 1 ? 0 : i * (w - pad * 2) / (list.length - 1));
        const y = h - pad - (Math.max(min, Math.min(max, m.overall)) - min) / (max - min) * (h - pad * 2);
        return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="2.4" fill="var(--accent)"/>`;
      }).join('')}
    </svg>`;
  }

  function scoreCard() {
    const mocks = state.data.mocks;
    const target = state.data.settings.target;
    if (!mocks.length) {
      return `<section class="card">
        <div class="sec-title" style="margin:0 0 6px"><h2>최근 모의고사 · 목표 점수</h2><span>목표 Overall ${esc(target.toFixed(1))}</span></div>
        <p style="font-size:13px;color:var(--muted);margin:0">아직 점수 기록이 없습니다. <a href="#/vocab">단어·메모 → 모의고사 점수</a>에서 L/R/W/S를 넣으면 추이가 그려집니다.</p>
      </section>`;
    }
    const m = mocks[0];
    const rows = [['listening', 'L'], ['reading', 'R'], ['writing', 'W'], ['speaking', 'S']];
    return `<section class="card">
      <div class="sec-title" style="margin:0 0 10px"><h2>최근 모의고사 · 목표 점수</h2><span>${esc(m.date)} · 목표 ${esc(target.toFixed(1))}</span></div>
      <div class="score-hero">
        <div class="score-big"><b>${m.overall.toFixed(1)}</b><small>Overall</small></div>
        <div class="score-bars">
          ${rows.map(([k, l]) => `<div class="sb"><span class="lbl">${l}</span>${bar((m[k] || 0) / 9 * 100)}<span class="val">${m[k] ? m[k].toFixed(1) : '-'}</span></div>`).join('')}
        </div>
        <div style="flex:0 0 auto">${scoreSpark(mocks)}</div>
      </div>
      ${mocks.length > 1 ? `<p style="margin:10px 0 0;font-size:11.5px;color:var(--muted)">점선 = 목표 ${esc(target.toFixed(1))} · 최근 ${Math.min(8, mocks.length)}회</p>` : ''}
      <div style="margin-top:8px"><a class="btn btn-sm" href="#/vocab">점수 기록·추이 전체 보기 →</a></div>
    </section>`;
  }

  function recentCard() {
    const list = state.data.items.slice(0, 4);
    if (!list.length) return '';
    return `<div class="sec-title"><h2>최근 기록</h2><span>앱에서 남긴 것</span></div>
      <section class="card">
        ${list.map((it) => `<div class="due-row">
          ${areaBadge(it.area)}
          <div class="dr-body"><b>${esc(it.title || it.q || it.explain || KINDS[it.kind])}</b><small>${esc(KINDS[it.kind])} · ${esc(fmtDay(it.at))}${it.done ? ' · ✓ 복습 완료' : ''}</small></div>
          <a class="dr-go" href="#/${it.area}">보기 →</a>
        </div>`).join('')}
      </section>`;
  }

  function renderHome() {
    const st = { total: state.data.items.length, open: openItems().length, vocab: state.data.vocab.length };
    return `<div class="home-lead"><span class="hero-eyebrow">호주 이민 · ${todayStr()}</span><span class="sum">기록 ${st.total} · 미복습 ${st.open} · 어휘 ${st.vocab}</span></div>
      ${goalBar()}
      <div class="stack" style="margin-bottom:4px">
        ${routineCard()}
      </div>
      ${roomsSection()}
      <div class="grid two" style="margin-top:14px">
        ${dueCard()}
        ${weakCard()}
      </div>
      <div style="margin-top:14px">${scoreCard()}</div>
      ${recentCard()}
      ${state.sync === 'error' ? `<p style="margin-top:14px;font-size:12px">${syncNote()}</p>` : ''}`;
  }

  /* ── 영역 페이지 ──────────────────────────────────── */
  function itemBody(it) {
    const fld = (label, text) => (text ? `<div class="fld"><span class="fl">${label}</span><div class="fv">${esc(text)}</div></div>` : '');
    if (it.kind === 'wrong') {
      return fld('문제', it.q) +
        ((it.mine || it.correct) ? `<div class="ans">내 답 <span class="x">${esc(it.mine || '(없음)')}</span> · 정답 <span class="o">${esc(it.correct || '-')}</span></div>` : '') +
        fld('해설', it.explain);
    }
    if (it.kind === 'correction') {
      return fld('과제', it.q) +
        `<div class="diff">
          <div class="before"><b style="font-size:10.5px;color:var(--muted)">Before</b><br>${esc(it.mine || '-')}</div>
          <div class="arrow">→</div>
          <div class="after"><b style="font-size:10.5px;color:var(--muted)">After</b><br>${esc(it.correct || '-')}</div>
        </div>` +
        fld('코멘트', it.explain);
    }
    return fld(it.kind === 'feedback' ? '상황' : '내용', it.q) +
      fld(it.kind === 'feedback' ? '피드백' : '메모', it.explain) +
      fld('내 답', it.mine) + fld('제안', it.correct);
  }

  function itemCard(it) {
    const armed = state.delArm === it.id;
    const src = it.source ? (/^https?:\/\//i.test(it.source) ? `<a href="${esc(it.source)}" target="_blank" rel="noopener" style="font-size:11px">출처 ↗</a>` : `<span style="font-size:11px;color:var(--faint)">${esc(it.source)}</span>`) : '';
    return `<article class="rec ${it.done ? 'done' : ''}">
      <div class="rec-top">
        ${areaBadge(it.area)}
        <span class="kind ${it.kind}">${esc(KINDS[it.kind])}</span>
        ${it.mins ? `<span class="mins">⏱ ${it.mins}분</span>` : ''}
        <span class="when">${esc(fmtDay(it.at))}</span>
      </div>
      ${it.title ? `<h3>${esc(it.title)}</h3>` : ''}
      ${itemBody(it)}
      <div class="rec-foot">
        <div class="rec-tags">${it.tags.map((t) => `<span>#${esc(t)}</span>`).join('')}${src}</div>
        <button type="button" class="done-btn ${it.done ? 'on' : ''}" data-act="done" data-kind="item" data-id="${esc(it.id)}" aria-pressed="${it.done ? 'true' : 'false'}">${it.done ? '✓ 복습 완료' : '복습 완료'}</button>
        <button type="button" class="del-btn ${armed ? 'armed' : ''}" data-act="del" data-kind="item" data-id="${esc(it.id)}">${armed ? '삭제 확인' : '삭제'}</button>
      </div>
    </article>`;
  }

  function filteredItems(area) {
    let list = itemsOf(area);
    if (state.filter === 'open') list = list.filter((x) => !x.done);
    else if (state.filter !== 'all') list = list.filter((x) => x.kind === state.filter);
    return list.slice().sort((a, b) => ts(b.at) - ts(a.at));
  }

  function addForm(area) {
    const a = AREA_MAP[area];
    return `<details class="add">
      <summary>${a.icon} ${a.label} 기록 추가 — 오답 · 첨삭 · 피드백 · 메모</summary>
      <form class="form" data-form="item" data-area="${area}">
        <div class="row">
          <label>종류
            <select name="kind">
              <option value="wrong">오답 (문제·내 답·정답)</option>
              <option value="correction">첨삭 (Before → After)</option>
              <option value="feedback">피드백 (상황·피드백)</option>
              <option value="note">메모</option>
            </select>
          </label>
          <label>제목 <input name="title" placeholder="예: Section 1 · 숙소 예약 폼 / Part 2 · 장소 묘사"></label>
        </div>
        <label>문제 · 과제 · 상황 <textarea name="q" placeholder="예: Q4. The guest wants a room with a ______ view."></textarea></label>
        <div class="row">
          <label>내 답 · Before <textarea name="mine" placeholder="내가 고른 답 / 내가 쓴 문장"></textarea></label>
          <label>정답 · After · 제안 <textarea name="correct" placeholder="정답 / 고친 문장"></textarea></label>
        </div>
        <label>해설 · 피드백 <textarea name="explain" placeholder="왜 틀렸는지, 다음에 어떻게 할지"></textarea></label>
        <div class="row">
          <label>태그 (쉼표) <input name="tags" placeholder="예: tfng, spelling, part2"></label>
          <label>${area === 'reading' || area === 'listening' ? '소요 시간(분)' : '연습 시간(분) (선택)'} <input name="mins" type="number" min="0" step="1" placeholder="예: 20"></label>
        </div>
        <div class="foot">
          <button class="btn btn-primary" type="submit">기록 저장</button>
          <span class="hint">저장하면 Supabase에 바로 쌓이고, 밤 11:30 옵시디언으로 정리됩니다.</span>
        </div>
      </form>
    </details>`;
  }

  function renderArea(area) {
    const a = AREA_MAP[area];
    if (!a) { return renderHome(); }
    const st = statsOf(area);
    const room = roomFor(area);
    const list = filteredItems(area);
    const filters = [['all', '전체'], ['open', '미복습'], ['wrong', '오답'], ['correction', '첨삭'], ['feedback', '피드백'], ['note', '메모']];
    return `<section class="card area-hero" style="border-top:3px solid ${a.color}">
      <div class="ah-ico">${a.icon}</div>
      <div class="ah-body">
        <h1>${a.icon} ${a.label} <span style="font-size:13px;color:var(--muted);font-weight:600">${a.en}</span></h1>
        <p>${esc(a.sub)}</p>
        <div class="stat-chips">
          <span class="chip">기록 <b>${st.total}</b></span>
          <span class="chip bad">미복습 <b>${st.open}</b></span>
          <span class="chip">오답 <b>${st.wrong}</b></span>
          <span class="chip ok">어휘 <b>${st.vocab}</b></span>
        </div>
      </div>
      ${room ? `<a class="btn btn-primary" href="${esc(room.url)}" target="_blank" rel="noopener">${room.no} ${esc(room.title)} 방 열기 ↗</a>` : ''}
    </section>
    <div class="card" style="margin-bottom:14px;padding:12px 14px">
      <div style="font-size:12px;font-weight:700;color:var(--ink-2);margin-bottom:4px">${a.icon} ${a.label} 훈련 포인트</div>
      <ul style="margin:0;padding-left:18px;font-size:12.5px;color:var(--muted);line-height:1.6">${a.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
    </div>
    ${addForm(area)}
    <div class="filters">${filters.map(([k, l]) => `<button type="button" class="fbtn ${state.filter === k ? 'on' : ''}" data-act="filter" data-f="${k}">${l}${k === 'all' ? ' ' + st.total : ''}</button>`).join('')}</div>
    <div class="rec-list">
      ${list.length ? list.map(itemCard).join('') : `<div class="empty"><b>${state.filter === 'all' ? '아직 기록이 없습니다' : '조건에 맞는 기록이 없습니다'}</b>위 <b>기록 추가</b>에서 오답·첨삭을 남겨 보세요.</div>`}
    </div>`;
  }

  /* ── 단어·메모 ────────────────────────────────────── */
  function vocabSection() {
    let list = state.data.vocab.slice();
    if (state.vocabFilter === 'open') list = list.filter((v) => !v.done);
    if (state.vocabFilter === 'done') list = list.filter((v) => v.done);
    list.sort((a, b) => ts(b.at) - ts(a.at));
    const total = state.data.vocab.length;
    const done = state.data.vocab.filter((v) => v.done).length;
    return `<section id="vocab-list" class="card" style="margin-bottom:14px">
      <div class="sec-title" style="margin:0 0 8px"><h2>📚 어휘·표현장</h2><span>암기 ${done}/${total}</span></div>
      ${total ? `<div style="margin-bottom:8px">${bar(done / total * 100)}</div>` : ''}
      <div class="filters">
        ${[['all', '전체 ' + total], ['open', '미암기 ' + (total - done)], ['done', '암기 ' + done]].map(([k, l]) => `<button type="button" class="fbtn ${state.vocabFilter === k ? 'on' : ''}" data-act="vfilter" data-f="${k}">${l}</button>`).join('')}
      </div>
      <details class="add" style="margin:0 0 8px">
        <summary>단어·표현 추가</summary>
        <form class="form" data-form="vocab">
          <div class="row">
            <label>단어·표현 <input name="word" required placeholder="예: en suite / well worth the trip"></label>
            <label>영역
              <select name="area">${AREAS.map((a) => `<option value="${a.key}">${a.icon} ${a.label}</option>`).join('')}</select>
            </label>
          </div>
          <label>뜻 <input name="meaning" placeholder="예: (방에) 욕실이 딸린"></label>
          <label>예문 <input name="example" placeholder="예: Would you prefer an en suite room?"></label>
          <div class="foot"><button class="btn btn-primary" type="submit">저장</button><span class="hint">암기 체크는 어느 기기에서 눌러도 유지됩니다.</span></div>
        </form>
      </details>
      ${list.length ? list.map((v) => `<div class="vocab-row ${v.done ? 'on' : ''}">
          <button type="button" class="vc-box" data-act="vone" data-id="${esc(v.id)}" aria-pressed="${v.done ? 'true' : 'false'}" title="암기 완료">✓</button>
          <div style="min-width:0">
            <div class="vc-word">${esc(v.word)} ${areaBadge(v.area)}</div>
            ${v.meaning ? `<div class="vc-meaning">${esc(v.meaning)}</div>` : ''}
            ${v.example ? `<div class="vc-ex">${esc(v.example)}</div>` : ''}
          </div>
          <div class="vc-side">
            <span style="font-size:10.5px;color:var(--faint)">${esc(fmtDay(v.at))}</span>
            <button type="button" class="del-btn ${state.delArm === v.id ? 'armed' : ''}" data-act="del" data-kind="vocab" data-id="${esc(v.id)}">${state.delArm === v.id ? '삭제 확인' : '삭제'}</button>
          </div>
        </div>`).join('') : `<div class="empty"><b>조건에 맞는 단어가 없습니다</b>위에서 단어를 추가해 보세요.</div>`}
    </section>`;
  }

  function mockChart(mocks) {
    if (mocks.length < 2) return '';
    const list = mocks.slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    const W = 620, H = 210, L = 34, R = 14, T = 14, B = 30;
    const min = 3.5, max = 9;
    const x = (i) => L + (list.length === 1 ? 0 : i * (W - L - R) / (list.length - 1));
    const y = (v) => T + (max - Math.max(min, Math.min(max, v))) / (max - min) * (H - T - B);
    const colors = { overall: '#0f766e', listening: '#0e7490', reading: '#1d4ed8', writing: '#b45309', speaking: '#9d174d' };
    const series = [['overall', 'Overall', 2.4], ['listening', 'L', 1.2], ['reading', 'R', 1.2], ['writing', 'W', 1.2], ['speaking', 'S', 1.2]];
    const grid = [4, 5, 6, 7, 8, 9].map((v) => `<g><line x1="${L}" y1="${y(v)}" x2="${W - R}" y2="${y(v)}" stroke="var(--line)" stroke-width="1"/><text x="${L - 6}" y="${y(v) + 3.5}" text-anchor="end" font-size="10" fill="var(--muted)">${v}</text></g>`).join('');
    const lines = series.map(([k, nm, w]) => {
      const pts = list.map((m, i) => `${x(i).toFixed(1)},${y(m[k] || 0).toFixed(1)}`).join(' ');
      return `<polyline points="${pts}" fill="none" stroke="${colors[k]}" stroke-width="${w}" stroke-linejoin="round"/>` +
        list.map((m, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(m[k] || 0).toFixed(1)}" r="${k === 'overall' ? 3 : 2}" fill="${colors[k]}"/>`).join('');
    }).join('');
    const dates = list.map((m, i) => `<text x="${x(i)}" y="${H - 10}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc(m.date.slice(5))}</text>`).join('');
    const target = state.data.settings.target;
    const tl = `<line x1="${L}" y1="${y(target)}" x2="${W - R}" y2="${y(target)}" stroke="#d92d20" stroke-width="1" stroke-dasharray="5 4"/><text x="${W - R}" y="${y(target) - 4}" text-anchor="end" font-size="10" fill="#d92d20">목표 ${target.toFixed(1)}</text>`;
    return `<div class="chart-wrap"><svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="모의고사 점수 추이">${grid}${tl}${lines}${dates}</svg></div>
      <div class="legend">${series.map(([k, nm]) => `<span><i style="background:${colors[k]}"></i>${nm}</span>`).join('')}</div>`;
  }

  function mockSection() {
    const mocks = state.data.mocks;
    return `<section id="mocks" class="card" style="margin-bottom:14px">
      <div class="sec-title" style="margin:0 0 8px"><h2>📝 모의고사 점수</h2><span>L / R / W / S 입력 → Overall 자동</span></div>
      <details class="add" style="margin:0 0 10px">
        <summary>모의고사 점수 추가</summary>
        <form class="form" data-form="mock">
          <div class="row">
            <label>응시일 <input name="date" type="date" value="${todayStr()}"></label>
            <label>메모 <input name="note" placeholder="예: Cambridge 18 Test 2"></label>
          </div>
          <div class="row">
            <label>Listening <input name="listening" type="number" min="0" max="9" step="0.5" required placeholder="6.5"></label>
            <label>Reading <input name="reading" type="number" min="0" max="9" step="0.5" required placeholder="6.0"></label>
          </div>
          <div class="row">
            <label>Writing <input name="writing" type="number" min="0" max="9" step="0.5" required placeholder="6.0"></label>
            <label>Speaking <input name="speaking" type="number" min="0" max="9" step="0.5" required placeholder="6.5"></label>
          </div>
          <div class="foot"><button class="btn btn-primary" type="submit">점수 저장</button><span class="calc" id="mock-calc">Overall —</span><span class="hint">IELTS 반올림(0.25↑ 0.5, 0.75↑ 1.0) 적용</span></div>
        </form>
      </details>
      ${mocks.length ? `<div style="overflow-x:auto"><table class="mocks">
        <thead><tr><th style="text-align:left">응시일</th><th>L</th><th>R</th><th>W</th><th>S</th><th>Overall</th><th>메모</th><th></th></tr></thead>
        <tbody>${mocks.map((m) => `<tr>
          <td class="date">${esc(m.date)}</td>
          <td>${m.listening ? m.listening.toFixed(1) : '-'}</td>
          <td>${m.reading ? m.reading.toFixed(1) : '-'}</td>
          <td>${m.writing ? m.writing.toFixed(1) : '-'}</td>
          <td>${m.speaking ? m.speaking.toFixed(1) : '-'}</td>
          <td class="ov">${m.overall.toFixed(1)}</td>
          <td style="text-align:left;white-space:normal;min-width:120px;color:var(--muted);font-size:11.5px">${esc(m.note)}</td>
          <td><button type="button" class="del-btn ${state.delArm === m.id ? 'armed' : ''}" data-act="del" data-kind="mock" data-id="${esc(m.id)}">${state.delArm === m.id ? '확인' : '삭제'}</button></td>
        </tr>`).join('')}</tbody>
      </table></div>
      ${mockChart(mocks)}` : `<div class="empty"><b>아직 점수 기록이 없습니다</b>첫 모의고사를 넣으면 추이 그래프가 그려집니다.</div>`}
    </section>`;
  }

  function memoSection() {
    return `<section id="free-memo" class="card">
      <div class="sec-title" style="margin:0 0 8px"><h2>🗒️ 자유 메모장</h2><span>IELTS 공부 중 아무거나 — 기기 간 자동 저장</span></div>
      <div class="memo-wrap">
        <textarea id="free-memo-text" placeholder="예:&#10;- 리스닝 Section 3가 계속 약하다 → 화자 3명 대화부터&#10;- Writing Task 1 overview 문장 5개 외우기&#10;- 시험 접수 알아보기">${esc(state.data.memo.text)}</textarea>
        <div class="memo-foot"><span id="memo-state">${state.data.memo.text.trim() && state.data.memo.updatedAt ? '마지막 저장 ' + esc(fmtDay(state.data.memo.updatedAt)) : '아직 비어 있음'}</span><span id="memo-count">${state.data.memo.text.length}자</span></div>
      </div>
    </section>`;
  }

  function renderVocab() {
    const st = { vocab: state.data.vocab.length, mocks: state.data.mocks.length };
    return `<div class="page-head"><div><span class="hero-eyebrow">Vocabulary · Mock test · Notes</span><h1>📚 단어·메모</h1><p>어휘 ${st.vocab}개 · 모의고사 ${st.mocks}회 — 모두 Supabase에 자동 저장</p></div></div>
      <div class="subnav">
        <button type="button" class="fbtn on" data-act="scroll" data-target="#vocab-list">📚 어휘장</button>
        <button type="button" class="fbtn" data-act="scroll" data-target="#mocks">📝 모의고사</button>
        <button type="button" class="fbtn" data-act="scroll" data-target="#free-memo">🗒️ 메모장</button>
      </div>
      ${vocabSection()}
      ${mockSection()}
      ${memoSection()}`;
  }

  /* ── 렌더 ─────────────────────────────────────────── */
  function setActiveTab(key) {
    $$('#tabs .tab').forEach((t) => t.classList.toggle('on', t.dataset.tab === key));
  }

  async function route() {
    const h = location.hash.replace(/^#\/?/, '');
    const parts = h.split('/').filter(Boolean);
    const first = parts[0] || 'home';
    let html = '';
    if (first === 'home') { state.area = null; setActiveTab('home'); html = renderHome(); }
    else if (AREA_MAP[first]) { state.area = first; setActiveTab(first); html = renderArea(first); }
    else if (first === 'vocab') { state.area = null; setActiveTab('vocab'); html = renderVocab(); }
    else { location.replace('#/'); return; }
    $('#main').innerHTML = html;
    window.scrollTo({ top: 0 });
  }

  function renderAll() {
    if (!state.unlocked) return;
    route();
  }

  /* ── 동작 ─────────────────────────────────────────── */
  function afterChange(msg) {
    commit();
    if (msg) toast(msg);
    renderAll();
  }

  function armDelete(kind, id) {
    if (state.delArm === id) {
      state.data.deleted[id] = nowISO();
      state.delArm = null;
      clearTimeout(state.delTimer);
      afterChange('삭제했습니다');
      return;
    }
    state.delArm = id;
    clearTimeout(state.delTimer);
    state.delTimer = setTimeout(() => { state.delArm = null; renderAll(); }, 4000);
    renderAll();
  }

  function handleClick(e) {
    const act = e.target.closest('[data-act]');
    if (!act) return;
    const a = act.dataset.act;
    if (a === 'routine') {
      e.preventDefault();
      const k = act.dataset.k;
      const t = todayStr();
      state.data.routine[t] = state.data.routine[t] || {};
      if (state.data.routine[t][k]) delete state.data.routine[t][k];
      else state.data.routine[t][k] = nowISO();
      // 30일 넘은 루틴 기록 정리
      Object.keys(state.data.routine).forEach((d) => { if (dayDiff(t, d) > 30) delete state.data.routine[d]; });
      afterChange();
      return;
    }
    if (a === 'done') {
      const kind = act.dataset.kind, id = act.dataset.id;
      const arr = kind === 'item' ? state.data.items : kind === 'vocab' ? state.data.vocab : null;
      const x = arr && arr.find((v) => v.id === id);
      if (x) {
        x.done = !x.done;
        x.doneAt = nowISO();
        afterChange(x.done ? '복습 완료로 표시했습니다' : '복습 완료를 취소했습니다');
      }
      return;
    }
    if (a === 'vone') {
      const id = act.dataset.id;
      const v = state.data.vocab.find((x) => x.id === id);
      if (v) { v.done = !v.done; v.doneAt = nowISO(); afterChange(v.done ? '암기 완료 ✓' : '암기 체크를 풀었습니다'); }
      return;
    }
    if (a === 'del') { e.preventDefault(); armDelete(act.dataset.kind, act.dataset.id); return; }
    if (a === 'filter') { state.filter = act.dataset.f; renderAll(); return; }
    if (a === 'vfilter') { state.vocabFilter = act.dataset.f; renderAll(); return; }
    if (a === 'scroll') {
      const el = document.querySelector(act.dataset.target);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
  }

  function num(v) { const n = Number(v); return isFinite(n) && n > 0 ? Math.min(9, n) : 0; }

  function handleSubmit(e) {
    const f = e.target.closest('form[data-form]');
    if (!f) return;
    e.preventDefault();
    const fd = new FormData(f);
    const get = (k) => String(fd.get(k) || '').trim();
    if (f.dataset.form === 'item') {
      const kind = KINDS[get('kind')] ? get('kind') : 'note';
      const title = get('title'), q = get('q'), mine = get('mine'), correct = get('correct'), explain = get('explain');
      if (!title && !q && !mine && !correct && !explain) { toast('내용을 하나 이상 적어 주세요'); return; }
      const it = normItem({
        id: uid('it'), area: f.dataset.area, kind, title, q, mine, correct, explain,
        tags: get('tags'), mins: Number(get('mins')) || 0, at: nowISO(), done: false
      });
      state.data.items.unshift(it);
      afterChange('기록을 저장했습니다');
      return;
    }
    if (f.dataset.form === 'vocab') {
      const word = get('word');
      if (!word) return;
      const v = normVocab({ id: uid('vo'), word, meaning: get('meaning'), example: get('example'), area: get('area'), at: nowISO() });
      state.data.vocab.unshift(v);
      afterChange('단어를 저장했습니다');
      return;
    }
    if (f.dataset.form === 'mock') {
      const m = normMock({
        id: uid('mk'), date: get('date') || todayStr(), note: get('note'),
        listening: num(get('listening')), reading: num(get('reading')),
        writing: num(get('writing')), speaking: num(get('speaking')), at: nowISO()
      });
      if (!m.overall) { toast('L/R/W/S 점수를 넣어 주세요'); return; }
      state.data.mocks.unshift(m);
      state.data.mocks.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
      afterChange('모의고사 ' + m.overall.toFixed(1) + '을 기록했습니다');
      return;
    }
  }

  const onMemo = debounce(() => {
    commit();
    const st = $('#memo-state');
    if (st) st.textContent = '마지막 저장 ' + fmtDay(state.data.memo.updatedAt);
  }, 700);

  function handleInput(e) {
    if (e.target.id === 'free-memo-text') {
      state.data.memo.text = e.target.value;
      state.data.memo.updatedAt = nowISO();
      const c = $('#memo-count');
      if (c) c.textContent = e.target.value.length + '자';
      const st = $('#memo-state');
      if (st) st.textContent = '저장 중…';
      saveLocal();
      onMemo();
      return;
    }
    if (e.target.id === 'target-band' || e.target.id === 'exam-date') {
      const s = state.data.settings;
      if (e.target.id === 'target-band') s.target = Math.min(9, Math.max(1, Number(e.target.value) || 7));
      else s.examDate = e.target.value;
      s.updatedAt = nowISO();
      commit();
      const dday = $('.goal-bar .dday');
      if (dday && s.examDate) {
        const d = dayDiff(s.examDate, todayStr());
        dday.textContent = (d >= 0 ? 'D-' + d : 'D+' + Math.abs(d)) + ' · ' + s.examDate;
      }
    }
  }

  function handleFormInput(e) {
    if (e.target.form && e.target.form.dataset.form === 'mock') {
      const f = e.target.form;
      const v = ['listening', 'reading', 'writing', 'speaking'].map((k) => num(f.elements[k] && f.elements[k].value));
      const xs = v.filter((x) => x > 0);
      const calc = $('#mock-calc');
      if (calc) calc.textContent = xs.length === 4 ? 'Overall ' + (Math.round((xs.reduce((a, b) => a + b, 0) / 4) * 2) / 2).toFixed(1) : 'Overall —';
    }
  }

  /* ── PIN · 테마 ───────────────────────────────────── */
  let lockBuf = '';
  function pinValue() { return localStorage.getItem(PKEY) || DEFAULT_PIN; }
  function drawDots() { $$('#pin-dots span').forEach((s, i) => s.classList.toggle('on', i < lockBuf.length)); }
  function showLock() {
    state.unlocked = false;
    sessionStorage.removeItem('ielts-unlocked');
    $('#app').hidden = true;
    $('#lock-screen').hidden = false;
    lockBuf = '';
    drawDots();
  }
  function tryPin() {
    if (lockBuf.length < 4) return;
    if (lockBuf === pinValue()) {
      state.unlocked = true;
      sessionStorage.setItem('ielts-unlocked', '1');
      $('#lock-screen').hidden = true;
      $('#app').hidden = false;
      $('#lock-error').textContent = '';
      lockBuf = '';
      renderAll();
    } else {
      $('#lock-error').textContent = '비밀번호가 맞지 않습니다';
      lockBuf = '';
      drawDots();
    }
  }
  function initLock() {
    $('#keypad').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-key]');
      if (!b) return;
      const k = b.dataset.key;
      if (k === 'clear') lockBuf = '';
      else if (k === 'back') lockBuf = lockBuf.slice(0, -1);
      else if (lockBuf.length < 4) lockBuf += k;
      drawDots();
      if (lockBuf.length === 4) setTimeout(tryPin, 120);
    });
    document.addEventListener('keydown', (e) => {
      if (!$('#lock-screen').hidden) {
        if (/^\d$/.test(e.key) && lockBuf.length < 4) { lockBuf += e.key; drawDots(); if (lockBuf.length === 4) setTimeout(tryPin, 100); }
        else if (e.key === 'Backspace') { lockBuf = lockBuf.slice(0, -1); drawDots(); }
      }
    });
    if (sessionStorage.getItem('ielts-unlocked') === '1') {
      state.unlocked = true;
      $('#lock-screen').hidden = true;
      $('#app').hidden = false;
    } else {
      showLock();
    }
  }

  function initTheme() {
    const saved = localStorage.getItem(TKEY) || 'light';
    document.documentElement.dataset.theme = saved;
    const btn = $('#btn-theme');
    btn.textContent = saved === 'dark' ? '☀️' : '🌙';
    btn.addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      localStorage.setItem(TKEY, next);
      btn.textContent = next === 'dark' ? '☀️' : '🌙';
      const tb = document.querySelector('meta[name=theme-color]');
      if (tb) tb.setAttribute('content', next === 'dark' ? '#0f1115' : '#f6f6f3');
    });
  }

  function initHandlers() {
    $('#btn-lock').addEventListener('click', showLock);
    document.addEventListener('click', handleClick);
    document.addEventListener('submit', handleSubmit);
    document.addEventListener('input', handleInput);
    document.addEventListener('change', handleInput);
    document.addEventListener('input', handleFormInput);
    window.addEventListener('hashchange', route);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) pull(false); });
    setInterval(() => { if (!document.hidden) pull(false); }, 15000);
  }

  async function boot() {
    loadLocal();
    initTheme();
    initLock();
    initHandlers();
    setActiveTab('home');
    if (state.unlocked) await route();
    await pull(false);
    if (state.unlocked) route();
    else setSync(state.sync === 'idle' ? 'saved' : state.sync);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
