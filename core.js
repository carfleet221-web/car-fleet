let monthGateSnoozed = false;
// Core helpers, state shape and calculations (no DOM rendering here).
// When the owner opens another section, its id is kept on this device; the page then works on that section only.
const OPEN_SECTION = (function () { try { return localStorage.getItem('fleet-open-section') || ''; } catch (e) { return ''; } })();
const KEY = OPEN_SECTION ? 'section-fleet-v1:' + OPEN_SECTION : 'section-fleet-v1';
const DB_PATH = 'fleet/state';
const DAY = 86400000;
const NOTE_TYPES = ['تلف أو خدش', 'صيانة مطلوبة', 'نظافة', 'وقود', 'إطارات', 'عطل كهربائي', 'أخرى'];
let S = null, dbDoc = null, lastJson = '', hasLocal = false, pending = false, armed = null, svcEditId = null;
// Every deletion needs two confirmations.
const askTwice = q => confirm(q) && confirm('تأكيد نهائي: ' + q);

const $ = id => document.getElementById(id);
const pad = n => String(n).padStart(2, '0');
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// A person appears once per day with one car. If the same person and day come twice, the later entry wins.
const onePerDay = rows => { const m = new Map(); rows.forEach(r => m.set(r.date + '|' + r.person, r)); return Array.from(m.values()); };

// Each person keeps the same text colour everywhere their name appears.
const PERSON_COLORS = ['#1d4ed8', '#b91c1c', '#15803d', '#a16207', '#7c3aed', '#0e7490', '#be185d', '#c2410c', '#4d7c0f', '#4338ca', '#0f766e', '#9333ea'];
const personColor = n => { let h = 0; for (const ch of String(n || '')) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PERSON_COLORS[h % PERSON_COLORS.length]; };
const pn = (name, text) => `<span class="pname" style="color:${personColor(name)};font-weight:600">${esc(text == null ? name : text)}</span>`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const normDigits = s => String(s == null ? '' : s).replace(/[٠-٩]/g, d => String(d.charCodeAt(0) - 1632));
const fmtNum = n => Number(n || 0).toLocaleString('ar');

// ---- dates ----
const todayISO = () => { const d = new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const nowLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const startOf = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const daysBetween = (a, b) => Math.round((startOf(b) - startOf(a)) / DAY);
const parseISO = s => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
const fmtDate = d => d ? d.toLocaleDateString('ar', { year: 'numeric', month: 'short', day: 'numeric' }) : '—';
const fmtMonth = d => d.toLocaleDateString('ar', { year: 'numeric', month: 'long' });
const fmtDT = s => { if (!s) return '—'; const d = new Date(s); return isNaN(d) ? '—' : d.toLocaleString('ar', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }); };
function fmtYMD(y, mo, d) {
  const dt = new Date(y, mo - 1, d);
  if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return null;
  return y + '-' + pad(mo) + '-' + pad(d);
}
// Accepts 2026-12-01, 2026/12/1, 01/12/2026, 01-12-2026, 01.12.2026
function parseDateFlex(raw) {
  const s = normDigits(raw).trim();
  let m = /^(\d{4})[-\/.](\d{1,2})[-\/.](\d{1,2})$/.exec(s);
  if (m) return fmtYMD(+m[1], +m[2], +m[3]);
  m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})$/.exec(s);
  if (m) return fmtYMD(+m[3], +m[2], +m[1]);
  return null;
}

