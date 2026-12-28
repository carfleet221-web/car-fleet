// Rendering: alerts, fleet cards, PM schedule, standby roster, handover log, staff.

// The person's Autin ID is shown after the name in team and group lists.
const autinOf = n => (S.autinIds || {})[n] || '';
const nameTag = n => pn(n) + (autinOf(n) ? ' <span class="muted">(' + esc(autinOf(n)) + ')</span>' : '');
const groupTag = g => g.length ? g.map(n => autinOf(n) ? pn(n, autinOf(n)) : nameTag(n)).join(' + ') : '<span class="muted">فارغة</span>';

function msg(id, text, ok) {
  const el = $(id); if (!el) return;
  el.className = ok ? 'okmsg' : 'err';
  el.textContent = text;
}
function setVal(id, v) {
  const el = $(id);
  const val = v == null ? '' : String(v);
  if (el && document.activeElement !== el && el.value !== val) el.value = val;
}
function fillSelect(id, items) {
  const el = $(id); if (!el) return;
  const sig = JSON.stringify(items);
  if (el.dataset.sig === sig) return;
  const cur = el.value;
  el.innerHTML = items.map(i => `<option value="${esc(i.v)}">${esc(i.t)}</option>`).join('');
  el.dataset.sig = sig;
  if (items.some(i => i.v === cur)) el.value = cur;
}

// The admin and authorized pickers: one checkbox per staff member, with the name, the staff number and the Autin ID.
// Checked people are on the list; locked ones cannot be unchecked here.
function pickerHtml(kind, checked, locked) {
  return '<div class="tbl"><table><thead><tr><th></th><th>الاسم</th><th>الرقم الوظيفي</th><th>Autin ID</th></tr></thead><tbody>' +
    staffNameList().map(n => {
      const id = (S.empIds || {})[n] || '';
      const on = !!id && checked.includes(id);
      const off = !id || locked.includes(id);
      return `<tr><td><input type="checkbox" data-pick="${kind}" data-pid="${esc(id)}"${on ? ' checked' : ''}${off ? ' disabled' : ''} style="width:auto"></td><td>${esc(n)}</td><td>${esc(id || '—')}</td><td>${esc(autinOf(n) || '—')}</td></tr>`;
    }).join('') + '</tbody></table></div>';
}

function renderPickers() {
  const admins = S.admins || [];
  const a = $('adminPick');
  if (a) a.innerHTML = pickerHtml('admin', admins, [currentEmp()].filter(Boolean));
  const u = $('authPick');
  // Authorized people (not admins) may only add people to this list: the names already on it are locked for them.
  if (u) u.innerHTML = pickerHtml('auth', [...(S.authorized || []), ...admins], isAdmin() ? admins : [...admins, ...(S.authorized || [])]);
}

function renderShells() {
  setVal('namesInput', S.namesText);
  setVal('groupsInput', S.groupsText);
  setVal('pmStart', S.settings.pmStart);
  setVal('pmMonths', S.settings.pmMonths);
  setVal('groupMode', S.settings.mode);
  renderPickers();
  fillSelect('lCar', S.cars.map(c => ({
    v: c.id,
    t: c.name + (c.type === 'PM' ? ' (PM)' : ' (Standby)') + (S.logs.some(l => l.carId === c.id && !l.retAt) ? ' - مستلمة حالياً' : '')
  })));
  fillSelect('sbCar', [{ v: '', t: 'غير محددة' }].concat(sbCars().map(c => ({ v: c.id, t: c.name }))));
  fillSelect('nCar', S.cars.map(c => ({ v: c.id, t: c.name })));
  fillSelect('lNType', [{ v: '', t: 'اختر نوع الملاحظة' }].concat(NOTE_TYPES.map(t => ({ v: t, t }))));
  const names = new Set();
  groupsList().forEach(g => { names.add(glabel(g)); g.forEach(n => names.add(n)); });
  S.namesText.split('\n').map(x => x.trim()).filter(Boolean).forEach(n => names.add(n));
  const list = [...names];
  const dl = $('personList'), sig = list.join('|');
  if (dl.dataset.sig !== sig) {
    dl.innerHTML = list.map(n => `<option value="${esc(n)}"></option>`).join('');
    dl.dataset.sig = sig;
  }
  fillSbPeople();
}

// Suggests the people of the chosen standby car's group; a car without a group suggests everyone.
function fillSbPeople() {
  const input = $('sbPerson'), dl = $('sbPersonList');
  if (!input || !dl) return;
  const group = (S.sbGroups || {})[$('sbCar').value] || [];
  input.setAttribute('list', group.length ? 'sbPersonList' : 'personList');
  const sig = group.join('|');
  if (dl.dataset.sig !== sig) {
    dl.innerHTML = group.map(n => `<option value="${esc(n)}"></option>`).join('');
    dl.dataset.sig = sig;
  }
}

function notifyOnce(items) {
  try {
    if (nativeNotifOn()) {
      if (!nativeNotifFlag()) return;
      const key = 'fleet-notified-' + todayISO();
      const done = JSON.parse(localStorage.getItem(key) || '[]');
      const fresh = items.filter(x => done.indexOf(x.c.id) < 0);
      if (!fresh.length) return;
      const notifications = fresh.map((x, i) => {
        let h = 0; for (const ch of String(x.c.id)) h = (h * 31 + ch.charCodeAt(0)) & 0x7fffffff;
        return { id: h || (i + 1), title: 'صيانة سيارة: ' + x.c.name, body: x.st.status === 'over' ? 'تجاوزت موعد الصيانة' : 'قرب موعد الصيانة', schedule: { at: new Date(Date.now() + 1000 + i * 500) } };
      });
      Capacitor.Plugins.LocalNotifications.schedule({ notifications });
      fresh.forEach(x => done.push(x.c.id));
      localStorage.setItem(key, JSON.stringify(done));
      return;
    }
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const key = 'fleet-notified-' + todayISO();
    const done = JSON.parse(localStorage.getItem(key) || '[]');
    items.forEach(x => {
      if (done.indexOf(x.c.id) < 0) {
        new Notification('صيانة سيارة: ' + x.c.name, { body: x.st.status === 'over' ? 'تجاوزت موعد الصيانة' : 'قرب موعد الصيانة' });
        done.push(x.c.id);
      }
    });
    localStorage.setItem(key, JSON.stringify(done));
  } catch (e) {}
}

// The group that uses a car this month (PM rotation, or the standby team), and who holds it now.
// The rule "alone in a PM group = his PM car is his standby car" is on unless switched off in the roster tab.
const soloRuleOn = () => (S.settings || {}).soloPm !== false;
// First names of people who are alone in a PM group this month. They have no standby car.
function soloPmShortNames() {
  const out = new Set();
  if (!soloRuleOn()) return out;
  S.cars.filter(c => c.type === 'PM').forEach(c => { const g = groupArrNow(c); if (g.length === 1) out.add(shortName(g[0])); });
  return out;
}
function groupArrNow(car) {
  if (car.type !== 'PM') return (S.sbGroups || {})[car.id] || [];
  const pm = buildPm(), now = new Date();
  const row = pm.rows.find(r => r.d.getFullYear() === now.getFullYear() && r.d.getMonth() === now.getMonth());
  const cell = row && row.cells.find(x => x.car.id === car.id);
  return cell && cell.group >= 0 && pm.groups[cell.group] ? pm.groups[cell.group] : [];
}
function groupNow(car) {
  if (car.type !== 'PM') { const g = (S.sbGroups || {})[car.id] || []; return g.length ? glabel(g) : 'بدون فريق احتياط'; }
  const pm = buildPm(), now = new Date();
  const row = pm.rows.find(r => r.d.getFullYear() === now.getFullYear() && r.d.getMonth() === now.getMonth());
  const cell = row && row.cells.find(x => x.car.id === car.id);
  return cell && cell.group >= 0 && pm.groups[cell.group] ? glabel(pm.groups[cell.group]) : 'غير مرتبطة بمجموعة هذا الشهر';
}
function userNow(car) {
  const open = S.logs.find(l => l.carId === car.id && !l.retAt);
  return open ? open.person : 'لا أحد، السيارة في الموقف';
}

function renderAlerts() {
  const items = S.cars.map(c => ({ c, st: carStatus(c) }))
    .filter(x => x.st.status !== 'ok')
    .sort((a, b) => a.st.daysLeft - b.st.daysLeft);
  $('alertBadge').textContent = items.length ? '(' + items.length + ')' : '';
  if (!items.length) {
    $('alerts').innerHTML = '<div class="banner info">لا توجد صيانة قريبة. كل السيارات ضمن الفترة المحددة.</div>';
    return;
  }
  const level = items.some(x => x.st.status === 'over') ? 'bad' : 'warn';
  $('alerts').innerHTML = `<div class="banner ${level}"><strong>تنبيهات الصيانة (${items.length})</strong>` +
    items.map(x => {
      const s = x.st;
      const col = colorAt(S.cars.indexOf(x.c));
      const txt = s.status === 'over'
        ? 'تجاوزت موعد الصيانة، يجب إجراؤها الآن'
        : `موعدها ${fmtDate(s.nextDate)} (بعد ${fmtNum(s.daysLeft)} يوم)`;
      const open = S.logs.find(l => l.carId === x.c.id && !l.retAt);
      const holder = open ? open.person.split(/\s*[+&]\s*/).map(n => shortName(n)).join(' + ') : 'لا أحد، السيارة في الموقف';
      return `<div class="arow" style="margin-top:8px;padding:6px 10px;background:#fff;border-radius:8px;border-right:5px solid ${col}">` +
        `<b style="color:${col}">${esc(x.c.name)}</b> <span style="color:#8b0000;font-weight:700">${txt}</span> ` +
        `<span style="color:#8b0000">| المستخدم الآن: ${esc(holder)}</span></div>`;
    }).join('') + '</div>';
  notifyOnce(items);
}

function carCard(car) {
  const st = carStatus(car);
  const id = esc(car.id);
  const pill = st.status === 'over' ? '<span class="pill over">متأخرة</span>'
    : st.status === 'soon' ? '<span class="pill soon">قرب الصيانة</span>'
    : '<span class="pill ok">ضمن الفترة</span>';
  const due = st.status === 'over'
    ? '<b>متأخرة، يجب إجراء الصيانة</b>'
    : `${fmtDate(st.nextDate)} بعد <span class="num">${fmtNum(st.daysLeft)}</span> يوم (${st.reason === 'km' ? 'بسبب العداد' : 'بسبب المدة'})`;
  const field = (label, key, val, type = 'number') =>
    `<label class="f"><span>${label}</span><input type="${type}" min="0" data-field="${key}" data-car="${id}" value="${esc(val)}"></label>`;
  // The card folds: the header (name and status) stays visible; the details open on click and keep their state across redraws.
  return `<div class="card">
    <details class="fold" data-fid="${id}"${fleetOpen.has(car.id) ? ' open' : ''}>
    <summary class="car-head">${pill} <b>${esc(car.name)}</b></summary>
    <div class="details">
      مكان الصيانة: ${esc(car.maintPlace || '—')} · رقم مركز الصيانة: ${esc(car.maintPhone || '—')}<br>
      الصيانة القادمة: ${due}<br>
      المتبقي بالعداد: <span class="num">${fmtNum(st.kmLeft)}</span> كم · متوسط الاستخدام: <span class="num">${st.avg.toFixed(1)}</span> كم/يوم · موعد المدة: ${fmtDate(st.dueDate)}
    </div>
    <div class="row" style="margin-top:8px">
      <label class="f"><span>تاريخ الصيانة التي تمت</span><input type="date" id="svcDate-${id}" value="${todayISO()}"></label>
      <label class="f"><span>عداد الصيانة (كم)</span><input type="number" min="0" id="svcKm-${id}" value="${esc(car.km)}"></label>
      <label class="f"><span>الشخص الذي قام بالصيانة</span><input type="text" id="svcPerson-${id}" value="${esc(currentName())}"></label>
      <div class="shrink"><button class="btn light" data-act="svc" data-car="${id}">سجّل صيانة تمت</button></div>
    </div>
    </details>
  </div>`;
}
const fleetOpen = new Set();
document.addEventListener('toggle', e => {
  const d = e.target;
  if (!d || !d.matches || !d.matches('details.fold')) return;
  d.open ? fleetOpen.add(d.dataset.fid) : fleetOpen.delete(d.dataset.fid);
}, true);

