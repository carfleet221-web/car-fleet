// User actions, shared storage, and startup.

// The "add section" tab is shown only to the owner.
function syncNewSecTab() {
  const t = $('tabNewSec');
  if (t) t.style.display = isOwner(currentEmp()) ? '' : 'none';
}

// The owner PIN is kept on this device after the first entry (only the owner's device has it).
const ADMIN_PIN_KEY = 'fleet-admin-pin';
function ownerPin() {
  const typed = (($('nsPin') && $('nsPin').value) || '').trim();
  if (typed) { try { localStorage.setItem(ADMIN_PIN_KEY, typed); } catch (e) {} return typed; }
  try { return localStorage.getItem(ADMIN_PIN_KEY) || ''; } catch (e) { return ''; }
}

// Creates a new section through the secure function.
async function createSection() {
  if (!isOwner(currentEmp())) return;
  const name = ($('nsName').value || '').trim();
  const pin = ownerPin();
  const staff = ($('nsStaff').value || '').split(/[\s,،]+/).map(x => x.trim()).filter(Boolean);
  if (!name) return msg('nsMsg', 'اكتب اسم القسم', false);
  if (!pin) return msg('nsMsg', 'اكتب الرقم السري للمالك', false);
  if (!staff.length) return msg('nsMsg', 'اكتب الأرقام الوظيفية للأعضاء', false);
  try {
    const id = await sbRpc('fleet_create_section', { p_admin_pin: pin, p_name: name, p_staff: staff });
    $('nsPin').value = '';
    $('nsName').value = '';
    $('nsStaff').value = '';
    msg('nsMsg', 'تم إنشاء القسم: ' + name + ' (' + id + ')', true);
    loadSections();
  } catch (e) {
    msg('nsMsg', 'تعذّر إنشاء القسم. تحقق من الرقم السري والأرقام الوظيفية (قد يكون أحدها مسجلاً في قسم آخر)', false);
  }
}

// Shows every section with its code (owner only).
async function loadSections() {
  if (!isOwner(currentEmp())) return;
  const pin = ownerPin();
  if (!pin) return msg('nsMsg', 'اكتب الرقم السري للمالك', false);
  try {
    const rows = await sbRpc('fleet_list_sections', { p_admin_pin: pin });
    const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    $('nsList').innerHTML = rows.length
      ? rows.map(r => '<div class="card" style="margin:6px 0"><b>' + esc(r.name) + '</b><br><span class="muted">الرمز: </span><b>' + esc(r.code || 'لم يُحدد بعد') + '</b><br><span class="muted">عدد الأرقام الوظيفية: ' + esc(r.staff_count) + '</span><div class="row" style="margin-top:8px"><button data-act="setCode" data-id="' + esc(r.id) + '">تحديد الرمز</button> <button data-act="openSection" data-id="' + esc(r.id) + '" data-name="' + esc(r.name) + '">فتح القسم</button></div></div>').join('')
      : '<div class="muted">لا توجد أقسام بعد</div>';
  } catch (e) {
    msg('nsMsg', 'تعذّر عرض الأقسام. تحقق من الرقم السري', false);
  }
}

// Owner sets or changes a section's code.
async function setSectionCode(id) {
  if (!isOwner(currentEmp())) return;
  const code = prompt('اكتب الرمز الجديد لهذا القسم (4 أحرف على الأقل، ولا يتكرر مع قسم آخر):');
  if (!code || !code.trim()) return;
  try {
    await sbRpc('fleet_set_section_code', { p_admin_pin: ownerPin(), p_section: id, p_code: code.trim() });
    msg('nsMsg', 'تم تحديد الرمز', true);
    loadSections();
  } catch (e) {
    msg('nsMsg', 'تعذّر تحديد الرمز: قد يكون مستخدماً في قسم آخر أو أقصر من 4 أحرف', false);
  }
}

// Owner opens another section: the page reloads and works on that section only.
function openSection(id, name) {
  if (!isOwner(currentEmp())) return;
  try {
    localStorage.setItem('fleet-open-section', id);
    localStorage.setItem('fleet-open-section-name', name || id);
  } catch (e) { return; }
  location.reload();
}

// Returns to the main section (the car section) and reloads.
function leaveSection() {
  try {
    localStorage.removeItem('fleet-open-section');
    localStorage.removeItem('fleet-open-section-name');
  } catch (e) {}
  location.reload();
}

function showTab(name) {
  // The "add section" tab opens only for the owner; maintenance alerts are hidden on that tab.
  if (name === 'newsec' && !isOwner(currentEmp())) return;
  document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + name));
  const al = $('alerts');
  if (al) al.style.display = name === 'newsec' ? 'none' : '';
}

function commit() { saveLocal(); saveDb(); emitEvents(changedRows()); renderAll(); }

// ---- Small change records: each receipt, handover, return and odometer reading is also sent as one small row.
// Rows wait on the phone when the network is weak and are sent again later; the id makes a repeat harmless.
const EVQ_KEY = 'fleet-evq', SNAP_KEY = 'fleet-logsnap';
const numOrNull = v => (v === '' || v == null || !isFinite(Number(v)) ? null : Number(v));
const newEventId = () => (window.crypto && crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(16).slice(2));
const logKey = l => JSON.stringify([l.person, l.recvAt, l.retAt, l.recvKm, l.retKm, l.pending || null, l.emptiedBy || null]);
// Compares with the last saved picture of the logs and returns only the rows that changed.
function changedRows() {
  let snap = null;
  try { snap = JSON.parse(localStorage.getItem(SNAP_KEY) || 'null'); } catch (e) {}
  const cur = {};
  (S.logs || []).forEach(l => { cur['L' + l.id] = logKey(l); });
  (S.kmLog || []).forEach(k => { cur['K' + (k.id || k.carId + k.at)] = 'k'; });
  const rows = [];
  if (snap) {
    (S.logs || []).forEach(l => {
      if (snap['L' + l.id] !== cur['L' + l.id]) rows.push({ id: newEventId(), car_id: l.carId, kind: 'log', person: l.person || null, km: numOrNull(l.retKm != null ? l.retKm : l.recvKm), by_emp: currentEmp() || null, payload: l });
    });
    (S.kmLog || []).forEach(k => {
      const key = 'K' + (k.id || k.carId + k.at);
      if (!snap[key]) rows.push({ id: newEventId(), car_id: k.carId, kind: 'km', person: k.by || null, km: numOrNull(k.km), by_emp: currentEmp() || null, payload: k });
    });
  }
  try { localStorage.setItem(SNAP_KEY, JSON.stringify(cur)); } catch (e) {}
  return rows;
}
function evQueue() { try { return JSON.parse(localStorage.getItem(EVQ_KEY) || '[]'); } catch (e) { return []; } }
function evSave(q) { try { localStorage.setItem(EVQ_KEY, JSON.stringify(q)); } catch (e) {} }
let evSending = false;
// Sends the waiting rows. Rows that succeed leave the queue; the rest stay and are tried again.
async function flushEvents() {
  if (evSending || OPEN_SECTION) return;
  const q = evQueue();
  if (!q.length) return;
  evSending = true;
  try {
    const res = await fetch(SB_URL + '/rest/v1/car_events?on_conflict=id', {
      method: 'POST',
      headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json', Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(q)
    });
    if (res.ok) { const sent = new Set(q.map(r => r.id)); evSave(evQueue().filter(r => !sent.has(r.id))); }
  } catch (e) { /* no network: the rows stay on the phone */ }
  evSending = false;
}
function emitEvents(rows) {
  if (rows.length) evSave(evQueue().concat(rows));
  flushEvents();
}
window.addEventListener('online', () => flushEvents());
setInterval(() => flushEvents(), 15000);

// Live updates: when any change row is written, every open phone or computer reads the section again at once.
function startRealtime(onChange, tries) {
  if (OPEN_SECTION) return;
  if (!window.supabase || !window.supabase.createClient) {
    if ((tries || 0) < 10) setTimeout(() => startRealtime(onChange, (tries || 0) + 1), 1000);
    return;
  }
  if (window.__rtOn) return;
  try {
    const client = window.supabase.createClient(SB_URL, SB_KEY);
    client.channel('car-events').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'car_events' }, () => onChange()).subscribe();
    window.__rtOn = true;
  } catch (e) {}
}

function requestRender() {
  // Do not rebuild the page while the user is typing in it; apply the update on blur.
  const ae = document.activeElement;
  if (ae && ae.closest && ae.closest('main, #gate, #mgate, #picView') && /^(INPUT|SELECT|TEXTAREA)$/.test(ae.tagName)) { pending = true; return; }
  renderAll();
}
document.addEventListener('focusout', () => { if (pending) { pending = false; setTimeout(renderAll, 60); } });

// A car's first odometer reading must come with its photo.
const needsFirstPhoto = car => !car.photo && !(S.kmLog || []).some(r => r.carId === car.id);
const PHOTO_FIRST_MSG = 'أضف صورة السيارة أولاً من جدول السيارات، ثم سجّل عدادها.';

// Puts a car in the PM rotation or takes it out (back to Standby).
function togglePm(id, on) {
  const car = carById(id); if (!car) return;
  car.type = on ? 'PM' : 'SB';
  if (on) {
    const pmN = S.cars.filter(c => c.type === 'PM').length, have = groupsList().length;
    if (pmN > have) S.emptyGroups = (S.emptyGroups || 0) + (pmN - have);
  }
  commit();
}

function handleCarField(t) {
  const car = carById(t.dataset.car); if (!car) return;
  const f = t.dataset.field, v = normDigits(t.value).trim();
  if (f === 'name') { if (v) car.name = v; }
  else if (f === 'type') { car.type = v === 'PM' ? 'PM' : 'SB'; }
  else if (f === 'section') { car.section = CAR_SECTIONS.includes(v) ? v : ''; }
  else if (f === 'docExpiry') { car.docExpiry = parseISO(v) ? v : ''; }
  else if (f === 'batteryDate' || f === 'tireDate' || f === 'wiperDate') { car[f] = parseISO(v) ? v : ''; }
  // Each maintenance interval in km comes with its usual period in days: 5000 km = 90 days, 10000 km = 180 days.
  else if (f === 'intervalKm' && v !== '' && isFinite(Number(v))) {
    car.intervalKm = Number(v);
    const days = { 5000: 90, 10000: 180 }[car.intervalKm];
    if (days) car.intervalDays = days;
  }
  else if (f === 'lastSvcDate') { if (parseISO(v)) car.lastSvcDate = v; }
  else if (f === 'fuelCo') { car.fuelCo = FUEL_COS.includes(t.value) ? t.value : ''; }
  else if (f === 'maintDate') { car.maintDate = parseISO(v) ? v : ''; }
  else if (f === 'maintPlace') { car.maintPlace = v; }
  else if (f === 'maintPhone') { car.maintPhone = v; }
  else if (f === 'km') {
    if (needsFirstPhoto(car)) { msg('fleetMsg', PHOTO_FIRST_MSG + ' (' + car.name + ')', false); renderAll(); return; }
    if (v !== '' && isFinite(Number(v)) && Number(v) >= 0) setKm(car, Number(v), 'يدوياً');
  }
  else if (v !== '' && isFinite(Number(v)) && Number(v) >= 0) { car[f] = Number(v); }
  commit();
}

// Every odometer change is kept with the name of the person who wrote it, the time, and where it came from.
function setKm(car, km, how) {
  if (!isFinite(km) || km < 0 || (+car.km === km && how !== MONTH_HOW)) return false;
  if (!Array.isArray(S.kmLog)) S.kmLog = [];
  const by = currentName() || '—', byEmp = currentEmp(), at = nowLocal();
  car.km = km; car.kmBy = by; car.kmAt = at;
  S.kmLog.push({ id: uid(), carId: car.id, km, how, by, byEmp, at });
  return true;
}

// Stores a small JPEG of the chosen picture on the car (resized to 240 px so the shared record stays small).
// Shrinks a picture to at most 1600 px and gives it back as a JPEG data string.
function shrinkImage(file, done, fail) {
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 640 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      done(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = () => fail();
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

// Uploads a JPEG data string to the car-photos storage bucket and returns its public link.
// Each upload gets a new name, so an old link is never overwritten by mistake.
async function uploadCarPhoto(dataUrl, name) {
  const blob = await (await fetch(dataUrl)).blob();
  const path = encodeURIComponent(name) + '-' + Date.now() + '.jpg';
  const res = await fetch(SB_URL + '/storage/v1/object/car-photos/' + path, {
    method: 'POST',
    headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'image/jpeg', 'x-upsert': 'true' },
    body: blob
  });
  if (!res.ok) throw new Error('upload ' + res.status);
  return SB_URL + '/storage/v1/object/public/car-photos/' + path;
}

// Ownership and fuel-card pictures of a car. Saving a new ownership picture reads its expiry date automatically.
function handleDocFile(input) {
  const car = carById(input.dataset.docfile), file = input.files && input.files[0], key = input.dataset.dk;
  if (!car || !file || (key !== 'docPhoto' && key !== 'fuelPhoto')) return;
  shrinkImage(file, data => {
    // If the upload fails, the picture is kept inside the record as before, so nothing is lost.
    uploadCarPhoto(data, car.id + '-' + key).catch(() => data).then(url => {
      car[key] = url;
      msg('docMsg', 'حُفظت الصورة لـ ' + car.name, true);
      commit();
      if (key === 'docPhoto') readDocExpiry(car.id);
    });
  }, () => msg('docMsg', 'تعذّر قراءة الصورة، جرّب صورة أخرى', false));
}

// Loads the text reader (Tesseract, Arabic and English) only when it is first needed.
let ocrLoading = null;
function loadOcr() {
  if (window.Tesseract) return Promise.resolve();
  if (!ocrLoading) ocrLoading = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    s.onload = res; s.onerror = () => { ocrLoading = null; rej(new Error('ocr')); };
    document.head.appendChild(s);
  });
  return ocrLoading;
}