// ---- state shape ----
function defaultState() {
  const t = todayISO(), n = new Date();
  const car = (id, name, type, daily) => ({
    id, name, type, km: 0, lastSvcKm: 0, lastSvcDate: t,
    intervalKm: 10000, intervalDays: 180, alertKm: 1000, alertDays: 14, dailyKm: daily
  });
  const cars = [];
  for (let i = 1; i <= 8; i++) cars.push(car('pm' + i, 'PM ' + i, 'PM', 80));
  for (let i = 1; i <= 3; i++) cars.push(car('sb' + i, 'Standby ' + i, 'SB', 40));
  return {
    v: 1,
    settings: { pmStart: n.getFullYear() + '-' + pad(n.getMonth() + 1), pmMonths: 12, mode: 'pair' },
    namesText: '', groupsText: '', cars, logs: [], svc: [], roster: [], notes: [], kmLog: []
  };
}
function normalize(d) {
  const b = defaultState();
  if (!d || typeof d !== 'object') return b;
  b.settings = Object.assign(b.settings, d.settings || {});
  // Only real names, each once: e-mail addresses, staff numbers and login IDs (like Name.Surname) are removed from the list.
  const isStaffName = x => !!x && !/@/.test(x) && !/^\d+$/.test(x) && !/^[A-Za-z]+\.[A-Za-z.]+$/.test(x) && !/Employee|Autin|Email/i.test(x);
  b.namesText = typeof d.namesText === 'string' ? [...new Set(d.namesText.split('\n').map(x => x.trim()).filter(isStaffName))].join('\n') : '';
  // Group lines keep only real names (numbers, e-mails and login IDs are stripped), each person in one group only.
  const cleanMember = s => s.replace(/\S+@\S+/g, ' ').replace(/\b\d{4,6}\b/g, ' ').replace(/\b[A-Za-z]+\.[A-Za-z.]+\b/g, ' ').replace(/\s+/g, ' ').trim();
  const seenInGroups = new Set();
  b.groupsText = typeof d.groupsText === 'string' ? d.groupsText.split('\n').map(line => line.split(/\s*[+&]\s*/).map(cleanMember).filter(isStaffName).filter(n => !seenInGroups.has(n) && seenInGroups.add(n)).slice(0, 2)).filter(m => m.length).map(m => m.join(' + ')).join('\n') : '';
  // A newly created section starts with no cars (the sample PM/Standby cars are only for the main section).
  b.cars = Array.isArray(d.cars) && d.cars.length ? d.cars : (OPEN_SECTION ? [] : b.cars);
  b.logs = Array.isArray(d.logs) ? d.logs : [];
  b.svc = Array.isArray(d.svc) ? d.svc : [];
  // The roster starts fresh each month: rows and file entries from earlier months are dropped.
  const thisMonth = todayISO().slice(0, 7);
  b.roster = onePerDay((Array.isArray(d.roster) ? d.roster : []).filter(r => String(r.date || '').slice(0, 7) >= thisMonth));
  b.exempt = Array.isArray(d.exempt) ? d.exempt : [];
  b.rosterFiles = (Array.isArray(d.rosterFiles) ? d.rosterFiles : []).filter(f => String(f.month || '') >= thisMonth);
  b.notes = Array.isArray(d.notes) ? d.notes : [];
  b.kmLog = Array.isArray(d.kmLog) ? d.kmLog : [];
  b.empIds = d.empIds && typeof d.empIds === 'object' ? d.empIds : {};
  b.empSection = d.empSection && typeof d.empSection === 'object' ? d.empSection : {};
  b.empMail = d.empMail && typeof d.empMail === 'object' ? d.empMail : {};
  b.sbGroups = d.sbGroups && typeof d.sbGroups === 'object' ? d.sbGroups : {};
  b.emptyGroups = Math.max(0, parseInt(d.emptyGroups, 10) || 0);
  b.admins = Array.isArray(d.admins) ? d.admins.map(String) : [];
  b.authorized = Array.isArray(d.authorized) ? d.authorized.map(String) : [];
b.autinIds = d.autinIds && typeof d.autinIds === 'object' ? d.autinIds : {};
  b.devices = d.devices && typeof d.devices === 'object' ? d.devices : {};
b.devKinds = d.devKinds && typeof d.devKinds === 'object' ? d.devKinds : {};
b.pw = d.pw && typeof d.pw === 'object' ? d.pw : {};  // password hashes by staff number
b.pwMustChange = d.pwMustChange && typeof d.pwMustChange === 'object' ? d.pwMustChange : {};  // staff numbers that must change their password at sign-in
b.viewers = Array.isArray(d.viewers) ? d.viewers.map(String) : [];
b.titles = d.titles && typeof d.titles === 'object' ? d.titles : {};  // staff number -> role shown in the greeting, e.g. TL مشرف الفريق
b.owner = typeof d.owner === 'string' ? d.owner : '';
  b.phones = d.phones && typeof d.phones === 'object' ? d.phones : {};
  return b;
}

