/* 만천초 3D 참석/불참 문 — manmanse
 * 입장 게이트(이름 검색 + 선택적 휴대폰 뒷 4자리) → 3D 로비(참석문/불참문) → 기록/연출 → 관리자(현황 · 엑셀 · 모임 관리)
 * 데이터: 기존 만천초_모임_참석여부_DB / Apps Script v1.3.0 (만천초 모임 참석 조사와 같은 서버)
 */
import { createLobbyScene } from './scene3d.js?v=20261223a';

/* ───────────────────────── 설정 ───────────────────────── */
const DEFAULT_SCRIPT_URL = 'https://script.google.com/macros/s/AKfycbzccxcfrQB3tItBW-qro_NZJDCfMjcQOM_w7Z9qz9W8XFm6wGE7B3hCmW53PwPSBOCrMA/exec';
const LS = { api: 'manmanse:api', sound: 'manmanse:sound', gender: 'manmanse:gender', demoStore: 'manmanse:demoStore:v2' };
const params = new URLSearchParams(location.search);
const DEMO = params.get('demo') === '1';

const $ = (id) => document.getElementById(id);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function lsGet(k, def) { try { const v = localStorage.getItem(k); return v === null ? def : v; } catch (e) { return def; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
function fromQuery(name) {
  const m = new RegExp('[?&]' + name + '=([^&]+)').exec(String(location.search || ''));
  try { return m ? decodeURIComponent(m[1]) : ''; } catch (e) { return ''; }
}
function pad2(n) { return ('0' + n).slice(-2); }
function shortTime(ts) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(ts || ''));
  if (!m) return String(ts || '');
  return `${m[2]}/${m[3]} ${m[4]}:${m[5]}`;
}
function demoStamp() {
  const d = new Date();
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/* ───────────────────────── 일시 선택·표시 도우미 ─────────────────────────
 * 시트가 날짜 셀로 바꿔 버린 JavaScript Date 문자열과 예전 자유 입력을 모두 읽고,
 * 저장은 시트가 다시 날짜로 자동 변환하지 않는 한국어 형식(2027년 1월 4일 (월) 17:30)으로 합니다. */
const KO_DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const EN_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
function dtValid(y, m, d) {
  if (!(y >= 1900 && y <= 2999 && m >= 1 && m <= 12 && d >= 1 && d <= 31)) return false;
  const t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d;
}
function dtWeekday(y, m, d) { return KO_DAYS[new Date(y, m - 1, d).getDay()]; }
function dtKorean(y, m, d, hh, mm) {
  let out = `${y}년 ${m}월 ${d}일 (${dtWeekday(y, m, d)})`;
  if (hh !== null && hh !== undefined && hh !== '' && mm !== null && mm !== undefined && mm !== '') out += ` ${pad2(hh)}:${pad2(mm)}`;
  return out;
}
function dtResolveYear(m, d, wd) {
  const now = new Date();
  const ty = now.getFullYear();
  const today = new Date(ty, now.getMonth(), now.getDate());
  const ys = [ty - 1, ty, ty + 1, ty + 2];
  const ok = [];
  for (const y of ys) {
    if (!dtValid(y, m, d)) continue;
    if (wd && dtWeekday(y, m, d) !== wd) continue;
    ok.push(y);
  }
  if (!ok.length) return wd ? null : ty;
  for (const y of ok) if (new Date(y, m - 1, d) >= today) return y;
  return ok[ok.length - 1];
}
function dtTimeFrom(rest) {
  let s = String(rest || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  s = s.replace(/^[\s,·\-]*(?:\(?\s*[일월화수목금토]\s*\)?\s*(?:요일)?|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?)[,\s]*/i, '');
  let ap = null;
  if (/오전|(?:^|[^a-z])am(?:[^a-z]|$)/i.test(s)) ap = 'am';
  else if (/오후|(?:^|[^a-z])pm(?:[^a-z]|$)/i.test(s)) ap = 'pm';
  const m = s.match(/(\d{1,2})\s*(?::|시)\s*(?:(\d{1,2})\s*(?:분|min)?)?/);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const mi = m[2] !== undefined ? parseInt(m[2], 10) : 0;
  if (ap === 'pm' && h < 12) h += 12;
  if (ap === 'am' && h === 12) h = 0;
  if (!(h >= 0 && h <= 23 && mi >= 0 && mi <= 59)) return null;
  return { hour: pad2(h), min: pad2(mi) };
}
function parseDateTimeText(text) {
  let s = String(text === null || text === undefined ? '' : text).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  let m, y, mo, d, h, mi, ap, rest;

  /* 1) JavaScript Date 문자열: Sun Jan 04 2026 17:30:00 GMT+0900 (Korean Standard Time) */
  m = s.match(/^(?:[A-Za-z]{3,9},?\s+)?(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2}),?\s+(\d{4})[\s,T]+(\d{1,2}):(\d{2})(?::\d{2})?(?:\s*(AM|PM))?/i);
  if (m) {
    y = parseInt(m[3], 10); mo = EN_MONTHS[m[1].toLowerCase()]; d = parseInt(m[2], 10);
    h = parseInt(m[4], 10); mi = parseInt(m[5], 10); ap = m[6] ? m[6].toLowerCase() : null;
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    if (!dtValid(y, mo, d) || h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return { year: y, month: mo, day: d, hour: pad2(h), min: pad2(mi), date: `${y}-${pad2(mo)}-${pad2(d)}` };
  }

  /* 2) ISO 형식: 2026-12-23T18:00:00 */
  m = s.match(/^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::\d{2})?/);
  if (m) {
    y = parseInt(m[1], 10); mo = parseInt(m[2], 10); d = parseInt(m[3], 10); h = parseInt(m[4], 10); mi = parseInt(m[5], 10);
    if (!dtValid(y, mo, d) || h < 0 || h > 23 || mi < 0 || mi > 59) return null;
    return { year: y, month: mo, day: d, hour: pad2(h), min: pad2(mi), date: `${y}-${pad2(mo)}-${pad2(d)}` };
  }

  /* 3) 연도가 있는 한국어·점·하이픈 날짜: 2027년 1월 4일(월) 17:30 / 2027. 1. 4. (월) 17:30 */
  m = s.match(/^(\d{4})\s*(?:년|[.\-/])\s*(\d{1,2})\s*(?:월|[.\-/])\s*(\d{1,2})\s*(?:일|\.)?\s*(.*)$/);
  if (m) {
    y = parseInt(m[1], 10); mo = parseInt(m[2], 10); d = parseInt(m[3], 10); rest = m[4] || '';
    if (!dtValid(y, mo, d)) return null;
    const t = dtTimeFrom(rest);
    return { year: y, month: mo, day: d, hour: t ? t.hour : '', min: t ? t.min : '', date: `${y}-${pad2(mo)}-${pad2(d)}` };
  }

  /* 4) 연도가 없는 한국어 날짜: 12월 30일 (수) 17시 30분 / 1월 4일 일요일 17:30 */
  m = s.match(/^(\d{1,2})\s*월\s*(\d{1,2})\s*일\s*(.*)$/);
  if (m) {
    mo = parseInt(m[1], 10); d = parseInt(m[2], 10); rest = m[3] || '';
    const wm = rest.match(/([일월화수목금토])요일/) || rest.match(/\(\s*([일월화수목금토])\s*\)/);
    const wd = wm ? wm[1] : null;
    y = dtResolveYear(mo, d, wd);
    if (!y || !dtValid(y, mo, d)) return null;
    const t = dtTimeFrom(rest);
    return { year: y, month: mo, day: d, hour: t ? t.hour : '', min: t ? t.min : '', date: `${y}-${pad2(mo)}-${pad2(d)}` };
  }

  /* 5) 연도 없는 12/30(수) 18:00 같은 형식 */
  m = s.match(/^(\d{1,2})[\/](\d{1,2})\.?\s*(.*)$/);
  if (m) {
    mo = parseInt(m[1], 10); d = parseInt(m[2], 10); rest = m[3] || '';
    const wm = rest.match(/([일월화수목금토])요일/) || rest.match(/\(\s*([일월화수목금토])\s*\)/);
    const wd = wm ? wm[1] : null;
    y = dtResolveYear(mo, d, wd);
    if (!y || !dtValid(y, mo, d)) return null;
    const t = dtTimeFrom(rest);
    return { year: y, month: mo, day: d, hour: t ? t.hour : '', min: t ? t.min : '', date: `${y}-${pad2(mo)}-${pad2(d)}` };
  }
  return null;
}
function prettyDateText(text) {
  const p = parseDateTimeText(text);
  if (!p) return String(text === null || text === undefined ? '' : text).trim();
  return dtKorean(p.year, p.month, p.day, p.hour, p.min);
}
function dtPreviewText() {
  const dv = $('admEdDate').value || '';
  const hv = $('admEdHour').value || '';
  const mv = $('admEdMin').value || '';
  const m = dv.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return '';
  const y = parseInt(m[1], 10), mo = parseInt(m[2], 10), d = parseInt(m[3], 10);
  if (!dtValid(y, mo, d)) return '';
  return dtKorean(y, mo, d, hv, mv) + (hv === '' || mv === '' ? ' · 시간 미선택' : '');
}
function updateAdmDatePreview() {
  const txt = dtPreviewText();
  const prev = $('admEdDatePreview');
  if (!prev) return;
  if (txt) {
    prev.textContent = txt;
    prev.classList.remove('empty');
  } else if (state.admin.editDateLegacy) {
    prev.textContent = '날짜를 새로 고르면 저장할 때 일시가 바뀝니다.';
    prev.classList.add('empty');
  } else {
    prev.textContent = '날짜와 시간을 선택하세요.';
    prev.classList.add('empty');
  }
}
function fillAdmTimeSelects() {
  const h = $('admEdHour'), mi = $('admEdMin');
  if (!h || !mi) return;
  let hh = '<option value="">시</option>';
  for (let i = 0; i < 24; i++) hh += `<option value="${pad2(i)}">${pad2(i)}시</option>`;
  let mm = '<option value="">분</option>';
  for (let j = 0; j < 60; j++) mm += `<option value="${pad2(j)}">${pad2(j)}분</option>`;
  h.innerHTML = hh;
  mi.innerHTML = mm;
}

/* ───────────────────────── 상태 ───────────────────────── */
const state = {
  api: '', demo: DEMO, ready: false,
  data: null, events: [], event: null, staff: [],
  eventId: fromQuery('event') || '', eventPinned: !!fromQuery('event'), reqSeq: 0, gateEventSig: '',
  selected: null, phone4: '', gender: lsGet(LS.gender, '여') === '남' ? '남' : '여',
  stage: 'gate', busy: false, pendingKind: null, phonePurpose: 'choose',
  myChoice: null, myStatus: null,
  soundMuted: lsGet(LS.sound, '0') === '1',
  admin: { unlocked: false, pin: '', data: null, eventId: '', filter: 'all', query: '', editMode: '', staffEditId: '', editDateLegacy: '' },
};
let lobby = null;

/* ───────────────────────── 서버 연결 ───────────────────────── */
function validApi(u) { return /^https?:\/\/[^\s]+\/exec$/.test(String(u || '').trim()); }
function resolveApi() {
  const q = fromQuery('script');
  if (validApi(q)) { lsSet(LS.api, q.trim()); return q.trim(); }
  const saved = lsGet(LS.api, '');
  if (validApi(saved)) return saved.trim();
  return validApi(DEFAULT_SCRIPT_URL) ? DEFAULT_SCRIPT_URL : '';
}
function apiUrl(query) {
  const qs = Object.keys(query || {}).map((k) => encodeURIComponent(k) + '=' + encodeURIComponent(query[k])).join('&');
  return state.api + (state.api.indexOf('?') >= 0 ? '&' : '?') + qs;
}
function readJson(res) {
  return res.text().then((txt) => {
    const t = String(txt || '').trim();
    if (!t) throw new Error('서버가 빈 응답을 보냈습니다. 잠시 뒤 다시 시도해 주세요.');
    try { return JSON.parse(t); } catch (e) { throw new Error('서버 응답을 읽지 못했습니다. 웹 앱 주소(모든 사용자 배포)를 확인해 주세요.'); }
  });
}
function apiFail(d) {
  const err = new Error((d && (d.message || d.error)) || '요청을 처리하지 못했습니다.');
  err.code = d && d.error;
  return err;
}
function apiGet(query) {
  return fetch(apiUrl(query), { redirect: 'follow' }).then(readJson);
}
function apiPost(body) {
  return fetch(state.api, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(body || {}),
    redirect: 'follow',
  }).then(readJson);
}