// Finds every full date in the text (sorted, no repeats). The reader may see more than one date on the card.
function datesFromText(text) {
  const t = normDigits(text);
  const found = [];
  const add = (y, m, d) => { const dt = new Date(+y, +m - 1, +d); if (dt.getFullYear() == +y && dt.getMonth() == +m - 1 && dt.getDate() == +d) found.push(y + '-' + pad(+m) + '-' + pad(+d)); };
  (t.match(/\b(\d{4})[\/\-.](\d{1,2})[\/\-.](\d{1,2})\b/g) || []).forEach(x => { const p = x.split(/[\/\-.]/); add(p[0], p[1], p[2]); });
  (t.match(/\b(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{4})\b/g) || []).forEach(x => { const p = x.split(/[\/\-.]/); add(p[2], p[1], p[0]); });
  return [...new Set(found)].sort();
}

// Dates the reader found; when there is more than one, the user picks the expiry (it is the later one at the bottom left of the card).
let docCands = {};

// A copy of the picture (part of it, enlarged, grey and sharper) for the text reader.
// box = [x, y, w, h] as fractions of the picture (default: from fromY down to the bottom).
function prepPicture(dataUrl, fromY, scale, box) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const [bx, by, bw, bh] = box || [0, fromY, 1, 1 - fromY];
      const sx = Math.round(img.width * bx), sy = Math.round(img.height * by);
      const sw = Math.round(img.width * bw), sh = Math.round(img.height * bh);
      const c = document.createElement('canvas');
      c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
      const g = c.getContext('2d');
      g.filter = 'grayscale(1) contrast(1.6)';
      g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
      res(c.toDataURL('image/png'));
    };
    img.onerror = () => rej(new Error('img'));
    img.src = dataUrl;
  });
}

async function readDocExpiry(carId) {
  const car = carById(carId); if (!car || !car.docPhoto) return msg('docMsg', 'أضف صورة الملكية أولاً', false);
  msg('docMsg', 'جارٍ قراءة الصورة...', true);
  try {
    await loadOcr();
    // In the Oman licence the expiry ("إلى") is in the bottom-left corner: read that corner first.
    // Digits and slashes only: this makes the date reading much more accurate.
    const corner = await prepPicture(car.docPhoto, 0, 3, [0, 0.8, 0.55, 0.2]);
    const w = await Tesseract.createWorker('eng');
    await w.setParameters({ tessedit_char_whitelist: '0123456789/' });
    let list = datesFromText((await w.recognize(corner)).data.text);
    await w.terminate();
    if (!list.length) {
      // Otherwise read the whole picture and its lower part, then merge the dates found.
      const parts = [await prepPicture(car.docPhoto, 0, 1.6), await prepPicture(car.docPhoto, 0.5, 2.6)];
      let text = '';
      for (const p of parts) text += '\n' + (await Tesseract.recognize(p, 'eng')).data.text;
      list = datesFromText(text);
    }
    if (!list.length) return msg('docMsg', 'لم أجد تاريخاً واضحاً في الصورة، اكتب تاريخ الانتهاء يدوياً', false);
    car.docExpiry = list[list.length - 1];
    if (list.length > 1) {
      docCands[car.id] = list;
      msg('docMsg', 'وُجدت أكثر من تاريخ. اختر تاريخ الانتهاء من الأزرار تحت السيارة', false);
    } else {
      delete docCands[car.id];
      msg('docMsg', 'قُرئ تاريخ الانتهاء: ' + list[0] + ' (يمكنك تعديله)', true);
    }
    commit();
  } catch (e) {
    msg('docMsg', 'تعذّرت القراءة التلقائية، اكتب تاريخ الانتهاء يدوياً', false);
  }
}

function handlePhoto(input) {
  const car = carById(input.dataset.photo), file = input.files && input.files[0];
  if (!car || !file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      // Larger than before (was 240 px) so the car photo stays clear on phones.
      const scale = Math.min(1, 640 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * scale));
      c.height = Math.max(1, Math.round(img.height * scale));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL("image/jpeg", 0.8);
      uploadCarPhoto(data, car.id + '-photo').catch(() => data).then(url => {
        car.photo = url;
        msg('fleetMsg', 'حُفظت صورة ' + car.name, true);
        commit();
      });
    };
    img.onerror = () => msg('fleetMsg', 'تعذّر قراءة الصورة، جرّب صورة أخرى', false);
    img.src = reader.result;
  };
  reader.readAsDataURL(file);
}

function clearPhoto(id) {
  const car = carById(id); if (!car) return;
  delete car.photo;
  commit();
}

function recordService(carId, pre = '') {
  const car = carById(carId); if (!car) return;
  const errId = pre ? 'bkErr-' + carId : 'fleetMsg';
  const d = $(pre + 'svcDate-' + carId).value, raw = $(pre + 'svcKm-' + carId).value, km = Number(normDigits(raw));
  // Only a signed-in staff member can record a service; the board records it under his own name.
  const submitter = currentName();
  if (!submitter || !staffNameList().includes(submitter)) return msg(errId, 'هذا الرقم الوظيفي ليس من موظفي القسم. سجّل برقمك الوظيفي أولاً', false);
  const person = pre ? submitter : $('svcPerson-' + carId).value.trim();
  if (!parseISO(d)) { msg(errId, 'حدد تاريخ الصيانة', false); return; }
  if (raw === '' || !isFinite(km) || km < 0) { msg(errId, 'اكتب عداد الصيانة بالكيلومتر (إلزامي)', false); return; }
  if (!person) { msg(errId, 'اكتب اسم الشخص الذي قام بالصيانة', false); return; }
  if (!confirm('تثبيت إتمام الصيانة لـ ' + car.name + ' بتاريخ ' + d + ' وعداد ' + fmtNum(km) + ' كم؟')) return;
  const prev = { lastSvcKm: car.lastSvcKm, lastSvcDate: car.lastSvcDate, maintDate: car.maintDate };
  car.lastSvcKm = km; car.lastSvcDate = d; car.nextSvcKm = null;
  car.maintDate = '';  // a finished service starts a new cycle, counted from this date and odometer
  if (km > (+car.km || 0)) setKm(car, km, 'صيانة');
  S.svc.push({ id: uid(), carId, date: d, km, person, byEmp: currentEmp(), prev });
  msg(errId, 'سُجلت الصيانة لـ ' + car.name, true);
  commit();
}

// Saves an edited service record. If it is the car's latest service, the car's last service data follows it.
function svcSave(id) {
  const r = S.svc.find(x => x.id === id); if (!r) return;
  const d = $('se-date-' + id).value, km = Number(normDigits($('se-km-' + id).value));
  const person = $('se-person-' + id).value.trim(), kind = $('se-kind-' + id).value, reason = $('se-reason-' + id).value.trim();
  if (!parseISO(d)) return msg('fleetMsg', 'حدد تاريخ الصيانة', false);
  if (!isFinite(km) || km < 0 || $('se-km-' + id).value === '') return msg('fleetMsg', 'اكتب عداد الصيانة بالكيلومتر', false);
  if (!person) return msg('fleetMsg', 'اكتب اسم الشخص الذي قام بالصيانة', false);
  r.date = d; r.km = km; r.person = person; r.kind = kind; r.reason = reason;
  const car = carById(r.carId);
  const last = S.svc.filter(x => x.carId === r.carId).slice(-1)[0];
  if (car && last && last.id === r.id) { car.lastSvcKm = km; car.lastSvcDate = d; }
  svcEditId = null;
  msg('fleetMsg', 'حُفظ تعديل الصيانة', true);
  commit();
}

// The car comes back from the workshop: the service row shows that it was received, with the date and the person.
function svcReceived(id) {
  const r = S.svc.find(x => x.id === id); if (!r) return;
  const me = currentName();
  if (!me) return msg('fleetMsg', 'سجّل دخولك أولاً', false);
  if (r.recvAt) return;
  r.recvAt = todayISO(); r.recvBy = me;
  msg('fleetMsg', 'سُجل استلام السيارة من الصيانة', true);
  commit();
}

// Cancels a recorded service by mistake. If it was the car's latest service, the car returns to its previous service data.
function cancelService(id) {
  const r = S.svc.find(x => x.id === id); if (!r) return;
  if (!askTwice('إلغاء إتمام هذه الصيانة؟')) return;
  const car = carById(r.carId);
  const last = S.svc.filter(x => x.carId === r.carId).slice(-1)[0];
  if (car && last && last.id === r.id && r.prev) {
    car.lastSvcKm = r.prev.lastSvcKm; car.lastSvcDate = r.prev.lastSvcDate; car.maintDate = r.prev.maintDate;
  }
  S.svc = S.svc.filter(x => x.id !== id);
  commit();
}

function addLog() {
  const carId = $('lCar').value, person = $('lPerson').value.trim(), at = $('lRecvAt').value;
  const raw = $('lRecvKm').value, km = Number(normDigits(raw)), car = carById(carId);
  const open = S.logs.find(l => l.carId === carId && !l.retAt);  // the current holder, if the car is out
  let err = '';
  if (!car) err = 'اختر السيارة';
  else if (!person) err = 'اكتب اسم الشخص أو المجموعة';
  else if (!at) err = 'حدد وقت الاستلام';
  else if (raw === '' || !isFinite(km) || km < 0) err = 'اكتب عداد الاستلام بالكيلومتر';
  else if (open && open.person === person) err = 'هذا الشخص هو المستلم حالياً لهذه السيارة';
  else if (open && km < (+open.recvKm || 0)) err = 'عداد الاستلام أقل من عداد استلام ' + open.person + ' (' + fmtNum(open.recvKm) + ' كم)';
  else if (km < (+car.km || 0)) err = 'عداد الاستلام أقل من آخر عداد مسجل للسيارة (' + fmtNum(car.km) + ' كم). صحّح العداد من تبويب الأسطول إن كان خطأ.';
  let note = null;
  if (!err && $('lHasNote').checked) {
    const ntype = $('lNType').value, ntext = $('lNText').value.trim();
    if (!ntype) err = 'اختر نوع الملاحظة';
    else if (!ntext) err = 'اكتب تفاصيل الملاحظة';
    else note = { id: uid(), carId, type: ntype, text: ntext, by: currentName() || person, byEmp: currentEmp(), at };
  }
  if (err) { msg('lErr', err, false); return; }
  if (open) { open.retAt = at; open.retKm = km; open.retBy = currentEmp(); }  // the colleague's receipt hands the car over
  S.logs.push({ id: uid(), carId, person, recvAt: at, recvKm: km, retAt: null, retKm: null, byEmp: currentEmp(), duty: dutyKindToday(person, carId) });
  if (km > (+car.km || 0)) setKm(car, km, 'استلام');  // the receipt reading is the car's latest odometer
  if (note) S.notes.push(note);
  $('lPerson').value = currentName(); $('lRecvKm').value = ''; $('lRecvAt').value = nowLocal();
  $('lHasNote').checked = false; $('lNoteBox').style.display = 'none'; $('lNType').value = ''; $('lNText').value = '';
  previewReceipt();
  msg('lErr', 'سُجل استلام ' + car.name + (open ? ' (تسليم من ' + open.person + ')' : '') + (note ? ' مع ملاحظة' : ''), true);
  commit();
}

function returnLog(id) {
  const l = S.logs.find(x => x.id === id); if (!l) return;
  const at = $('rAt-' + id).value, raw = $('rKm-' + id).value, km = Number(normDigits(raw));
  let err = '';
  if (!at) err = 'حدد وقت التسليم';
  else if (new Date(at) < new Date(l.recvAt)) err = 'وقت التسليم قبل وقت الاستلام';
  else if (raw === '' || !isFinite(km)) err = 'اكتب عداد التسليم بالكيلومتر';
  else if (km < (+l.recvKm || 0)) err = 'عداد التسليم أقل من عداد الاستلام';
  let note = null;
  if (!err && $('rHas-' + id).checked) {
    const ntype = $('rType-' + id).value, ntext = $('rText-' + id).value.trim();
    if (!ntype) err = 'اختر نوع الملاحظة';
    else if (!ntext) err = 'اكتب تفاصيل الملاحظة';
    else note = { id: uid(), carId: l.carId, type: ntype, text: ntext, by: currentName() || l.person, byEmp: currentEmp(), at };
  }
  if (err) { msg('rErr-' + id, err, false); return; }
  l.retAt = at; l.retKm = km; l.retBy = currentEmp();
  if (note) S.notes.push(note);
  const car = carById(l.carId);
  if (car && km > (+car.km || 0)) setKm(car, km, 'تسليم');
  msg('lErr', 'سُجل تسليم السيارة، المسافة ' + fmtNum(km - l.recvKm) + ' كم' + (note ? ' مع ملاحظة' : ''), true);
  commit();
}