function svcTable() {
  const rows = S.svc.slice().sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 40);
  if (!rows.length) return '<div class="muted">لا توجد صيانات مسجلة بعد.</div>';
  return '<div class="tbl"><table><thead><tr><th>التاريخ</th><th>السيارة</th><th>العداد عند الصيانة</th><th>الشخص الذي قام بالصيانة</th><th>النوع</th><th>العلة أو السبب</th><th>سجّل بواسطة</th><th>إجراء</th></tr></thead><tbody>' +
    rows.map(r => {
      const c = carById(r.carId);
      const by = esc(r.byEmp ? (nameOfEmp(r.byEmp) || r.byEmp) : '—');
      if (svcEditId === r.id) {
        const kinds = ['صيانة', 'إصلاح'].map(k => `<option${(r.kind || 'صيانة') === k ? ' selected' : ''}>${k}</option>`).join('');
        return `<tr><td><input type="date" id="se-date-${esc(r.id)}" value="${esc(r.date)}"></td><td>${esc(c ? c.name : 'محذوفة')}</td>` +
          `<td><input type="number" min="0" id="se-km-${esc(r.id)}" value="${esc(r.km)}" style="width:120px"></td>` +
          `<td><input id="se-person-${esc(r.id)}" value="${esc(r.person || '')}"></td><td><select id="se-kind-${esc(r.id)}">${kinds}</select></td>` +
          `<td><input id="se-reason-${esc(r.id)}" value="${esc(r.reason || '')}"></td><td>${by}</td>` +
          `<td><button class="btn sm" data-act="svcSave" data-id="${esc(r.id)}">حفظ</button> <button class="btn light sm" data-act="svcEditCancel">إلغاء التعديل</button></td></tr>`;
      }
      return `<tr><td>${esc(fmtDate(parseISO(r.date)))}</td><td>${esc(c ? c.name : 'محذوفة')}</td><td><span class="num">${fmtNum(r.km)}</span> كم</td><td>${esc(r.person || '—')}</td><td>${esc(r.kind || 'صيانة')}</td><td class="wrap">${esc(r.reason || '—')}</td><td>${by}</td>` +
        `<td>${r.recvAt
          ? `<b style="color:#15803d">تم الاستلام</b> <span class="muted">${esc(r.recvAt)}</span>`
          : `<button class="btn sm" data-act="svcReceive" data-id="${esc(r.id)}">تم الاستلام من الصيانة</button>`} <button class="btn light sm" data-act="svcEdit" data-id="${esc(r.id)}">تعديل</button> <button class="btn light sm" data-act="svcCancel" data-id="${esc(r.id)}">إلغاء</button></td></tr>`;
    }).join('') + '</tbody></table></div>';
}

// Cars are ordered by their number (the first number in the plate or name); cars without a number go last.
const carNum = c => { const m = /\d+/.exec(String(c.name || '')); return m ? +m[0] : Infinity; };
const sortedCars = () => S.cars.slice().sort((a, b) => carNum(a) - carNum(b) || String(a.name).localeCompare(String(b.name), 'ar'));

// Cars table: number, picture beside it, odometer, and the maintenance date set here.
function carTable(cars) {
  if (!cars.length) return '<div class="muted">لا توجد سيارات بعد.</div>';
  return '<div class="tbl"><table><thead><tr><th>رقم السيارة</th><th>ترتيب الدوران (PM)</th><th>الصورة</th><th>العداد (كم)</th><th>آخر تحديث للعداد</th><th>عداد آخر صيانة (كم)</th><th>فترة الصيانة</th><th>مكان الصيانة</th><th>رقم مركز الصيانة</th><th>موعد الصيانة</th><th>حالة الصيانة</th></tr></thead><tbody>' +
    cars.map(car => {
      const id = esc(car.id), st = carStatus(car);
      const photo = car.photo
        ? `<img src="${esc(car.photo)}" alt="" style="width:96px;height:64px;object-fit:cover;border-radius:6px;display:block;margin:0 0 4px"><button class="btn light sm" data-act="photoClear" data-car="${id}">إزالة الصورة</button>`
        : '';
      return `<tr><td class="wrap"><b>${esc(car.name)}</b><div class="muted">${car.type === 'PM' ? 'سيارة PM' : 'Standby'}</div></td>` +
        '<td>' + (car.type === 'PM' ? '<input type="number" min="1" data-field="order" data-car="' + id + '" value="' + esc(car.order == null ? '' : car.order) + '" style="width:80px">' : '<span class="muted">—</span>') + '</td>' +
        `<td>${photo}<input type="file" accept="image/*" data-photo="${id}" style="font-size:12px;margin-top:4px"></td>` +
        `<td><input type="number" min="0" data-field="km" data-car="${id}" value="${esc(car.km)}" style="width:120px"></td>` +
        `<td><div>${esc(car.kmBy || '—')}</div><div class="muted">${esc(fmtDT(car.kmAt))}</div></td>` +
        `<td><input type="number" min="0" data-field="lastSvcKm" data-car="${id}" value="${esc(car.lastSvcKm)}" style="width:120px"></td>` +
        `<td><select data-field="intervalKm" data-car="${id}">` +
        `<option value="5000"${+car.intervalKm === 5000 ? ' selected' : ''}>5000 كم</option>` +
        `<option value="10000"${+car.intervalKm === 5000 ? '' : ' selected'}>10000 كم</option></select></td>` +
        `<td><input type="text" data-field="maintPlace" data-car="${id}" value="${esc(car.maintPlace || '')}" style="width:160px"></td>` +
        `<td><input type="text" inputmode="tel" data-field="maintPhone" data-car="${id}" value="${esc(car.maintPhone || '')}" style="width:130px"></td>` +
        `<td><input type="date" data-field="maintDate" data-car="${id}" value="${esc(car.maintDate || '')}" style="width:auto">` +
        (car.maintDate ? '' : `<div class="muted" style="margin-top:4px">محسوب تلقائياً: ${fmtDate(st.dueDate)}</div>`) + `</td><td>${lightHtml(car, car.km)}</td></tr>`;
    }).join('') + '</tbody></table></div>';
}

// Latest odometer readings, newest first, each with who wrote it and where it came from.
function kmLogTable() {
  const rows = (S.kmLog || []).slice().reverse().slice(0, 40);
  if (!rows.length) return '<div class="muted">لا توجد قراءات مسجلة بعد.</div>';
  return '<div class="tbl"><table class="kmlog"><thead><tr><th>التاريخ والوقت</th><th>السيارة</th><th>العداد (كم)</th><th>كتبه</th><th>من أين</th></tr></thead><tbody>' +
    rows.map(r => {
      const c = carById(r.carId);
      return `<tr><td>${esc(fmtDT(r.at))}</td><td>${esc(c ? c.name : 'محذوفة')}</td><td><span class="num">${fmtNum(r.km)}</span></td><td>${esc(r.by || '—')}</td><td>${esc(r.how || '—')}</td></tr>`;
    }).join('') + '</tbody></table></div>';
}