/* ───────────────────────── 예시(데모) 데이터 ───────────────────────── */
const DEMO_STAFF = [
  { staffId: 'S001', name: '이만천', role: '교원' },
  { staffId: 'S002', name: '김춘천', role: '교원' },
  { staffId: 'S003', name: '박효자', role: '행정직' },
  { staffId: 'S004', name: '최소양', role: '교육공무직' },
  { staffId: 'S005', name: '한누리', role: '교원' },
  { staffId: 'S006', name: '오순희', role: '교원' },
  { staffId: 'S007', name: '윤봄내', role: '행정직' },
  { staffId: 'S008', name: '강산들', role: '교육공무직' },
];
const DEMO_EVENTS = [
  {
    eventId: 'DEMO2027', title: '2027년 송년회', dateText: '2027. 12. 24. (금) 18:00', location: '만천초등학교 체육관',
    note: '예시 플랜카드 — 실제 시트에는 기록되지 않아요', status: 'open', showListToAll: true, createdAt: '2026-12-22 09:00:00', example: true,
  },
  {
    eventId: 'DEMO2026', title: '2026년 송별회', dateText: '2026. 12. 30. (수) 18:00', location: '만천초등학교 강당',
    note: '예시 플랜카드 — 실제 시트에는 기록되지 않아요', status: 'open', showListToAll: true, createdAt: '2026-12-21 09:00:00', example: true,
  },
];
function demoLoad() {
  try {
    const o = JSON.parse(lsGet(LS.demoStore, '') || 'null');
    if (o && Array.isArray(o.events) && o.events.length) { o.responses = o.responses || {}; return o; }
  } catch (e) { /* ignore */ }
  return { events: DEMO_EVENTS.map((e) => JSON.parse(JSON.stringify(e))), responses: {} };
}
function demoSave(s) { lsSet(LS.demoStore, JSON.stringify(s)); }
/** 예시 모드 직원 명단 — 브라우저(localStorage)에만 있고, 관리자가 추가·수정할 수 있다. */
function demoStaff(store) {
  if (!Array.isArray(store.staff) || !store.staff.length) {
    store.staff = DEMO_STAFF.map((s) => ({ staffId: s.staffId, name: s.name, role: s.role, active: true, phoneLast4: '' }));
  }
  return store.staff;
}
function demoActiveStaff(store) { return demoStaff(store).filter((s) => s.active !== false); }
function demoHasPhone4(s) { return /^\d{4}$/.test(String((s && s.phoneLast4) || '')); }
function demoCounts(eventId, store) {
  const rm = store.responses[eventId] || {};
  const list = demoActiveStaff(store);
  let attend = 0, absent = 0, pending = 0;
  for (const s of list) {
    const r = rm[s.staffId];
    if (r && r.status === 'attend') attend++;
    else if (r && r.status === 'absent') absent++;
    else pending++;
  }
  return { attend, absent, pending, total: list.length };
}
function demoResponses(eventId, store) {
  const rm = store.responses[eventId] || {};
  const list = demoStaff(store);
  return Object.keys(rm).map((id) => {
    const s = list.find((x) => x.staffId === id);
    const r = rm[id];
    return { staffId: id, name: s ? s.name : id, status: r.status, memo: r.memo || '', updatedAt: r.updatedAt };
  });
}
function demoGet(eventId) {
  const store = demoLoad();
  const active = demoActiveStaff(store);
  const events = store.events
    .map((e) => Object.assign({}, e, { counts: demoCounts(e.eventId, store) }))
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const open = events.filter((e) => e.status === 'open');
  let ev = null;
  if (eventId) ev = events.find((e) => e.eventId === eventId) || null;
  if (!ev) ev = open[0] || events[0] || null;
  const out = {
    ok: true, demo: true, version: 'demo', events, event: ev,
    counts: ev ? ev.counts : { attend: 0, absent: 0, pending: active.length, total: active.length },
    staff: active.map((s) => ({ staffId: s.staffId, name: s.name, role: s.role })),
    listVisible: !!(ev && ev.showListToAll), responses: [],
  };
  if (ev && ev.showListToAll) out.responses = demoResponses(ev.eventId, store);
  return out;
}
function demoPost(body) {
  const store = demoLoad();
  const now = demoStamp();
  const fail = (code, message) => ({ ok: false, error: code, message });
  if (body.action === 'submit') {
    const ev = store.events.find((e) => e.eventId === body.eventId);
    if (!ev) return fail('EVENT_NOT_FOUND', '모임을 찾지 못했습니다.');
    if (ev.status !== 'open') return fail('EVENT_CLOSED', '이 모임은 마감되었습니다.');
    const person = demoStaff(store).find((s) => s.staffId === body.staffId);
    if (!person) return fail('STAFF_NOT_FOUND', '명단에서 찾을 수 없는 번호입니다.');
    if (person.active === false) return fail('STAFF_INACTIVE', '현재 명단에서 비활성으로 표시된 직원입니다.');
    if (body.status !== 'attend' && body.status !== 'absent') return fail('BAD_REQUEST', '참석 또는 불참을 골라 주세요.');
    const p4 = String(body.phoneLast4 || '').replace(/\D/g, '').slice(-4);
    if (!/^\d{4}$/.test(p4)) return fail('PHONE_REQUIRED', '본인 확인을 위해 휴대폰 뒷 4자리를 입력해 주세요.');
    if (demoHasPhone4(person) && p4 !== person.phoneLast4) return fail('PHONE_MISMATCH', '휴대폰 뒷 4자리가 맞지 않습니다. 다시 확인해 주세요.');
    store.responses[ev.eventId] = store.responses[ev.eventId] || {};
    const prev = store.responses[ev.eventId][person.staffId];
    const rec = { staffId: person.staffId, name: person.name, status: body.status, memo: String(body.memo || '').slice(0, 120), updatedAt: now };
    store.responses[ev.eventId][person.staffId] = rec;
    demoSave(store);
    return { ok: true, saved: true, updated: !!prev, response: rec, counts: demoCounts(ev.eventId, store), listVisible: !!ev.showListToAll, responses: ev.showListToAll ? demoResponses(ev.eventId, store) : [] };
  }
  if (body.action === 'adminCheck') {
    return String(body.pin) === '0000' ? { ok: true, unlocked: true } : fail('PIN_MISMATCH', '비밀번호가 맞지 않습니다. (예시 모드 비밀번호: 0000)');
  }
  if (body.action === 'adminGet') {
    if (String(body.pin) !== '0000') return fail('PIN_MISMATCH', '비밀번호가 맞지 않습니다.');
    const base = demoGet(body.eventId);
    const ev = base.event;
    return {
      ok: true, events: base.events, event: ev || null, counts: ev ? ev.counts : base.counts,
      staff: demoStaff(store).map((s) => ({ staffId: s.staffId, name: s.name, role: s.role || '', active: s.active !== false, hasPhone4: demoHasPhone4(s) })),
      responses: ev ? demoResponses(ev.eventId, store) : [], lists: {},
    };
  }
  if (body.action === 'adminResetResponse') {
    if (String(body.pin) !== '0000') return fail('PIN_MISMATCH', '비밀번호가 맞지 않습니다.');
    const ev = store.events.find((e) => e.eventId === body.eventId);
    if (!ev) return fail('EVENT_NOT_FOUND', '모임을 찾지 못했습니다.');
    const rm = store.responses[ev.eventId] || {};
    const had = Object.prototype.hasOwnProperty.call(rm, body.staffId);
    delete rm[body.staffId];
    store.responses[ev.eventId] = rm;
    demoSave(store);
    return { ok: true, removed: had ? 1 : 0 };
  }
  if (body.action === 'adminResetAllResponses') {
    if (String(body.pin) !== '0000') return fail('PIN_MISMATCH', '비밀번호가 맞지 않습니다.');
    const ev = store.events.find((e) => e.eventId === body.eventId);
    if (!ev) return fail('EVENT_NOT_FOUND', '모임을 찾지 못했습니다.');
    const rm = store.responses[ev.eventId] || {};
    const n = Object.keys(rm).length;
    store.responses[ev.eventId] = {};
    demoSave(store);
    return { ok: true, removedCount: n };
  }
  if (body.action === 'adminSaveStaff') {
    if (String(body.pin) !== '0000') return fail('PIN_MISMATCH', '비밀번호가 맞지 않습니다.');
    const staffList = demoStaff(store);
    const name = String(body.name || '').trim().slice(0, 30);
    if (!name) return fail('BAD_REQUEST', '직원 이름을 넣어 주세요.');
    const role = String(body.role || '').trim().slice(0, 60);
    const active = body.active === undefined || body.active === null || body.active === '' ? true : !!body.active;
    const staffId = String(body.staffId || '').trim();
    const phoneText = String(body.phoneLast4 === undefined || body.phoneLast4 === null ? '' : body.phoneLast4).trim();
    const phoneGiven = phoneText !== '';
    const phoneDigits = phoneText.replace(/\D/g, '');
    if (phoneGiven && !/^\d{4}$/.test(phoneDigits)) return fail('PHONE_INVALID', '휴대폰 뒷 4자리는 숫자 4자리로 넣어 주세요.');
    if (!staffId && !phoneGiven) return fail('PHONE_REQUIRED', '새 직원을 등록할 때 휴대폰 뒷 4자리(숫자 4자리)를 넣어 주세요.');
    let saved;
    if (staffId) {
      const person = staffList.find((s) => s.staffId === staffId);
      if (!person) return fail('STAFF_NOT_FOUND', '수정할 직원을 찾지 못했습니다.');
      Object.assign(person, { name, role, active, phoneLast4: phoneGiven ? phoneDigits : (person.phoneLast4 || '') });
      saved = person;
    } else {
      let max = 0;
      staffList.forEach((s) => { const m = /^S(\d+)$/.exec(s.staffId); if (m) max = Math.max(max, parseInt(m[1], 10)); });
      let n = max + 1;
      let id = 'S' + ('000' + n).slice(-3);
      while (staffList.some((s) => s.staffId === id)) { n++; id = 'S' + ('000' + n).slice(-3); }
      saved = { staffId: id, name, role, active, phoneLast4: phoneDigits };
      staffList.push(saved);
    }
    demoSave(store);
    return {
      ok: true, created: !staffId,
      staff: { staffId: saved.staffId, name: saved.name, role: saved.role, active: saved.active, hasPhone4: demoHasPhone4(saved) },
      staffCount: demoActiveStaff(store).length,
    };
  }
  if (body.action === 'adminSaveEvent') {
    if (String(body.pin) !== '0000') return fail('PIN_MISMATCH', '비밀번호가 맞지 않습니다.');
    const title = String(body.title || '').trim().slice(0, 60);
    if (!title) return fail('BAD_REQUEST', '모임 이름을 넣어 주세요.');
    const fields = {
      title, dateText: String(body.dateText || '').slice(0, 60), location: String(body.location || '').slice(0, 60),
      note: String(body.note || '').slice(0, 300), status: body.status === 'closed' ? 'closed' : 'open', showListToAll: !!body.showListToAll,
    };
    let saved;
    if (body.eventId) {
      const ev = store.events.find((e) => e.eventId === body.eventId);
      if (!ev) return fail('EVENT_NOT_FOUND', '수정할 모임을 찾지 못했습니다.');
      Object.assign(ev, fields); saved = ev;
    } else {
      const id = 'E' + now.replace(/[^0-9]/g, '');
      saved = Object.assign({ eventId: id, createdAt: now, example: false }, fields);
      store.events.push(saved);
    }
    demoSave(store);
    return { ok: true, event: Object.assign({}, saved, { counts: demoCounts(saved.eventId, store) }), created: !body.eventId };
  }
  return fail('UNKNOWN_ACTION', '알 수 없는 요청입니다: ' + body.action);
}

/* ───────────────────────── 데이터 불러오기 ───────────────────────── */
async function fetchAll(eventId) {
  const eid = eventId === undefined ? (state.eventPinned ? state.eventId : '') : eventId;
  if (state.demo) return demoGet(eid);
  if (!state.api) throw new Error('서버 주소가 없어요. ⚙️ 서버 연결에서 주소를 넣어 주세요.');
  const q = { action: 'get' };
  if (eid) q.eventId = eid;
  const d = await apiGet(q);
  if (!d || !d.ok) throw apiFail(d);
  return d;
}

/* 열려 있는 모임 목록 (선택 중인 모임이 마감이면 그 모임도 맨 앞에 함께 보여 준다) */
function selectableEvents() {
  const list = (state.events || []).filter((e) => e && e.eventId && e.status !== 'closed');
  const cur = state.event;
  if (cur && cur.eventId && !list.some((e) => e.eventId === cur.eventId)) {
    const found = (state.events || []).find((e) => e.eventId === cur.eventId);
    list.unshift(found || cur);
  }
  return list;
}
function pickDefaultEvent(events) {
  const list = (events || []).filter((e) => e && e.eventId);
  const open = list.filter((e) => e.status !== 'closed');
  const pool = open.length ? open : list;
  const sorted = pool.slice().sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return sorted[0] || null;
}
function syncEventParam(id) {
  try {
    const u = new URL(location.href);
    if (id) u.searchParams.set('event', id); else u.searchParams.delete('event');
    history.replaceState(null, '', u.pathname + u.search + u.hash);
  } catch (e) { /* ignore */ }
}