// ---- car and group helpers ----
const carById = id => S.cars.find(c => c.id === id) || null;
// Rotation order of PM cars: the supervisor's "ترتيب الدوران" first, then the list order for cars without one.
const rotOrder = c => (c.order === undefined || c.order === null || c.order === '' || !isFinite(+c.order)) ? Infinity : +c.order;
const pmCars = () => S.cars.map((c, i) => ({ c, i })).filter(x => x.c.type === 'PM')
  .sort((a, b) => { const x = rotOrder(a.c), y = rotOrder(b.c); return x === y ? a.i - b.i : (x < y ? -1 : 1); })
  .map(x => x.c);
const sbCars = () => S.cars.filter(c => c.type === 'SB');
// Named groups first, then the empty units created when cars join PM (filled by hand in the staff tab).
const groupsList = () => S.groupsText.split('\n').map(x => x.trim()).filter(Boolean)
  .map(l => l.split(/\s*[+&]\s*/).map(x => x.trim()).filter(Boolean)).filter(a => a.length)
  .concat(Array.from({ length: S.emptyGroups || 0 }, () => []));
// Returns an Arabic error if the group text breaks the rules (1 or 2 people per group, nobody in two groups), else ''.
const checkGroups = text => {
  const seen = new Set();
  const lines = String(text || '').split('\n').map(x => x.trim()).filter(Boolean);
  for (const line of lines) {
    const names = line.split(/\s*[+&]\s*/).map(x => x.trim()).filter(Boolean);
    if (names.length < 1 || names.length > 2) return 'كل مجموعة يجب أن تحتوي على فرد أو فردين: ' + line;
    for (const n of names) {
      if (seen.has(n)) return 'الشخص ' + n + ' موجود في أكثر من مجموعة';
      seen.add(n);
    }
  }
  return '';
};
const glabel = g => g.join(' + ');

// Employee identity: the staff number is typed once on each device and matched against S.empIds (name -> number).
const EMP_KEY = 'fleet-me';
const nameOfEmp = id => Object.keys((S && S.empIds) || {}).find(n => S.empIds[n] === id) || '';
// Devices: each person may open the app from a limited number of devices (kept in S.devices, shared).
// Admins and authorized people: 2 devices (phone and computer). Everyone else: 1 device, a phone only.
const DEV_KEY = 'fleet-device';
const deviceId = () => {
  try {
    let d = localStorage.getItem(DEV_KEY);
    if (!d) { d = (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2)); localStorage.setItem(DEV_KEY, d); }
    return d;
  } catch (e) { return 'no-storage'; }
};
const isPhoneDevice = () => /Android|iPhone|iPad|iPod|Mobi/i.test(navigator.userAgent || '');
// The owner is fixed to the main administrator's staff number, so this account is never locked out by device limits.
const OWNER_STAFF = '27232';
const isPrivileged = id => isOwner(id) || (S.authorized || []).includes(id);  // the owner and the authorized people  // no admins yet: everyone is privileged, as isAdmin does
// The owner (S.owner, a staff number) may open the app from any number of devices and from any device.
const isOwner = id => !!id && (S.owner === id || id === OWNER_STAFF);
// Owner: unlimited. Everyone else: 2 devices (phone and computer).
const maxDevices = id => (isOwner(id) ? Infinity : 2);
// Viewers (S.viewers): they only watch. They may open the app from any device, with up to 2 devices.
const isViewer = id => !!id && (S.viewers || []).includes(id);
const allowedHere = id => !!id;  // every person may open the app from a phone or a computer, within the device limit
const myDevices = id => ((S.devices || {})[id] || []);
const deviceRegistered = id => myDevices(id).includes(deviceId());
const currentEmp = () => {
  // Owner device with an opened section: the owner is recognised by the owner PIN saved on this device.
  try { if (OPEN_SECTION && localStorage.getItem('fleet-admin-pin')) return OWNER_STAFF; } catch (e) {}
  let id = '';
  try { id = localStorage.getItem(EMP_KEY) || ''; } catch (e) {}
  return id && nameOfEmp(id) && deviceRegistered(id) ? id : '';
};
const currentName = () => nameOfEmp(currentEmp()) || (currentEmp() ? 'المالك' : '');
// Email of a person, kept by name in S.empMail next to the staff number.
const emailOf = name => (S && S.empMail && S.empMail[name]) || '';