function delLog(id) {
  if (!askTwice('حذف هذا السجل نهائياً؟')) return;
  S.logs = S.logs.filter(l => l.id !== id);
  commit();
}

// Standby days for one person and car: a list of days, a range (from to), or a single day. Each day is its own row.
const SB_MAX_DAYS = 366;
function shiftDates() {
  const from = $('sbDate').value, to = $('sbTo').value;
  const listed = normDigits($('sbDays').value).trim();
  if (listed) {
    const days = listed.split(/[\s,،]+/).filter(Boolean);
    if (days.some(d => !/^\d{4}-\d{2}-\d{2}$/.test(d) || !parseISO(d))) return { err: 'الأيام بالشكل 2026-12-20 ومفصولة بفاصلة' };
    return { dates: [...new Set(days)] };
  }
  if (!parseISO(from)) return { err: 'حدد التاريخ أو المدة أو الأيام' };
  if (!to) return { dates: [from] };
  if (!parseISO(to) || to < from) return { err: 'تاريخ النهاية قبل البداية أو غير صحيح' };
  const dates = [], d = new Date(from + 'T00:00:00Z'), end = new Date(to + 'T00:00:00Z');
  while (d <= end) {
    dates.push(d.toISOString().slice(0, 10));
    if (dates.length > SB_MAX_DAYS) return { err: 'المدة أطول من ' + SB_MAX_DAYS + ' يوماً' };
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return { dates };
}

// Moves the roster rows of people alone in a PM group to their PM car (rule on), or back to their standby group car (rule off).
function applySoloRoster() {
  const on = soloRuleOn(), sbs = sbCars();
  (S.roster || []).forEach(r => {
    const sn = shortName(r.person);
    if (on) {
      const pmSolo = S.cars.filter(c => c.type === 'PM' && groupArrNow(c).length === 1 && shortName(groupArrNow(c)[0]) === sn);
      if (pmSolo.length === 1) r.carId = pmSolo[0].id;
    } else {
      const car = S.cars.find(c => c.id === r.carId);
      if (car && car.type === 'PM') {
        const own = sbs.filter(s => ((S.sbGroups || {})[s.id] || []).some(n => shortName(n) === sn));
        if (own.length === 1) r.carId = own[0].id;
      }
    }
  });
}

function addRoster() {
  const person = $('sbPerson').value.trim();
  let carId = $('sbCar').value;
  if (!person) { msg('sbErr', 'اكتب اسم الموظف', false); return; }
  if (!carId) {
    // No car chosen: the car is the one whose standby group contains this person.
    const owned = sbCars().filter(c => ((S.sbGroups || {})[c.id] || []).includes(person));
    if (owned.length !== 1) { msg('sbErr', owned.length ? 'الموظف في أكثر من فريق احتياط، اختر السيارة' : 'هذا الموظف ليس في فريق أي سيارة احتياط. اختر السيارة أو حدّد فريقها أولاً', false); return; }
    carId = owned[0].id;
  }
  const r = shiftDates();
  if (r.err) { msg('sbErr', r.err, false); return; }
  let added = 0, skipped = 0;
  r.dates.forEach(date => {
    if (S.roster.some(x => x.date === date && x.person === person)) { skipped++; return; }
    S.roster.push({ id: uid(), date, person, carId, byEmp: currentEmp() });
    added++;
  });
  $('sbPerson').value = ''; $('sbTo').value = ''; $('sbDays').value = '';
  msg('sbErr', 'أُضيفت ' + added + ' مناوبة' + (skipped ? '، وتخطّي ' + skipped + ' موجودة مسبقاً' : ''), true);
  commit();
}

function genGroups() {
  if (blockIfFrozen()) return;
  // The saved staff list is the source; the text box can still show an older copy.
  const names = S.namesText.split('\n').map(x => x.trim()).filter(Boolean);
  if (!names.length) { msg('staffMsg', 'اكتب أسماء الموظفين أولاً', false); return; }
  const mode = $('groupMode').value;
  const size = mode === 'single' ? 1 : 2;
  const lines = [];
  for (let i = 0; i < names.length; i += size) lines.push(names.slice(i, i + size).join(' + '));
  S.groupsText = lines.join('\n');
  S.emptyGroups = 0;
  S.settings.mode = mode;
  msg('staffMsg', 'تم إنشاء ' + lines.length + ' مجموعة', true);
  commit();
}

// Moves a person into a group slot (0 = first member, 1 = second). A person is in one group only,
// and no group may be left empty.
// People who are exempt from duties stay on the staff list but belong to no group.
// Frozen: nobody can change the names or the groups until an admin unfreezes them.
const groupsFrozen = () => !!(S.settings && S.settings.groupsLocked);
function toggleGroupsLock() {
  if (!isAdmin()) return;
  S.settings.groupsLocked = !groupsFrozen();
  msg('staffMsg', groupsFrozen() ? 'تم تجميد المجموعات والأسماء' : 'فُتحت المجموعات والأسماء للتعديل', true);
  commit();
}
function blockIfFrozen() {
  if (!groupsFrozen()) return false;
  msg('staffMsg', 'المجموعات والأسماء مجمدة. افتحها أولاً بزر "فتح المجموعات والأسماء للتعديل"', false);
  renderAll();
  return true;
}
function setGroupsFrom(groups) {
  const named = groups.filter(g => g.length);
  S.groupsText = named.map(g => g.join(' + ')).join('\n');
  S.emptyGroups = groups.length - named.length;
}
function toggleExempt(name) {
  if (blockIfFrozen()) return;
  const ex = (S.exempt || []).slice();
  if (ex.includes(name)) {
    S.exempt = ex.filter(x => x !== name);
    msg('staffMsg', name + ' لم يعد معفى من المهام', true);
  } else {
    S.exempt = ex.concat([name]);
    setGroupsFrom(groupsList().map(g => g.filter(n => n !== name)));
    S.sbGroups = Object.fromEntries(Object.entries(S.sbGroups || {}).map(([k, v]) => [k, (v || []).filter(n => n !== name)]));
    msg('staffMsg', name + ' معفى من المهام ولا ينتمي إلى أي مجموعة', true);
  }
  commit();
}
function setSection(name, v) {
  const map = Object.assign({}, S.empSection || {});
  if (v) map[name] = v; else delete map[name];
  S.empSection = map;
  commit();
}
function delPerson(name) {
  if (blockIfFrozen()) return;
  if (!askTwice('حذف ' + name + ' من قائمة الموظفين؟')) return;
  S.namesText = S.namesText.split('\n').map(x => x.trim()).filter(x => x && x !== name).join('\n');
  setGroupsFrom(groupsList().map(g => g.filter(n => n !== name)));
  S.exempt = (S.exempt || []).filter(x => x !== name);
  const ids = Object.assign({}, S.empIds || {}); delete ids[name]; S.empIds = ids;
  const secs = Object.assign({}, S.empSection || {}); delete secs[name]; S.empSection = secs;
  commit();
}
function addPerson() {
  if (blockIfFrozen()) return;
  const name = $('newPersonName').value.trim(), no = $('newPersonNo').value.trim();
  if (!name) return msg('staffMsg', 'اكتب اسم الموظف', false);
  const list = S.namesText.split('\n').map(x => x.trim()).filter(Boolean);
  if (list.includes(name)) return msg('staffMsg', 'الموظف موجود مسبقاً', false);
  S.namesText = list.concat([name]).join('\n');
  if (no) S.empIds = Object.assign({}, S.empIds || {}, { [name]: no });
  const autin = $('newPersonAutin').value.trim();
  if (autin) S.autinIds = Object.assign({}, S.autinIds || {}, { [name]: autin });
  setGroupsFrom(groupsList().concat([[name]]));  // a new person gets a group of his own
  msg('staffMsg', 'أُضيف ' + name + ' ومعه مجموعته الخاصة', true);
  commit();
}

// Cancels an empty group (one with no people in it), so the number of groups matches the cars.
function dropEmptyGroup(gi) {
  if (blockIfFrozen()) return;
  const groups = groupsList();
  if (!groups[gi] || groups[gi].length) return msg('staffMsg', 'لا يمكن إلغاء مجموعة فيها أفراد. انقل أفرادها أولاً', false);
  groups.splice(gi, 1);
  setGroupsFrom(groups);
  msg('staffMsg', 'أُلغيت المجموعة الفارغة', true);
  commit();
}

function setMember(gi, slot, name) {
  if (blockIfFrozen()) return;
  if (name && (S.exempt || []).includes(name)) return msg('staffMsg', name + ' معفى من المهام ولا يُضاف إلى مجموعة', false);
  const groups = groupsList().map(g => g.slice());
  const cur = groups[gi] || [];
  const slots = [cur[0] || '', cur[1] || ''];
  const fail = text => { msg('staffMsg', text, false); renderAll(); };
  if (slots[slot] === name) { renderAll(); return; }
  if (name && slots[1 - slot] === name) return fail('الشخص موجود في المجموعة نفسها');
  slots[slot] = name;
  const members = slots.filter(Boolean);
  // Emptying the whole group removes it; its last person stays on the staff list without a group.
  const dissolve = !members.length;
  // Moving a person out of another group: if that group becomes empty, the group is dissolved (merge).
  const emptied = [];
  if (name) {
    for (let j = 0; j < groups.length; j++) {
      if (j === gi) continue;
      const at = groups[j].indexOf(name);
      if (at < 0) continue;
      groups[j].splice(at, 1);
      if (!groups[j].length) emptied.push(j);
    }
  }
  // A displaced person gets his own group only if he is in no other group.
  const stillGrouped = who => groups.some((g, j) => j !== gi && g.includes(who));
  const displaced = !dissolve && cur[slot] && cur[slot] !== name && !members.includes(cur[slot]) && !stillGrouped(cur[slot]) ? cur[slot] : '';
  groups[gi] = members;
  const kept = groups.filter((g, i) => !emptied.includes(i) && !(dissolve && i === gi));
  if (displaced) kept.push([displaced]);  // he stays on the staff list with his own group
  setGroupsFrom(kept);
  msg('staffMsg', dissolve ? 'أُلغيت G' + (gi + 1) : name ? 'نُقل ' + name + ' إلى G' + (gi + 1) : 'أُزيل فرد من G' + (gi + 1), true);
  commit();
}

// The holder writes the odometer from the board; it is saved under the holder's name and the time.
function saveBoardKm(carId) {
  const car = carById(carId); if (!car) return;
  const err = t => msg('bkErr-' + carId, t, false);
  const raw = $('bk-' + carId).value, km = Number(normDigits(raw));
  const skEl = $('sk-' + carId), skRaw = skEl ? skEl.value : '', sk = Number(normDigits(skRaw));
  const nkEl = $('nk-' + carId), nkRaw = nkEl ? nkEl.value : '', nk = Number(normDigits(nkRaw));
  if (raw !== '' && (!isFinite(km) || km < 0)) return err('اكتب العداد بالكيلومتر');
  if (raw !== '' && km < (+car.km || 0)) return err('العداد أقل من آخر عداد مسجل (' + fmtNum(car.km) + ' كم)');
  if (skRaw !== '' && (!isFinite(sk) || sk < 0)) return err('اكتب كيلومتر الصيانة بالأرقام');
  if (nkRaw !== '' && (!isFinite(nk) || nk < 0)) return err('اكتب كيلومتر الصيانة القادم بالأرقام');
  const kmChanged = raw !== '' && km > (+car.km || 0);
  const skChanged = skRaw !== '' && sk !== (+car.lastSvcKm || 0);
  const nkChanged = nkRaw !== '' && nk !== (+car.nextSvcKm || 0);
  // The same reading as the last one: confirming it still records this month's reading.
  if (raw !== '' && !kmChanged && !skChanged && !nkChanged && km === (+car.km || 0)) {
    if (!Array.isArray(S.kmLog)) S.kmLog = [];
    S.kmLog.push({ id: uid(), carId: car.id, km, how: 'من اللوحة', by: currentName() || '—', byEmp: currentEmp(), at: nowLocal() });
    car.kmBy = currentName() || '—'; car.kmAt = nowLocal();
    kmOpenCar = hoOpenCar = recvOpenCar = null;
    commit();
    return;
  }
  if (!kmChanged && !skChanged && !nkChanged) return err(raw === '' && skRaw === '' && nkRaw === '' ? 'اكتب العداد أو كيلومتر الصيانة' : 'لا يوجد تغيير للحفظ');
  if (skChanged && sk > (kmChanged ? km : (+car.km || 0))) return err('كيلومتر الصيانة أكبر من العداد الحالي');
  if (kmChanged) setKm(car, km, 'من اللوحة');
  // The maintenance km is the same field used by the fleet tab and the maintenance form (car.lastSvcKm).
  if (skChanged) { car.lastSvcKm = sk; car.nextSvcKm = null; if (!parseISO(car.lastSvcDate)) car.lastSvcDate = todayISO(); }
  if (nkChanged) car.nextSvcKm = nk;
  kmOpenCar = hoOpenCar = recvOpenCar = null;
  commit();
}

// Maintenance or repair from the board: the date and the signed-in name are recorded automatically.
// A maintenance (صيانة) starts a new service cycle, as the fleet tab does; a repair (إصلاح) does not.
// One form for maintenance and repairs: the date, odometer, person who took the car and reason are saved together.
function saveMaint(carId) {
  const car = carById(carId); if (!car) return;
  const submitter = currentName();
  const kind = $('mKind-' + carId).value === 'إصلاح' ? 'إصلاح' : 'صيانة';
  const reason = $('mReason-' + carId).value.trim();
  const d = $('bsvcDate-' + carId).value;
  const km = +car.km || 0;  // automatic: the car's last recorded odometer
  const who = ($('mPersonTxt-' + carId).value.trim()) || ($('mPersonSel-' + carId).value.trim());
  const err = t => msg('bkErr-' + carId, t, false);
  if (!submitter || !staffNameList().includes(submitter)) return err('هذا الرقم الوظيفي ليس من موظفي القسم. سجّل برقمك الوظيفي أولاً');
  if (!parseISO(d)) return err('حدد التاريخ');
  if (!reason) return err('اكتب العلة أو سبب الصيانة');
  if (!who) return err('اختر الشخص الذي أوصل السيارة أو اكتبه');
  if (!confirm('تثبيت ' + kind + ' لـ ' + car.name + ' بتاريخ ' + d + ' وعداد ' + fmtNum(km) + ' كم؟')) return;
  const prev = { lastSvcKm: car.lastSvcKm, lastSvcDate: car.lastSvcDate, maintDate: car.maintDate };
  if (km > (+car.km || 0)) setKm(car, km, 'صيانة');
  if (kind === 'صيانة') { car.lastSvcKm = km; car.lastSvcDate = d; car.maintDate = ''; car.nextSvcKm = null; }
  S.svc.push({ id: uid(), carId, date: d, km, person: who, byEmp: currentEmp(), kind, reason, prev });
  kmOpenCar = hoOpenCar = maintOpenCar = null;
  boardNote = 'سُجّل ' + kind + ' لـ ' + car.name + ' باسم ' + who;
  commit();
}

// Hands a car the signed-in person holds to any employee on the staff list: his receipt closes now, and the new holder's receipt starts now.
// The staff list itself, so a car can be handed to any employee by name.
const staffNameList = () => S.namesText.split('\n').map(x => x.trim()).filter(Boolean);

// Handing over: the giver writes the odometer and names the receiver. The car moves only when the receiver confirms.
const HANDOVER_TOL = 100;  // km allowed between the giver's reading and the receiver's reading
function handoverCar(carId, to) {
  const car = carById(carId); if (!car) return;
  const open = S.logs.find(l => l.carId === carId && !l.retAt);
  if (!open || !holdsCar(open)) return msg('bkErr-' + carId, 'السيارة ليست مستلمة منك الآن', false);
  if (open.pending) return msg('bkErr-' + carId, 'التسليم بانتظار تأكيد ' + open.pending.to, false);
  if (!to || to === currentName() || !staffNameList().includes(to)) return msg('bkErr-' + carId, 'اختر اسماً من قائمة الموظفين', false);
  const typed = $('bk-' + carId);
  if (!typed || typed.value.trim() === '') return msg('bkErr-' + carId, 'اكتب رقم العداد أولاً، ثم سلّم السيارة', false);
  const k = panelKm(car);
  if (k.err) return msg('bkErr-' + carId, k.err, false);
  if (k.km < (+open.recvKm || 0)) return msg('bkErr-' + carId, 'عداد التسليم أقل من عداد الاستلام (' + fmtNum(open.recvKm) + ' كم)', false);
  if (k.km > (+car.km || 0)) setKm(car, k.km, 'من اللوحة');
  open.pending = { to, km: k.km, at: nowLocal(), by: currentEmp() };
  kmOpenCar = hoOpenCar = recvOpenCar = null;
  boardNote = car.name + ' بانتظار تأكيد ' + to;
  commit();
}

// The holder hands the car back to the section, with no named person: his receipt closes now and anyone of the section can take the car.
function handoverToSection(carId) {
  const car = carById(carId); if (!car) return;
  const open = S.logs.find(l => l.carId === carId && !l.retAt);
  if (!open || !holdsCar(open)) return msg('bkErr-' + carId, 'السيارة ليست مستلمة منك الآن', false);
  if (open.pending) return msg('bkErr-' + carId, 'التسليم بانتظار تأكيد ' + open.pending.to, false);
  const typed = $('bk-' + carId);
  if (!typed || typed.value.trim() === '') return msg('bkErr-' + carId, 'اكتب عداد التسليم أولاً', false);
  const k = panelKm(car);
  if (k.err) return msg('bkErr-' + carId, k.err, false);
  if (k.km < (+open.recvKm || 0)) return msg('bkErr-' + carId, 'عداد التسليم أقل من عداد الاستلام (' + fmtNum(open.recvKm) + ' كم)', false);
  if (k.km > (+car.km || 0)) setKm(car, k.km, 'من اللوحة');
  open.retAt = nowLocal(); open.retKm = k.km; open.retBy = currentEmp();
  kmOpenCar = hoOpenCar = recvOpenCar = null;
  boardNote = car.name + ' سُلّمت للقسم';
  commit();
}

// The receiver confirms with his own odometer reading. A difference above HANDOVER_TOL blocks the confirmation.
function confirmHandover(carId) {
  const car = carById(carId); if (!car) return;
  const me = currentName();
  const open = S.logs.find(l => l.carId === carId && !l.retAt);
  if (!me || !open || !open.pending || open.pending.to !== me) return msg('bkErr-' + carId, 'لا يوجد تسليم بانتظار تأكيدك', false);
  const el = $('bk-' + carId), raw = el ? el.value : '', km = Number(normDigits(raw));
  if (raw === '' || !isFinite(km) || km < 0) return msg('bkErr-' + carId, 'اكتب عداد الاستلام بالكيلومتر', false);
  const diff = Math.abs(km - open.pending.km);
  if (diff > HANDOVER_TOL) return msg('bkErr-' + carId, 'الفرق بين العدادين ' + fmtNum(diff) + ' كم، وهو أكبر من ' + HANDOVER_TOL + ' كم. راجع العداد مع ' + open.person, false);
  const at = nowLocal();
  open.retAt = at; open.retKm = open.pending.km; open.retBy = open.pending.by; open.pending = null;
  S.logs.push({ id: uid(), carId, person: me, recvAt: at, recvKm: km, retAt: null, retKm: null, byEmp: currentEmp(), duty: dutyKindToday(me, carId) });
  if (km > (+car.km || 0)) setKm(car, km, 'استلام');
  kmOpenCar = hoOpenCar = recvOpenCar = null;
  boardNote = 'استلمت ' + car.name + ' من ' + open.person;
  commit();
}

// The giver cancels a handover that nobody has confirmed yet.
function cancelHandover(carId) {
  const open = S.logs.find(l => l.carId === carId && !l.retAt);
  if (!open || !open.pending || !holdsCar(open)) return;
  open.pending = null;
  commit();
}

// Receiving a car that nobody holds, from the board: the signed-in person receives it now, with the odometer he types.
// The duty (standby or packup) the receiver has today, saved on the car he takes; it stays with the car until he hands it over.
function dutyKindToday(person, carId) {
  const who = shortName(person);
  const row = (S.roster || []).find(r => r.date === todayISO() && shortName(r.person) === who && (!r.carId || r.carId === carId));
  return row ? (row.kind || 'standby') : null;
}

function receiveCar(carId) {
  const el = $('bk-' + carId);
  return receiveKm(carId, el ? el.value : '', t => msg('bkErr-' + carId, t, false));
}

// The receipt itself, given the typed odometer; err shows a message where the caller wants it (the card or the monthly list).
function receiveKm(carId, raw, err) {
  const car = carById(carId); if (!car) return;
  const me = currentName();
  if (!me) return err('سجّل دخولك أولاً');
  const open = S.logs.find(l => l.carId === carId && !l.retAt);
  if (open) return err('السيارة مستلمة حالياً من ' + open.person);
  const km = Number(normDigits(raw));
  if (raw === '' || !isFinite(km) || km < 0) return err('اكتب عداد الاستلام بالكيلومتر');
  if (km < (+car.km || 0)) return err('العداد أقل من آخر عداد مسجل (' + fmtNum(car.km) + ' كم)');
  const at = nowLocal();
  S.logs.push({ id: uid(), carId, person: me, recvAt: at, recvKm: km, retAt: null, retKm: null, byEmp: currentEmp(), duty: dutyKindToday(me, carId) });
  if (km > (+car.km || 0)) setKm(car, km, 'من اللوحة');
  kmOpenCar = hoOpenCar = recvOpenCar = null;
  boardNote = 'استلمت ' + car.name;
  commit();
}

// At the start of a month the car opens to the group that uses it now: that group receives it with the odometer it types, and the previous holder's custody ends here.
function receiveFrom(carId) {
  const car = carById(carId); if (!car) return;
  const me = currentName();
  if (!me) return msg('bkErr-' + carId, 'سجّل دخولك أولاً', false);
  const open = S.logs.find(l => l.carId === carId && !l.retAt);
  if (!open || holdsCar(open)) return msg('bkErr-' + carId, 'لا توجد سيارة تحتاج استلاماً منك', false);
  const k = panelKm(car);
  if (k.err) return msg('bkErr-' + carId, k.err, false);
  if (k.km < (+open.recvKm || 0)) return msg('bkErr-' + carId, 'عداد الاستلام أقل من عداد استلام ' + open.person + ' (' + fmtNum(open.recvKm) + ' كم)', false);
  const at = nowLocal();
  open.retAt = at; open.retKm = k.km; open.retBy = currentEmp();
  S.logs.push({ id: uid(), carId, person: me, recvAt: at, recvKm: k.km, retAt: null, retKm: null, byEmp: currentEmp(), duty: dutyKindToday(me, carId) });
  if (k.km > (+car.km || 0)) setKm(car, k.km, 'استلام');
  kmOpenCar = hoOpenCar = recvOpenCar = null;
  boardNote = 'استلمت ' + car.name + ' من ' + open.person;
  commit();
}

// Shows a car's picture large, with its number under it.
// Fuel card company and ownership expiry, typed right in the picture window. The date is typed as day, month, year.
function picFieldsHtml(car) {
  const id = esc(car.id);
  const opts = FUEL_COS.map(x => `<option${car.fuelCo === x ? ' selected' : ''}>${esc(x)}</option>`).join('');
  const dt = String(car.docExpiry || '').split('-');
  const part = (k, ph, w, val) => `<input type="number" min="0" inputmode="numeric" id="dmy-${k}-${id}" data-dmy="${k}" data-car="${id}" placeholder="${ph}" value="${val}" style="width:${w}px;text-align:center">`;
  return `<div style="margin-top:14px;display:flex;flex-wrap:wrap;gap:10px;justify-content:center">` +
    `<label class="f"><span>شركة بطاقة الوقود</span><select data-field="fuelCo" data-car="${id}"><option value="">— اختر —</option>${opts}</select></label>` +
    `<div class="f"><span>تاريخ انتهاء الملكية (يوم / شهر / سنة)</span><div style="display:flex;gap:6px;direction:ltr">` +
    part('d', 'يوم', 64, dt[2] ? +dt[2] : '') + part('m', 'شهر', 64, dt[1] ? +dt[1] : '') + part('y', 'سنة', 84, dt[0] || '') +
    `</div></div></div>`;
}

// Saves the ownership expiry once the day, month and year are all typed.
function handleDmy(t) {
  const car = carById(t.dataset.car); if (!car) return;
  const get = k => normDigits(($('dmy-' + k + '-' + car.id) || { value: '' }).value).trim();
  const d = get('d'), m = get('m'), y = get('y');
  if (!d && !m && !y) { car.docExpiry = ''; return commit(); }
  if (!d || !m || !y) return;
  const iso = `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  if (!parseISO(iso)) return msg('fleetMsg', 'التاريخ غير صحيح، اكتب يوماً وشهراً وسنة صحيحة', false);
  car.docExpiry = iso;
  commit();
}

function openPic(carId) {
  const car = carById(carId); if (!car) return;
  const id = esc(car.id);
  const pic = (src, label) => `<div style="margin-top:14px"><div style="font-size:16px;font-weight:bold;margin-bottom:6px;text-align:center">${label}</div><img src="${esc(src)}" alt="" style="display:block;max-width:100%;max-height:45vh;object-fit:contain;margin:0 auto;border-radius:8px"></div>`;
  // Attach or replace a picture from one row of icons: phone or camera, for the car and for its ownership.
  const icon = (ico, title, attrs) => `<label title="${title}" style="cursor:pointer;display:inline-flex;flex-direction:column;align-items:center;gap:2px;min-width:78px;padding:8px 6px;border:1px solid var(--line);border-radius:10px;background:#fff"><span style="font-size:24px">${ico}</span><span style="font-size:13px">${title}</span><input type="file" accept="image/*" ${attrs} style="display:none"></label>`;
  const bar = `<div style="margin-top:16px;display:flex;flex-wrap:wrap;gap:8px;justify-content:center">` +
    icon('🖼️', 'سيارة: هاتف', `data-photo="${id}"`) + icon('📷', 'سيارة: كاميرا', `data-photo="${id}" capture="environment"`) +
    icon('🖼️', 'ملكية: هاتف', `data-docfile="${id}" data-dk="docPhoto"`) + icon('📷', 'ملكية: كاميرا', `data-docfile="${id}" data-dk="docPhoto" capture="environment"`) + '</div>';
  $('picBody').innerHTML = (car.photo ? pic(car.photo, 'صورة السيارة') : '<div class="muted">لا توجد صورة لهذه السيارة</div>') +
    `<div style="font-size:22px;font-weight:bold;margin-top:10px">${esc(car.name)}</div>` + bar + picFieldsHtml(car);
  $('picView').style.display = 'flex';
}

// Adds or removes one person from the admin or authorized list, using the pickers in the settings tab.
// The signed-in admin cannot remove himself, and at least one admin always stays.
function togglePick(kind, id, on) {
  if (!id) return renderAll();
  const admins = (S.admins || []).slice();
  if (kind === 'admin') {
    if (!on && id === currentEmp()) { msg('adminMsg', 'لا يمكن إزالة رقمك من المسؤولين', false); return renderAll(); }
    if (!on && admins.length <= 1) { msg('adminMsg', 'يجب أن يبقى مسؤول واحد على الأقل', false); return renderAll(); }
    S.admins = on ? [...new Set([...admins, id])] : admins.filter(x => x !== id);
    msg('adminMsg', on ? 'أُضيف مسؤول' : 'أُزيل مسؤول', true);
  } else {
    if (admins.includes(id)) return renderAll();  // admins are authorized already
    if (!on && !isAdmin()) { msg('authMsg', 'المصرح لهم يضيفون فقط، والإزالة للمسؤول', false); return renderAll(); }
    const list = (S.authorized || []).slice();
    S.authorized = on ? [...new Set([...list, id])] : list.filter(x => x !== id);
    msg('authMsg', on ? 'أُضيف مصرح له' : 'أُزيل مصرح له', true);
  }
  commit();
}

// Saves the admin staff numbers. Each must be on the staff list, and the signed-in person must stay an admin.
// A typed staff number or full name becomes its staff number. Anything that matches nobody stays as typed, so it is reported.
function staffNumberOf(text) {
  const t = normDigits(String(text || '')).trim().replace(/\s+/g, ' ');
  if (!t) return null;
  const emp = S.empIds || {};
  if (Object.values(emp).includes(t)) return t;
  const key = t.toLowerCase();
  const name = Object.keys(emp).find(n => n.trim().replace(/\s+/g, ' ').toLowerCase() === key);
  return name ? emp[name] : null;
}

// Splits the admin or authorized box: one entry per line or comma, and several numbers may share a line.
function staffIdsFrom(raw) {
  const out = [];
  String(raw || '').split(/[\n,،]+/).map(x => x.trim()).filter(Boolean).forEach(t => {
    const digits = normDigits(t);
    const parts = /^[\d\s]+$/.test(digits) ? digits.split(/\s+/) : [t];
    parts.forEach(p => { const v = staffNumberOf(p) || p; if (!out.includes(v)) out.push(v); });
  });
  return out;
}

function saveAdmins(raw) {
  const ids = staffIdsFrom(raw);
  const known = Object.values(S.empIds || {});
  const unknown = ids.filter(id => !known.includes(id));
  if (unknown.length) { msg('adminMsg', 'أرقام غير موجودة في قائمة الموظفين: ' + unknown.join('، ') , false); renderAll(); return; }
  if (!ids.includes(currentEmp())) { msg('adminMsg', 'أضف رقمك الوظيفي حتى لا تفقد صلاحية المسؤول', false); renderAll(); return; }
  S.admins = ids;
  msg('adminMsg', ids.length ? 'حُفظت قائمة المسؤولين' : 'أُفرغت القائمة، يرى الجميع كل التبويبات', true);
  commit();
}

// Saves the authorized staff numbers. Each must be on the staff list.
function saveAuthorized(raw) {
  const ids = staffIdsFrom(raw);
  const known = Object.values(S.empIds || {});
  const unknown = ids.filter(id => !known.includes(id));
  if (unknown.length) { msg('authMsg', 'أرقام غير موجودة في قائمة الموظفين: ' + unknown.join('، ') , false); renderAll(); return; }
  S.authorized = ids;
  msg('authMsg', ids.length ? 'حُفظت قائمة المصرح لهم' : 'أُفرغت القائمة', true);
  commit();
}

// Monthly readings: every car's odometer is written together; nothing is saved unless all are complete.
function saveMonthReadings() {
  const cars = gateCars();
  if (!cars.length) return;
  if (!currentName()) return msg('mgateMsg', 'سجّل دخولك أولاً', false);
  const vals = {}, missing = [], low = [];
  cars.forEach(c => {
    const v = {};
    if (!monthReadingDone(c)) {
      const raw = ($('mk-' + c.id) || {}).value || '';
      v.km = Number(normDigits(raw));
      if (raw.trim() === '' || !isFinite(v.km) || v.km < 0) missing.push(c.name + ' (العداد)');
      else if (v.km < (+c.km || 0)) low.push(c.name);
    }
    // The next maintenance km is calculated automatically: last maintenance km plus the interval, or the current km plus the interval before any maintenance.
    v.ns = autoNextSvc(c) ?? ((v.km !== undefined ? v.km : (+c.km || 0)) + (+c.intervalKm || 0));
    if (!c.photo) missing.push(c.name + ' (الصورة)');
    vals[c.id] = v;
  });
  if (missing.length) return msg('mgateMsg', 'أكمل: ' + missing.join('، '), false);
  if (low.length) return msg('mgateMsg', 'أقل من آخر عداد مسجل: ' + low.join('، ') + '. صحّحه أولاً.', false);
  cars.forEach(c => {
    const v = vals[c.id];
    if (v.km !== undefined) setKm(c, v.km, MONTH_HOW);
    c.nextSvcKm = v.ns;
    c.nextSvcMonth = monthKey();
  });
  msg('mgateMsg', '', true);
  monthGateOpen = false;
  commit();
}

// Sign-in: the login name (Autin ID) and a password. The first password is the staff number; the person must change it at his first sign-in.
const AUTIN_KEY = 'fleet-autin';
let pendingFirst = null;
async function pwHash(autin, pw) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('fleet|' + String(autin).toLowerCase() + '|' + pw));
  return [...new Uint8Array(d)].map(x => x.toString(16).padStart(2, '0')).join('');
}
const staffByAutin = a => {
  const k = String(a || '').trim().toLowerCase();
  const name = Object.keys(S.autinIds || {}).find(n => String((S.autinIds || {})[n] || '').toLowerCase() === k);
  return name ? { name, no: (S.empIds || {})[name] || '' } : null;
};
async function login() {
  // Sign-in uses the staff number. The Autin ID stays in the background, only to check the password.
  const typedNo = normDigits($('autinInput').value).trim();
  const pw = $('pwInput').value;
  if (!typedNo) return msg('gateMsg', 'اكتب الرقم الوظيفي', false);
  const nm = Object.keys(S.empIds || {}).find(n => String((S.empIds || {})[n]) === typedNo);
  if (!nm) return msg('gateMsg', 'الرقم الوظيفي غير موجود في قائمة القسم، راجع المسؤول', false);
  const st = { name: nm, no: typedNo };
  const autin = autinOf(nm);
  // Ordinary staff sign in with the staff number only. Owner and authorized people also need a password.
  const priv = isOwner(st.no) || (S.authorized || []).includes(st.no);
  if (!priv) {
    try { localStorage.setItem(AUTIN_KEY, typedNo); } catch (e) {}
    $('pwInput').value = '';
    return enterAs(st.no);
  }
  // Owner and authorized people type the password once per device; after that this device opens directly.
  if (devicePwTrusted(st.no) && !pw) {
    try { localStorage.setItem(AUTIN_KEY, typedNo); } catch (e) {}
    return enterAs(st.no);
  }
  if (!autin) return msg('gateMsg', 'لا يوجد Autin ID لهذا الشخص، راجع المسؤول', false);
  if (!pw) return msg('gateMsg', 'اكتب كلمة المرور', false);
  const stored = (S.pw || {})[st.no] || devicePwGet(st.no);
  const ok = stored ? (await pwHash(autin, pw)) === stored : pw === String(st.no);
  if (!ok) return msg('gateMsg', 'كلمة المرور غير صحيحة', false);
  try { localStorage.setItem(AUTIN_KEY, typedNo); } catch (e) {}
  $('pwInput').value = '';
  devicePwTrustSet(st.no);
  if (stored && (S.pwMustChange || {})[st.no]) {
    pendingFirst = { no: st.no, autin };
    $('pwNewBox').style.display = '';
    return msg('gateMsg', 'غيّر كلمة المرور التي أعطاك إياها المسؤول قبل المتابعة', false);
  }
  if (!stored) {
    pendingFirst = { no: st.no, autin };
    $('pwNewBox').style.display = '';
    return msg('gateMsg', 'هذه أول مرة، غيّر كلمة المرور الآن', false);
  }
  enterAs(st.no);
}
// Password hashes kept on this device too, so a sign-in still works when the shared copy has none.
const PWCACHE_KEY = 'fleet-pwcache';
function devicePwMap() { try { return JSON.parse(localStorage.getItem(PWCACHE_KEY) || '{}'); } catch (e) { return {}; } }
function devicePwGet(no) { return devicePwMap()[no] || null; }
function devicePwSet(no, hash) { try { const m = devicePwMap(); m[no] = hash; localStorage.setItem(PWCACHE_KEY, JSON.stringify(m)); } catch (e) {} }
// Remembers on this device that the owner or an authorized person already signed in with the password.
const PWTRUST_KEY = 'fleet-pwtrust';
function devicePwTrusted(no) { try { return (JSON.parse(localStorage.getItem(PWTRUST_KEY) || '[]')).includes(String(no)); } catch (e) { return false; } }
function devicePwTrustSet(no) { try { const a = JSON.parse(localStorage.getItem(PWTRUST_KEY) || '[]'); if (!a.includes(String(no))) a.push(String(no)); localStorage.setItem(PWTRUST_KEY, JSON.stringify(a)); } catch (e) {} }
// Saves a new password after checking it; returns true when it was saved.
async function savePw(autin, no, p1, p2, box) {
  if (p1.length < 6) { msg(box, 'كلمة المرور 6 أحرف على الأقل', false); return false; }
  if (p1 !== p2) { msg(box, 'كلمتا المرور غير متطابقتين', false); return false; }
  if (p1 === String(no)) { msg(box, 'اختر كلمة مرور غير الرقم الوظيفي', false); return false; }
  if (!S.pw) S.pw = {};
  S.pw[no] = await pwHash(autin, p1);
  devicePwSet(no, S.pw[no]);
  if (S.pwMustChange) delete S.pwMustChange[no];
  return true;
}
async function firstPwSet() {
  if (!pendingFirst) return msg('gateMsg', 'سجّل دخولك أولاً', false);
  const ok = await savePw(pendingFirst.autin, pendingFirst.no, $('newPw').value, $('newPw2').value, 'gateMsg');
  if (!ok) return;
  $('newPw').value = ''; $('newPw2').value = '';
  const no = pendingFirst.no; pendingFirst = null;
  devicePwTrustSet(no);
  $('pwNewBox').style.display = 'none';
  enterAs(no);
}
// Changes the signed-in person's own password from the settings tab.
async function selfPwChange() {
  const no = currentEmp(), autin = autinOf(currentName());
  if (!no || !autin) return msg('selfPwMsg', 'سجّل دخولك أولاً', false);
  const ok = await savePw(autin, no, $('selfPw').value, $('selfPw2').value, 'selfPwMsg');
  if (!ok) return;
  $('selfPw').value = ''; $('selfPw2').value = '';
  msg('selfPwMsg', 'تم تغيير كلمة المرور', true);
  commit();
}
// Admins and authorized people set a new password for a person in the list (for example when he forgot it).
async function resetPwFor(name) {
  if (!isAuthorized()) return alert('هذا الخيار للمسؤول والمصرح لهم فقط');
  const no = (S.empIds || {})[name], autin = autinOf(name);
  if (!no || !autin) return alert('أضف الرقم الوظيفي وAutin ID لهذا الشخص أولاً');
  const p1 = prompt('كلمة المرور الجديدة لـ ' + name + ' (6 أحرف على الأقل):');
  if (p1 === null) return;
  const p2 = p1;
  if (p1.length < 6) return alert('كلمة المرور 6 أحرف على الأقل');
  if (p1 === String(no)) return alert('اختر كلمة مرور غير الرقم الوظيفي');
  if (!S.pw) S.pw = {};
  S.pw[no] = await pwHash(autin, p1);
  if (!S.pwMustChange) S.pwMustChange = {};
  S.pwMustChange[no] = true;
  commit();
  alert('تم تعيين كلمة مرور مؤقتة لـ ' + name + '. أعطه إياها، وسيُطلب منه تغييرها عند دخوله.');
}
// Remembers the device for the staff number after a correct sign-in, then saves the state.
function enterAs(id) {
  if (!allowedHere(id)) return msg('gateMsg', 'هذا الحساب يُفتح من الهاتف فقط', false);
  const dev = deviceId(), list = myDevices(id);
  if (!list.includes(dev)) {
    if (list.length >= maxDevices(id)) return msg('gateMsg', 'تجاوزت عدد الأجهزة المسموحة لهذا الحساب. اطلب من المسؤول إعادة تعيين الأجهزة.', false);
    if (!S.devices) S.devices = {};
    S.devices[id] = [...list, dev];
  }
  try { localStorage.setItem(EMP_KEY, id); } catch (e) {}
  $('pwInput').value = '';
  msg('gateMsg', '', true);
  commit();  // saves the device registration for everyone and redraws
}

// The monthly list's odometer box is the source for a handover from that list.
function copyGateKm(carId) {
  const mk = $('mk-' + carId), bk = $('bk-' + carId);
  if (bk && mk) bk.value = mk.value;
}

// Owner only: grants or removes the authorized status of a person.
function toggleAuthFor(id) {
  if (!isOwner(currentEmp()) || !id) return;
  const list = (S.authorized || []).slice();
  const name = nameOfEmp(id);
  if (list.includes(id)) {
    if (!confirm('إلغاء تخويل ' + name + '؟')) return;
    S.authorized = list.filter(x => x !== id);
  } else {
    if (!confirm('تخويل ' + name + ' بصلاحيات المصرح؟')) return;
    S.authorized = list.concat([id]);
  }
  commit();
}

// Admin: clears a person's registered devices, so he can sign in again from a new device.
function resetDevices(id) {
  if (!isAdmin()) return;
  if (!S.devices) S.devices = {};
  S.devices[id] = [];
  msg('devMsg', 'أُعيد تعيين أجهزة ' + (nameOfEmp(id) || id) + '، يمكنه الدخول من جهاز جديد', true);
  commit();
}

function logout() {
  try { localStorage.removeItem(EMP_KEY); } catch (e) {}
  $('lPerson').value = '';
  renderAll();
}

// Renames a person wherever the current lists use the name: the staff list, the groups, the staff number and the standby roster.
// Past records keep the name as it was written when they were made.
function renamePerson(oldName, raw) {
  if (blockIfFrozen()) return;
  const nn = raw.trim();
  if (!nn || nn === oldName) { renderAll(); return; }
  const taken = S.namesText.split('\n').map(x => x.trim()).includes(nn) || groupsList().some(g => g.includes(nn));
  if (taken) { msg('staffMsg', 'الاسم ' + nn + ' موجود بالفعل', false); renderAll(); return; }
  const fix = x => (x.trim() === oldName ? nn : x.trim());
  S.namesText = S.namesText.split('\n').map(fix).join('\n');
  S.groupsText = S.groupsText.split('\n').map(line => line.split(/\s*[+&]\s*/).map(fix).filter(Boolean).join(' + ')).join('\n');
  if (S.empIds && S.empIds[oldName] !== undefined) { S.empIds[nn] = S.empIds[oldName]; delete S.empIds[oldName]; }
  if (S.empMail && S.empMail[oldName] !== undefined) { S.empMail[nn] = S.empMail[oldName]; delete S.empMail[oldName]; }
  if (S.empSection && S.empSection[oldName] !== undefined) { S.empSection[nn] = S.empSection[oldName]; delete S.empSection[oldName]; }
  S.roster.forEach(r => { if (r.person === oldName) r.person = nn; });
  Object.keys(S.sbGroups || {}).forEach(k => { S.sbGroups[k] = S.sbGroups[k].map(x => (x === oldName ? nn : x)); });
  msg('staffMsg', 'تم تغيير الاسم إلى ' + nn, true);
  commit();
}

// Replaces the whole staff list from a file (Excel or CSV). Each row: number, name, email (any order).
// Groups are cleared, so they are generated again from the new names.
function importStaffRows(rows) {
  if (blockIfFrozen()) return;
  const ids = {}, mails = {}, names = [];
  const skipped = [];
  rows.forEach(cells => {
    const c = cells.map(x => String(x == null ? '' : x).trim()).filter(Boolean);
    if (!c.length) return;
    const no = c.find(x => /^\d+$/.test(normDigits(x)));
    const mail = c.find(x => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x));
    const name = c.filter(x => x !== no && x !== mail && /[A-Za-z\u0600-\u06FF]/.test(x)).sort((a, b) => b.length - a.length)[0];
    if (!name) return skipped.push(c.join(' '));
    if (names.includes(name)) return;
    names.push(name);
    if (no) ids[name] = normDigits(no);
    if (mail) mails[name] = mail;
  });
  if (!names.length) return msg('staffMsg', 'لم أجد أسماء في الملف', false);
  S.namesText = names.join('\n');
  S.empIds = ids; S.empMail = mails;
  S.exempt = (S.exempt || []).filter(n => names.includes(n));
  S.groupsText = ''; S.emptyGroups = 0;
  msg('staffMsg', 'استُبدلت القائمة بـ ' + names.length + ' موظفاً. اضغط "توليد المجموعات من الأسماء" لإنشاء المجموعات' + (skipped.length ? '، ولم يُقرأ: ' + skipped.join('، ') : ''), true);
  commit();
}

function handleStaffFile(input) {
  const file = input.files && input.files[0]; if (!file || typeof XLSX === 'undefined') return;
  const reader = new FileReader();
  reader.onload = () => {
    const wb = XLSX.read(new Uint8Array(reader.result), { type: 'array' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
    importStaffRows(rows);
  };
  reader.readAsArrayBuffer(file);
}



// Saves a staff number against a name; each number belongs to one person only.
function setEmp(name, raw) {
  if (blockIfFrozen()) return;
  const id = normDigits(raw).trim();
  const other = id && Object.keys(S.empIds).find(n => n !== name && S.empIds[n] === id);
  if (other) { msg('staffMsg', 'الرقم ' + id + ' مستخدم لـ ' + other, false); renderAll(); return; }
  if (id) S.empIds[name] = id; else delete S.empIds[name];
  commit();
}

// Saves the email against a name; empty clears it. The address must look like name@domain.
// Saves a person's login name (Autin ID); an empty box removes it.
function setAutin(name, raw) {
  if (blockIfFrozen()) return;
  const v = raw.trim();
  if (!S.autinIds) S.autinIds = {};
  if (v) S.autinIds[name] = v; else delete S.autinIds[name];
  commit();
}
function setMail(name, raw) {
  if (blockIfFrozen()) return;
  const mail = String(raw || '').trim();
  if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { msg('staffMsg', 'البريد الإلكتروني غير صحيح', false); renderAll(); return; }
  if (!S.empMail) S.empMail = {};
  if (mail) S.empMail[name] = mail; else delete S.empMail[name];
  msg('staffMsg', mail ? 'تم حفظ البريد' : 'تم حذف البريد', true);
  commit();
}

// Turns on notifications on this phone: asks permission, registers the service worker and saves this phone's push subscription in Supabase.
// Authorized people and the group that uses a car get a push when it is near its maintenance date.
const PUSH_PUBLIC_KEY = 'BCSzh34TDekP_JEG8_fWBv6fK3fYWTL2FzxO_Dk7u1bGz5iN4SXtA3udyJb3mOzwUDG5Z6L6GVzgJBmz2k4vfRE';
function pushKeyBytes(b64) {
  const pad = '='.repeat((4 - b64.length % 4) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, c => c.charCodeAt(0));
}

// Turns notifications off on this phone: removes the push subscription, so this phone gets no more alerts.
async function notifOff() {
  try {
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub) {
      const ep = sub.endpoint;
      await sub.unsubscribe();
      await fetch(SB_URL + '/rest/v1/push_subs?endpoint=eq.' + encodeURIComponent(ep), { method: 'DELETE', headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY } });
    }
  } catch (e) {}
  checkPushOK();
}

// Inside the Android app (Capacitor) notifications use the phone's own notification system.
const nativeNotifOn = () => !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform() && Capacitor.Plugins && Capacitor.Plugins.LocalNotifications);
const nativeNotifFlag = () => { try { return localStorage.getItem('fleet-native-notif') === '1'; } catch (e) { return false; } };
async function askNotif() {
  const me = currentEmp();
  if (!me) return msg('notifMsg', 'سجّل دخولك أولاً', false);
  if (nativeNotifOn()) {
    const r = await Capacitor.Plugins.LocalNotifications.requestPermissions();
    if (r.display !== 'granted') return msg('notifMsg', 'لم تُسمح الإشعارات في الهاتف', false);
    try { localStorage.setItem('fleet-native-notif', '1'); } catch (e) {}
    pushOK = true; renderNotifGate();
    return msg('notifMsg', 'تم تفعيل الإشعارات على هذا الجهاز', true);
  }
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) {
    return msg('notifMsg', 'هذا المتصفح لا يدعم الإشعارات على الخلفية. على الآيفون أضف الصفحة إلى الشاشة الرئيسية أولاً.', false);
  }
  if (PUSH_PUBLIC_KEY.startsWith('PUT_')) return msg('notifMsg', 'الإشعارات غير مهيأة بعد', false);
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      $('notifBtn').textContent = 'الإشعارات غير مفعلة';
      return msg('notifMsg', 'لم تُسمح الإشعارات في المتصفح', false);
    }
    const reg = await navigator.serviceWorker.register('sw.js');
    await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pushKeyBytes(PUSH_PUBLIC_KEY) });
    const j = sub.toJSON();
    const res = await fetch(SB_URL + '/rest/v1/push_subs', {
      method: 'POST',
      headers: { apikey: SB_KEY, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify({ endpoint: j.endpoint, staff_no: me, name: currentName() || '', subscription: j })
    });
    if (res.ok || res.status === 409) {  // 409: this phone is already saved
      $('notifBtn').textContent = 'الإشعارات مفعلة';
      msg('notifMsg', 'تم تفعيل الإشعارات على هذا الجهاز', true);
    } else {
      msg('notifMsg', 'تعذّر حفظ الاشتراك في الخادم', false);
    }
  } catch (e) {
    msg('notifMsg', 'تعذّر تفعيل الإشعارات على هذا الجهاز', false);
  }
}

function addNote() {
  const carId = $('nCar').value, car = carById(carId), type = $('nType').value, text = $('nText').value.trim();
  if (!car) return msg('nErr', 'اختر السيارة', false);
  if (!type) return msg('nErr', 'اختر نوع الملاحظة', false);
  S.notes.push({ id: uid(), carId, type, text, by: currentName(), byEmp: currentEmp(), at: nowLocal() });
  $('nText').value = '';
  msg('nErr', 'حُفظت الملاحظة على ' + car.name, true);
  commit();
}

// Save a note written on a car's card on the month board.
function saveCardNote(carId) {
  const car = carById(carId); if (!car) return;
  const type = ($('cnType-' + carId) || {}).value || '', text = (($('cnText-' + carId) || {}).value || '').trim();
  if (!type) return msg('cnErr-' + carId, 'اختر نوع الملاحظة', false);
  S.notes.push({ id: uid(), carId, type, text, by: currentName(), byEmp: currentEmp(), at: nowLocal() });
  noteOpenCar = null;
  commit();
}

function delNote(id) {
  if (!askTwice('حذف هذه الملاحظة نهائياً؟')) return;
  S.notes = S.notes.filter(n => n.id !== id);
  commit();
}

// ---- shared storage ----
function setSync(text) { $('sync').textContent = text; }

// Number of names in a state object (used to stop an empty copy from erasing the shared list).
function nameCount(st) { return String((st && st.namesText) || '').split('\n').filter(x => x.trim()).length; }
let lastRemoteNames = -1;

function saveDb() {
  if (!dbDoc) return;
  // Safety: if this copy has no names but the shared list had names, do not overwrite it.
  if (lastRemoteNames > 0 && nameCount(S) === 0) {
    setSync('تم إيقاف الحفظ: قائمة الأسماء هنا فارغة والمشتركة فيها أسماء. أعد تحميل الصفحة');
    return;
  }
  const j = JSON.stringify(S);
  lastJson = j;
  // Keep this copy as "not yet shared" until the shared row accepts it, so a reload cannot erase it.
  try { localStorage.setItem(PENDING_KEY, j); } catch (e) {}
  Promise.resolve()
    .then(() => dbDoc.set(JSON.parse(j)))
    .then(() => {
      if (localStorage.getItem(PENDING_KEY) === j) localStorage.removeItem(PENDING_KEY);
      setSync('محفوظ ومشترك مع الفريق');
    })
    .catch(() => {
      setSync('تعذّر الحفظ المشترك، والنسخة محفوظة على هذا الجهاز');
      setTimeout(() => { if (lastJson === j) saveDb(); }, 8000);  // retry the same copy until it reaches the shared row
    });
}

function unwrap(snap) {
  if (!snap) return null;
  if (typeof snap.data === 'function') return snap.data();
  if (snap.exists === false || (typeof snap.exists === 'function' && !snap.exists())) return null;
  return snap;
}

// Shared storage on Supabase: one row (id 'main') holds the whole fleet state as JSON.
// The page reads it on start, checks its update time every 10 seconds, and writes the whole row on each save.
const SB_URL = 'https://gbeeniqvystsbkbuslmr.supabase.co';
const SB_KEY = 'sb_publishable_CCDUE26ku6YT8ykNjMSiHg_b6h-5eD0';
const SB_ROW = SB_URL + '/rest/v1/fleet_state?id=eq.main';
// Local copy of changes that have not reached the shared row yet.
const PENDING_KEY = 'fleet-pending' + (OPEN_SECTION ? ':' + OPEN_SECTION : '');
// Section code kept on this device (entered once). Used by the secure read/write functions when they exist.
const SECTION_CODE_KEY = 'fleet-section-code';
function sectionCode() { try { return localStorage.getItem(SECTION_CODE_KEY) || ''; } catch (e) { return ''; } }
async function sbRpc(name, body) {
  const res = await fetch(SB_URL + '/rest/v1/rpc/' + name, {
    method: 'POST',
    headers: { apikey: SB_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  if (!res.ok) throw new Error('rpc ' + res.status);
  return res.json();
}

// Gives the same small interface the page used before: doc().get(), doc().set(data) and doc().onSnapshot(callback).
// Owner mode: reads and writes another section through the owner functions (no polling, no fallback to the main row).
function ownerAdapter() {
  return {
    doc() {
      return {
        async get() {
          const d = await sbRpc('fleet_owner_read', { p_admin_pin: ownerPin(), p_section: OPEN_SECTION });
          return d ? { data: () => d } : null;
        },
        async set(obj) {
          const ok = await sbRpc('fleet_owner_write', { p_admin_pin: ownerPin(), p_section: OPEN_SECTION, p_data: obj });
          if (ok !== true) throw new Error('save refused');
        },
        onSnapshot() {}
      };
    }
  };
}

function sbAdapter() {
  if (OPEN_SECTION) return ownerAdapter();
  let seen = null, timer = null, cb = null;
  const getJson = async url => {
    const res = await fetch(url, { headers: { apikey: SB_KEY }, cache: 'no-store' });
    if (!res.ok) throw new Error('read ' + res.status);
    return res.json();
  };
  const tick = async () => {
    try {
      if (!cb) return;
      const [meta] = await getJson(SB_ROW + '&select=updated_at');
      if (!meta || meta.updated_at === seen) return;
      const [row] = await getJson(SB_ROW + '&select=data,updated_at');
      if (!row) return;
      seen = row.updated_at;
      cb({ data: () => row.data });
    } catch (e) {}
  };
  return {
    doc() {
      return {
        async get() {
          const code = sectionCode();
          if (code) {
            // Secure read with the section code; if it fails, the old read below is used.
            try {
              const d = await sbRpc('fleet_read', { p_section: 'main', p_code: code });
              if (d) return { data: () => d };
            } catch (e) {}
          }
          const [row] = await getJson(SB_ROW + '&select=data,updated_at');
          if (!row) return null;
          seen = row.updated_at;
          return { data: () => row.data };
        },
        async set(obj) {
          const code = sectionCode();
          if (code) {
            // Secure save with the section code; if it fails, the old save below is used.
            try {
              const ok = await sbRpc('fleet_write', { p_section: 'main', p_code: code, p_data: obj });
              if (ok === true) return;
            } catch (e) {}
          }
          const res = await fetch(SB_ROW, {
            method: 'PATCH',
            headers: { apikey: SB_KEY, 'Content-Type': 'application/json', Prefer: 'return=representation' },
            body: JSON.stringify({ data: obj, updated_at: new Date().toISOString() })
          });
          if (!res.ok) throw new Error('save ' + res.status);
          // A write that the database silently refuses returns no row; report it as a failed save.
          const rows = await res.json();
          if (!Array.isArray(rows) || rows.length === 0) throw new Error('save refused');
        },
        onSnapshot(fn) {
          cb = fn;
          clearInterval(timer);
          timer = setInterval(tick, 3000);
          startRealtime(() => tick());
        }
      };
    }
  };
}

async function initDb() {
  try {
    if (!SB_URL) { setSync('محفوظ على هذا الجهاز فقط'); return; }
    if (OPEN_SECTION) {
      $('ownerBar').style.display = '';
      $('ownerBarName').textContent = localStorage.getItem('fleet-open-section-name') || OPEN_SECTION;
    }
    // Asks for the section code once on this device. Leaving it empty keeps the current behaviour.
    if (!OPEN_SECTION && !sectionCode() && !localStorage.getItem('fleet-code-asked')) {
      localStorage.setItem('fleet-code-asked', '1');
      const typed = prompt('أدخل رمز القسم (مرة واحدة على هذا الجهاز). اتركه فارغاً إن لم يكن لديك رمز:');
      if (typed && typed.trim()) localStorage.setItem(SECTION_CODE_KEY, typed.trim());
    }
    const ns = sbAdapter();
    if (!ns) { setSync('محفوظ على هذا الجهاز فقط'); return; }
    dbDoc = ns.doc(DB_PATH);
    setSync('محفوظ ومشترك مع الفريق');
    const remote = unwrap(await dbDoc.get());
    const pending = localStorage.getItem(PENDING_KEY);
    if (pending) {
      // Unsent changes from the last visit win over the old shared copy, and are sent again now.
      S = normalize(JSON.parse(pending));
      lastRemoteNames = remote && remote.cars ? nameCount(normalize(remote)) : -1;
      lastJson = JSON.stringify(S);
      saveLocal();
      renderAll();
      saveDb();
    } else if (remote && remote.cars) {
      S = normalize(remote);
      lastRemoteNames = nameCount(S);
      lastJson = JSON.stringify(S);
      saveLocal();
      renderAll();
    } else if (hasLocal) {
      saveDb();
    }
    dbDoc.onSnapshot(s => {
      if (localStorage.getItem(PENDING_KEY)) return;  // do not replace unsent changes
      const r = unwrap(s);
      if (!r || !r.cars) return;
      const j = JSON.stringify(normalize(r));
      if (j === lastJson) return;
      S = normalize(r);
      lastRemoteNames = nameCount(S);
      lastJson = j;
      saveLocal();
      requestRender();
    });
  } catch (e) {
    setSync('محفوظ على هذا الجهاز فقط');
  }
}

// ---- event wiring ----
document.addEventListener('click', e => {
  const tab = e.target.closest('.tab');
  if (tab) { showTab(tab.dataset.tab); return; }
  // The picture window closes only when its dark background is tapped, not when a control inside it is used.
  if (e.target && e.target.id === 'picView') { $('picView').style.display = 'none'; return; }
  const b = e.target.closest('[data-act]');
  if (!b) return;
  if (isViewer(currentEmp()) && !['notifToggle', 'picOpen', 'kmOpen', 'closeMonthGate', 'noCarToday'].includes(b.dataset.act)) return;  // viewers only watch
  switch (b.dataset.act) {
    case 'notif': askNotif(); break;
    case 'createSection': createSection(); break;
    case 'loadSections': loadSections(); break;
    case 'setCode': setSectionCode(b.dataset.id); break;
    case 'openSection': openSection(b.dataset.id, b.dataset.name); break;
    case 'leaveSection': leaveSection(); break;
    case 'devReset': resetDevices(b.dataset.id); break;
    case 'genGroups': genGroups(); break;
    case 'svc': recordService(b.dataset.car); break;
    case 'svcCancel': cancelService(b.dataset.id); break;
    case 'docRead': readDocExpiry(b.dataset.car); break;
    case 'docPick': { const c = carById(b.dataset.car); if (c) { c.docExpiry = b.dataset.date; delete docCands[c.id]; msg('docMsg', 'اختير تاريخ الانتهاء: ' + b.dataset.date, true); commit(); } break; }
    case 'maintOpen': maintOpenCar = maintOpenCar === b.dataset.car ? null : b.dataset.car; renderAll(); break;
    case 'docClear': { const c = carById(b.dataset.car); if (c && askTwice('حذف هذه الصورة؟')) { c[b.dataset.dk] = ''; commit(); } break; }
    case 'svcEdit': svcEditId = b.dataset.id; renderAll(); break;
    case 'svcSave': svcSave(b.dataset.id); break;
    case 'svcReceive': svcReceived(b.dataset.id); break;
    case 'svcEditCancel': svcEditId = null; renderAll(); break;
    case 'lAdd': addLog(); break;
    case 'ret': returnLog(b.dataset.id); break;
    case 'delLog': delLog(b.dataset.id); break;
    case 'sbAdd': addRoster(); break;
    case 'sbImport': importRosterRows(); break;
    case 'sbImportExcel': importRosterExcel(); break;
    case 'logImport': importLogs(); break;
    case 'noteAdd': addNote(); break;
    case 'noteOpen': noteOpenCar = noteOpenCar === b.dataset.car ? null : b.dataset.car; renderBoard(); break;
    case 'cNoteSave': saveCardNote(b.dataset.car); break;
    case 'delNote': delNote(b.dataset.id); break;
    case 'delRoster': if (askTwice('حذف هذا السطر من المناوبة؟')) { S.roster = S.roster.filter(r => r.id !== b.dataset.id); commit(); } break;
    case 'delRosterFile': if (askTwice('حذف هذا الملف وكل أيامه من المناوبة؟')) delRosterFile(b.dataset.key); break;
    case 'toggleExempt': toggleExempt(b.dataset.name); break;
    case 'delPerson': delPerson(b.dataset.name); break;
    case 'resetPw': resetPwFor(b.dataset.name); break;
    case 'addPerson': addPerson(); break;
    case 'carInfo': carInfoOpen = carInfoOpen === b.dataset.car ? null : b.dataset.car; renderSettings(); break;
    case 'dropEmptyGroup': dropEmptyGroup(+b.dataset.gi); break;
    case 'toggleSoloRule': S.settings = Object.assign({}, S.settings || {}, { soloPm: !soloRuleOn() }); applySoloRoster(); commit(); break;
    case 'clearRoster': if (askTwice('حذف كل الأشخاص من المناوبة؟')) clearRoster(); break;
    case 'photoClear': clearPhoto(b.dataset.car); break;
    case 'login': login(); break;
    case 'pwSet': firstPwSet(); break;
    case 'addEmptyGroup': setGroupsFrom(groupsList().concat([[]])); commit(); break;
    case 'toggleGroupsLock': toggleGroupsLock(); break;
    case 'pwSelf': selfPwChange(); break;
    case 'logout': logout(); break;
    case 'monthSave': saveMonthReadings(); break;
    case 'kmOpen': hoOpenCar = recvOpenCar = null; kmOpenCar = kmOpenCar === b.dataset.car ? null : b.dataset.car; renderBoard(); break;
    case 'monthExport': exportMonthMaint(); break;
    case 'xlsx': exportBook([b.dataset.id], EXPORT_SETS[b.dataset.id] ? EXPORT_SETS[b.dataset.id].name : 'بيانات'); break;
    case 'xlsxAll': exportBook(Object.keys(EXPORT_SETS), 'قواعد-البيانات'); break;
    case 'hoOpen': kmOpenCar = recvOpenCar = null; hoOpenCar = hoOpenCar === b.dataset.car ? null : b.dataset.car; renderBoard(); break;
    case 'kmSave': saveBoardKm(b.dataset.car); break;
    case 'maintSave': saveMaint(b.dataset.car); break;
    case 'hoTo': handoverCar(b.dataset.car, b.dataset.name); break;
    case 'hoSection': handoverToSection(b.dataset.car); break;
    case 'recvOpen': kmOpenCar = hoOpenCar = null; recvOpenCar = recvOpenCar === b.dataset.car ? null : b.dataset.car; renderBoard(); break;
    case 'hoConfirm': confirmHandover(b.dataset.car); break;
    case 'hoCancel': cancelHandover(b.dataset.car); break;
    case 'emptyCar': emptyCar(b.dataset.car); break;
    case 'assignDuty': assignDutyCar(b.dataset.car, b.dataset.to); break;
    case 'hoAny': { const el = $('hoName-' + b.dataset.car); handoverCar(b.dataset.car, el ? el.value.trim() : ''); break; }
    case 'recvFrom': receiveFrom(b.dataset.car); break;
    case 'recv': receiveCar(b.dataset.car); break;
    case 'picOpen': openPic(b.dataset.car); break;
    case 'picClose': $('picView').style.display = 'none'; break;
    case 'openMonthGate': monthGateOpen = true; renderAll(); break;
    case 'closeMonthGate': monthGateOpen = false; renderAll(); break;
    case 'laterMonthGate': monthGateSnoozed = true; monthGateOpen = false; renderAll(); break;
    case 'notifToggle': if (pushOK) notifOff(); else askNotif().then(() => checkPushOK()); break;
    case 'enableNotif': askNotif().then(() => checkPushOK()); break;
    case 'hoSectionGate': copyGateKm(b.dataset.car); handoverToSection(b.dataset.car); break;
    case 'hoGate': copyGateKm(b.dataset.car); handoverCar(b.dataset.car, ($('hoGate-' + b.dataset.car) || {}).value || ''); break;
    case 'recvGate': { const mk = $('mk-' + b.dataset.car); const c0 = carById(b.dataset.car);
      receiveKm(b.dataset.car, mk ? mk.value : String(c0 ? c0.km || '' : ''), t => msg('mgateMsg', t, false)); break; }
    case 'toggleAuth': toggleAuthFor(b.dataset.id); break;
    case 'notMineCar': try { localStorage.setItem(notMineKey(b.dataset.car), '1'); } catch (e) {} renderAll(); break;
    case 'noCarToday': try { localStorage.setItem(noCarKey(), '1'); } catch (e) {} renderAll(); break;
  }
});

document.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset && t.dataset.pmcar) { togglePm(t.dataset.pmcar, t.checked); return; }
  if (t.dataset && t.dataset.docfile) { handleDocFile(t); return; }
  if (t.dataset && t.dataset.importFile) { importFromFile(t); return; }
  if (t.dataset && t.dataset.staffFile) { handleStaffFile(t); return; }
  if (t.dataset && t.dataset.section !== undefined) { setSection(t.dataset.section, t.value); return; }
  if (t.dataset && t.dataset.dmy) { handleDmy(t); return; }
  if (t.dataset && t.dataset.field && t.dataset.car) { handleCarField(t); return; }
  if (t.dataset && t.dataset.noteToggle) { const box = $(t.dataset.noteToggle); if (box) box.style.display = t.checked ? '' : 'none'; return; }
  if (t.dataset && t.dataset.grp !== undefined) { setMember(+t.dataset.grp, +t.dataset.slot, t.value); return; }
  if (t.dataset && t.dataset.photo !== undefined) { handlePhoto(t); return; }
  if (t.dataset && t.dataset.rename !== undefined) { renamePerson(t.dataset.rename, t.value); return; }
  if (t.dataset && t.dataset.emp !== undefined) { setEmp(t.dataset.emp, t.value); return; }
  if (t.dataset && t.dataset.mail !== undefined) { setMail(t.dataset.mail, t.value); return; }
  if (t.dataset && t.dataset.autin !== undefined) { setAutin(t.dataset.autin, t.value); return; }
  if (t.dataset && t.dataset.pick !== undefined) { togglePick(t.dataset.pick, t.dataset.pid, t.checked); return; }
  switch (t.id) {
    case 'namesInput': {
      // A pasted table (with e-mails or tabs) is read as the staff table; plain names are kept one per line.
      const v = t.value;
      if (/@|\t/.test(v)) { importStaffRows(v.split('\n').map(l => l.split(/\t|\s{2,}/))); break; }
      S.namesText = v; commit(); break;
    }
    case 'groupsInput': {
      const err = checkGroups(t.value);
      if (err) { msg('staffMsg', err, false); t.value = S.groupsText; break; }
      S.groupsText = t.value; commit(); break;
    }
    case 'pmStart': S.settings.pmStart = t.value; commit(); break;
    case 'pmMonths': S.settings.pmMonths = Math.min(36, Math.max(1, parseInt(t.value, 10) || 12)); commit(); break;
    case 'groupMode': S.settings.mode = t.value; commit(); break;
    case 'lCar': previewReceipt(); break;
    case 'sbCar': renderShells(); break;
  }
});

// Live preview while the receiver types the odometer or the name.
document.addEventListener('input', e => {
  if (e.target.id === 'lRecvKm') previewReceipt();
  if (e.target.id === 'lPerson') renderMonth();
});

// ---- startup ----
(function boot() {
  const local = loadLocal();
  hasLocal = !!local;
  S = local || normalize(null);
  $('sbDate').value = todayISO();
  $('lRecvAt').value = nowLocal();
  // Opened from a reminder: #km-<carId> opens that car's kilometre box, #recv-<carId> opens its card for receiving.
  const hm = location.hash.match(/^#(km|recv)-(.+)$/);
  if (hm) {
    if (hm[1] === 'recv') recvOpenCar = decodeURIComponent(hm[2]); else kmOpenCar = decodeURIComponent(hm[2]);
    history.replaceState(null, '', location.pathname);
    setTimeout(() => { const el = document.querySelector('[data-car="' + kmOpenCar.replace(/"/g, '') + '"]'); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); }, 400);
  }
  if (!('Notification' in window)) $('notifBtn').style.display = 'none';
  else if (Notification.permission === 'granted') $('notifBtn').textContent = 'الإشعارات مفعلة';
  renderAll();
  lastJson = JSON.stringify(S);
  initDb();
})();

// Excel export: every data table of the section, one file each, or all of them in one workbook with a sheet per table.
const EXPORT_SETS = {
  cars:     { name: 'الأسطول',        rows: () => S.cars || [] },
  svc:      { name: 'سجل الخدمة',     rows: () => S.svc || [] },
  logs:     { name: 'سجل الاستلام',   rows: () => S.logs || [] },
  notes:    { name: 'الملاحظات',      rows: () => S.notes || [] },
  kmLog:    { name: 'سجل العداد',     rows: () => S.kmLog || [] },
  roster:   { name: 'جدول Standby',   rows: () => S.roster || [] },
  sbGroups: { name: 'فرق Standby',    rows: () => Object.keys(S.sbGroups || {}).flatMap(id => (S.sbGroups[id] || []).map(p => ({ carId: id, person: p }))) },
  pmGroups: { name: 'مجموعات PM',     rows: () => groupsList().map((g, i) => ({ group: 'G' + (i + 1), members: g.join(' + ') })) }
};
function exportFlat(rows) {
  if (!rows.length) return [{ ملاحظة: 'لا توجد بيانات' }];
  return rows.map(o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v && typeof v === 'object' ? JSON.stringify(v) : v])));
}
// Excel export of this month's maintenance and notes (the same rows shown on the board).
function exportMonthMaint() {
  if (typeof XLSX === 'undefined') return msg('monthMsg', 'مكتبة Excel لم تُحمَّل، تأكد من الاتصال بالإنترنت ثم أعد المحاولة', false);
  const rows = monthMaintRows();
  const data = rows.map(r => { const c = carById(r.car); return { 'التاريخ': r.d, 'السيارة': c ? c.name : 'محذوفة', 'النوع': r.kind, 'العلة أو السبب': r.reason, 'بواسطة': r.by }; });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(data.length ? data : [{ 'ملاحظة': 'لا توجد صيانة أو ملاحظات هذا الشهر' }]), 'صيانة وملاحظات');
  const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = 'صيانة-وملاحظات-' + todayISO().slice(0, 7) + '.xlsx';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  msg('monthMsg', 'تم تجهيز ' + rows.length + ' سطر', true);
}

function exportBook(keys, fileName) {
  if (typeof XLSX === 'undefined') return msg('xlsxMsg', 'مكتبة Excel لم تُحمَّل، تأكد من الاتصال بالإنترنت ثم أعد المحاولة', false);
  const wb = XLSX.utils.book_new();
  keys.forEach(k => {
    const set = EXPORT_SETS[k]; if (!set) return;
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(exportFlat(set.rows())), set.name.slice(0, 31));
  });
  const bytes = XLSX.write(wb, { bookType: 'xlsx', type: 'array' });
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  const a = document.createElement('a');
  a.href = url; a.download = fileName + '-' + todayISO() + '.xlsx';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  msg('xlsxMsg', 'تم تجهيز الملف: ' + fileName, true);
}

// Refresh button: downloads the newest copies of the app files (bypassing the cache), then reloads the page.
// The shared data is read again on load, so it is current too. Saved changes are already stored.
async function refreshApp() {
  const btn = $('refreshBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'جارٍ التحديث…'; }
  try {
    const urls = Array.from(document.querySelectorAll('script[src], link[rel="stylesheet"]'))
      .map(el => el.src || el.href).filter(u => u && u.indexOf(location.origin) === 0);
    await Promise.all(urls.map(u => fetch(u, { cache: 'reload' }).catch(() => {})));
    await fetch(location.href.split('?')[0], { cache: 'reload' }).catch(() => {});
  } catch (e) {}
  location.reload();
}

// Admins and authorized people hand a car straight to today's duty person when he has not received it:
// the current custody ends now and his custody starts now, without his confirmation.
function assignDutyCar(carId, toArg) {
  const car = carById(carId); if (!car) return;
  if (!isAuthorized()) return alert('هذا الخيار للمسؤول والمصرح لهم فقط');
  let to = toArg;
  if (!to && car.type !== 'PM') { const plan = dutyFor(car, todayISO()); to = plan && plan.person; }
  if (!to) return msg('bkErr-' + carId, 'لا يوجد مناوب لهذه السيارة اليوم', false);
  if (car.type === 'PM' && !groupArrNow(car).some(n => shortName(n) === shortName(to))) return msg('bkErr-' + carId, 'اختر من أفراد فريق هذه السيارة', false);
  const open = S.logs.find(l => l.carId === carId && !l.retAt);
  if (open && shortName(open.person) === shortName(to)) return msg('bkErr-' + carId, 'السيارة عند المناوب بالفعل', false);
  if (!askTwice('تفريغ ' + car.name + (open ? ' من ' + open.person : '') + ' وتسليمها للمناوب ' + to + ' الآن؟')) return;
  const at = nowLocal(), km = +car.km || 0;
  if (open) { open.retAt = at; open.retKm = km; open.retBy = currentEmp(); open.pending = null; open.emptiedBy = currentName(); }
  S.logs.push({ id: uid(), carId, person: to, recvAt: at, recvKm: km, retAt: null, retKm: null, byEmp: currentEmp(), duty: dutyKindToday(to, carId), assignedBy: currentName() });
  boardNote = 'سُلّمت ' + car.name + ' للمناوب ' + shortName(to);
  commit();
}

// Admins and authorized people empty a car that someone holds: the current custody ends now, with the car's latest odometer.
function emptyCar(carId) {
  const car = carById(carId); if (!car) return;
  if (!isAuthorized()) return alert('هذا الخيار للمسؤول والمصرح لهم فقط');
  const open = S.logs.find(l => l.carId === carId && !l.retAt);
  if (!open) return;
  if (!askTwice('تفريغ ' + car.name + ' من مستلمها ' + open.person + ' وإنهاء حيازته الآن؟')) return;
  open.retAt = nowLocal(); open.retKm = +car.km || 0; open.retBy = currentEmp(); open.pending = null; open.emptiedBy = currentName();
  boardNote = 'فُرّغت ' + car.name + ' من ' + open.person;
  commit();
}

// Car report: type, car number, ownership expiry date (nearest first) and the section the car belongs to.
// Saved as CSV with ";" separators, which Excel in Arabic reads into separate columns.
function exportCarReport() {
  const cell = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
  const rows = S.cars.slice().sort((x, y) => (x.docExpiry || '9999-99-99').localeCompare(y.docExpiry || '9999-99-99'));
  const lines = [['نوع السيارة', 'رقم السيارة', 'تاريخ انتهاء الملكية', 'القسم'].map(cell).join(';')]
    .concat(rows.map(c => [c.type === 'PM' ? 'PM' : 'Standby', c.name || '', c.docExpiry || '', c.section || 'بدون قسم'].map(cell).join(';')));
  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a2 = document.createElement('a');
  a2.href = URL.createObjectURL(blob);
  a2.download = 'تقرير-السيارات-' + todayISO() + '.csv';
  document.body.appendChild(a2); a2.click(); a2.remove();
}

// 'فيما بعد': hides the month readings window until the page is reloaded.
// monthGateSnoozed is declared in core.js (it is read by views.js).