function renderGateEventLoading() {
  const box = $('gateEvent');
  state.gateEventSig = '';
  box.className = 'gate-event';
  box.innerHTML = '<span class="spinner" aria-hidden="true"></span><span>명단과 모임 정보를 불러오는 중이에요…</span>';
}
function renderGateEventError(err) {
  const box = $('gateEvent');
  state.gateEventSig = '';
  box.className = 'gate-event err';
  box.innerHTML = `<div><strong>명단을 불러오지 못했어요.</strong> ${esc(err && err.message ? err.message : '서버 연결을 확인해 주세요.')}</div>
    <div class="ev-btns">
      <button type="button" class="btn primary" data-act="retry">🔄 다시 시도</button>
      ${state.demo ? '' : '<button type="button" class="btn" data-act="demo">🎬 예시(데모)로 둘러보기</button>'}
    </div>`;
}
function renderGateEvent() {
  const ev = state.event; const box = $('gateEvent');
  if (!ev) return;
  const list = selectableEvents();
  const multi = list.length >= 2;
  const badge = state.demo ? '예시 모드' : (ev.status === 'closed' ? '마감된 모임' : '지금 모임');
  const meta = [prettyDateText(ev.dateText), ev.location].filter(Boolean).join(' · ');
  const counts = ev.counts || (state.data && state.data.counts) || null;
  const cnt = counts ? ` · 참석 ${counts.attend} · 불참 ${counts.absent}` : '';
  const sig = [state.demo ? 'd' : 'r', state.eventId, ev.eventId, ev.status, ev.example ? '1' : '0', multi ? 'm' : 's',
    list.map((e) => `${e.eventId}:${e.status}:${e.title}`).join('|')].join('~');
  if (state.gateEventSig === sig && box.querySelector('.ev-meta')) {
    box.querySelector('.ev-meta').textContent = meta + cnt;
    return;
  }
  state.gateEventSig = sig;
  box.className = 'gate-event';
  if (multi) {
    const opts = list.map((e) => `<option value="${esc(e.eventId)}"${e.eventId === ev.eventId ? ' selected' : ''}>${esc(e.title)}${e.status === 'closed' ? ' (마감)' : ''}</option>`).join('');
    box.innerHTML = `<div class="ev-row">
        <span class="ev-badge${ev.example && state.demo ? ' demo' : ''}">${badge}</span>
        <label class="ev-pick" for="gateEventSel"><span class="ev-pick-label">모임 선택</span>
          <select id="gateEventSel" aria-label="모임 선택">${opts}</select>
        </label>
      </div>
      <span class="ev-meta">${esc(meta + cnt)}</span>`;
  } else {
    box.innerHTML = `<span class="ev-badge${ev.example && state.demo ? ' demo' : ''}">${badge}</span>
      <strong>${esc(ev.title)}</strong><span class="ev-meta">${esc(meta + cnt)}</span>`;
  }
}

/** 지금 고른 모임을 화면(게이트·간판·플랜카드·HUD)에 바로 반영한다. */
function applyEvent(ev, opts) {
  opts = opts || {};
  ev = Object.assign({}, ev, { example: !!state.demo || !!opts.fallback || !!ev.example });
  const prevId = state.event ? state.event.eventId : '';
  state.event = ev;
  if (prevId && prevId !== ev.eventId) { state.myChoice = null; state.myStatus = null; }
  if (ev.counts && state.data) state.data.counts = ev.counts;
  if (lobby) lobby.setBanner({ title: ev.title, dateText: prettyDateText(ev.dateText), location: ev.location, note: ev.note, example: ev.example });
  renderGateEvent();
  renderHudEvent();
  renderMyStatusHint();
}

function applyData(d) {
  state.data = d;
  state.staff = (d.staff || []).slice();
  state.events = (d.events || []).slice();
  let ev = null;
  let pinnedHit = false;
  if (state.eventPinned && state.eventId) {
    ev = state.events.find((e) => e.eventId === state.eventId) || (d.event && d.event.eventId === state.eventId ? d.event : null);
    if (ev) pinnedHit = true;
  }
  // 사용자가 고른 모임이 마감·삭제 등으로 사라졌으면 기본(활성 모임)으로 돌아간다
  if (state.eventPinned && !pinnedHit) state.eventPinned = false;
  if (!ev) ev = d.event || pickDefaultEvent(state.events);
  let fallback = false;
  if (!ev) {
    ev = { eventId: '', title: '2027년 송년회', dateText: '2027. 12. 24. (금) 18:00', location: '만천초등학교 체육관', note: '', status: 'open', showListToAll: false };
    fallback = true;
  }
  if (ev.eventId) state.eventId = ev.eventId;
  if (ev.eventId && d.event && d.event.eventId === ev.eventId && d.counts) ev = Object.assign({}, ev, { counts: d.counts });
  state.ready = true;
  applyEvent(ev, { fallback });
  // 입력칸 활성화
  $('gateName').disabled = false;
  $('gatePhone').disabled = false;
  hideGateError();
  updateGateSubmit();
  if (state.stage === 'gate' && document.activeElement === $('gateName') && $('gateName').value.trim()) renderSuggest();
}

/** 게이트에서 모임을 바꾼다 — 즉시 화면을 갱신하고 서버에서 그 모임의 최신 인원·응답을 다시 받아 온다. */
async function selectEvent(eventId, opts) {
  opts = opts || {};
  const id = String(eventId || '').trim();
  if (!id) return;
  if (!opts.force && state.eventId === id && state.event && state.event.eventId === id) return;
  state.eventId = id;
  state.eventPinned = true;
  const local = (state.events || []).find((e) => e.eventId === id);
  if (local) applyEvent(local);
  if (opts.syncUrl !== false) syncEventParam(id);
  const seq = ++state.reqSeq;
  try {
    const d = await fetchAll(id);
    if (seq !== state.reqSeq) return;
    applyData(d);
    if (state.stage === 'gate') renderSuggestIfOpen();
  } catch (err) {
    if (seq !== state.reqSeq) return;
    if (!local) showToast('모임 정보를 불러오지 못했어요: ' + (err.message || '오류'), 3200);
  }
}
function renderSuggestIfOpen() {
  if (!$('nameSuggest').hidden) renderSuggest();
}

async function loadData() {
  renderGateEventLoading();
  const seq = ++state.reqSeq;
  try {
    const d = await fetchAll();
    if (seq !== state.reqSeq) return false;
    applyData(d);
    const q = fromQuery('event');
    if (q && state.event && state.event.eventId && q !== state.event.eventId) syncEventParam(state.event.eventId);
    return true;
  } catch (err) {
    if (seq !== state.reqSeq) return false;
    state.ready = false;
    $('gateName').disabled = true; $('gatePhone').disabled = true;
    $('gateSubmit').disabled = true;
    renderGateEventError(err);
    return false;
  }
}
async function refreshDataQuiet() {
  try {
    const seq = state.reqSeq;
    const d = await fetchAll();
    if (seq !== state.reqSeq) return false;
    applyData(d);
    if ($('statusModal').open) renderStatusModal();
    return true;
  } catch (err) { return false; }
}

/* ───────────────────────── 한글 초성 검색 ───────────────────────── */
const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
function chosung(str) {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c >= 0xAC00 && c <= 0xD7A3) out += CHO.charAt(Math.floor((c - 0xAC00) / 588));
    else out += str.charAt(i);
  }
  return out;
}
function isJamoOnly(q) {
  if (!q) return false;
  for (let i = 0; i < q.length; i++) {
    const c = q.charCodeAt(i);
    if (!(c >= 0x3131 && c <= 0x3163) && q.charAt(i) !== ' ') return false;
  }
  return true;
}
function matchStaff(s, q) {
  q = String(q || '').replace(/\s+/g, '').toLowerCase();
  if (!q) return false;
  const name = String(s.name || ''), role = String(s.role || '');
  if (name.replace(/\s+/g, '').toLowerCase().indexOf(q) >= 0) return true;
  if (role.replace(/\s+/g, '').toLowerCase().indexOf(q) >= 0) return true;
  if (chosung(name).indexOf(q) >= 0) return true;
  if (isJamoOnly(q) && chosung(role).indexOf(q) >= 0) return true;
  return false;
}

/* ───────────────────────── 토스트 ───────────────────────── */
let toastTimer = null;
function showToast(msg, ms) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), ms || 2600);
}

/* ───────────────────────── 입장 게이트 ───────────────────────── */
let suggestItems = [];
let suggestIdx = -1;
function pickSuggest(i) {
  const s = suggestItems[i];
  if (!s) return;
  state.selected = s;
  $('gateName').value = s.name;
  $('nameSuggest').hidden = true;
  suggestIdx = -1;
  hideGateError();
  updateGateSubmit();
  renderMyStatusHint();
}
function responseMap() {
  const map = {};
  const d = state.data || {};
  if (d.listVisible) (d.responses || []).forEach((r) => { map[r.staffId] = r; });
  return map;
}
/** 고른 사람이 지금 모임에 이미 응답했는지 보여 준다 (모임을 바꾸면 그 모임 기준으로 다시 계산). */
function renderMyStatusHint() {
  const el = $('gateMyStatus');
  if (!el) return;
  const ev = state.event;
  if (!ev || !ev.eventId || state.stage !== 'gate') { el.hidden = true; return; }
  const person = state.selected || exactNameStaff();
  if (!person) { el.hidden = true; return; }
  const r = responseMap()[person.staffId];
  if (!r) { el.hidden = true; return; }
  el.className = 'gate-mystatus ' + (r.status === 'absent' ? 'absent' : 'attend');
  el.textContent = `‘${ev.title}’에 이미 ${r.status === 'absent' ? '❌ 불참' : '⭕ 참석'}으로 응답했어요${r.updatedAt ? ' (' + shortTime(r.updatedAt) + ')' : ''} — 다시 고르면 바뀌어요.`;
  el.hidden = false;
}
function renderSuggest(keep) {
  const ul = $('nameSuggest');
  if (!state.ready || state.stage !== 'gate') { ul.hidden = true; return; }
  const q = $('gateName').value.trim();
  let list;
  if (!q) list = state.staff.slice();
  else list = state.staff.filter((s) => matchStaff(s, q));
  suggestItems = list.slice(0, 80);
  if (!suggestItems.length) {
    ul.innerHTML = '<li class="empty">명단에서 찾지 못했어요. 이름을 다시 확인해 주세요.</li>';
    ul.hidden = false;
    return;
  }
  if (!keep) suggestIdx = -1;
  const rmap = responseMap();
  ul.innerHTML = suggestItems.map((s, i) => {
    const r = rmap[s.staffId];
    const st = r ? `<em class="sug-st ${r.status === 'absent' ? 'absent' : 'attend'}">${r.status === 'absent' ? '❌ 불참' : '⭕ 참석'}</em>` : '';
    return `<li role="option" data-i="${i}"${i === suggestIdx ? ' class="on"' : ''}><strong>${esc(s.name)}</strong><span>${esc(s.role)}${st}</span></li>`;
  }).join('');
  ul.hidden = false;
  if (keep && suggestIdx >= 0) {
    const el = ul.querySelector('li.on');
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }
}
function hideGateError() { $('gateError').hidden = true; }
function showGateError(msg) { $('gateError').textContent = msg; $('gateError').hidden = false; }
function exactNameStaff() {
  const v = $('gateName').value.trim();
  if (!v) return null;
  const matches = state.staff.filter((s) => s.name === v);
  return matches.length === 1 ? matches[0] : null;
}
function updateGateSubmit() {
  const ok = state.ready && state.stage === 'gate' && !state.busy && !!(state.selected || exactNameStaff());
  $('gateSubmit').disabled = !ok;
}
function applyGenderChips() {
  document.querySelectorAll('#genderChips button').forEach((b) => {
    b.setAttribute('aria-pressed', b.dataset.gender === state.gender ? 'true' : 'false');
  });
}