// Monthly odometer reading: every car needs one each month, written by a signed-in person.
const MONTH_HOW = 'بداية الشهر';
const monthKey = () => todayISO().slice(0, 7);
const monthReadingDone = car => (S.kmLog || []).some(r => r.carId === car.id && String(r.at).slice(0, 7) === monthKey());
const missingMonthCars = () => S.cars.filter(c => !monthReadingDone(c));
// A car is ready for the month when its odometer, its next maintenance km, and its photo are all written.
const monthGateDone = c => monthReadingDone(c) && c.nextSvcMonth === monthKey() && !!c.photo;
const monthGateCars = () => S.cars.filter(c => !monthGateDone(c));
// First setup only: a car is set up once it has a photo, a next maintenance km, and at least one odometer reading.
const carSetupDone = c => !!c.photo && (+c.nextSvcKm || 0) > 0 && (S.kmLog || []).some(r => r.carId === c.id);

// Health light: the share of the service interval the odometer has already used.
// Green up to 50%, orange 51-80%, red 81-100%, angry above 100%.
const LIGHTS = {
  green: { icon: '🟢', color: '#2e7d32' },
  orange: { icon: '🟠', color: '#ef6c00' },
  red: { icon: '🔴', color: '#c62828' },
  angry: { icon: '😠', color: '#6a1b9a' }
};
function carLight(car, km) {
  const base = +car.lastSvcKm || 0, interval = +car.intervalKm || 0, odo = +km || 0;
  const left = base + interval - odo;
  const pct = interval > 0 ? (odo - base) / interval * 100 : 0;
  const level = pct > 100 ? 'angry' : pct > 80 ? 'red' : pct > 50 ? 'orange' : 'green';
  return { pct, left, level, icon: LIGHTS[level].icon, color: LIGHTS[level].color };
}

// ---- maintenance calculations ----
// Average km per day from returns in the last 30 days; falls back to the car's starting estimate.
function carAvgKm(car) {
  const from = addDays(startOf(new Date()), -30).getTime();
  const to = Date.now() + DAY;
  let sum = 0;
  S.logs.forEach(l => {
    if (l.carId !== car.id || !l.retAt || l.retKm == null) return;
    const t = new Date(l.retAt).getTime();
    if (t >= from && t <= to) sum += Math.max(0, (+l.retKm) - (+l.recvKm || 0));
  });
  return sum > 0 ? sum / 30 : Math.max(1, (+car.dailyKm) || 1);
}
// The day period follows the km period: 5000 km = 90 days, 10000 km = 180 days; other values use the stored days.
const STD_DAYS = { 5000: 90, 10000: 180 };
function periodDays(car) { return STD_DAYS[+car.intervalKm] || (+car.intervalDays || 0); }

function carStatus(car) {
  const today = startOf(new Date());
  const avg = carAvgKm(car);
  const alertKm = +car.alertKm || 0, alertDays = +car.alertDays || 0;
  const kmLeft = (+car.lastSvcKm || 0) + (+car.intervalKm || 0) - (+car.km || 0);
  const kmDays = kmLeft <= 0 ? 0 : Math.floor(kmLeft / avg);
  const last = parseISO(car.lastSvcDate) || today;
  const dueDate = parseISO(car.maintDate) || addDays(last, periodDays(car));  // a date set in the cars table wins
  const dateLeft = daysBetween(today, dueDate);
  const byKm = kmDays <= dateLeft;
  const daysLeft = byKm ? kmDays : dateLeft;
  const nextDate = addDays(today, daysLeft);
  let status = 'ok';
  if (kmLeft <= 0 || dateLeft < 0) status = 'over';
  else if (kmLeft <= alertKm || daysLeft <= alertDays) status = 'soon';
  return { avg, kmLeft, kmDays, dueDate, dateLeft, daysLeft, reason: byKm ? 'km' : 'date', nextDate, status };
}

// ---- persistence (local copy always; shared copy when the db capability is granted) ----
function loadLocal() {
  try { const r = localStorage.getItem(KEY); return r ? normalize(JSON.parse(r)) : null; } catch (e) { return null; }
}
function saveLocal() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
}