// Documents of each car: expiry date, ownership picture (read automatically) and fuel-card picture.
function docsCardHtml() {
  const rows = sortedCars().map(c => {
    const id = esc(c.id);
    const days = c.docExpiry ? daysBetween(new Date(), parseISO(c.docExpiry)) : null;
    const pill = days === null ? '<span class="muted">لم يُحدد</span>'
      : days < 0 ? '<span class="pill over">منتهية</span>'
      : days <= 30 ? `<span class="pill soon">تنتهي بعد ${days} يوم</span>`
      : '<span class="pill ok">سارية</span>';
    const thumb = d => d ? `<img src="${esc(d)}" alt="" style="width:110px;height:72px;object-fit:cover;border-radius:6px;display:block;margin-bottom:4px">` : '';
    const carPic = c.photo ? `<img src="${esc(c.photo)}" alt="" style="width:110px;height:72px;object-fit:cover;border-radius:6px;display:block;margin-bottom:4px">` : '<span class="muted">بدون صورة</span>';
    return `<tr><td class="wrap"><b>${esc(c.name)}</b><div style="margin-top:6px">${carPic}<input type="file" accept="image/*" data-photo="${id}" style="font-size:12px"></div>` +
      `${c.photo ? `<div style="margin-top:4px"><button class="btn light sm" data-act="photoClear" data-car="${id}">إزالة الصورة</button></div>` : ''}</td>` +
      `<td><input type="date" data-field="docExpiry" data-car="${id}" value="${esc(c.docExpiry || '')}"><div style="margin-top:4px">${pill}</div>` +
      (docCands[c.id] ? `<div class="muted" style="margin-top:6px">اختر تاريخ الانتهاء:</div>` + docCands[c.id].map(d => `<button class="btn light sm" style="margin:2px" data-act="docPick" data-car="${id}" data-date="${esc(d)}">${esc(fmtDate(parseISO(d)))}</button>`).join('') : '') + `</td>` +
      `<td class="wrap">${thumb(c.docPhoto)}<input type="file" accept="image/*" data-docfile="${id}" data-dk="docPhoto" style="font-size:12px">` +
      `<div style="margin-top:4px"><button class="btn light sm" data-act="docRead" data-car="${id}">قراءة تاريخ الانتهاء</button> ${c.docPhoto ? `<button class="btn light sm" data-act="docClear" data-car="${id}" data-dk="docPhoto">حذف الصورة</button>` : ''}</div></td>` +
      `<td class="wrap"><select data-field="fuelCo" data-car="${id}" style="margin-bottom:6px"><option value="">— شركة التعبئة —</option>${FUEL_COS.map(x => `<option${c.fuelCo === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select><br>${thumb(c.fuelPhoto)}<input type="file" accept="image/*" data-docfile="${id}" data-dk="fuelPhoto" style="font-size:12px">` +
      `${c.fuelPhoto ? `<div style="margin-top:4px"><button class="btn light sm" data-act="docClear" data-car="${id}" data-dk="fuelPhoto">حذف الصورة</button></div>` : ''}</td></tr>`;
  }).join('');
  return '<div class="card" style="margin-top:12px"><h2>وثائق السيارات</h2>' +
    '<p class="muted" style="margin:0 0 8px">صورة الملكية تُقرأ تلقائياً ويُحدد منها تاريخ الانتهاء، ويمكن تعديله. يظهر تحذير قبل شهر من الانتهاء.</p>' +
    `<div class="tbl"><table><thead><tr><th>السيارة وصورتها</th><th>تاريخ انتهاء الملكية</th><th>صورة الملكية</th><th>صورة بطاقة التعبئة</th></tr></thead><tbody>${rows || '<tr><td colspan="4" class="muted">لا توجد سيارات</td></tr>'}</tbody></table></div>` +
    '<div id="docMsg"></div></div>';
}

// Warning for everyone: cars whose ownership expires within a month, or has expired.
function docWarnHtml() {
  const lines = sortedCars().filter(c => c.docExpiry).map(c => ({ c, days: daysBetween(new Date(), parseISO(c.docExpiry)) })).filter(x => x.days <= 30);
  if (!lines.length) return '';
  return lines.map(x => `<div class="banner ${x.days < 0 ? 'bad' : 'warn'}"><b>${esc(x.c.name)}:</b> ` +
    (x.days < 0 ? 'انتهت ملكية السيارة، يجب تجديدها فوراً' : `تنتهي ملكية السيارة بعد ${x.days} يوم (${esc(fmtDate(parseISO(x.c.docExpiry)))})`) + '</div>').join('');
}

function renderFleet() {
  const cars = sortedCars();
  $('fleetOut').innerHTML =
    (cars.some(c => !(+c.km)) ? `<div class="card" style="margin-bottom:12px"><b>عند بدء التشغيل:</b> أدخل عداد كل سيارة وعداد آخر صيانة وفترة الصيانة (5000 أو 10000 كم) ومكان الصيانة ورقم مركز الصيانة في تبويب الإعدادات.</div>` : '') +
    `<div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(min(330px,100%),1fr));margin-top:12px">${cars.map(carCard).join('')}</div>` +
    `<div class="card" style="margin-top:12px"><h2>سجل الصيانة</h2>${svcTable()}</div>` +
    `<div class="card" style="margin-top:12px"><h2>سجل قراءات العداد</h2>${kmLogTable()}</div>`;
}

// PM rotation: car c serves group (c - month) mod G, so every month the units move forward one car.
function buildPm() {
  const groups = groupsList(), cars = pmCars(), G = groups.length;
  const m0 = (S.settings.pmStart || '').match(/^(\d{4})-(\d{2})$/);
  const now = new Date();
  const start = m0 ? new Date(+m0[1], +m0[2] - 1, 1) : new Date(now.getFullYear(), now.getMonth(), 1);
  const n = Math.min(36, Math.max(1, parseInt(S.settings.pmMonths, 10) || 12));
  const rows = [];
  for (let m = 0; m < n; m++) {
    const d = new Date(start.getFullYear(), start.getMonth() + m, 1);
    // Each month the units move forward one car: the unit on car c moves to car c+1.
    const cells = cars.map((car, c) => ({ car, group: G ? (((c - m) % G) + G) % G : -1 }));
    const served = new Set(cells.filter(x => x.group >= 0).map(x => x.group));
    const waiting = [];
    for (let g = 0; g < G; g++) if (!served.has(g)) waiting.push(g);
    rows.push({ d, cells, waiting });
  }
  return { groups, cars, rows };
}

// The PM car list: tick the cars that take part in the rotation (standby cars included) and set their order.
function pmCarListHtml() {
  const sorted = S.cars.slice().sort((a, b) => { const x = rotOrder(a), y = rotOrder(b); return x === y ? 0 : (x < y ? -1 : 1); });
  const rows = sorted.map(c => {
    const on = c.type === 'PM';
    const ord = on ? `<label style="display:flex;align-items:center;gap:6px"><span class="muted">الترتيب</span><input type="number" min="1" data-field="order" data-car="${esc(c.id)}" value="${esc(c.order == null ? '' : c.order)}" style="width:80px"></label>` : '';
    return `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 0;border-bottom:1px solid var(--line)">` +
      `<label style="display:flex;align-items:center;gap:8px;flex:1 1 180px;min-width:0"><input type="checkbox" data-pmcar="${esc(c.id)}"${on ? ' checked' : ''} style="width:auto"> <b>${esc(c.name)}</b></label>` +
      `<span class="muted" style="flex:0 1 auto">${on ? 'في قائمة PM' : 'خارج القائمة (Standby)'}</span>${ord}</div>`;
  }).join('');
  return `<div class="card"><h2>سيارات قائمة PM</h2>` +
    `<p class="muted" style="margin:0 0 8px">ضع علامة على السيارات التي تدخل دورة PM، ورتّبها من 1 إلى 8. الترتيب ثابت، ويتحرك الأفراد سيارة واحدة للأمام كل شهر.</p>` +
    (rows || '<div class="muted">لا توجد سيارات</div>') + '</div>';
}

function renderPm() {
  const pm = buildPm(), G = pm.groups.length, C = pm.cars.length;
  let html = pmCarListHtml();
  if (!G) html += '<div class="banner warn">لم تُضف مجموعات بعد. اكتب أسماء الموظفين في تبويب الموظفين والمجموعات، ثم اضغط توليد المجموعات.</div>';
  if (!C) html += '<div class="banner bad">لا توجد سيارات من نوع PM. غيّر نوع السيارة من تبويب الأسطول.</div>';
  if (G && C) {
    if (G < C) html += `<div class="banner warn">عدد المجموعات (${G}) أقل من عدد سيارات PM (${C})، لذلك ستستلم بعض المجموعات أكثر من سيارة في الشهر الواحد.</div>`;
    else if (G > C) html += `<div class="banner info">عدد المجموعات (${G}) أكبر من عدد السيارات (${C})، لذلك تنتظر بعض المجموعات دورها في بعض الأشهر ثم تستلم سيارة في الأشهر التالية.</div>`;
    else html += '<div class="banner info">كل مجموعة تستلم سيارة كل شهر، وتنتقل السيارات بين المجموعات.</div>';
  }
  if (!G || !C) { $('pmOut').innerHTML = html; return; }

  const now = new Date(), curKey = now.getFullYear() * 12 + now.getMonth();
  html += '<div class="tbl"><table><thead><tr><th>الشهر</th>' +
    pm.cars.map(c => `<th>${esc(c.name)}</th>`).join('') + '<th>بدون سيارة</th></tr></thead><tbody>';
  // This month: a car still held by last month's group (no handover or receipt yet) counts for that group too.
  const curIdx = pm.rows.findIndex(r => r.d.getFullYear() * 12 + r.d.getMonth() === curKey);
  const stillWithPrev = (x, c) => {
    if (curIdx < 0) return '';
    const open = S.logs.find(l => l.carId === x.car.id && !l.retAt);
    if (!open) return '';
    const prev = (((c - (curIdx - 1)) % G) + G) % G;
    if (prev === x.group) return '';
    const who = shortName(String(open.person).split(/\s*[+&]\s*/)[0]);
    if (!pm.groups[prev].some(n => shortName(n) === who)) return '';
    return groupTag(pm.groups[prev]) + ' <span class="muted">(لم يُسلَّم بعد)</span>، ';
  };
  pm.rows.forEach(r => {
    const cur = r.d.getFullYear() * 12 + r.d.getMonth() === curKey;
    html += `<tr class="${cur ? 'cur' : ''}"><td>${esc(fmtMonth(r.d))}</td>` +
      r.cells.map((x, c) => `<td class="wrap">${x.group >= 0 ? (cur ? stillWithPrev(x, c) : '') + groupTag(pm.groups[x.group]) : '—'}</td>`).join('') +
      `<td class="wrap muted">${r.waiting.length ? r.waiting.map(g => groupTag(pm.groups[g])).join('، ') : '—'}</td></tr>`;
  });
  html += '</tbody></table></div>';

  html += '<div class="card"><h2>عدد مرات الاستلام لكل مجموعة</h2><div class="tbl" style="margin:0"><table><thead><tr><th>المجموعة</th><th>سيارات مستلمة خلال الجدول</th><th>أشهر بلا سيارة</th></tr></thead><tbody>';
  pm.groups.forEach((g, gi) => {
    let got = 0, none = 0;
    pm.rows.forEach(r => { const k = r.cells.filter(x => x.group === gi).length; got += k; if (!k) none++; });
    html += `<tr><td class="wrap">${groupTag(g)}</td><td>${got}</td><td>${none}</td></tr>`;
  });
  html += '</tbody></table></div></div>';
  $('pmOut').innerHTML = html;
}

// Each standby car's group, as a card at the top of the standby tab.
function groupsCardHtml() {
  const rows = sbCars().map(c => {
    const solo = soloPmShortNames();
    const g = ((S.sbGroups || {})[c.id] || []).filter(n => !solo.has(shortName(n)));
    return `<tr><td>${esc(c.name)}</td><td>${g.length ? g.map(nameTag).join('، ') : '<span class="muted">لم تُحدد</span>'}</td></tr>`;
  }).join('');
  return `<div class="card"><h2>مجموعة كل سيارة Standby</h2><div class="tbl"><table><thead><tr><th>السيارة</th><th>الموظفون</th></tr></thead><tbody>${rows}</tbody></table></div></div>`;
}

// The car a person's duty is recorded with: the standby car he still holds (not handed over), else his solo PM car, else his group's standby car.
function soloPmLabel(person) {
  const who = shortName(person);
  const held = S.logs.find(l => !l.retAt && shortName(String(l.person || '').split(/\s*[+&]\s*/)[0]) === who);
  if (held) { const c = S.cars.find(x => x.id === held.carId); if (c) return ' مع سيارة ' + esc(c.name); }
  if (soloRuleOn()) {
    const solo = S.cars.find(c => c.type === 'PM' && groupArrNow(c).length === 1 && shortName(groupArrNow(c)[0]) === who);
    if (solo) return ' مع سيارته <b>' + esc(solo.name) + '</b> (PM)';
  }
  const gc = S.cars.find(c => c.type !== 'PM' && ((S.sbGroups || {})[c.id] || []).some(n => shortName(n) === who));
  return gc ? ' مع سيارة مجموعته ' + esc(gc.name) : '';
}
// Month board: each day of this month, with the person, status and car for every standby car.
function monthBoardHtml() {
  const cars = sbCars();
  if (!cars.length) return '';
  const ym = todayISO().slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const days = new Date(y, m, 0).getDate();
  let body = '';
  for (let d = 1; d <= days; d++) {
    const date = ym + '-' + String(d).padStart(2, '0');
    const cells = cars.map(c => {
      const r = dutyFor(c, date);
      return r && r.kind !== 'packup' ? `<td>${pn(r.person, dutyName(r.person))} (${rosterKind(r)})</td>` : '<td class="muted">—</td>';
    }).join('');
    // Packup people of the day: every roster row marked P for this date.
    const packs = (S.roster || []).filter(r => r.date === date && r.kind === 'packup');
    const packCell = packs.length
      ? `<td>${packs.map(r => pn(r.person, dutyName(r.person)) + ' (' + rosterKind(r) + ')' + soloPmLabel(r.person)).join('، ')}</td>`
      : '<td class="muted">—</td>';
    body += `<tr class="${date === todayISO() ? 'cur' : ''}"><td>${d} / ${m}</td>${cells}${packCell}</tr>`;
  }
  return '<div class="card"><h2>جدول المناوبة لهذا الشهر</h2><div class="tbl"><table class="roster"><thead><tr><th>اليوم</th>' +
    cars.map(c => `<th>${esc(c.name)}</th>`).join('') + '<th>Packup</th></tr></thead><tbody>' + body + '</tbody></table></div></div>';
}

// Today\'s duty, shown at the top of the month board: one line per standby car, then the Packup people of the day.
function todayDutyHtml() {
  const cars = sbCars();
  if (!cars.length) return '';
  const date = todayISO();
  const [, mo, dd] = date.split('-');
  const standby = cars.map(c => {
    const r = dutyFor(c, date);
    return r && r.kind !== 'packup' ? `<div>${esc(c.name)}: ${pn(r.person, dutyName(r.person))} <span class="muted">(${rosterKind(r)})</span></div>` : '';
  }).join('');
  const packs = (S.roster || []).filter(r => r.date === date && r.kind === 'packup');
  const packLine = packs.length
    ? `<div>Packup: ${packs.map(r => pn(r.person, dutyName(r.person)) + soloPmLabel(r.person)).join('، ')}</div>`
    : '';
  const body = (standby + packLine) || '<div class="muted">لا يوجد مناوب مسجّل لليوم</div>';
  return `<div class="card"><h2>المناوبة اليوم ${Number(dd)} / ${Number(mo)}</h2>${body}</div>`;
}

function renderSb() {
  const t = todayISO();
  let html = '<div class="card"><h2>من في المناوبة اليوم</h2><div class="grid">';
  sbCars().forEach(c => {
    html += `<div class="stat"><span class="muted">${esc(c.name)}</span><b>${holderText(holderOfSb(c))}</b></div>`;
  });
  html += '</div></div>';
  html += monthBoardHtml();
  html += `<div class="row" style="margin-bottom:8px"><button class="btn light sm" data-act="toggleSoloRule">${soloRuleOn() ? 'إلغاء قاعدة الوحيد في مجموعة PM (ترجع المجموعات كالعادة)' : 'تفعيل قاعدة الوحيد في مجموعة PM'}</button></div>`;
  if ((S.rosterFiles || []).length) {
    html += '<div class="card"><h2>الملفات المستوردة</h2>' + S.rosterFiles.map(f =>
      `<div class="row" style="justify-content:space-between;align-items:center;margin:4px 0"><span>${esc(f.name)} (${esc(f.count)} يوم)</span><button class="btn light sm" data-act="delRosterFile" data-key="${esc(f.key)}">حذف</button></div>`
    ).join('') + '</div>';
  }
  const rows = S.roster.slice().sort((a, b) =>
    String(a.date).localeCompare(String(b.date)) || String(a.person).localeCompare(String(b.person)));
  if (!rows.length) {
    html += '<div class="card muted">لم تُضف المناوبات بعد. الصق الجدول في الأعلى أو أضف يدوياً.</div>';
  } else {
    html += '<div class="row" style="margin-bottom:8px"><button class="btn light sm" data-act="clearRoster">حذف كل الأشخاص من المناوبة</button></div>';
    html += '<div class="tbl sb-tbl"><table><thead><tr><th>التاريخ</th><th>الموظف</th><th>الحالة</th><th>السيارة</th><th></th></tr></thead><tbody>';
    rows.forEach(r => {
      const c = carById(r.carId);
      html += `<tr class="${r.date === t ? 'cur' : ''}"><td>${esc(fmtDate(parseISO(r.date)))}</td><td class="wrap">${pn(r.person, dutyName(r.person))}</td><td>${rosterKind(r)}</td><td>${esc(c ? c.name : 'غير محددة')}</td><td><button class="btn light sm" data-act="delRoster" data-id="${esc(r.id)}">حذف</button></td></tr>`;
    });
    html += '</tbody></table></div>';
  }
  $('sbOut').innerHTML = groupsCardHtml() + html;
}

function renderLog() {
  const rows = S.logs.slice().sort((a, b) => String(b.recvAt).localeCompare(String(a.recvAt)));
  if (!rows.length) { $('logOut').innerHTML = '<div class="card muted">لا توجد عمليات استلام مسجلة بعد.</div>'; return; }
  let h = '<div class="tbl"><table><thead><tr><th>السيارة</th><th>الشخص / المجموعة</th><th>الاستلام</th><th>عداد الاستلام</th><th>التسليم</th><th>عداد التسليم</th><th>المسافة (كم)</th><th></th></tr></thead><tbody>';
  rows.forEach(l => {
    const car = carById(l.carId);
    const id = esc(l.id);
    h += `<tr><td>${esc(car ? car.name : 'محذوفة')}</td><td class="wrap">${l.person.split(/\s*[+&]\s*/).map(x => nameTag(x.trim())).join(' + ')}${l.byEmp ? `<div class="muted">سجّل: ${esc(nameOfEmp(l.byEmp) || l.byEmp)}</div>` : ''}</td><td>${esc(fmtDT(l.recvAt))}</td><td><span class="num">${fmtNum(l.recvKm)}</span></td>`;
    if (!l.retAt) {
      h += `<td><input type="datetime-local" id="rAt-${id}" value="${nowLocal()}" style="width:auto"></td>` +
        `<td><input type="number" min="0" id="rKm-${id}" placeholder="إلزامي" style="width:110px"></td>` +
        `<td class="muted">مستلمة الآن</td><td><button class="btn sm" data-act="ret" data-id="${id}">تسليم</button></td></tr>` +
        `<tr class="notebox"><td colspan="8">` +
        `<label class="f"><span><input type="checkbox" id="rHas-${id}" data-note-toggle="rBox-${id}" style="width:auto"> توجد ملاحظة على السيارة عند التسليم</span></label>` +
        `<div id="rBox-${id}" style="display:none;margin-top:8px"><div class="row">` +
        `<label class="f"><span>نوع الملاحظة</span><select id="rType-${id}">` +
        `<option value="">اختر نوع الملاحظة</option>${NOTE_TYPES.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}</select></label>` +
        `<label class="f"><span>تفاصيل الملاحظة (إلزامية)</span><input id="rText-${id}"></label>` +
        `</div></div>` +
        `<div class="err" id="rErr-${id}"></div></td></tr>`;
    } else {
      h += `<td>${esc(fmtDT(l.retAt))}</td><td><span class="num">${fmtNum(l.retKm)}</span></td>` +
        `<td><span class="num">${fmtNum(l.retKm - l.recvKm)}</span></td>` +
        `<td><button class="btn light sm" data-act="delLog" data-id="${id}">حذف</button></td></tr>`;
    }
  });
  $('logOut').innerHTML = h + '</tbody></table></div>';
}

function renderNotes() {
  const rows = S.notes.slice().sort((a, b) => String(b.at).localeCompare(String(a.at)));
  if (!rows.length) { $('notesOut').innerHTML = '<div class="card muted">لا توجد ملاحظات على السيارات بعد.</div>'; return; }
  let h = '<div class="tbl"><table class="mini"><thead><tr><th>التاريخ</th><th>السيارة</th><th>نوع الملاحظة</th><th>التفاصيل</th><th></th></tr></thead><tbody>';
  rows.forEach(n => {
    const car = carById(n.carId);
    const id = esc(n.id);
    h += `<tr><td class="nw">${esc(fmtDate(parseISO(String(n.at).slice(0, 10))))}</td><td>${esc(car ? car.name : 'محذوفة')}</td><td>${esc(n.type)}</td><td class="wrap">${esc(n.text)}${n.by ? `<div class="muted">بواسطة: ${esc(shortName(n.by))}</div>` : ''}</td>` +
      `<td><button class="btn light sm" data-act="delNote" data-id="${id}">حذف</button></td></tr>`;
  });
  $('notesOut').innerHTML = h + '</tbody></table></div>';
}

// The name cell in the people table: edit the name here to rename the person everywhere.
function renameCell(n) {
  return `<input data-rename="${esc(n)}" value="${esc(n)}" style="width:200px">`;
}

// The staff number cell in the people table (saved when the field changes).
function empCell(n) {
  return `<td><input data-emp="${esc(n)}" value="${esc((S.empIds || {})[n] || '')}" inputmode="numeric" style="width:130px"></td>`;
}

// The section cell: links the person to one of the sections (TX, RAN, POWER, FM).
const SECTIONS = ['TX', 'RAN', 'POWER', 'FM'];
// Car sections: the staff sections plus the oil-field cars (equipped for PM use, lent to any section).
const CAR_SECTIONS = [...SECTIONS, 'المناطق النفطية'];
function secCell(n) {
  const cur = (S.empSection || {})[n] || '';
  return `<td><select data-section="${esc(n)}"><option value="">— اختر —</option>` +
    SECTIONS.map(s => `<option value="${s}"${s === cur ? ' selected' : ''}>${s}</option>`).join('') + '</select></td>';
}

// The email cell in the people table (saved when the field changes).
// Login name (Autin ID) of a person: edited here, used at sign-in.
function autinCell(n) {
  return `<td><input data-autin="${esc(n)}" value="${esc(autinOf(n))}" dir="ltr" style="width:150px"></td>`;
}
function mailCell(n) {
  return `<td><input type="email" data-mail="${esc(n)}" value="${esc(emailOf(n))}" dir="ltr" style="width:230px"></td>`;
}

// Group editor: pick a person in any slot to move them there; below, each person with their group.
function staffEditor(g) {
  const names = [];
  const add = n => { if (n && !names.includes(n)) names.push(n); };
  S.namesText.split('\n').map(x => x.trim()).forEach(add);
  g.forEach(m => m.forEach(add));
  const opts = sel => '<option value="">— فارغ —</option>' +
    names.map(n => `<option value="${esc(n)}"${n === sel ? ' selected' : ''}>${esc(n)}</option>`).join('');
  const where = {};
  g.forEach((m, gi) => m.forEach(n => { where[n] = gi; }));
  const frozen = groupsFrozen(), frz = frozen ? ' disabled' : '';
  const lockBtn = frozen
    ? '<button class="btn" data-act="toggleGroupsLock">فتح المجموعات والأسماء للتعديل</button> <span class="muted">مجمدة الآن</span>'
    : '<button class="btn light" data-act="toggleGroupsLock">تجميد المجموعات والأسماء</button>';
  let h = '<h2 style="margin-top:14px">تعديل الأفراد داخل المجموعات</h2>' +
    '<p class="muted" style="margin:0 0 8px">اختر فرداً في أي خانة لنقله إلى تلك المجموعة. الفرد يكون في مجموعة واحدة فقط، ولا تبقى المجموعة فارغة.</p><div class="row" style="margin-bottom:8px"><div class="shrink"><button class="btn light" data-act="addEmptyGroup"${frz}>إضافة مجموعة فارغة</button> ${lockBtn}</div></div>' +
    '<div class="tbl"><table><thead><tr><th>المجموعة</th><th>الفرد الأول</th><th>الفرد الثاني</th></tr></thead><tbody>' +
    g.map((m, gi) => `<tr><td>G${gi + 1}${m.length ? '' : ` <button class="btn light sm" data-act="dropEmptyGroup" data-gi="${gi}"${frz}>إلغاء المجموعة الفارغة</button>`}</td>` +
      `<td><select data-grp="${gi}" data-slot="0"${frz}>${opts(m[0])}</select></td>` +
      `<td><select data-grp="${gi}" data-slot="1"${frz}>${opts(m[1])}</select></td></tr>`).join('') +
    '</tbody></table></div>';
  const ex = S.exempt || [];
  const free = names.filter(n => where[n] === undefined && !ex.includes(n));
  if (free.length) h += `<div class="banner warn" style="margin-top:8px">بدون مجموعة: ${free.map(n => esc(n)).join('، ')}</div>`;
  const actCell = n => `<td><button class="btn light sm" data-act="toggleExempt" data-name="${esc(n)}">${ex.includes(n) ? 'إلغاء الإعفاء' : 'معفى من المهام'}</button> <button class="btn light sm" data-act="resetPw" data-name="${esc(n)}">تغيير الرقم السري</button> <button class="btn light sm" data-act="delPerson" data-name="${esc(n)}">حذف</button></td>`;
  h += '<h2 style="margin-top:14px">الأشخاص والمجموعة المشارك فيها</h2><div class="tbl"><table class="stafftbl"><thead><tr><th>الاسم</th><th>المجموعة</th><th>القسم</th><th>الرقم الوظيفي</th><th>Autin ID</th><th>البريد الإلكتروني</th><th>الإجراءات</th></tr></thead><tbody>' +
    names.map(n => {
      if (ex.includes(n)) return `<tr><td>${renameCell(n)}</td><td><span style="color:#b45309;font-weight:700">معفى من المهام</span></td>${secCell(n)}${empCell(n)}${autinCell(n)}${mailCell(n)}${actCell(n)}</tr>`;
      if (where[n] === undefined) return `<tr><td>${renameCell(n)}</td><td class="muted">بدون مجموعة</td>${secCell(n)}${empCell(n)}${autinCell(n)}${mailCell(n)}${actCell(n)}</tr>`;
      const partner = g[where[n]].filter(x => x !== n);
      return `<tr><td>${renameCell(n)}</td><td>G${where[n] + 1}${partner.length ? ' مع ' + partner.map(nameTag).join(' + ') : ' (فرد)'}</td>${secCell(n)}${empCell(n)}${autinCell(n)}${mailCell(n)}${actCell(n)}</tr>`;
    }).join('') + '</tbody></table></div>' +
    '<h2 style="margin-top:14px">استيراد قائمة الموظفين من ملف (يستبدل القائمة)</h2>' +
    '<p class="muted" style="margin:0 0 8px">ملف Excel أو CSV: في كل سطر الرقم الوظيفي والاسم والبريد (بأي ترتيب). بعد الاستيراد اضغط توليد المجموعات.</p>' +
    '<div class="xlsx-row" style="margin-bottom:12px"><span class="muted">ملف Excel أو CSV</span><label class="btn light xlsx-btn" title="استيراد ملف Excel" aria-label="استيراد ملف Excel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2h9l5 5v15H6z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M14 2v5h5M9 12l6 8M15 12l-6 8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><input type="file" accept=".xlsx,.xls,.csv" hidden data-staff-file="1"></label></div>' +
    '<h2 style="margin-top:14px">إضافة موظف</h2><div class="row" style="gap:8px;flex-wrap:wrap;align-items:flex-end">' +
    '<label class="f"><span>الاسم</span><input id="newPersonName"></label>' +
    '<label class="f"><span>الرقم الوظيفي</span><input id="newPersonNo" inputmode="numeric"></label>' +
    '<label class="f"><span>Autin ID</span><input id="newPersonAutin" dir="ltr"></label>' +
    '<div class="shrink"><button class="btn" data-act="addPerson">إضافة الموظف</button></div></div>';
  return h;
}

function renderStaff() {
  const g = groupsList();
  const people = g.reduce((n, x) => n + x.length, 0);
  $('staffOut').innerHTML = `<div class="muted" style="margin-top:8px">عدد المجموعات: <b>${g.length}</b> · عدد الأشخاص داخل المجموعات: <b>${people}</b></div>` + staffEditor(g);
}

// Light and remaining kilometres for one car at a given odometer reading.
function lightHtml(car, km) {
  const L = carLight(car, km);
  const left = L.left >= 0 ? 'المتبقي ' + fmtNum(L.left) + ' كم' : 'تجاوزت الفترة بـ ' + fmtNum(-L.left) + ' كم';
  return `<span style="color:${L.color};font-weight:bold">${L.icon} ${L.pct.toFixed(1)}%</span>` +
    `<div class="muted">${left}</div>`;
}

// The cars of the current month, one per group, with the light of each car.
// The row of the group that the typed person belongs to is highlighted.
function renderMonth() {
  const out = $('monthOut');
  const pm = buildPm(), now = new Date(), curKey = now.getFullYear() * 12 + now.getMonth();
  const row = pm.rows.find(r => r.d.getFullYear() * 12 + r.d.getMonth() === curKey);
  if (!pm.groups.length || !pm.cars.length || !row) { out.innerHTML = ''; return; }
  const who = ($('lPerson').value || '').trim();
  let h = `<div class="card"><h2>السيارات لشهر ${esc(fmtMonth(row.d))} حسب المجموعة</h2>` +
    '<div class="tbl"><table><thead><tr><th>المجموعة</th><th>السيارة</th><th>حالة الصيانة</th></tr></thead><tbody>';
  pm.groups.forEach((g, gi) => {
    const cell = row.cells.find(x => x.group === gi);
    const mine = !!who && (glabel(g) === who || g.indexOf(who) >= 0);
    h += `<tr class="${mine ? 'cur' : ''}"><td class="wrap">${groupTag(g)}</td>` +
      (cell ? `<td>${esc(cell.car.name)}</td><td>${lightHtml(cell.car, cell.car.km)}</td>`
            : '<td colspan="2" class="muted">بدون سيارة هذا الشهر</td>') + '</tr>';
  });
  out.innerHTML = h + '</tbody></table></div></div>';
}

// Shows the light the receipt would give for the chosen car and the typed odometer.
function previewReceipt() {
  const car = carById($('lCar').value), raw = $('lRecvKm').value, km = Number(normDigits(raw));
  $('lLight').innerHTML = car && raw !== '' && isFinite(km) ? lightHtml(car, km) : '';
  renderMonth();
}

// Shows who is signed in on this device, or the number prompt when nobody is.
function renderWho() {
  const name = currentName();
  $('whoami').innerHTML = name ? `مسجّل: ${esc(name)} <button class="btn light sm" data-act="logout">تغيير</button>` : '';
  $('gate').style.display = name ? 'none' : 'flex';
  const ai = $('autinInput');
  if (ai && !name && !ai.value) { try { const sv = localStorage.getItem('fleet-autin') || ''; if (/^\d+$/.test(sv)) ai.value = sv; } catch (e) {} }
  if (name && !$('lPerson').value.trim()) $('lPerson').value = name;
}

// The board's odometer form: one car at a time, opened by tapping the car it belongs to.
let kmOpenCar = null;
let noteOpenCar = null;
let carInfoOpen = null;  // car whose data is open in settings  // car whose note form is open on the month board
let maintOpenCar = null;
// The handover panel open on a car card (only one at a time).
let hoOpenCar = null;
let recvOpenCar = null;
// True when the open receipt belongs to the signed-in person, alone or as part of their group.
const holdsCar = open => {
  const me = currentName();
  if (!me) return false;
  return String(open.person || '').split(/\s*[+&]\s*/).map(x => x.trim()).includes(me);
};

// Admins are the staff numbers in S.admins. Until that list is set, every signed-in person sees all tabs.
// Admin: the owner, and the authorized people. Everyone else is a plain user.
function isAdmin() {
  const me = currentEmp();
  return isOwner(me) || (S.authorized || []).includes(me);
}

// Authorized people are the admins and the people on the authorized list.
function isAuthorized() {
  return isAdmin() || (S.authorized || []).includes(currentEmp());
}

// Everyone else sees the month board only. The admin-only parts of the settings tab are hidden from the authorized.
function applyRoles() {
  const admin = isAdmin(), auth = isAuthorized();
  document.body.classList.toggle('viewer', isViewer(currentEmp()));
  document.querySelectorAll('.tab').forEach(b => { const t = b.dataset.tab; b.style.display = (t === 'board' || auth) ? '' : 'none'; });
  document.querySelectorAll('[data-admin]').forEach(el => { el.style.display = admin ? '' : 'none'; });
  document.querySelectorAll('[data-auth]').forEach(el => { el.style.display = auth ? '' : 'none'; });
  const cur = document.querySelector('.tab[aria-selected="true"]');
  if (!auth && (!cur || cur.dataset.tab !== 'board')) showTab('board');
}

// The board's note after an action; shown once, on the next draw of the board.
let boardNote = '';

// Cars that belong to the signed-in person this month: his group's PM car, a standby car of his group, or a car he holds.
function myCarIds(pm, row) {
  const me = currentName(), ids = new Set();
  if (!me) return ids;
  if (row) row.cells.forEach(x => { if (pm.groups[x.group] && pm.groups[x.group].includes(me)) ids.add(x.car.id); });
  Object.keys(S.sbGroups || {}).forEach(id => { if ((S.sbGroups[id] || []).includes(me)) ids.add(id); });
  S.logs.forEach(l => { if (!l.retAt && holdsCar(l)) ids.add(l.carId); });
  return ids;
}

// The people a holder can hand the car to: the group that handed the car to him, and his groupmates.
function handoverNames(car, open) {
  const me = currentName(), names = [];
  const add = n => { n = String(n || '').trim(); if (n && n !== me && !names.includes(n)) names.push(n); };
  const prev = S.logs
    .filter(l => l.carId === car.id && l.retAt && String(l.recvAt) < String(open.recvAt))
    .sort((a, b) => String(b.recvAt).localeCompare(String(a.recvAt)))[0];
  if (prev) String(prev.person).split(/\s*[+&]\s*/).forEach(add);
  const pool = car.type === 'PM'
    ? (groupsList().find(g => g.includes(me)) || [])
    : ((S.sbGroups || {})[car.id] || []);
  if (pool.includes(me)) pool.forEach(add);
  return names;
}

// The odometer typed in a car's panel; blank means the reading the car already has.
function panelKm(car) {
  const el = $('bk-' + car.id), raw = el ? el.value : '';
  if (raw === '') return { km: +car.km || 0 };
  const km = Number(normDigits(raw));
  if (!isFinite(km) || km < 0) return { err: 'اكتب العداد بالكيلومتر' };
  if (km < (+car.km || 0)) return { err: 'العداد أقل من آخر عداد مسجل (' + fmtNum(car.km) + ' كم)' };
  return { km };
}

// The odometer alone, for anyone signed in: the reading is saved under the name of the person who typed it.
function kmOnlyPanel(car) {
  const id = esc(car.id);
  return `<div style="width:100%;border-top:1px solid var(--line);margin-top:8px;padding-top:10px;text-align:right">
    <div class="muted">آخر عداد مسجل: <b>${fmtNum(car.km)} كم</b></div>
    <div class="row" style="align-items:flex-end">
      <label class="f"><span>إدخال الكيلومتر</span><input type="number" min="0" inputmode="numeric" id="bk-${id}" value="${esc(car.km || '')}" style="width:150px"></label>
      <div class="shrink"><button class="btn" data-act="kmSave" data-car="${id}">حفظ العداد</button></div>
    </div>
    <div class="row" style="align-items:flex-end;margin-top:6px"><label class="f"><span>آخر كيلومتر صيانة</span><input type="number" min="0" inputmode="numeric" id="sk-${id}" value="${esc(car.lastSvcKm || '')}" style="width:150px"></label></div>
    <div class="row" style="align-items:flex-end;margin-top:6px"><label class="f"><span>كيلومتر الصيانة القادم</span><input type="number" min="0" inputmode="numeric" id="nk-${id}" value="${esc(car.nextSvcKm || autoNextSvc(car) || '')}" style="width:150px"></label></div>
    <div class="err" id="bkErr-${id}"></div>
  </div>`;
}

// The receiver's panel while a handover waits for him: he types his own odometer and confirms.
function handoverConfirmPanel(car, open) {
  const id = esc(car.id);
  return `<div style="width:100%;border-top:1px solid var(--line);margin-top:8px;padding-top:10px;text-align:right">
    <div><b>تسليم من ${esc(open.person)}</b> بعداد ${fmtNum(open.pending.km)} كم</div>
    <div class="row" style="align-items:flex-end">
      <label class="f"><span>عداد الاستلام الآن (كم)</span><input type="number" min="0" inputmode="numeric" id="bk-${id}" style="width:150px"></label>
      <div class="shrink"><button class="btn" data-act="hoConfirm" data-car="${id}">استلمت السيارة</button></div>
    </div>
    <div class="err" id="bkErr-${id}"></div>
  </div>`;
}

// The odometer and maintenance panel, opened by the "كتابة الكيلومتر" button on a car card.
// The maintenance or repair form: any signed-in person can record it for any car of the fleet.
function maintBlockHtml(car) {
  const id = esc(car.id);
  return `
    <div style="margin-top:12px"><b>صيانة أو إصلاح</b></div>
    <div class="muted">العداد عند الصيانة يُحسب تلقائياً: آخر عداد مسجل <b>${fmtNum(car.km)} كم</b></div>
    <div class="muted">عداد الصيانة القادمة: ${autoNextSvc(car) !== null ? `<b>${fmtNum(autoNextSvc(car))} كم</b>` : 'غير محدد (أدخل آخر صيانة وفترتها في الإعدادات)'}</div>
    <div class="muted">كم مضى بدون صيانة: ${(+car.lastSvcKm || 0) > 0 ? `<b>${fmtNum(Math.max(0, (+car.km || 0) - (+car.lastSvcKm || 0)))} كم</b>` : '—'}</div>
    <div class="row" style="align-items:flex-end">
      <label class="f"><span>النوع</span><select id="mKind-${id}" style="width:auto"><option value="صيانة">صيانة</option><option value="إصلاح">إصلاح</option></select></label>
      <label class="f"><span>العلة أو سبب الصيانة</span><input id="mReason-${id}"></label>
      <label class="f"><span>الشخص الذي أوصل السيارة</span><select id="mPersonSel-${id}"><option value="">— اختر من قائمة الموظفين —</option>${staffNameList().map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select><input id="mPersonTxt-${id}" placeholder="أو اكتب اسماً من خارج القسم" style="margin-top:4px"></label>
      <label class="f"><span>تاريخ الصيانة أو الإصلاح</span><input type="date" id="bsvcDate-${id}" value="${todayISO()}"></label>
      <div class="shrink"><button class="btn" data-act="maintSave" data-car="${id}">سجّل</button></div>
    </div>
    <div class="muted" style="margin-top:4px">مقدم التسجيل: ${esc(currentName() || '—')}</div>
    <div class="err" id="bkErr-${id}"></div>
  `;
}
function maintPanel(car) {
  return `<div style="width:100%;border-top:1px solid var(--line);margin-top:8px;padding-top:10px;text-align:right">${maintBlockHtml(car)}</div>`;
}

// The receive panel: whoever takes a car types its odometer and confirms. A car handed back to the section has no holder, so anyone can take it.
function recvPanel(car, open) {
  const id = esc(car.id);
  const note = open ? `<div>تستلم السيارة من <b>${esc(open.person)}</b></div>` : '<div>السيارة مسلَّمة للقسم، ويمكنك استلامها الآن</div>';
  return `<div style="width:100%;border-top:1px solid var(--line);margin-top:8px;padding-top:10px;text-align:right">
    ${note}
    <div class="row" style="align-items:flex-end">
      <label class="f"><span>عداد الاستلام الآن (كم)</span><input type="number" min="0" inputmode="numeric" id="bk-${id}" value="${esc(car.km || '')}" style="width:150px"></label>
      <div class="shrink"><button class="btn" data-act="${open ? 'recvFrom' : 'recv'}" data-car="${id}">تأكيد الاستلام</button></div>
    </div>
    <div class="err" id="bkErr-${id}"></div>
  </div>`;
}

function carPanel(car, open) {
  const id = esc(car.id);
  return `<div style="width:100%;border-top:1px solid var(--line);margin-top:8px;padding-top:10px;text-align:right">
    <div class="muted">آخر عداد مسجل: <b>${fmtNum(car.km)} كم</b></div>
    <div class="row" style="align-items:flex-end">
      <label class="f"><span>إدخال الكيلومتر</span><input type="number" min="0" inputmode="numeric" id="bk-${id}" value="${esc(car.km || '')}" style="width:150px"></label>
      <div class="shrink"><button class="btn" data-act="kmSave" data-car="${id}">حفظ العداد</button></div>
    </div>
    <div class="row" style="align-items:flex-end;margin-top:6px"><label class="f"><span>آخر كيلومتر صيانة</span><input type="number" min="0" inputmode="numeric" id="sk-${id}" value="${esc(car.lastSvcKm || '')}" style="width:150px"></label></div>
    <div class="row" style="align-items:flex-end;margin-top:6px"><label class="f"><span>كيلومتر الصيانة القادم</span><input type="number" min="0" inputmode="numeric" id="nk-${id}" value="${esc(car.nextSvcKm || autoNextSvc(car) || '')}" style="width:150px"></label></div>
    ${maintBlockHtml(car)}
  </div>`;
}

// The handover panel, opened by the "تسليم" button on a car card when the signed-in person holds the car.
function handoverPanel(car, open) {
  const id = esc(car.id);
  const names = handoverNames(car, open);
  const list = names.length
    ? names.map(n => `<button class="btn light" data-act="hoTo" data-car="${id}" data-name="${esc(n)}">${nameTag(n)}</button>`).join(' ')
    : '<div class="muted">لا يوجد أفراد في مجموعتك أو المجموعة التي سلّمتك السيارة.</div>';
  return `<div style="width:100%;border-top:1px solid var(--line);margin-top:8px;padding-top:10px;text-align:right">
    <div><b>تسليم السيارة</b></div>
    <div class="row" style="align-items:flex-end;margin-top:6px"><label class="f"><span>إدخال الكيلومتر</span><input type="number" min="0" inputmode="numeric" id="bk-${id}" value="${esc(car.km || '')}" style="width:150px"></label></div>
    <div style="margin-top:6px">${list}</div>
    <div style="margin-top:8px"><button class="btn light" data-act="hoSection" data-car="${id}">تسليم للقسم (بدون اختيار موظف)</button></div>
    <div class="row" style="align-items:flex-end;margin-top:8px"><label class="f"><span>تسليم إلى موظف</span><select id="hoName-${id}"><option value="">— اختر الموظف —</option>${staffNameList().filter(n => n !== currentName()).map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('')}</select></label><div class="shrink"><button class="btn light" data-act="hoAny" data-car="${id}">تسليم</button></div></div>
    <div class="err" id="bkErr-${id}"></div>
  </div>`;
}

// Each group and standby car gets its own colour on the board, so they are easy to tell apart at a glance.
const PALETTE = ['#1f6f5c', '#2563eb', '#9333ea', '#db2777', '#ea580c', '#0891b2', '#65a30d', '#ca8a04', '#4f46e5', '#be123c', '#0d9488', '#7c3aed'];
const colorAt = i => PALETTE[((i % PALETTE.length) + PALETTE.length) % PALETTE.length];

// Short names for the board: first name only, so every group fits on one screen. Full names stay in settings.
const shortName = n => String(n || '').trim().split(/\s+/)[0] || '';
// Names of the standby vehicles by their section.
const SB_ROLE = { TX: 'TX Standby vehicle', RAN: 'RAN Standby vehicle', POWER: 'Power Standby vehicle' };
const shortGroup = g => g.map(n => autinOf(n) || shortName(n)).join(' + ');

// Who is on standby duty for a car on a day: a roster row for that car, or a row without a car for a person in its group.
// The standby car stays with whoever received it until he hands it over.
// Returns the holder and his status today (from the roster), or null when nobody holds it.
function holderOfSb(car) {
  const open = S.logs.find(l => l.carId === car.id && !l.retAt);
  if (!open) return null;
  const name = open.person.split(/\s*[+&]\s*/)[0].trim();
  // The duty saved when he received the car stays with it until he hands it over; older records fall back to today's roster.
  if (open.duty) return { person: name, kind: open.duty };
  const row = (S.roster || []).find(r => r.date === todayISO() && shortName(r.person) === shortName(name) && (!r.carId || r.carId === car.id));
  return { person: name, kind: row ? row.kind || 'standby' : null };
}
// Duty lines show the login name (Autin ID) when it is known, else the first name.
const dutyName = n => autinOf(n) || shortName(n);
const holderText = h => h ? pn(h.person, dutyName(h.person)) + (h.kind ? ' (' + rosterKind({ kind: h.kind }) + ')' : '') : 'فارغة';

function dutyFor(car, date) {
  const grp = (S.sbGroups || {})[car.id] || [];
  const rs = (S.roster || []).filter(r => r.date === date && (r.carId === car.id || (!r.carId && grp.includes(r.person))));
  const found = rs.find(r => r.kind !== 'packup') || rs[0];
  if (found) return found;
  // A PM car whose group is one person all month is that person's standby car.
  const solo = soloRuleOn() && car.type === 'PM' && groupArrNow(car).length === 1 ? groupArrNow(car)[0] : null;
  return solo ? { id: 'solo-' + car.id, date, person: solo, carId: car.id, kind: 'standby', virtual: true } : null;
}
// Standby (S) or Packup (P); rows saved before this change count as standby.
// The person's roster row for today (Standby or Packup, taken from the duty table). A Standby row wins when he has one.
function rosterRowOf(person) {
  const who = shortName(person);
  const rows = (S.roster || []).filter(r => r.date === todayISO() && shortName(r.person) === who);
  return rows.find(r => r.kind !== 'packup') || rows[0] || null;
}
const rosterKind = r => { const p = !!r && r.kind === 'packup'; return `<span style="color:${p ? '#c2410c' : '#1d4ed8'};font-weight:700">${p ? 'Packup' : 'Standby'}</span>`; };

// One car as the board shows it: photo, name, the maintenance light with its progress bar, the holder, and the odometer status.
// Fuel companies for the fuel card (the name is shown as a coloured badge).
const FUEL_COS = ['شل', 'المها', 'نفط عمان', 'أخرى'];
const FUEL_COLORS = { 'شل': '#dd1d21', 'المها': '#1b6e3b', 'نفط عمان': '#0b4f9c', 'أخرى': '#555' };
// True when the holder belongs to the car's own group (PM group or Standby group).
function holderFromOwnGroup(car, open) {
  const own = groupArrNow(car).map(n => shortName(n));
  return String(open.person || '').split(/\s*[+&]\s*/).map(x => shortName(x.trim())).some(n => own.includes(n));
}
function carBlock(car, mine) {
  const L = carLight(car, car.km);
  const left = L.left >= 0 ? 'المتبقي ' + fmtNum(L.left) + ' كم' : 'تجاوزت الفترة بـ ' + fmtNum(-L.left) + ' كم';
  const open = S.logs.find(l => l.carId === car.id && !l.retAt);
  const holder = open
    ? `<div class="holder-line">المستلم: <b>${open.person.split(/\s*[+&]\s*/).map(x => pn(x, shortName(x))).join(' + ')}</b></div>`
    + (open.pending ? `<div class="cc-line" style="color:#b45309">بانتظار تأكيد ${esc(shortName(open.pending.to))}</div>` : '')
    + (!open.pending && !holdsCar(open) && !holderFromOwnGroup(car, open) && !open.duty && !dutyKindToday(String(open.person).split(/\s*[+&]\s*/)[0], car.id) ? `<div class="cc-line" style="color:#b91c1c;font-weight:700">السيارة في عهدة ${esc(open.person)}، يحتاج تسليمها للقسم أو لشخص معين</div>` : '')
    : '<div class="holder-line" style="color:#b91c1c;font-weight:700">متاحة في المكتب، غير مستلمة حالياً</div>';
  // Today's Packup people from this car's group (roster names are matched by first name).
  const grpNames = groupArrNow(car).map(n => shortName(n));
  const packRows = (S.roster || []).filter(r => r.date === todayISO() && r.kind === 'packup' && grpNames.includes(shortName(r.person)));
  const packLine = packRows.length
    ? `<div class="cc-line">${packRows.map(r => '<span style="color:#c2410c;font-weight:700">Packup</span>: ' + pn(r.person, dutyName(r.person))).join('، ')}</div>`
    : '';
  const photo = car.photo
    ? `<img src="${esc(car.photo)}" alt="">`
    : `<img src="logos/omantel.png" alt="عمانتل" style="width:100%;height:100%;object-fit:contain;background:#fff">`;
  // Ownership: valid until a date, or expired since a date; the same line shows on the car's card.
  const docDays = car.docExpiry ? daysBetween(new Date(), parseISO(car.docExpiry)) : null;
  const docDate = car.docExpiry ? esc(fmtDate(parseISO(car.docExpiry))) : '';
  // Colours: valid = dark green; within 60 days = orange; expired or within a month = dark red.
  const docLine = docDays === null ? ''
    : docDays < 0 ? `<div class="cc-line" style="color:#8b0000;font-weight:bold">ملكية السيارة منتهية منذ ${-docDays} يوم، وتاريخ الانتهاء ${docDate}</div>`
    : docDays <= 30 ? `<div class="cc-line" style="color:#8b0000;font-weight:bold">ملكية السيارة تنتهي بعد ${docDays} يوم (${docDate})</div>`
    : docDays <= 60 ? `<div class="cc-line" style="color:#ef6c00;font-weight:bold">ملكية سيارة قاربت على الانتهاء، صالحة حتى تاريخ ${docDate} (بقي ${docDays} يوم)</div>`
    : `<div class="cc-line" style="color:#1b5e20;font-weight:bold">ملكية سيارة صالحة حتى تاريخ ${docDate}</div>`;
  // Maintenance: km left before the next service (warning from 300 km), or km passed beyond it, by level.
  const svcLeft = carLight(car, car.km).left;
  const svcBase = (+car.lastSvcKm || 0) > 0 && (+car.intervalKm || 0) > 0;
  const maintLine = !svcBase ? '' : svcLeft > 300 ? ''
    : svcLeft > 0 ? `<div class="cc-line" style="color:${svcLeft <= 150 ? '#c62828' : svcLeft <= 200 ? '#ef6c00' : '#b45309'};font-weight:bold">بقي ${fmtNum(svcLeft)} كم للصيانة</div>`
    : `<div class="cc-line" style="color:${-svcLeft >= 300 ? '#6a1b9a' : -svcLeft >= 200 ? '#c62828' : -svcLeft >= 100 ? '#ef6c00' : '#b45309'};font-weight:bold">تم تجاوز مدة صيانة السيارة: تجاوز ${fmtNum(-svcLeft)} كم</div>`;
  // Fuel card of any company, as a picture on the car's card.
  // Company logos (sent by the user) are shown instead of the name badge where a logo file exists.
  const FUEL_LOGOS = { 'شل': 'logos/shell.webp', 'المها': 'logos/almaha.webp', 'نفط عمان': 'logos/omanoil.webp' };
  const fuelBadge = car.fuelCo && FUEL_LOGOS[car.fuelCo] ? `<img src="${FUEL_LOGOS[car.fuelCo]}" alt="${esc(car.fuelCo)}" style="height:44px;vertical-align:middle">` : car.fuelCo ? `<span style="display:inline-block;padding:2px 10px;border-radius:999px;background:${FUEL_COLORS[car.fuelCo] || '#555'};color:#fff;font-weight:700;font-size:13px">${esc(car.fuelCo)}</span>` : '';
  const fuelLine = fuelBadge ? `<div class="cc-line"><span class="muted">بطاقة التعبئة:</span> ${fuelBadge}</div>` : '';
  // The car's own notes, newest first (the latest 5 are shown on the card).
  const carNotes = (S.notes || []).filter(n => n.carId === car.id).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  const notesLine = carNotes.length
    ? `<div class="cc-line"><span class="muted">ملاحظات السيارة (${fmtNum(carNotes.length)}):</span>` +
      carNotes.slice(0, 5).map(n => `<div style="margin-top:3px;font-size:13px">• <b>${esc(n.type || 'ملاحظة')}</b>: ${esc(n.text || '—')} <span class="muted">(${esc(String(n.at || '').slice(0, 10))})</span></div>`).join('') +
      (carNotes.length > 5 ? `<div class="muted" style="font-size:12px">وغيرها ${fmtNum(carNotes.length - 5)} ملاحظة في تبويب اللوحة الرئيسية</div>` : '') + '</div>'
    : '';
  // Add a note to this car from its card (same rules as the notes card).
  const noteOpen = noteOpenCar === car.id;
  const noteBtn = `<button class="btn light sm" style="margin-top:6px" data-act="noteOpen" data-car="${esc(car.id)}">${noteOpen ? 'إخفاء الملاحظة' : 'إضافة ملاحظة'}</button>`;
  const noteForm = noteOpen
    ? `<div style="margin-top:6px;display:grid;gap:6px">` +
      `<select id="cnType-${esc(car.id)}"><option value="">اختر نوع الملاحظة</option>${NOTE_TYPES.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}</select>` +
      `<input id="cnText-${esc(car.id)}" placeholder="تفاصيل الملاحظة (اختياري)">` +
      `<button class="btn sm" data-act="cNoteSave" data-car="${esc(car.id)}">حفظ الملاحظة</button>` +
      `<div class="err" id="cnErr-${esc(car.id)}"></div></div>`
    : '';
  const reading = docLine + maintLine + fuelLine + notesLine + noteBtn + noteForm + (monthReadingDone(car)
    ? `<div class="cc-line muted">قراءة كيلومتر بتاريخ (${esc(String((((S.kmLog || []).filter(r => r.carId === car.id && String(r.at).slice(0, 7) === monthKey())).pop() || {}).at || '').slice(0, 10))}) : <span class="num" style="color:#1565c0;font-size:18px;font-weight:bold">${esc(String(car.km))}</span></div>`
    : '<div class="cc-line" style="color:#c62828;font-weight:bold">لم يُكتب عداد هذا الشهر</div>');
  const toConfirm = !!open && !!open.pending && open.pending.to === currentName();
  const iHold = !!open && holdsCar(open), pendingNow = iHold && !!open.pending;
  const canRecv = !!currentName() && !iHold && !toConfirm && !open;  // a car held by someone must be handed over first
  const canHo = !!currentName() && iHold && !pendingNow;
  const kmForm = toConfirm ? handoverConfirmPanel(car, open) : (canHo && hoOpenCar === car.id ? handoverPanel(car, open) : (canRecv && recvOpenCar === car.id ? recvPanel(car, open) : (maintOpenCar === car.id ? maintPanel(car) : (kmOpenCar !== car.id ? '' : (mine ? carPanel(car, open) : kmOnlyPanel(car))))));
  let dutyLine = '';
  if (car.type !== 'PM') {
    const grp = (S.sbGroups || {})[car.id] || [];
    // Today's duty comes from the roster; the car is only with him once he has received it.
    const hold = holderOfSb(car), plan = dutyFor(car, todayISO());
    const notHere = !!plan && (!hold || shortName(hold.person) !== shortName(plan.person));
    const dutyShown = notHere
      ? `<b>${pn(plan.person, dutyName(plan.person))} (${rosterKind(rosterRowOf(plan.person) || plan)})</b> <span style="color:#b91c1c;font-weight:700">— السيارة الآن ${hold ? 'مع ' + pn(hold.person, dutyName(hold.person)) : 'غير مستلمة من أحد'}</span>`
      : `<b>${holderText(hold)}</b>`;
    dutyLine = `<div class="duty-line">المناوب اليوم: ${dutyShown}</div>` +
      `<div class="cc-line muted">الفريق: ${grp.length} أفراد</div>`;
  }
  else {
    // A PM car held by one person all month is his standby car: he is Standby unless the roster says Packup.
    const g = soloRuleOn() ? groupArrNow(car) : [];
    if (g.length === 1) {
      const row = (S.roster || []).find(r => r.date === todayISO() && shortName(r.person) === shortName(g[0]));
      dutyLine = `<div class="duty-line">المناوب اليوم: <b>${pn(g[0], dutyName(g[0]))} (${rosterKind(row || { kind: 'standby' })})</b></div>`;
    }
  }
  // A PM car of a group of two or more: show today's duty of its members (Standby or Packup) from the roster.
  if (car.type === 'PM' && !dutyLine) {
    const gm = groupArrNow(car);
    const rows = (S.roster || []).filter(r => r.date === todayISO() && gm.some(n => shortName(n) === shortName(r.person)));
    dutyLine = rows.length
      ? `<div class="duty-line">المناوب اليوم: ${rows.map(r => pn(r.person, autinOf(r.person) || shortName(r.person)) + ' (' + rosterKind(r) + ')').join('، ')}</div>`
      : '<div class="duty-line muted">المناوب اليوم: لا يوجد في الجدول</div>';
  }
  // Authorized people: a car not yet with its duty person (Standby: today's duty; PM: any member of its group) can be handed straight to him.
  const dutyCands = car.type !== 'PM' ? (() => { const p = dutyFor(car, todayISO()); return p ? [p.person] : []; })() : groupArrNow(car);
  const heldBy = open ? String(open.person).split(/\s*[+&]\s*/).map(shortName) : [];
  const dutyBtns = dutyCands.filter(n => !heldBy.includes(shortName(n)));
  const dis = 'disabled style="opacity:.45"';
  const act = currentName()
    ? `<button class="btn light sm" data-act="kmOpen" data-car="${esc(car.id)}">${kmOpenCar === car.id ? 'إخفاء' : 'إدخال الكيلومتر'}</button>`
      + `<button class="btn light sm" data-act="maintOpen" data-car="${esc(car.id)}">${maintOpenCar === car.id ? 'إخفاء الصيانة' : 'صيانة أو إصلاح'}</button>`
      + (canRecv ? `<button class="btn sm" data-act="recvOpen" data-car="${esc(car.id)}">استلام</button>` : `<button class="btn sm" ${dis}>استلام</button>`)
      + (isAuthorized() ? dutyBtns.map(n => `<button class="btn light sm" data-act="assignDuty" data-car="${esc(car.id)}" data-to="${esc(n)}" title="للمسؤول والمصرح لهم: تفريغ السيارة وتسليمها لهذا الشخص الآن">تفريغ وتسليم لـ ${esc(shortName(n))}</button>`).join('') : '')
      + (!!open && isAuthorized() ? `<button class="btn light sm" data-act="emptyCar" data-car="${esc(car.id)}" title="للمسؤول والمصرح لهم: إنهاء حيازة السيارة الحالية">تفريغ السيارة</button>` : '')
      + (pendingNow ? `<button class="btn light sm" data-act="hoCancel" data-car="${esc(car.id)}">إلغاء التسليم</button>`
        : canHo ? `<button class="btn sm" data-act="hoOpen" data-car="${esc(car.id)}">${hoOpenCar === car.id ? 'إخفاء التسليم' : 'تسليم'}</button>` : `<button class="btn sm" ${dis}>تسليم</button>`)
    : '';
  return `<div class="cc-photo" data-act="picOpen" data-car="${esc(car.id)}" title="اضغط لعرض الصورة والرقم">${photo}</div>
    <div class="gr-main">
      <div class="cc-name">${esc(car.name)} <span class="muted" style="font-size:13px;font-weight:400">${car.type === 'PM' ? 'PM' : 'Standby'}</span></div>
      <div><span class="cc-pill" style="border-color:${L.color};color:${L.color}">${L.icon} ${L.pct.toFixed(0)}%</span></div>
      <div class="cc-bar"><i style="width:${Math.min(100, Math.max(0, L.pct)).toFixed(0)}%;background:${L.color}"></i></div>
      <div class="cc-line muted">${left}</div>
    </div>
    <div class="gr-info">${dutyLine}${holder}${packLine}${reading}</div>
    <div class="gr-act">${act}</div>
    ${kmForm ? `<div class="gr-form">${kmForm}</div>` : ''}`;
}

// The main board: a summary strip, then each group with its car this month, then the standby cars.
function renderBoard() {
  const out = $('boardOut');
  if (!out) return;
  const now = new Date(), curKey = now.getFullYear() * 12 + now.getMonth();
  const pm = buildPm();
  const row = pm.rows.find(r => r.d.getFullYear() * 12 + r.d.getMonth() === curKey);
  const held = S.logs.filter(l => !l.retAt && holdsCar(l)).map(l => carById(l.carId)).filter(Boolean);
  const mineIds = myCarIds(pm, row);
  const sb = sbCars();
  const pmShown = row ? row.cells.map(x => x.car) : [];
  const all = pmShown.concat(sb);
  const due = all.filter(c => carStatus(c).status !== 'ok').length;
  const note = boardNote ? `<div class="banner info">${esc(boardNote)}</div>` : '';
  boardNote = '';
  // "My" card: the signed-in person's group, car this month, standby duty and held cars, without searching.
  const me = currentName();
  let mineCard = '';
  if (!me) {
    mineCard = '<div class="banner info">سجّل رقمك الوظيفي لتظهر هنا مجموعتك وسيارتك مباشرة.</div>';
  } else {
    const gi = pm.groups.findIndex(g => g.includes(me));
    const myCell = row && gi >= 0 ? row.cells.find(x => x.group === gi) : null;
    const myGroup = gi >= 0 ? `<b>${esc(shortGroup(pm.groups[gi]))}</b>` : '<span class="muted">غير موجود في أي مجموعة</span>';
    const myPm = myCell ? (() => { const L = carLight(myCell.car, myCell.car.km); return `<b>${esc(myCell.car.name)}</b> <span style="color:${L.color};font-weight:bold">${L.icon} ${L.pct.toFixed(0)}%</span> <span class="muted">المتبقي ${fmtNum(Math.max(0, L.left))} كم</span>`; })() : '<span class="muted">لا توجد سيارة PM لك هذا الشهر</span>';
    const mySb = sbCars().filter(c => ((S.sbGroups || {})[c.id] || []).includes(me) || (dutyFor(c, todayISO()) || {}).person === me);
    const mySbText = mySb.length ? mySb.map(c => `<b>${esc(c.name)}</b>`).join('، ') : '<span class="muted">لا توجد</span>';
    const myHeld = held.filter(c => S.logs.some(l => l.carId === c.id && !l.retAt && holdsCar(l) && String(l.person).includes(me)));
    const heldText = myHeld.length ? myHeld.map(c => `<b>${esc(c.name)}</b>`).join('، ') : '<span class="muted">لا توجد سيارة مستلمة منك</span>';
    mineCard = `<div class="mine-card"><div class="mine-title">أهلاً بك الأستاذ ${esc(me)}${(S.titles || {})[currentEmp()] ? "، " + esc(S.titles[currentEmp()]) : ""}</div>` +
      `<div class="mine-grid">` +
      `<div><span class="muted">مجموعتي</span><div>${myGroup}</div></div>` +
      `<div><span class="muted">سيارة PM هذا الشهر</span><div>${myPm}</div></div>` +
      `<div><span class="muted">المناوبة الاحتياطية</span><div>${mySbText}</div></div>` +
      `<div><span class="muted">السيارة المستلمة مني</span><div>${heldText}</div></div>` +
      `</div></div>`;
  }
  let h = note + mineCard + (held.length ? `<div class="banner info">السيارة المستلمة منك أو من مجموعتك: <b>${held.map(c => esc(c.name)).join('، ')}</b>. اضغط على السيارة لكتابة عدادها.</div>` : '') +
    `<div class="sum-strip">` +
    `<div class="sum-tile" style="border-top:4px solid ${colorAt(0)}"><b style="color:${colorAt(0)}">${fmtNum(pm.groups.length)}</b><span>المجموعات</span></div>` +
    `<div class="sum-tile" style="border-top:4px solid ${colorAt(1)}"><b style="color:${colorAt(1)}">${fmtNum(pmShown.length)}</b><span>PM</span></div>` +
    `<div class="sum-tile" style="border-top:4px solid ${colorAt(2)}"><b style="color:${colorAt(2)}">${fmtNum(sb.length)}</b><span>احتياط</span></div>` +
    `<div class="sum-tile" style="border-top:4px solid ${due ? 'var(--bad)' : 'var(--ok)'}"><b style="color:${due ? 'var(--bad)' : 'var(--ok)'}">${fmtNum(due)}</b><span>تحتاج صيانة</span></div>` +
    `<div class="sum-tile" style="border-top:4px solid ${colorAt(3)}"><b style="color:${colorAt(3)}">${fmtNum(held.length)}</b><span>مستلمة</span></div>` +
    `</div>` +
    `<div class="card"><h2>لوحة شهر ${esc(fmtMonth(now))}</h2>` +
    '<p class="muted" style="margin:0 0 10px">الإضاءة: 🟢 حتى 50% من فترة الصيانة · 🟠 من 51% إلى 80% · 🔴 من 81% إلى 100% · 😠 بعد 100%</p>';
  if (row && pm.groups.length) {
    h += '<div class="gr-list">';
    pm.groups.forEach((g, gi) => {
      const cell = row.cells.find(x => x.group === gi);
      const isMine = !!me && g.includes(me);
      const gc = colorAt(gi);
      h += `<div class="gr-row${isMine || (cell && mineIds.has(cell.car.id)) ? ' mine' : ''}" style="border-right:6px solid ${gc}"><div class="gr-label" style="background:${gc}22;color:${gc}">${esc(shortGroup(g))}</div>` +
        (cell ? carBlock(cell.car, mineIds.has(cell.car.id)) : '<div class="muted" style="grid-column:2/-1">بدون سيارة هذا الشهر</div>') + '</div>';
    });
    h += '</div>';
  } else {
    h += '<div class="muted">لم تُضف المجموعات بعد.</div>';
  }
  h += '</div>';
  if (sb.length) {
    h += '<h2 style="margin-top:14px">السيارات الاحتياطية (Standby)</h2><div class="gr-list">' +
      sb.map((c, si) => { const sc = colorAt(si + 4); return `<div class="gr-row" style="border-right:6px solid ${sc}"><div class="gr-label" style="background:${sc}22;color:${sc}">${SB_ROLE[c.section] || 'احتياط ' + (si + 1)}</div>${carBlock(c, mineIds.has(c.id))}</div>`; }).join('') + '</div>';
  }
  // Oil-field vehicles: their own section on the month board (they can be lent to any section).
  const oil = sortedCars().filter(c => c.section === 'المناطق النفطية');
  if (oil.length) {
    h += '<h2 style="margin-top:14px">مركبة المناطق النفطية</h2><div class="gr-list">' +
      oil.map((c, oi) => { const oc = colorAt(oi + 8); return `<div class="gr-row" style="border-right:6px solid ${oc}"><div class="gr-label" style="background:${oc}22;color:${oc}">مركبة ${oi + 1}</div>${carBlock(c, mineIds.has(c.id))}</div>`; }).join('') + '</div>';
  }
  out.innerHTML = todayDutyHtml() + h;
  const mm = $('monthMaintOut'); if (mm) mm.innerHTML = monthMaintHtml();
}

// This month's maintenance and repairs, each with its reason, and the car notes of the month.
function monthMaintRows() {
  const ym = todayISO().slice(0, 7);
  const rows = [];
  S.svc.filter(r => String(r.date || '').slice(0, 7) === ym).forEach(r => rows.push({ d: String(r.date), car: r.carId, kind: 'صيانة' + (r.kind ? ' - ' + r.kind : ''), reason: r.reason || '—', by: r.person || '—', svcId: r.id }));
  S.notes.filter(n => String(n.at || '').slice(0, 7) === ym).forEach(n => rows.push({ d: String(n.at).slice(0, 10), car: n.carId, kind: n.type || 'ملاحظة', reason: n.text || '—', by: n.by || '—' }));
  return rows.sort((a, b) => b.d.localeCompare(a.d));
}
function monthMaintHtml() {
  const rows = monthMaintRows();
  const head = '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px"><h2 style="margin:0">صيانة وملاحظات هذا الشهر</h2><button class="btn light sm" data-act="monthExport">تصدير Excel</button></div>';
  if (!rows.length) return '<div class="card">' + head + '<div class="muted">لا توجد صيانة أو ملاحظات هذا الشهر.</div><div id="monthMsg"></div></div>';
  return '<div class="card">' + head +
    '<div class="tbl"><table class="mini"><thead><tr><th>التاريخ</th><th>السيارة</th><th>النوع</th><th>العلة أو السبب</th><th>بواسطة</th><th>إجراء</th></tr></thead><tbody>' +
    rows.map(r => { const c = carById(r.car); return `<tr><td class="nw">${esc(fmtDate(parseISO(r.d)))}</td><td>${esc(c ? c.name : 'محذوفة')}</td><td>${esc(r.kind.split(' - ')[0])}</td><td class="wrap">${esc(r.reason)}</td><td>${esc(shortName(r.by))}</td><td>${r.svcId ? `<button class="btn light sm" data-act="svcCancel" data-id="${esc(r.svcId)}">إلغاء</button>` : ''}</td></tr>`; }).join('') +
    '</tbody></table></div><div id="monthMsg"></div></div>';
}

// At the start of each month every car's odometer must be written before the app opens for a signed-in person.
// Set by the settings button. The form is not forced open, so it never locks the app.
let monthGateOpen = false;

// Shown to every signed-in person until this month's readings, next maintenance km and photos are complete.
// The cars the signed-in person must still set up: only the ones their group or standby team uses. Shown until set up once.
function gateCars() {
  const pm = buildPm(), now = new Date();
  const row = pm.rows.find(r => r.d.getFullYear() === now.getFullYear() && r.d.getMonth() === now.getMonth());
  const ids = myCarIds(pm, row);
  return S.cars.filter(c => !carSetupDone(c) && ids.has(c.id) && !notMineToday(c.id));
}

// "ليست معي": a car that is not with me today is left out of my list for today (stored on this device).
const notMineKey = id => 'fleet-notmine-' + todayISO() + '-' + currentName() + '-' + id;
function notMineToday(id) { try { return localStorage.getItem(notMineKey(id)) === '1'; } catch (e) { return false; } }

// The next maintenance km is calculated from the last maintenance km plus the interval, once that last one is recorded.
// The next maintenance km: the value typed or saved in the km panel, else last maintenance km plus the interval.
function autoNextSvc(c) { if ((+c.nextSvcKm || 0) > 0) return +c.nextSvcKm; const last = +c.lastSvcKm || 0, iv = +c.intervalKm || 0; return last > 0 && iv > 0 ? last + iv : null; }

// A person who has no car right now can dismiss the gate for today (stored on this device).
const noCarKey = () => 'fleet-nocar-' + todayISO() + '-' + currentName();
function noCarToday() {
  try { return !!currentName() && localStorage.getItem(noCarKey()) === '1'; } catch (e) { return false; }
}

function renderMonthGate() {
  const gate = $('mgate');
  if (!gate) return;
  const cars = gateCars();
  const required = !!currentName() && cars.length > 0 && !noCarToday() && !monthGateSnoozed;
  const open = !!currentName() && (required || monthGateOpen);
  gate.style.display = open ? 'flex' : 'none';
  const closeBtn = $('mgateClose');
  if (closeBtn) closeBtn.style.display = required ? 'none' : '';
  if (!open) return;
  const sig = cars.map(c => c.id + (c.photo ? 'p' : '') + (monthReadingDone(c) ? 'r' : '') + (S.logs.some(l => l.carId === c.id && !l.retAt) ? 'o' : '')).join('|') + '@' + monthKey();
  const out = $('mgateOut');
  if (out.dataset.sig === sig) return;  // keep what is typed while the list is unchanged
  // Rebuild, but keep anything already typed in the fields.
  const kept = {};
  out.querySelectorAll('input').forEach(i => { kept[i.id] = i.value; });
  out.dataset.sig = sig;
  out.innerHTML = cars.length ? cars.map(c => {
    const id = esc(c.id);
    const km = monthReadingDone(c)
      ? `<div class="muted">العداد هذا الشهر: <span class="num">${fmtNum(c.km)}</span> كم ✓</div>`
      : `<label class="f"><span>العداد الحالي (كم)</span><input type="number" min="0" id="mk-${id}" inputmode="numeric" value="${esc(kept['mk-' + c.id] || '')}"></label>`;
    const photo = c.photo
      ? `<div class="muted" style="margin:4px 0">الصورة موجودة ✓</div>`
      : `<label class="f"><span>صورة السيارة</span><input type="file" accept="image/*" data-photo="${id}"></label>`;
    const open = S.logs.find(l => l.carId === c.id && !l.retAt);
    const mine = !!open && holdsCar(open);
    const recvBtn = open ? '' : ` <button class="btn light sm" data-act="recvGate" data-car="${id}">استلام</button>`;
    const hoOpts = staffNameList().filter(n => n !== currentName()).map(n => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    const hoBox = mine && !open.pending
      ? `<div class="row" style="align-items:flex-end;margin-top:6px"><div class="shrink"><button class="btn light sm" data-act="hoSectionGate" data-car="${id}">تسليم للقسم</button></div><label class="f"><span>تسليم إلى موظف</span><select id="hoGate-${id}"><option value="">— اختر —</option>${hoOpts}</select></label><div class="shrink"><button class="btn light sm" data-act="hoGate" data-car="${id}">تسليم</button></div></div>`
      : '';
    // The hidden field carries the car's odometer into the board's handover and receipt rules; the monthly reading is copied into it on use.
    return `<div style="border-top:1px solid var(--line);padding:10px 0"><div><b>${esc(c.name)}</b> <span class="muted">${c.type === 'PM' ? 'PM' : 'Standby'}</span> <button class="btn light sm" data-act="notMineCar" data-car="${id}">ليست معي</button>${recvBtn}</div>${km}${photo}${hoBox}<input type="hidden" id="bk-${id}" value="${esc(c.km || '')}"><div class="err" id="bkErr-${id}"></div></div>`;
  }).join('') : '<div class="okmsg">كل عدادات هذا الشهر وصورها مكتوبة.</div>';
}

// The cars' settings table lives in the settings tab.
// Settings: each car is a closed row (photo, number, section). Tapping it opens its editable data; tapping again closes it.
function renderSettings() {
  const out = $('carsCfgOut'); if (!out) return;
  const cars = sortedCars();
  out.innerHTML = cars.map(c => {
    const open = carInfoOpen === c.id, id = esc(c.id);
    const thumb = c.photo
      ? `<img src="${esc(c.photo)}" alt="" style="width:44px;height:30px;object-fit:cover;border-radius:5px;flex:none">`
      : `<img src="logos/omantel.png" alt="" style="width:44px;height:30px;object-fit:contain;background:#fff;border-radius:5px;flex:none">`;
    const head = `<button class="btn light" data-act="carInfo" data-car="${id}" style="width:100%;display:flex;align-items:center;gap:10px;justify-content:space-between;text-align:right">` +
      thumb + (open ? '<span style="flex:1"></span>' : `<span style="flex:1;font-size:15px"><b>${esc(c.name)}</b> <span class="muted">· ${esc(c.section || 'بدون قسم')}</span></span>`) + `<span>${open ? '▲' : '▼'}</span></button>`;
    const field = (label, key, val, type = 'number') =>
      `<label class="f"><span>${label}</span><input type="${type}" min="0" data-field="${key}" data-car="${id}" value="${esc(val)}"></label>`;
    const body = open ? `<div class="grid" style="margin-top:10px">` +
      `<label class="f"><span>الاسم أو رقم اللوحة</span><input type="text" data-field="name" data-car="${id}" value="${esc(c.name)}"></label>` +
      `<label class="f"><span>النوع</span><select data-field="type" data-car="${id}"><option value="PM"${c.type === 'PM' ? ' selected' : ''}>PM</option><option value="SB"${c.type !== 'PM' ? ' selected' : ''}>Standby</option></select></label>` +
      `<label class="f"><span>القسم</span><select data-field="section" data-car="${id}"><option value="">— اختر —</option>${CAR_SECTIONS.map(x => `<option value="${x}"${c.section === x ? ' selected' : ''}>${x}</option>`).join('')}</select></label>` +
      field('العداد الحالي (كم)', 'km', c.km) +
      field('آخر صيانة عند (كم)', 'lastSvcKm', c.lastSvcKm) +
      field('تاريخ آخر صيانة', 'lastSvcDate', c.lastSvcDate, 'date') +
      field('تاريخ تغيير البطارية', 'batteryDate', c.batteryDate, 'date') +
      field('تاريخ تغيير الإطارات', 'tireDate', c.tireDate, 'date') +
      field('تاريخ تغيير المساحات', 'wiperDate', c.wiperDate, 'date') +
      field('فترة الصيانة (كم)', 'intervalKm', c.intervalKm) +
      field('فترة الصيانة (أيام)', 'intervalDays', periodDays(c)) +
      field('التنبيه قبل (كم)', 'alertKm', c.alertKm) +
      field('التنبيه قبل (أيام)', 'alertDays', c.alertDays) +
      `<label class="f"><span>تاريخ انتهاء الملكية</span><input type="date" data-field="docExpiry" data-car="${id}" value="${esc(c.docExpiry || '')}"></label>` +
      `<label class="f"><span>شركة التعبئة</span><select data-field="fuelCo" data-car="${id}"><option value="">— اختر —</option>${FUEL_COS.map(x => `<option${c.fuelCo === x ? ' selected' : ''}>${esc(x)}</option>`).join('')}</select></label>` +
      `<div style="grid-column:1/-1"><button class="btn light sm" data-act="docRead" data-car="${id}">قراءة تاريخ الانتهاء من صورة الملكية</button>` +
      (docCands[c.id] ? ' ' + docCands[c.id].map(d => `<button class="btn light sm" style="margin:2px" data-act="docPick" data-car="${id}" data-date="${esc(d)}">${esc(fmtDate(parseISO(d)))}</button>`).join('') : '') +
      `<div class="err" id="docMsg"></div></div>` +
      `<div class="f"><span>صورة السيارة</span>${c.photo ? `<img src="${esc(c.photo)}" alt="" style="width:110px;height:72px;object-fit:cover;border-radius:6px;display:block;margin-bottom:4px">` : ''}<input type="file" accept="image/*" data-photo="${id}" style="font-size:13px"></div>` +
      `<div class="f"><span>صورة الملكية</span>${c.docPhoto ? `<img src="${esc(c.docPhoto)}" alt="" style="width:110px;height:72px;object-fit:cover;border-radius:6px;display:block;margin-bottom:4px"><button class="btn light sm" data-act="docClear" data-car="${id}" data-dk="docPhoto">حذف الصورة</button>` : ''}<input type="file" accept="image/*" data-docfile="${id}" data-dk="docPhoto" style="font-size:13px"></div>` +
      `<div class="f"><span>بطاقة التعبئة</span>${c.fuelPhoto ? `<img src="${esc(c.fuelPhoto)}" alt="" style="width:110px;height:72px;object-fit:cover;border-radius:6px;display:block;margin-bottom:4px"><button class="btn light sm" data-act="docClear" data-car="${id}" data-dk="fuelPhoto">حذف الصورة</button>` : ''}<input type="file" accept="image/*" data-docfile="${id}" data-dk="fuelPhoto" style="font-size:13px"></div>` +
      `</div>` : '';
    return `<div class="card" style="margin-bottom:8px;padding:10px">${head}${body}</div>`;
  }).join('') || '<div class="muted">لا توجد سيارات بعد.</div>';
}

// Admin card: how many devices each person has registered, and a button to reset them.
function renderDevices() {
  const out = $('devOut');
  if (!out) return;
  const names = staffNameList();
  if (!names.length) { out.innerHTML = ''; return; }
  out.innerHTML = '<div class="tbl"><table><thead><tr><th>الاسم</th><th>الأجهزة المسجلة</th><th></th></tr></thead><tbody>' +
    names.map(n => {
      const id = (S.empIds || {})[n] || '';
      const list = myDevices(id), owner = isOwner(id), max = owner ? 'غير محدود' : ((S.authorized || []).includes(id) ? 2 : 1);
      const authed = (S.authorized || []).includes(id);
      const ownerBtn = owner ? ' <span class="muted">المالك</span>'
        : (id && isOwner(currentEmp()) ? ` <button class="btn light sm" data-act="toggleAuth" data-id="${esc(id)}">${authed ? 'إلغاء التخويل' : 'تخويل'}</button>` : (authed ? ' <span class="muted">مخوَّل</span>' : ''));
      return `<tr><td>${esc(n)}</td><td>${list.length} من ${max}</td><td>${id && list.length ? `<button class="btn light sm" data-act="devReset" data-id="${esc(id)}">إعادة تعيين</button>` : ''}${ownerBtn}</td></tr>`;
    }).join('') + '</tbody></table></div>';
}

// Notifications are required: this phone must hold a push subscription before the app is used.
let pushOK = false;
async function checkPushOK() {
  if (nativeNotifOn()) { pushOK = nativeNotifFlag(); renderNotifGate(); return; }
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window) || Notification.permission !== 'granted') {
      pushOK = false;
    } else {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      pushOK = !!sub;
    }
  } catch (e) { pushOK = false; }
  renderNotifGate();
}
function renderNotifGate() {
  const wrap = $('notifToggleWrap'), t = $('notifToggle');
  if (wrap) wrap.style.display = currentName() ? '' : 'none';
  if (!t) return;
  // Off: a red button asks for it. On: a normal button turns it off. The app stays usable either way.
  t.textContent = pushOK ? 'إيقاف الإشعارات' : 'يجب تفعيل الإشعارات';
  t.style.background = pushOK ? '' : '#dc2626';
  t.style.borderColor = pushOK ? '' : '#dc2626';
  t.style.color = pushOK ? '' : '#fff';
}

function renderAll() {
  if (typeof syncNewSecTab === 'function') syncNewSecTab();
  renderShells();
  renderDevices();
  renderAlerts();
  renderFleet();
  renderPm();
  renderSb();
  renderLog();
  renderMonth();
  renderNotes();
  renderStaff();
  renderWho();
  renderBoard();
  checkPushOK();
  renderMonthGate();
  renderSettings();
  applyRoles();
}