function bindGate() {
  const nameInput = $('gateName');
  nameInput.addEventListener('input', () => {
    state.selected = null; suggestIdx = -1; hideGateError(); updateGateSubmit(); renderSuggest(); renderMyStatusHint();
  });
  nameInput.addEventListener('focus', () => { if (state.ready) renderSuggest(); });
  nameInput.addEventListener('blur', () => { setTimeout(() => { $('nameSuggest').hidden = true; }, 140); });
  nameInput.addEventListener('keydown', (ev) => {
    const ul = $('nameSuggest');
    if (ul.hidden || !suggestItems.length) return;
    if (ev.key === 'ArrowDown') { ev.preventDefault(); suggestIdx = Math.min(suggestItems.length - 1, suggestIdx + 1); renderSuggest(true); }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); suggestIdx = Math.max(0, suggestIdx - 1); renderSuggest(true); }
    else if (ev.key === 'Enter' && suggestIdx >= 0) { ev.preventDefault(); pickSuggest(suggestIdx); }
    else if (ev.key === 'Escape') { ul.hidden = true; }
  });
  $('nameSuggest').addEventListener('pointerdown', (ev) => {
    const li = ev.target.closest('li[data-i]');
    if (!li) return;
    ev.preventDefault();
    pickSuggest(Number(li.dataset.i));
  });
  $('nameSuggest').addEventListener('click', (ev) => {
    const li = ev.target.closest('li[data-i]');
    if (li && !state.selected) pickSuggest(Number(li.dataset.i));
  });
  const digitsOnly = (el) => el.addEventListener('input', () => {
    const v = el.value.replace(/\D/g, '').slice(0, 4);
    if (el.value !== v) el.value = v;
  });
  digitsOnly($('gatePhone'));
  digitsOnly($('phoneInput'));
  document.querySelectorAll('#genderChips button').forEach((b) => {
    b.addEventListener('click', () => {
      state.gender = b.dataset.gender === '남' ? '남' : '여';
      lsSet(LS.gender, state.gender);
      applyGenderChips();
    });
  });
  $('gateForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    if (state.busy || state.stage !== 'gate') return;
    if (!state.ready) { showGateError('명단을 아직 불러오지 못했어요. 잠시 뒤 다시 시도해 주세요.'); return; }
    let person = state.selected || exactNameStaff();
    if (!person) {
      const v = nameInput.value.trim();
      if (!v) showGateError('이름을 넣어 주세요. (예: 이만천)');
      else showGateError('명단에서 이름을 고르거나, 명단에 있는 이름을 정확히 넣어 주세요.');
      nameInput.focus();
      return;
    }
    const ph = $('gatePhone').value.replace(/\D/g, '');
    if (ph && ph.length !== 4) { showGateError('휴대폰 뒷 4자리는 숫자 4자리로 넣어 주세요. (비워 두어도 돼요)'); return; }
    state.selected = person;
    state.phone4 = ph;
    startEntry();
  });
  $('gateEvent').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]');
    if (!b) return;
    if (b.dataset.act === 'retry') loadData();
    if (b.dataset.act === 'demo') location.href = location.pathname + '?demo=1';
  });
  $('gateEvent').addEventListener('change', (ev) => {
    const sel = ev.target.closest('#gateEventSel');
    if (!sel) return;
    selectEvent(sel.value);
  });
  $('gateDemo').addEventListener('click', () => { location.href = location.pathname + '?demo=1'; });
  $('gateServer').addEventListener('click', openServerModal);
}

async function startEntry() {
  if (state.busy) return;
  state.busy = true;
  hideGateError();
  const person = state.selected;
  $('gate').classList.add('is-leaving');
  setTimeout(() => { $('gate').hidden = true; $('gate').classList.remove('is-leaving'); }, 500);
  sfx.unlock();
  sfx.play('enter');
  lobby.setProfile({ name: person.name, gender: state.gender });
  $('brandSub').textContent = `${person.name} 님 접속 중`;
  try { await lobby.openEntranceAndEnter(); } catch (e) { /* ignore */ }
  state.stage = 'lobby';
  state.busy = false;
  $('hud').hidden = false;
  $('movePad').hidden = false;
  $('statusBtn').hidden = false;
  renderHudEvent();
  lobby.setControlsEnabled(true);
  showToast(`${person.name} 님, 문이 열렸어요! 왼쪽 ⭕ 참석문 / 오른쪽 ❌ 불참문을 골라 보세요.`, 3400);
}

function renderHudEvent() {
  const ev = state.event;
  if (!ev) return;
  $('hudEventTitle').textContent = ev.title;
  const meta = [prettyDateText(ev.dateText), ev.location].filter(Boolean).join(' · ');
  $('hudEventMeta').textContent = meta ? '· ' + meta : '';
  $('hudBadge').textContent = state.demo ? '예시' : '모임';
  const can = selectableEvents().length >= 2;
  const btn = $('hudEvent');
  btn.classList.toggle('can-switch', can);
  btn.title = can ? '눌러서 다른 모임 골라 들어가기' : ev.title;
  btn.setAttribute('aria-label', can ? `지금 모임 ${ev.title} — 눌러서 다른 모임 고르기` : `지금 모임 ${ev.title}`);
}

/** 로비 상단 모임 배지를 누르면 입장 게이트로 돌아가 다른 모임을 고를 수 있게 한다. */
function goBackToGate() {
  if (state.stage !== 'lobby' || state.busy) return;
  if (!$('resultOverlay').hidden) return;
  state.stage = 'gate';
  state.busy = false;
  state.pendingKind = null;
  state.myChoice = null;
  state.myStatus = null;
  keys.clear(); for (const k of Object.keys(padState)) padState[k] = false; updateInput();
  fx.stop();
  if (lobby) { try { lobby.closeChoice(); lobby.returnToGate(); } catch (e) { /* ignore */ } }
  $('hud').hidden = true;
  $('movePad').hidden = true;
  $('statusBtn').hidden = true;
  $('brandSub').textContent = '3D 참석 조사 · 문을 열고 들어가요';
  $('gate').hidden = false;
  $('gate').classList.remove('is-leaving');
  renderGateEvent();
  updateGateSubmit();
  renderMyStatusHint();
  const sel = $('gateEventSel');
  if (sel) { try { sel.focus(); } catch (e) { /* ignore */ } }
  showToast('모임을 바꾼 뒤 🚪 문 열고 들어가기를 눌러 주세요.', 2800);
}
function onHudEventClick() {
  if (state.stage !== 'lobby' || state.busy || !$('resultOverlay').hidden) return;
  if (selectableEvents().length < 2) {
    showToast('지금은 열려 있는 모임이 하나예요. 다른 모임은 관리자에서 등록할 수 있어요.', 2800);
    return;
  }
  sfx.play('click');
  goBackToGate();
}

/* ───────────────────────── 이동 입력 (키보드 · 방향패드) ───────────────────────── */
const keys = new Set();
const padState = { up: false, down: false, left: false, right: false };
function updateInput() {
  if (!lobby) return;
  let x = 0, z = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA') || padState.left) x -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD') || padState.right) x += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW') || padState.up) z -= 1;
  if (keys.has('ArrowDown') || keys.has('KeyS') || padState.down) z += 1;
  lobby.setInput(x, z);
}
function overlayOpen() {
  return !!document.querySelector('dialog[open]') || !$('resultOverlay').hidden || state.stage !== 'lobby';
}
function bindControls() {
  const MOVE_KEYS = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS'];
  window.addEventListener('keydown', (ev) => {
    if (overlayOpen()) return;
    if (ev.target && /INPUT|TEXTAREA|SELECT/.test(ev.target.tagName)) return;
    if (MOVE_KEYS.includes(ev.code)) {
      ev.preventDefault();
      keys.add(ev.code); updateInput();
    }
  });
  window.addEventListener('keyup', (ev) => { if (keys.delete(ev.code)) updateInput(); });
  window.addEventListener('blur', () => { keys.clear(); for (const k of Object.keys(padState)) padState[k] = false; updateInput(); });
  document.querySelectorAll('.dpad-btn').forEach((btn) => {
    const dir = btn.dataset.dir;
    const set = (v) => { padState[dir] = v; btn.classList.toggle('on', v); updateInput(); };
    btn.addEventListener('pointerdown', (ev) => {
      ev.preventDefault();
      try { btn.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      set(true);
    });
    btn.addEventListener('pointerup', () => set(false));
    btn.addEventListener('pointercancel', () => set(false));
    btn.addEventListener('lostpointercapture', () => set(false));
    btn.addEventListener('contextmenu', (ev) => ev.preventDefault());
  });
}

/* ───────────────────────── 선택 흐름 ───────────────────────── */
function requestChoice(kind) {
  if (state.stage !== 'lobby' || state.busy) return;
  const ev = state.event;
  if (!ev || !ev.eventId) { showToast('지금은 열려 있는 모임이 없어 선택을 기록할 수 없어요. 관리자에게 문의해 주세요.'); return; }
  if (ev.status !== 'open') { showToast('이 모임은 마감되었어요. 관리자에게 문의해 주세요.'); return; }
  state.busy = true;
  state.pendingKind = kind;
  lobby.setControlsEnabled(false);
  if (!/^\d{4}$/.test(state.phone4)) {
    state.phonePurpose = 'choose';
    openPhoneModal();
    return;
  }
  doChoice(kind);
}

function openPhoneModal(errMsg) {
  const person = state.selected;
  const label = state.pendingKind === 'attend' ? '⭕ 참석문' : '❌ 불참문';
  $('phoneWho').textContent = `${person.name} 님, ${label}을 열기 전에 본인 확인을 할게요.`;
  $('phoneError').hidden = !errMsg;
  if (errMsg) $('phoneError').textContent = errMsg;
  $('phoneInput').value = '';
  const dlg = $('phoneModal');
  if (!dlg.open) dlg.showModal();
  setTimeout(() => { try { $('phoneInput').focus(); } catch (e) { /* ignore */ } }, 60);
}
function cancelPhoneModal() {
  $('phoneModal').close();
  if (state.phonePurpose === 'choose') {
    state.busy = false;
    state.pendingKind = null;
    if (state.stage === 'lobby' && $('resultOverlay').hidden) lobby.setControlsEnabled(true);
  }
}
function bindPhoneModal() {
  $('phoneForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    const v = $('phoneInput').value.replace(/\D/g, '');
    if (v.length !== 4) { $('phoneError').textContent = '휴대폰 뒷 4자리를 숫자 4자리로 넣어 주세요.'; $('phoneError').hidden = false; return; }
    state.phone4 = v;
    const purpose = state.phonePurpose;
    $('phoneModal').close();
    if (purpose === 'choose' && state.pendingKind) doChoice(state.pendingKind);
    else if (purpose === 'retry' && state.myChoice) {
      state.phonePurpose = 'choose';
      submitChoice(state.myChoice);
    }
  });
  $('phoneCancel').addEventListener('click', cancelPhoneModal);
  $('phoneModal').addEventListener('cancel', (ev) => { ev.preventDefault(); cancelPhoneModal(); });
}

function doChoice(kind) {
  state.stage = 'choosing';
  state.myChoice = kind;
  state.busy = true;
  state.pendingKind = null;
  lobby.playChoice(kind);
  sfx.play(kind === 'attend' ? 'attend' : 'absent');
  if (kind === 'attend') fx.celebrate(); else fx.depart();
  showResult(kind);
  submitChoice(kind);
}

function setResultStatus(cls, msg) {
  const el = $('resStatus');
  el.className = 'res-status' + (cls === 'ok' ? ' ok' : cls === 'err' ? ' err' : '');
  el.textContent = msg || '';
}

function showResult(kind) {
  const ov = $('resultOverlay');
  const person = state.selected;
  ov.className = 'result-overlay ' + kind;
  if (kind === 'attend') {
    $('resTag').textContent = '⭕ 참석문';
    $('resTitle').textContent = `환영합니다! ${person.name}님 🎉`;
    $('resLead').textContent = '탁월한 선택입니다! 함께해 주셔서 감사해요!';
    $('resBig').hidden = true; $('resBig').innerHTML = '';
  } else {
    $('resTag').textContent = '❌ 불참문';
    $('resTitle').textContent = '다음번에는 함께 해주실꺼죠~~';
    $('resLead').textContent = `${person.name}님, 오늘 하루도 수고 많으셨어요!`;
    $('resBig').innerHTML = '<img class="res-lobster" src="./assets/lobster.png" alt="맛있는 랍스터" width="600" height="600" draggable="false">';
    $('resBig').hidden = false;
  }
  $('resRetry').hidden = true;
  setResultStatus('', state.demo ? '예시 모드 — 브라우저에만 기록돼요' : '시트에 기록하는 중이에요…');
  document.body.classList.add('result-open');
  ov.hidden = false;
}

function applySubmitResult(d, kind) {
  const ev = state.event;
  if (d.counts) {
    ev.counts = d.counts;
    if (state.data) state.data.counts = d.counts;
    const e = state.events.find((x) => x.eventId === ev.eventId);
    if (e) e.counts = d.counts;
  }
  if (state.data) {
    if (typeof d.listVisible !== 'undefined') state.data.listVisible = !!d.listVisible;
    if (Array.isArray(d.responses)) state.data.responses = d.responses;
  }
  state.myStatus = kind;
  renderHudEvent();
  if ($('statusModal').open) renderStatusModal();
}

async function submitChoice(kind) {
  const person = state.selected, ev = state.event;
  $('resRetry').hidden = true;
  setResultStatus('', state.demo ? '예시 모드 — 브라우저에만 기록돼요' : '시트에 기록하는 중이에요…');
  const payload = { action: 'submit', eventId: ev.eventId, staffId: person.staffId, status: kind, memo: '', phoneLast4: state.phone4 };
  try {
    let d;
    if (state.demo) { await sleep(380); d = demoPost(payload); }
    else d = await apiPost(payload);
    if (!d || !d.ok) throw apiFail(d);
    applySubmitResult(d, kind);
    const msg = d.updated ? '✅ 시트에 기록했어요 (전에 골랐던 선택을 바꿨어요)' : (state.demo ? '✅ 예시 모드에 기록했어요 — 실제 시트에는 저장되지 않아요' : '✅ 시트에 참석 여부가 기록되었어요');
    setResultStatus('ok', msg);
  } catch (err) {
    if (err.code === 'PHONE_REQUIRED' || err.code === 'PHONE_MISMATCH') {
      setResultStatus('err', '⚠️ 휴대폰 뒷 4자리가 맞지 않아 기록되지 않았어요.');
      $('resRetry').textContent = '📱 뒷 4자리 다시 입력';
      $('resRetry').dataset.mode = 'phone';
      $('resRetry').hidden = false;
    } else {
      setResultStatus('err', `⚠️ 기록하지 못했어요: ${err.message || '서버 오류'}`);
      $('resRetry').textContent = '🔄 다시 저장하기';
      $('resRetry').dataset.mode = 'retry';
      $('resRetry').hidden = false;
    }
  }
}

function bindResult() {
  $('resRetry').addEventListener('click', () => {
    if ($('resRetry').dataset.mode === 'phone') {
      state.phonePurpose = 'retry';
      state.phone4 = '';
      openPhoneModal('휴대폰 뒷 4자리를 다시 확인해 주세요.');
    } else submitChoice(state.myChoice);
  });
  $('resAgain').addEventListener('click', () => {
    $('resultOverlay').hidden = true;
    document.body.classList.remove('result-open');
    fx.stop();
    state.busy = false; state.stage = 'lobby'; state.pendingKind = null; state.myChoice = null; state.myStatus = null;
    lobby.closeChoice();
    lobby.setControlsEnabled(true);
    sfx.play('click');
    showToast('다시 고를 수 있어요! 문 앞으로 걸어가거나 문을 눌러 주세요.', 2400);
  });
  $('resStatusBtn').addEventListener('click', openStatusModal);
  $('statusBtn').addEventListener('click', openStatusModal);
  $('hudEvent').addEventListener('click', onHudEventClick);
}

/* ───────────────────────── 현황 보기 ───────────────────────── */
function statCardsHtml(counts) {
  return `<div class="stats-grid">
    <div class="stat attend"><b>${counts.attend}</b><span>⭕ 참석</span></div>
    <div class="stat absent"><b>${counts.absent}</b><span>❌ 불참</span></div>
    <div class="stat pending"><b>${counts.pending}</b><span>⏳ 미응답</span></div>
    <div class="stat total"><b>${counts.total}</b><span>👥 전체</span></div>
  </div>`;
}
function computeLists() {
  const d = state.data || {};
  const rmap = {};
  (d.responses || []).forEach((r) => { rmap[r.staffId] = r; });
  const lists = { attend: [], absent: [], pending: [] };
  for (const s of state.staff) {
    const r = rmap[s.staffId];
    if (r && r.status === 'attend') lists.attend.push(s.name);
    else if (r && r.status === 'absent') lists.absent.push(s.name);
    else lists.pending.push(s.name);
  }
  return lists;
}
function renderStatusModal() {
  const d = state.data || {};
  const ev = state.event || {};
  const counts = d.counts || { attend: 0, absent: 0, pending: 0, total: 0 };
  $('statusMeta').textContent = [ev.title, prettyDateText(ev.dateText), state.demo ? '예시 데이터' : ''].filter(Boolean).join(' · ');
  let html = statCardsHtml(counts);
  if (d.listVisible) {
    const lists = computeLists();
    const chips = (arr, cls) => (arr.length ? arr.map((n) => `<span>${esc(n)}</span>`).join('') : '<span>아직 없어요</span>');
    html += `<div class="namelist-block"><h4>⭕ 참석 (${lists.attend.length})</h4><div class="chips-list attend">${chips(lists.attend)}</div></div>`;
    html += `<div class="namelist-block"><h4>❌ 불참 (${lists.absent.length})</h4><div class="chips-list absent">${chips(lists.absent)}</div></div>`;
    html += `<details class="namelist-block"><summary style="cursor:pointer;font-size:13px;font-weight:800;color:#dbe4fb;">⏳ 미응답 (${lists.pending.length}) 명단 펼쳐 보기</summary><div class="chips-list pending" style="margin-top:6px;">${chips(lists.pending)}</div></details>`;
  } else {
    html += '<p class="muted small">이 모임은 전체 명단 공개가 꺼져 있어 인원수만 보여요.</p>';
  }
  $('statusBody').innerHTML = html;
}
function openStatusModal() {
  renderStatusModal();
  const dlg = $('statusModal');
  if (!dlg.open) dlg.showModal();
}

/* ───────────────────────── 관리자 ───────────────────────── */
function showAdminErr(msg) { $('adminError').textContent = msg; $('adminError').hidden = false; }
let admToastTimer = null;
function showAdmToast(msg, isErr) {
  const t = $('admToast');
  t.textContent = msg;
  t.className = 'adm-toast' + (isErr ? ' err' : '');
  t.hidden = false;
  clearTimeout(admToastTimer);
  admToastTimer = setTimeout(() => { t.hidden = true; }, 3600);
}
function openAdmin() {
  const dlg = $('adminModal');
  $('adminError').hidden = true;
  if (state.admin.unlocked) {
    $('adminLogin').hidden = true; $('adminPanel').hidden = false;
    refreshAdmin();
  } else {
    $('adminLogin').hidden = false; $('adminPanel').hidden = true;
    $('adminPin').value = '';
  }
  if (!dlg.open) dlg.showModal();
  if (!state.admin.unlocked) setTimeout(() => { try { $('adminPin').focus(); } catch (e) { /* ignore */ } }, 60);
}
async function adminLogin() {
  const pin = $('adminPin').value.trim();
  if (!pin) { showAdminErr('관리자 비밀번호를 넣어 주세요.'); return; }
  try {
    let d;
    if (state.demo) d = demoPost({ action: 'adminCheck', pin });
    else d = await apiPost({ action: 'adminCheck', pin });
    if (!d || !d.ok) throw apiFail(d);
    state.admin.unlocked = true;
    state.admin.pin = pin;
    $('adminError').hidden = true;
    $('adminLogin').hidden = true; $('adminPanel').hidden = false;
    await refreshAdmin();
  } catch (err) {
    showAdminErr(err.message || '비밀번호가 맞지 않습니다. 다시 입력해 주세요.');
  }
}
async function refreshAdmin() {
  const a = state.admin;
  const eventId = a.eventId || (state.event && state.event.eventId) || '';
  try {
    let d;
    if (state.demo) d = demoPost({ action: 'adminGet', pin: a.pin, eventId });
    else d = await apiPost({ action: 'adminGet', pin: a.pin, eventId });
    if (!d || !d.ok) throw apiFail(d);
    a.data = d;
    if (d.event && d.event.eventId) a.eventId = d.event.eventId;
    else if (!d.events || !d.events.length) a.eventId = '';
    renderAdmin();
  } catch (err) {
    if (err.code === 'PIN_MISMATCH') {
      a.unlocked = false;
      $('adminPanel').hidden = true; $('adminLogin').hidden = false;
      showAdminErr('비밀번호가 맞지 않습니다. 다시 입력해 주세요.');
    } else {
      showAdmToast('관리자 정보를 불러오지 못했어요: ' + (err.message || '오류'), true);
    }
  }
}
function renderAdmin() {
  const a = state.admin, d = a.data;
  if (!d) return;
  const ev = d.event || null;
  const c = d.counts || { attend: 0, absent: 0, pending: 0, total: 0 };
  $('admEventTitle').textContent = ev ? ev.title : '등록된 모임이 없어요';
  $('admEventMeta').textContent = ev
    ? [prettyDateText(ev.dateText), ev.location, ev.status === 'closed' ? '마감됨' : '열림', ev.showListToAll ? '명단 공개' : '명단 비공개'].filter(Boolean).join(' · ')
    : '아래 "➕ 새 모임 등록"으로 모임을 만들어 보세요.';
  const events = d.events || [];
  $('admEventSel').innerHTML = events.length
    ? events.map((e) => `<option value="${esc(e.eventId)}"${e.eventId === a.eventId ? ' selected' : ''}>${esc(e.title)} (${e.status === 'closed' ? '마감' : '열림'}) · 참석 ${(e.counts && e.counts.attend) || 0}</option>`).join('')
    : '<option value="">등록된 모임 없음</option>';
  $('admCards').innerHTML = statCardsHtml(c);
  $('admExportBtn').disabled = !ev;
  $('admEditEventBtn').disabled = !ev;
  $('admResetAllBtn').disabled = !ev;
  renderAdminStaff();
  renderAdminTable();
}
function renderAdminTable() {
  const a = state.admin, d = a.data;
  if (!d) return;
  const rmap = {};
  (d.responses || []).forEach((r) => { rmap[r.staffId] = r; });
  let rows = (d.staff || []).filter((s) => s.active).map((s, i) => {
    const r = rmap[s.staffId];
    return { no: i + 1, staffId: s.staffId, name: s.name, role: s.role || '', status: r ? r.status : 'pending', updatedAt: r ? r.updatedAt : '', memo: r ? r.memo : '' };
  });
  if (a.filter !== 'all') rows = rows.filter((r) => r.status === a.filter);
  const q = a.query.trim();
  if (q) rows = rows.filter((r) => matchStaff({ name: r.name, role: r.role }, q));
  $('admTbody').innerHTML = rows.length
    ? rows.map((r) => `<tr>
        <td>${r.no}</td>
        <td>${esc(r.name)}</td>
        <td>${esc(r.role)}</td>
        <td><span class="st ${r.status}">${r.status === 'attend' ? '⭕ 참석' : r.status === 'absent' ? '❌ 불참' : '⏳ 미응답'}</span></td>
        <td>${esc(shortTime(r.updatedAt))}</td>
        <td>${esc(r.memo || '')}</td>
        <td>${r.status === 'pending' ? '' : `<button type="button" class="adm-mini danger" data-reset-staff="${esc(r.staffId)}" data-reset-name="${esc(r.name)}">초기화</button>`}</td>
      </tr>`).join('')
    : '<tr><td colspan="7" class="adm-empty">해당하는 사람이 없어요.</td></tr>';
}

/* 응답 초기화 — Apps Script(v1.3.0) adminResetResponse / adminResetAllResponses */
async function resetStaffResponse(staffId, name) {
  const a = state.admin, d = a.data;
  const ev = d && d.event;
  if (!ev || !ev.eventId) { showAdmToast('초기화할 모임이 없어요.', true); return; }
  const label = name || '이 직원';
  let yes = false;
  try { yes = window.confirm(`${label}님의 응답을 미응답으로 초기화할까요?`); } catch (e) { yes = false; }
  if (!yes) return;
  const body = { action: 'adminResetResponse', pin: a.pin, eventId: ev.eventId, staffId };
  try {
    let r;
    if (state.demo) r = demoPost(body);
    else r = await apiPost(body);
    if (!r || !r.ok) throw apiFail(r);
    showAdmToast(`${label}님의 응답을 미응답으로 초기화했어요.`);
    await refreshAdmin();
    await refreshDataQuiet();
  } catch (err) {
    showAdmToast('초기화하지 못했어요: ' + (err.message || '오류'), true);
  }
}
async function resetAllResponses() {
  const a = state.admin, d = a.data;
  const ev = d && d.event;
  if (!ev || !ev.eventId) { showAdmToast('초기화할 모임이 없어요.', true); return; }
  let yes = false;
  try { yes = window.confirm('현재 모임의 참석/불참 응답 전체를 미응답으로 초기화할까요? (되돌릴 수 없습니다)'); } catch (e) { yes = false; }
  if (!yes) return;
  const body = { action: 'adminResetAllResponses', pin: a.pin, eventId: ev.eventId };
  try {
    let r;
    if (state.demo) r = demoPost(body);
    else r = await apiPost(body);
    if (!r || !r.ok) throw apiFail(r);
    const n = r && typeof r.removedCount === 'number' ? r.removedCount : null;
    showAdmToast(n !== null ? `응답 ${n}건을 미응답으로 초기화했어요.` : '모든 응답을 미응답으로 초기화했어요.');
    await refreshAdmin();
    await refreshDataQuiet();
  } catch (err) {
    showAdmToast('전체 초기화하지 못했어요: ' + (err.message || '오류'), true);
  }
}

/* 직원 명단 관리 — 기존 만천초 모임 참석 조사 Apps Script(v1.2.0) adminGet / adminSaveStaff 와 같은 규격 */
function renderAdminStaff() {
  const d = state.admin.data;
  if (!d) return;
  const staff = d.staff || [];
  const activeN = staff.filter((s) => s.active).length;
  const withPhone = staff.filter((s) => s.hasPhone4 === true).length;
  const noPhone = staff.filter((s) => s.hasPhone4 === false).length;
  $('admStaffSummary').textContent = staff.length
    ? `전체 ${staff.length}명 · 재직 ${activeN}명 · 휴대폰 뒷 4자리 등록 ${withPhone}명${noPhone ? ` · 미등록 ${noPhone}명` : ''}`
    : '등록된 직원이 없어요';
  $('admStaffList').innerHTML = staff.length
    ? staff.map((s) => {
      const badges = [];
      if (s.active === false) badges.push('<span class="adm-badge off">비활성</span>');
      if (s.hasPhone4 === false) badges.push('<span class="adm-badge warn" title="✏️ 수정을 눌러 휴대폰 뒷 4자리를 넣으면 본인 확인이 켜져요.">뒷4자리 미등록</span>');
      return `<li class="adm-staff-item">
          <div class="adm-staff-main"><b>${esc(s.name)}</b><span class="adm-staff-role">${esc(s.role || '')}</span>${badges.join('')}</div>
          <button type="button" class="adm-mini" data-staff-edit="${esc(s.staffId)}">✏️ 수정</button>
        </li>`;
    }).join('')
    : '<li class="adm-empty">직원이 없어요. 위의 “👥 직원 추가”로 첫 직원을 넣어 보세요.</li>';
}
function openStaffEditor(mode, staffId) {
  const a = state.admin, d = a.data;
  const s = mode === 'edit' && staffId ? ((d && d.staff) || []).find((x) => x.staffId === staffId) : null;
  a.staffEditId = s ? s.staffId : '';
  $('admStErr').hidden = true;
  if (s) {
    $('admStaffHeading').textContent = '✏️ 직원 정보 수정';
    $('admStName').value = s.name || '';
    $('admStRole').value = s.role || '';
    $('admStPhone4').value = '';
    $('admStPhone4').placeholder = '바꿀 때만 입력';
    $('admStPhoneMark').style.display = 'none';
    $('admStPhoneHint').textContent = s.hasPhone4 === false
      ? '아직 뒷 4자리가 없어요. 지금 넣으면 입장할 때 본인 확인을 하게 돼요.'
      : '등록된 뒷 4자리는 그대로 둬요. 바꿀 때만 숫자 4자리를 새로 넣으세요.';
    $('admStActive').checked = s.active !== false;
  } else {
    $('admStaffHeading').textContent = '👥 새 직원 추가';
    $('admStName').value = '';
    $('admStRole').value = '';
    $('admStPhone4').value = '';
    $('admStPhone4').placeholder = '숫자 4자리';
    $('admStPhoneMark').style.display = '';
    $('admStPhoneHint').textContent = '본인 확인에 쓰여요. 새 직원을 추가할 때는 휴대폰 뒷 4자리(숫자 4자리)가 꼭 필요해요.';
    $('admStActive').checked = true;
  }
  $('admStaffEditor').hidden = false;
  $('admStName').focus();
  try { $('admStaffEditor').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ignore */ }
}
async function saveStaffEditor(ev) {
  ev.preventDefault();
  const a = state.admin;
  const msg = (t, focusId) => {
    $('admStErr').textContent = t; $('admStErr').hidden = false;
    if (focusId) { try { $(focusId).focus(); } catch (e) { /* ignore */ } }
  };
  const name = $('admStName').value.trim();
  if (!name) { msg('직원 이름을 넣어 주세요.', 'admStName'); return; }
  const editId = a.staffEditId || '';
  const phoneRaw = $('admStPhone4').value.trim();
  const phone4 = phoneRaw.replace(/\D/g, '');
  if (!editId && phone4.length !== 4) { msg('새 직원을 추가할 때는 휴대폰 뒷 4자리(숫자 4자리)를 넣어 주세요.', 'admStPhone4'); return; }
  if (editId && phoneRaw && phone4.length !== 4) { msg('휴대폰 뒷 4자리는 숫자 4자리로 넣어 주세요.', 'admStPhone4'); return; }
  $('admStErr').hidden = true;
  const body = {
    action: 'adminSaveStaff', pin: a.pin, staffId: editId,
    name, role: $('admStRole').value.trim(), active: $('admStActive').checked, phoneLast4: phone4,
  };
  $('admStSave').disabled = true;
  try {
    let r;
    if (state.demo) r = demoPost(body);
    else r = await apiPost(body);
    if (!r || !r.ok) throw apiFail(r);
    $('admStaffEditor').hidden = true;
    a.staffEditId = '';
    if (r.staff && r.staff.hasPhone4 === undefined) {
      showAdmToast('직원은 저장했지만 휴대폰 뒷 4자리는 저장되지 않았어요. Apps Script(Code.gs)를 새 버전(v1.2.0 이상)으로 다시 배포해 주세요.', true);
    } else if (r.staff && r.staff.hasPhone4 === false) {
      showAdmToast((r.created ? `직원 “${name}” 님을 추가했어요. ` : `직원 “${name}” 님의 정보를 고쳤어요. `) + '휴대폰 뒷 4자리는 아직 비어 있어요.', true);
    } else {
      showAdmToast(r.created ? `직원 “${name}” 님을 추가했어요.` : `직원 “${name}” 님의 정보를 고쳤어요.`);
    }
    await refreshAdmin();
    await refreshDataQuiet(); // 입장 게이트 이름 목록에 바로 반영
  } catch (err) {
    $('admStErr').textContent = '저장하지 못했어요: ' + (err.message || '오류');
    $('admStErr').hidden = false;
  } finally {
    $('admStSave').disabled = false;
  }
}

/* 모임 등록/수정 편집기 */
function openEditor(mode) {
  const a = state.admin, d = a.data;
  a.editMode = mode;
  const ed = $('admEditor');
  $('admEdErr').hidden = true;
  const ev = d && d.event;
  if (mode === 'edit' && ev) {
    $('admEdHeading').textContent = '✏️ 모임 정보 수정';
    $('admEdTitle').value = ev.title || '';
    const parsed = parseDateTimeText(ev.dateText || '');
    $('admEdDate').value = parsed ? parsed.date : '';
    $('admEdHour').value = parsed && parsed.hour !== '' ? parsed.hour : '';
    $('admEdMin').value = parsed && parsed.min !== '' ? parsed.min : '';
    a.editDateLegacy = !parsed && ev.dateText ? String(ev.dateText).trim() : '';
    $('admEdDateWarn').hidden = !a.editDateLegacy;
    if (a.editDateLegacy) {
      $('admEdDateWarn').textContent = `기존 일시 “${a.editDateLegacy}”은(는) 자동으로 읽지 못했어요. 날짜·시간을 새로 고르지 않고 저장하면 기존 글자를 그대로 둡니다.`;
    }
    updateAdmDatePreview();
    $('admEdLoc').value = ev.location || '';
    $('admEdNote').value = ev.note || '';
    $('admEdStatus').value = ev.status === 'closed' ? 'closed' : 'open';
    $('admEdShowList').checked = !!ev.showListToAll;
  } else {
    $('admEdHeading').textContent = '➕ 새 모임 등록';
    $('admEdTitle').value = '';
    $('admEdDate').value = '';
    $('admEdHour').value = '';
    $('admEdMin').value = '';
    a.editDateLegacy = '';
    $('admEdDateWarn').hidden = true;
    $('admEdDateWarn').textContent = '';
    updateAdmDatePreview();
    $('admEdLoc').value = '';
    $('admEdNote').value = '';
    $('admEdStatus').value = 'open';
    $('admEdShowList').checked = true;
  }
  ed.hidden = false;
  $('admEdTitle').focus();
  try { ed.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch (e) { /* ignore */ }
}
async function saveEventEditor(ev) {
  ev.preventDefault();
  const a = state.admin, d = a.data;
  const title = $('admEdTitle').value.trim();
  if (!title) { $('admEdErr').textContent = '모임 이름을 넣어 주세요.'; $('admEdErr').hidden = false; return; }
  const dv = $('admEdDate').value || '', hv = $('admEdHour').value || '', mv = $('admEdMin').value || '';
  let dateText = '';
  if (!dv && !hv && !mv && a.editDateLegacy) {
    dateText = a.editDateLegacy;
  } else {
    if (!dv) { $('admEdErr').textContent = '달력에서 모임 날짜를 선택해 주세요.'; $('admEdErr').hidden = false; $('admEdDate').focus(); return; }
    if (hv === '' || mv === '') { $('admEdErr').textContent = '모임 시간(시·분)을 선택해 주세요.'; $('admEdErr').hidden = false; $('admEdHour').focus(); return; }
    const dm = dv.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!dm || !dtValid(parseInt(dm[1], 10), parseInt(dm[2], 10), parseInt(dm[3], 10))) {
      $('admEdErr').textContent = '날짜를 다시 선택해 주세요.'; $('admEdErr').hidden = false; $('admEdDate').focus(); return;
    }
    dateText = dtKorean(parseInt(dm[1], 10), parseInt(dm[2], 10), parseInt(dm[3], 10), hv, mv);
  }
  const editing = a.editMode === 'edit' && d && d.event;
  const body = {
    action: 'adminSaveEvent', pin: a.pin,
    eventId: editing ? d.event.eventId : '',
    title, dateText, location: $('admEdLoc').value.trim(), note: $('admEdNote').value.trim(),
    status: $('admEdStatus').value, showListToAll: $('admEdShowList').checked,
  };
  $('admEdSave').disabled = true;
  try {
    let r;
    if (state.demo) r = demoPost(body);
    else r = await apiPost(body);
    if (!r || !r.ok) throw apiFail(r);
    $('admEditor').hidden = true;
    a.eventId = r.event && r.event.eventId ? r.event.eventId : a.eventId;
    showAdmToast(r.created ? `새 모임 "${title}"을(를) 등록했어요.` : `"${title}" 모임 정보를 저장했어요.`);
    await refreshAdmin();
    await refreshDataQuiet();
  } catch (err) {
    $('admEdErr').textContent = '저장하지 못했어요: ' + (err.message || '오류');
    $('admEdErr').hidden = false;
  } finally {
    $('admEdSave').disabled = false;
  }
}

/* ───────────────────────── 엑셀(.xlsx) 내려받기 ───────────────────────── */
function safeFileName(s) { return String(s || '모임').replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, '_').slice(0, 40) || '모임'; }
function exportXlsx() {
  const d = state.admin.data;
  if (!d || !d.event) { showAdmToast('내려받을 모임이 없어요.', true); return; }
  if (typeof XLSX === 'undefined') { showAdmToast('엑셀 라이브러리를 불러오지 못했어요. 새로고침 후 다시 시도해 주세요.', true); return; }
  const ev = d.event;
  const c = d.counts || { attend: 0, absent: 0, pending: 0, total: 0 };
  const rmap = {};
  (d.responses || []).forEach((r) => { rmap[r.staffId] = r; });
  const staff = (d.staff || []).filter((s) => s.active);
  const now = new Date();
  const stamp = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  const fileDate = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}`;
  const FONT = '맑은 고딕';
  const thin = { style: 'thin', color: { rgb: 'C3CDE0' } };
  const border = { top: thin, bottom: thin, left: thin, right: thin };
  const center = { horizontal: 'center', vertical: 'center' };
  const left = { horizontal: 'left', vertical: 'center', wrapText: true };

  const ws = {};
  const merges = [];
  // 1행: 제목
  const titleStyle = { font: { name: FONT, sz: 18, bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '1B2C58' } }, alignment: center };
  for (const col of ['A', 'B', 'C', 'D', 'E', 'F']) ws[col + '1'] = { v: col === 'A' ? `${ev.title} — 참석 현황` : '', t: 's', s: titleStyle };
  merges.push('A1:F1');
  // 2행: 일시 · 장소
  const subStyle = { font: { name: FONT, sz: 11, bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '2C4A8A' } }, alignment: center };
  const subText = `일시: ${prettyDateText(ev.dateText) || '-'}   |   장소: ${ev.location || '-'}${ev.note ? '   |   ' + ev.note : ''}`;
  for (const col of ['A', 'B', 'C', 'D', 'E', 'F']) ws[col + '2'] = { v: col === 'A' ? subText : '', t: 's', s: subStyle };
  merges.push('A2:F2');
  // 3행: 요약
  const sumStyle = { font: { name: FONT, sz: 11.5, bold: true, color: { rgb: '1B2C58' } }, fill: { fgColor: { rgb: 'FFF3D0' } }, alignment: center };
  const sumText = `참석 ${c.attend}명   ·   불참 ${c.absent}명   ·   미응답 ${c.pending}명   ·   전체 ${c.total}명`;
  for (const col of ['A', 'B', 'C', 'D', 'E', 'F']) ws[col + '3'] = { v: col === 'A' ? sumText : '', t: 's', s: sumStyle };
  merges.push('A3:F3');
  // 4행: 내려받은 시각
  const metaStyle = { font: { name: FONT, sz: 9.5, color: { rgb: '6B7280' } }, alignment: left };
  for (const col of ['A', 'B', 'C', 'D', 'E', 'F']) ws[col + '4'] = { v: col === 'A' ? `만천초등학교 전직원 모임 참석 조사  ·  내려받은 시각 ${stamp}` : '', t: 's', s: metaStyle };
  merges.push('A4:F4');
  // 5행: 머리글
  const heads = ['연번', '이름', '직위', '참석여부', '응답시각', '비고'];
  const headStyle = { font: { name: FONT, sz: 11, bold: true, color: { rgb: 'FFFFFF' } }, fill: { fgColor: { rgb: '334E8F' } }, alignment: center, border };
  heads.forEach((h, i) => { ws[String.fromCharCode(65 + i) + '5'] = { v: h, t: 's', s: headStyle }; });

  const stText = { attend: '참석', absent: '불참', pending: '미응답' };
  const stStyle = {
    attend: { font: { name: FONT, sz: 10.5, bold: true, color: { rgb: '0B6B45' } }, fill: { fgColor: { rgb: 'D9F7E6' } }, alignment: center, border },
    absent: { font: { name: FONT, sz: 10.5, bold: true, color: { rgb: '3F35A8' } }, fill: { fgColor: { rgb: 'E4E0FF' } }, alignment: center, border },
    pending: { font: { name: FONT, sz: 10.5, color: { rgb: '6B7280' } }, fill: { fgColor: { rgb: 'F1F3F6' } }, alignment: center, border },
  };
  const cellBase = { name: FONT, sz: 10.5 };
  staff.forEach((s, i) => {
    const r = i + 5 + 1; // 6행부터
    const resp = rmap[s.staffId];
    const status = resp ? (resp.status === 'absent' ? 'absent' : 'attend') : 'pending';
    ws['A' + r] = { v: i + 1, t: 'n', s: { font: cellBase, alignment: center, border } };
    ws['B' + r] = { v: s.name, t: 's', s: { font: { name: FONT, sz: 10.5, bold: true, color: { rgb: '1B2C58' } }, alignment: left, border } };
    ws['C' + r] = { v: s.role || '', t: 's', s: { font: cellBase, alignment: left, border } };
    ws['D' + r] = { v: stText[status], t: 's', s: stStyle[status] };
    ws['E' + r] = { v: resp && resp.updatedAt ? String(resp.updatedAt) : '-', t: 's', s: { font: { name: FONT, sz: 10, color: { rgb: '4B5563' } }, alignment: center, border } };
    ws['F' + r] = { v: resp && resp.memo ? String(resp.memo) : '', t: 's', s: { font: cellBase, alignment: left, border } };
  });
  const lastRow = 5 + staff.length;
  ws['!ref'] = `A1:F${lastRow}`;
  ws['!merges'] = merges.map((m) => XLSX.utils.decode_range(m));
  ws['!cols'] = [{ wch: 6 }, { wch: 14 }, { wch: 20 }, { wch: 11 }, { wch: 21 }, { wch: 30 }];
  const rowsMeta = [{ hpt: 34 }, { hpt: 22 }, { hpt: 22 }, { hpt: 18 }, { hpt: 24 }];
  for (let i = 0; i < staff.length; i++) rowsMeta.push({ hpt: 19 });
  ws['!rows'] = rowsMeta;
  ws['!autofilter'] = { ref: `A5:F${lastRow}` };

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, '참석현황');
  const filename = `만천초_${safeFileName(ev.title)}_참석현황_${fileDate}.xlsx`;
  try {
    const arr = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
    const blob = new Blob([arr], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { try { URL.revokeObjectURL(url); a.remove(); } catch (e) { /* ignore */ } }, 1500);
    showAdmToast(`엑셀 파일을 내려받았어요: ${filename}`);
  } catch (err) {
    showAdmToast('엑셀 파일을 만들지 못했어요: ' + (err.message || '오류'), true);
  }
}

function bindAdmin() {
  fillAdmTimeSelects();
  updateAdmDatePreview();
  $('admEdDate').addEventListener('change', updateAdmDatePreview);
  $('admEdDate').addEventListener('input', updateAdmDatePreview);
  $('admEdHour').addEventListener('change', updateAdmDatePreview);
  $('admEdMin').addEventListener('change', updateAdmDatePreview);
  $('adminBtn').addEventListener('click', openAdmin);
  $('adminLogin').addEventListener('submit', (ev) => { ev.preventDefault(); adminLogin(); });
  $('admEventSel').addEventListener('change', () => { state.admin.eventId = $('admEventSel').value; refreshAdmin(); });
  $('admRefreshBtn').addEventListener('click', async () => { await refreshAdmin(); await refreshDataQuiet(); showAdmToast('최신 현황으로 새로고침했어요.'); });
  $('admNewEventBtn').addEventListener('click', () => openEditor('new'));
  $('admEditEventBtn').addEventListener('click', () => openEditor('edit'));
  $('admEdCancel').addEventListener('click', () => { $('admEditor').hidden = true; });
  $('admEditor').addEventListener('submit', saveEventEditor);
  $('admNewStaffBtn').addEventListener('click', () => openStaffEditor('new'));
  $('admStCancel').addEventListener('click', () => { $('admStaffEditor').hidden = true; state.admin.staffEditId = ''; });
  $('admStaffEditor').addEventListener('submit', saveStaffEditor);
  $('admStPhone4').addEventListener('input', () => {
    const el = $('admStPhone4');
    const v = String(el.value || '').replace(/\D/g, '').slice(0, 4);
    if (v !== el.value) el.value = v;
    if (!$('admStErr').hidden) $('admStErr').hidden = true;
  });
  $('admStaffList').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-staff-edit]');
    if (b) openStaffEditor('edit', b.dataset.staffEdit);
  });
  $('admExportBtn').addEventListener('click', exportXlsx);
  $('admResetAllBtn').addEventListener('click', resetAllResponses);
  $('admTbody').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-reset-staff]');
    if (b) resetStaffResponse(b.dataset.resetStaff, b.dataset.resetName || '');
  });
  $('admFilters').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-f]');
    if (!b) return;
    state.admin.filter = b.dataset.f;
    $('admFilters').querySelectorAll('button').forEach((x) => {
      const on = x === b;
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    renderAdminTable();
  });
  $('admSearch').addEventListener('input', () => { state.admin.query = $('admSearch').value; renderAdminTable(); });
  $('adminModal').addEventListener('close', () => {
    if (state.admin.unlocked && state.demo === false) refreshDataQuiet();
    else if (state.admin.unlocked && state.demo) refreshDataQuiet();
  });
}

/* ───────────────────────── 서버 연결 모달 ───────────────────────── */
function openServerModal() {
  if (state.demo) { showToast('예시 모드예요. 실제 서버 연결은 주소 끝의 ?demo=1 을 빼고 연 페이지에서 바꿀 수 있어요.', 3400); return; }
  $('serverError').hidden = true;
  $('serverUrl').value = lsGet(LS.api, '');
  const dlg = $('serverModal');
  if (!dlg.open) dlg.showModal();
  setTimeout(() => { try { $('serverUrl').focus(); } catch (e) { /* ignore */ } }, 60);
}
function bindServerModal() {
  $('serverForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const url = $('serverUrl').value.trim();
    if (!validApi(url)) { $('serverError').textContent = '주소가 올바르지 않아요. .../exec 로 끝나는 Apps Script 웹 앱 주소를 넣어 주세요.'; $('serverError').hidden = false; return; }
    lsSet(LS.api, url);
    state.api = url;
    $('serverModal').close();
    showToast('서버 주소를 저장했어요. 명단을 다시 불러와요.');
    await loadData();
  });
  $('serverReset').addEventListener('click', async () => {
    try { localStorage.removeItem(LS.api); } catch (e) { /* ignore */ }
    state.api = resolveApi();
    $('serverModal').close();
    showToast('기본 서버 주소로 되돌렸어요.');
    await loadData();
  });
}

/* ───────────────────────── 효과음 (Web Audio 합성) ───────────────────────── */
const sfx = (function () {
  let ctx = null, master = null;
  function ensure() {
    if (ctx) return ctx;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try {
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = state.soundMuted ? 0 : 0.5;
      master.connect(ctx.destination);
    } catch (e) { ctx = null; }
    return ctx;
  }
  function setMuted(m) { if (ctx && master) { try { master.gain.setTargetAtTime(m ? 0 : 0.5, ctx.currentTime, 0.02); } catch (e) { /* ignore */ } } }
  function unlock() { const c = ensure(); if (c && c.state === 'suspended') { c.resume().catch(() => {}); } }
  function tone(freq, t0, dur, opts) {
    opts = opts || {};
    const c = ensure(); if (!c || state.soundMuted) return;
    try {
      const o = c.createOscillator(); const g = c.createGain();
      o.type = opts.type || 'triangle';
      o.frequency.setValueAtTime(freq, t0);
      if (opts.freqEnd) o.frequency.exponentialRampToValueAtTime(Math.max(30, opts.freqEnd), t0 + dur);
      const gain = opts.gain || 0.16;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + (opts.attack || 0.012));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(g); g.connect(master);
      o.start(t0); o.stop(t0 + dur + 0.05);
    } catch (e) { /* ignore */ }
  }
  let noiseBuf = null;
  function noise(t0, dur, opts) {
    opts = opts || {};
    const c = ensure(); if (!c || state.soundMuted) return;
    try {
      if (!noiseBuf) {
        noiseBuf = c.createBuffer(1, Math.floor(c.sampleRate * 1.2), c.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      const f = c.createBiquadFilter(); f.type = opts.type || 'bandpass'; f.Q.value = opts.q || 0.7;
      f.frequency.setValueAtTime(opts.from || 800, t0);
      f.frequency.exponentialRampToValueAtTime(Math.max(40, opts.to || 2000), t0 + dur);
      const g = c.createGain();
      const gain = opts.gain || 0.15;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + Math.min(0.05, dur * 0.25));
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t0); src.stop(t0 + dur + 0.05);
    } catch (e) { /* ignore */ }
  }
  function play(name) {
    const c = ensure(); if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});
    if (state.soundMuted) return;
    const t = c.currentTime + 0.02;
    if (name === 'enter') {
      noise(t, 0.75, { gain: 0.12, from: 200, to: 900 });
      tone(783.99, t + 0.38, 0.32, { type: 'sine', gain: 0.15 });
      tone(1046.5, t + 0.52, 0.46, { type: 'sine', gain: 0.15 });
      tone(1318.5, t + 0.64, 0.55, { type: 'triangle', gain: 0.09 });
    } else if (name === 'attend') {
      // 신나는 팡파르: 도-미-솔-도 상행 아르페지오 → 화음 → 반짝 고음 + 불꽃 소리
      const notes = [[523.25, 0.0], [659.25, 0.11], [783.99, 0.22], [1046.5, 0.33]];
      for (const [f, dt] of notes) {
        tone(f, t + dt, 0.34, { type: 'triangle', gain: 0.22 });
        tone(f * 2, t + dt, 0.2, { type: 'sine', gain: 0.055 });
      }
      for (const f of [523.25, 659.25, 783.99, 1046.5]) tone(f, t + 0.5, 1.15, { type: 'triangle', gain: 0.1, attack: 0.03 });
      [1568, 2093, 2637, 3136].forEach((f, i) => tone(f, t + 0.76 + i * 0.11, 0.3, { type: 'sine', gain: 0.05 }));
      for (const dt of [0.16, 0.75, 1.15]) {
        noise(t + dt, 0.5, { gain: 0.2, from: 1800, to: 280, q: 0.6, type: 'lowpass' });
        tone(110, t + dt, 0.24, { type: 'sine', gain: 0.24, freqEnd: 48 });
      }
    } else if (name === 'absent') {
      // 경쾌한 퇴근 멜로디 + 휘익 + 보잉 + 딩동
      noise(t, 0.5, { gain: 0.13, from: 1600, to: 320, q: 0.7 });
      const seq = [[659.25, 0.0], [783.99, 0.12], [880.0, 0.24], [1046.5, 0.36], [1174.7, 0.48], [1318.5, 0.60]];
      for (const [f, dt] of seq) {
        tone(f, t + dt, 0.2, { type: 'square', gain: 0.055 });
        tone(f, t + dt, 0.22, { type: 'triangle', gain: 0.16 });
      }
      for (const f of [659.25, 783.99, 987.77, 1318.5]) tone(f, t + 0.62, 0.6, { type: 'triangle', gain: 0.065, attack: 0.02 });
      tone(280, t + 0.96, 0.28, { type: 'sine', gain: 0.17, freqEnd: 150 });
      tone(2093, t + 1.06, 0.16, { type: 'sine', gain: 0.065 });
      tone(2637, t + 1.21, 0.2, { type: 'sine', gain: 0.065 });
    } else if (name === 'click') {
      tone(880, t, 0.08, { type: 'sine', gain: 0.045 });
    }
  }
  return { play, unlock, setMuted, ensure };
})();

function updateSoundBtn() {
  const b = $('soundBtn');
  b.textContent = state.soundMuted ? '🔇' : '🔊';
  b.setAttribute('aria-pressed', state.soundMuted ? 'false' : 'true');
  b.title = state.soundMuted ? '효과음 켜기' : '효과음 끄기';
}

/* ───────────────────────── 폭죽 · 컨페티 (2D 캔버스) ───────────────────────── */
const fx = (function () {
  const cv = $('fxCanvas');
  const ctx = cv.getContext('2d');
  let W = 0, H = 0, dpr = 1;
  let raf = 0, running = false, mode = '', startT = 0, duration = 0, lastT = 0;
  let parts = [], rockets = [], confetti = [], stars = [], nextLaunch = 0, launchUntil = 0, spawnAcc = 0;
  const PAL_ATTEND = ['#ffd86b', '#ffe89a', '#ff8f7a', '#7dffb0', '#8ce7ff', '#ffffff', '#ffb347', '#ff7ab8'];
  const PAL_DEPART = ['#ffd27a', '#ff9a5c', '#b18cff', '#8be9ff', '#ff8fd0', '#ffffff'];
  const rnd = (a, b) => a + Math.random() * (b - a);

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = window.innerWidth; H = window.innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function stop() {
    running = false; cancelAnimationFrame(raf);
    parts = []; rockets = []; confetti = []; stars = [];
    ctx.clearRect(0, 0, W, H);
  }
  function celebrate() {
    resize();
    stop();
    mode = 'attend'; duration = 6.2; launchUntil = 4.1; nextLaunch = 0;
    for (let i = 0; i < 150; i++) {
      confetti.push({
        x: rnd(0, W), y: rnd(-H * 0.6, -10), vx: rnd(-40, 40), vy: rnd(120, 260),
        w: rnd(6, 12), h: rnd(8, 15), rot: rnd(0, Math.PI * 2), vr: rnd(-6, 6),
        color: PAL_ATTEND[Math.floor(rnd(0, PAL_ATTEND.length))], sway: rnd(0, 6.28), swaySp: rnd(1.5, 3.5),
      });
    }
    startT = performance.now(); lastT = 0; running = true;
    raf = requestAnimationFrame(loop);
  }
  function depart() {
    resize();
    stop();
    mode = 'absent'; duration = 4.8; spawnAcc = 0;
    for (let i = 0; i < 4; i++) {
      stars.push({ x: rnd(W * 0.1, W * 0.9), y: rnd(H * 0.05, H * 0.35), vx: rnd(-420, 420), vy: rnd(-120, 160), life: rnd(0.5, 0.9), max: 0.9, len: rnd(60, 130) });
    }
    startT = performance.now(); lastT = 0; running = true;
    raf = requestAnimationFrame(loop);
  }
  function explode(x, y) {
    const n = Math.floor(rnd(85, 140));
    const col = PAL_ATTEND[Math.floor(rnd(0, PAL_ATTEND.length))];
    const col2 = PAL_ATTEND[Math.floor(rnd(0, PAL_ATTEND.length))];
    const ring = Math.random() < 0.35;
    for (let i = 0; i < n; i++) {
      const a = (Math.PI * 2 * i) / n + rnd(-0.05, 0.05);
      const sp = ring ? rnd(230, 320) : rnd(80, 500);
      parts.push({
        x, y, px: x, py: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: rnd(1.05, 1.9), max: 1.9, size: rnd(2.1, 3.8),
        color: Math.random() < 0.72 ? col : col2,
      });
    }
    parts.push({ x, y, px: x, py: y, vx: 0, vy: 0, life: 0.3, max: 0.3, size: 42, color: '#ffffff', flash: true });
  }
  function drawStar(x, y, r, rot) {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const rr = i % 2 === 0 ? r : r * 0.45;
      const a = rot + (Math.PI / 5) * i - Math.PI / 2;
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
  }
  function updateAttend(dt, el) {
    // 로켓 발사
    const nowMs = performance.now();
    if (el < launchUntil && nowMs >= nextLaunch) {
      nextLaunch = nowMs + rnd(170, 340);
      const x = rnd(W * 0.1, W * 0.9);
      const targetY = rnd(H * 0.14, H * 0.46);
      const rise = 0.62 + Math.random() * 0.2;
      const gg = 420;
      const dist = H + 8 - targetY;
      const vy0 = -(dist / rise + 0.5 * gg * rise);
      rockets.push({ x, y: H + 8, px: x, py: H + 8, vx: rnd(-30, 30), vy: vy0, targetY, color: PAL_ATTEND[Math.floor(rnd(0, PAL_ATTEND.length))] });
    }
    for (const r of rockets) {
      r.px = r.x; r.py = r.y;
      r.vy += 420 * dt; r.x += r.vx * dt; r.y += r.vy * dt;
      if (r.y <= r.targetY || r.vy > -40) { r.dead = true; explode(r.x, r.y); }
    }
    rockets = rockets.filter((r) => !r.dead);
    // 파티클
    ctx.lineCap = 'round';
    for (const p of parts) {
      p.life -= dt;
      p.px = p.x; p.py = p.y;
      const k = Math.exp(-1.9 * dt);
      p.vx *= k; p.vy = p.vy * k + 150 * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const f = Math.max(0, p.life / p.max);
      if (p.flash) {
        const gr = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 2.6 * (1 - f * 0.5));
        gr.addColorStop(0, `rgba(255,255,255,${0.85 * f})`);
        gr.addColorStop(0.4, `rgba(255,236,170,${0.4 * f})`);
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.fillStyle = gr;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 2.6, 0, Math.PI * 2); ctx.fill();
        continue;
      }
      ctx.globalAlpha = Math.min(1, f * 1.5);
      ctx.strokeStyle = p.color; ctx.fillStyle = p.color;
      ctx.lineWidth = p.size * (0.5 + f * 0.7);
      const seg = Math.hypot(p.x - p.px, p.y - p.py);
      if (seg > 1 && seg < 48) { ctx.beginPath(); ctx.moveTo(p.px, p.py); ctx.lineTo(p.x, p.y); ctx.stroke(); }
      // 은은한 번짐(큰 반투명 원) + 밝은 알갱이 — shadowBlur 대신 가벼운 2원 그리기(느린 기기에서도 부드럽게)
      ctx.globalAlpha = Math.min(1, f * 0.5);
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 2.1, 0, Math.PI * 2); ctx.fill();
      ctx.globalAlpha = Math.min(1, f * 1.5);
      ctx.beginPath(); ctx.arc(p.x, p.y, p.size * 0.78, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    parts = parts.filter((p) => p.life > 0);
    // 로켓 꼬리
    for (const r of rockets) {
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = r.color; ctx.fillStyle = r.color; ctx.lineWidth = 3;
      const rseg = Math.hypot(r.x - r.px, r.y - r.py);
      if (rseg < 70) { ctx.beginPath(); ctx.moveTo(r.px, r.py); ctx.lineTo(r.x, r.y); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(r.x, r.y, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // 컨페티
    for (const c of confetti) {
      c.sway += c.swaySp * dt;
      c.x += (c.vx + Math.sin(c.sway) * 42) * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
      ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
      ctx.globalAlpha = 0.95;
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h * (0.55 + 0.45 * Math.abs(Math.cos(c.rot * 0.9))));
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    confetti = confetti.filter((c) => c.y < H + 30);
  }
  function updateDepart(dt, el) {
    // 별똥별
    for (const s of stars) {
      s.life -= dt; s.x += s.vx * dt; s.y += s.vy * dt;
      const f = Math.max(0, s.life / s.max);
      ctx.globalAlpha = f;
      const g = ctx.createLinearGradient(s.x, s.y, s.x - s.vx * 0.22, s.y - s.vy * 0.22);
      g.addColorStop(0, '#ffffff'); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.strokeStyle = g; ctx.lineWidth = 2.4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - s.vx * 0.22, s.y - s.vy * 0.22); ctx.stroke();
    }
    ctx.globalAlpha = 1;
    stars = stars.filter((s) => s.life > 0);
    // 노을빛 반짝이 + 별 컨페티가 천천히 흩날림
    spawnAcc += dt;
    while (spawnAcc > 0.011) {
      spawnAcc -= 0.011;
      confetti.push({
        x: rnd(0, W), y: H + 12, vx: rnd(-30, 30), vy: -rnd(80, 210),
        w: rnd(9, 16), h: rnd(9, 16), rot: rnd(0, Math.PI * 2), vr: rnd(-3, 3),
        color: PAL_DEPART[Math.floor(rnd(0, PAL_DEPART.length))], sway: rnd(0, 6.28), swaySp: rnd(1, 2.6),
        twinkle: rnd(0, 6.28), isStar: Math.random() < 0.55, life: rnd(1.8, 2.9), max: 2.9,
      });
    }
    for (const c of confetti) {
      c.sway += c.swaySp * dt; c.twinkle += dt * 5;
      c.x += (c.vx + Math.sin(c.sway) * 30) * dt; c.y += c.vy * dt; c.rot += c.vr * dt;
      if (c.life !== undefined) { c.life -= dt; if (c.life <= 0) c.dead = true; }
      const f = c.life !== undefined ? Math.max(0, Math.min(1, c.life / c.max * 1.6)) : 1;
      ctx.save(); ctx.translate(c.x, c.y); ctx.rotate(c.rot);
      ctx.globalAlpha = f * (0.65 + 0.35 * Math.sin(c.twinkle));
      ctx.fillStyle = c.color;
      if (c.isStar) drawStar(0, 0, c.w, 0); else ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    confetti = confetti.filter((c) => !c.dead && c.y > -30);
  }
  function loop(t) {
    if (!running) return;
    raf = requestAnimationFrame(loop);
    // 느린 기기에서도 벽시계 시간에 맞춰 터지도록 dt 상한을 넉넉히 둔다
    const dt = Math.min(0.25, (t - (lastT || t)) / 1000);
    lastT = t;
    const el = (t - startT) / 1000;
    ctx.clearRect(0, 0, W, H);
    if (mode === 'attend') updateAttend(dt, el); else updateDepart(dt, el);
    if (el > duration) stop();
  }
  return { celebrate, depart, stop, resize, debug: () => ({ running, mode, parts: parts.length, rockets: rockets.length, confetti: confetti.length, stars: stars.length, elapsed: running ? (performance.now() - startT) / 1000 : 0 }) };
})();

/* ───────────────────────── 서버 모달 · 공통 바인딩 ───────────────────────── */
function bindCommon() {
  // [data-close] 버튼 → 가장 가까운 dialog 닫기
  document.querySelectorAll('[data-close]').forEach((b) => {
    b.addEventListener('click', () => {
      const el = $(b.dataset.close);
      if (el && el.tagName === 'DIALOG' && el.open) el.close();
    });
  });
  $('soundBtn').addEventListener('click', () => {
    state.soundMuted = !state.soundMuted;
    lsSet(LS.sound, state.soundMuted ? '1' : '0');
    sfx.unlock();
    sfx.setMuted(state.soundMuted);
    updateSoundBtn();
    if (!state.soundMuted) sfx.play('click');
  });
  $('statusRefresh').addEventListener('click', async () => {
    await refreshDataQuiet();
    renderStatusModal();
    showToast('최신 현황으로 새로고침했어요.');
  });
  window.addEventListener('resize', () => {
    if (lobby) lobby.resize();
    fx.resize();
  });
  window.addEventListener('orientationchange', () => setTimeout(() => { if (lobby) lobby.resize(); fx.resize(); }, 120));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { keys.clear(); for (const k of Object.keys(padState)) padState[k] = false; updateInput(); }
  });
}

/* ───────────────────────── 시작 ───────────────────────── */
window.__manmanse = {
  state,
  fx, sfx,
  parseDateTimeText, prettyDateText, dtKorean,
  get lobby() { return lobby; },
  getDebug() {
    return {
      stage: state.stage, busy: state.busy, demo: state.demo, ready: state.ready,
      eventId: state.eventId,
      event: state.event ? { eventId: state.event.eventId, title: state.event.title, dateText: state.event.dateText, status: state.event.status, example: state.event.example } : null,
      selectable: selectableEvents().map((e) => e.eventId),
      counts: state.data ? state.data.counts : null,
      staffCount: state.staff.length,
      selected: state.selected ? { staffId: state.selected.staffId, name: state.selected.name } : null,
      phone4: state.phone4 ? '****' : '', myChoice: state.myChoice, myStatus: state.myStatus,
      admin: { unlocked: state.admin.unlocked, eventId: state.admin.eventId, filter: state.admin.filter, query: state.admin.query, hasData: !!state.admin.data },
      lobby: lobby ? lobby.getDebug() : null,
    };
  },
};

async function boot() {
  updateSoundBtn();
  fx.resize();
  applyGenderChips();
  state.gender = state.gender === '남' ? '남' : '여';
  bindGate();
  bindPhoneModal();
  bindResult();
  bindControls();
  bindAdmin();
  bindServerModal();
  bindCommon();

  if (state.demo) $('gateDemo').hidden = true;
  state.api = resolveApi();

  try {
    lobby = createLobbyScene($('scene'), {
      logoUrl: './assets/mancheon-logo.png',
      onArriveDoor: (kind) => requestChoice(kind),
    });
  } catch (err) {
    console.error('[manmanse] 3D 시작 실패', err);
    $('loadingText').textContent = '3D 로비를 시작하지 못했어요. 브라우저가 WebGL을 지원하는지 확인해 주세요.';
    return;
  }
  $('loading').hidden = true;

  await loadData();
}

boot();
