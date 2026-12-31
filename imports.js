// Excel / pasted-table importers for every section.
// Rows can be tab-, |-, ;- or comma-separated. A header row is skipped automatically.

function splitRow(line) {
  if (line.indexOf('\t') >= 0) return line.split('\t').map(x => x.trim());
  if (line.indexOf('|') >= 0) return line.split('|').map(x => x.trim());
  if (line.indexOf(';') >= 0) return line.split(';').map(x => x.trim());
  return line.split(/[,،]/).map(x => x.trim());
}
function isHeaderRow(r) {
  const t = r.join(' ');
  return /اسم|السيارة|التاريخ|النوع|المجموعة|الشخص|الموظف|عداد|وقت|المسافة|name|date|car|type|km/i.test(t)
    && !/\d{4}-\d|\d{1,2}\/\d{1,2}/.test(t);
}
function readTable(text) {
  const lines = normDigits(text || '').split('\n').map(x => x.replace(/\r$/, '')).filter(x => x.trim() !== '');
  let rows = lines.map(splitRow).filter(r => r.some(c => c !== ''));
  if (rows.length && isHeaderRow(rows[0])) rows = rows.slice(1);
  return rows;
}

// Excel stores dates as day serials (days since 1899-12-30); the fraction is the time of day.
function excelParts(n) {
  const d = new Date(Math.round((Math.floor(n) - 25569) * 86400000));
  const mins = Math.round((n - Math.floor(n)) * 1440);
  return {
    date: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()),
    time: pad(Math.floor(mins / 60) % 24) + ':' + pad(mins % 60)
  };
}
// Returns {date:'YYYY-MM-DD', time:'HH:MM'} or null.
function parseAny(raw) {
  const s = normDigits(raw).trim();
  if (!s) return null;
  const parts = s.split(/[ T]+/);
  if (/^\d+(\.\d+)?$/.test(parts[0]) && +parts[0] > 20000 && +parts[0] < 80000) return excelParts(+parts[0]);
  const date = parseDateFlex(parts[0]);
  if (!date) return null;
  const tm = /^(\d{1,2}):(\d{2})/.exec(parts[1] || '');
  return { date, time: tm ? pad(+tm[1]) + ':' + tm[2] : '00:00' };
}
const toDT = p => p ? p.date + 'T' + p.time : '';
function numCell(v) {
  const s = normDigits(v || '').replace(/,/g, '').trim();
  if (s === '' || !isFinite(Number(s)) || Number(s) < 0) return null;
  return Number(s);
}
function findCar(name) {
  const t = (name || '').trim().toLowerCase();
  if (!t) return null;
  return S.cars.find(c => c.name.toLowerCase() === t) || null;
}
function finish(id, text, ok) { msg(id, text, ok); commit(); }

function importCars(text) {
  const rows = readTable(text);
  if (!rows.length) return msg('carsImportMsg', 'الملف فارغ أو لا يحتوي على سيارات', false);
  let added = 0, updated = 0, bad = 0;
  rows.forEach(r => {
    const name = (r[0] || '').trim();
    if (!name) { bad++; return; }
    let car = findCar(name);
    if (car) updated++;
    else {
      car = { id: uid(), name, type: 'PM', km: 0, lastSvcKm: 0, lastSvcDate: todayISO(),
        intervalKm: 10000, intervalDays: 180, alertKm: 1000, alertDays: 14, dailyKm: 80 };
      S.cars.push(car);
      added++;
    }
    const t = r[1] || '';
    if (/sb|stand|ستاند|استاند/i.test(t)) car.type = 'SB';
    else if (/pm/i.test(t)) car.type = 'PM';
    const set = (i, key) => { const v = numCell(r[i]); if (v !== null) car[key] = v; };
    set(2, 'km'); set(3, 'lastSvcKm'); set(5, 'intervalKm'); set(6, 'intervalDays');
    set(7, 'alertKm'); set(8, 'alertDays'); set(9, 'dailyKm');
    const p = parseAny(r[4] || '');
    if (p) car.lastSvcDate = p.date;
  });
  finish('carsImportMsg', `أُضيفت ${added} سيارة وحُدّثت ${updated}` + (bad ? `، وتجاهلت ${bad} سطراً بلا اسم` : ''), !bad);
}

function importSvc(text) {
  const rows = readTable(text);
  if (!rows.length) return msg('svcImportMsg', 'الملف فارغ أو لا يحتوي على سجل صيانة', false);
  let ok = 0, bad = 0;
  rows.forEach(r => {
    const car = findCar(r[0]), p = parseAny(r[1] || ''), km = numCell(r[2]);
    if (!car || !p || km === null) { bad++; return; }
    S.svc.push({ id: uid(), carId: car.id, date: p.date, km });
    if (p.date >= car.lastSvcDate) { car.lastSvcDate = p.date; car.lastSvcKm = km; }
    if (km > (+car.km || 0)) car.km = km;
    ok++;
  });
  finish('svcImportMsg', `استُورد ${ok} سجل صيانة` + (bad ? `، وتعذّر قراءة ${bad} سطر (تحقق من اسم السيارة والتاريخ والعداد)` : ''), !bad);
}

function importLogs() {
  const rows = readTable($('logPaste').value);
  if (!rows.length) return msg('logImportMsg', 'الصق الجدول أولاً', false);
  let ok = 0, dup = 0, bad = 0;
  rows.forEach(r => {
    const car = findCar(r[0]), person = (r[1] || '').trim();
    const recv = parseAny(r[2] || ''), recvKm = numCell(r[3]);
    const ret = parseAny(r[4] || ''), retKm = numCell(r[5]);
    if (!car || !person || !recv || recvKm === null) { bad++; return; }
    const recvAt = toDT(recv);
    if (S.logs.some(l => l.carId === car.id && l.recvAt === recvAt)) { dup++; return; }
    if (ret || retKm !== null) {
      const retAt = toDT(ret);
      if (!ret || retKm === null || retKm < recvKm || retAt < recvAt) { bad++; return; }
      S.logs.push({ id: uid(), carId: car.id, person, recvAt, recvKm, retAt, retKm });
      if (retKm > (+car.km || 0)) car.km = retKm;
    } else {
      if (S.logs.some(l => l.carId === car.id && !l.retAt)) { bad++; return; }
      S.logs.push({ id: uid(), carId: car.id, person, recvAt, recvKm, retAt: null, retKm: null });
    }
    ok++;
  });
  $('logPaste').value = '';
  let text = `استُورد ${ok} سجل`;
  if (dup) text += `، وتخطّيت ${dup} سجلاً مكرراً`;
  if (bad) text += `، وتعذّر قراءة ${bad} سطر`;
  finish('logImportMsg', text, !bad);
}

// Each row is one group: one or two names in the cells. Replaces the current groups.
function importStaff(text) {
  const rows = readTable(text);
  if (!rows.length) return msg('staffImportMsg', 'الملف فارغ أو لا يحتوي على مجموعات', false);
  const groups = [], names = [];
  rows.forEach(r => {
    const members = r.map(x => x.trim()).filter(Boolean);
    if (!members.length) return;
    groups.push(members);
    members.forEach(n => names.push(n));
  });
  const groupErr = checkGroups(groups.map(g => g.join(' + ')).join('\n'));
  if (groupErr) return msg('staffImportMsg', groupErr, false);
  S.groupsText = groups.map(g => g.join(' + ')).join('\n');
  S.emptyGroups = 0;
  S.namesText = names.join('\n');
  S.settings.mode = groups.some(g => g.length > 1) ? 'pair' : 'single';
  finish('staffImportMsg', `استُورد ${groups.length} مجموعة و${names.length} موظفاً`, true);
}

// Standby roster from an Excel grid: names in rows, days in columns, "S" = standby day.
// Names are compared by their consonants, so "Alkindi"/"Al Kindi" and "Kharousi"/"Kharosi" match.
const rosterSkeleton = w => { let x = w; if (x.startsWith('al') && x.length > 4) x = x.slice(2); return x.replace(/[aeiouy]/g, '').replace(/(.)\1+/g, '$1') || x; };
const rosterNameTokens = s => String(s || '').toLowerCase().replace(/[-_]/g, ' ').replace(/[^a-z\u0600-\u06FF ]/g, ' ')
  .split(/\s+/).map(x => (x.length > 4 && /^(al|ال)/.test(x) ? x.slice(2) : x)).filter(x => x.length > 1 && x !== 'al' && x !== 'ال').map(rosterSkeleton);
function matchStaffName(raw, appNames) {
  const t = rosterNameTokens(raw);
  let best = null, score = -1, common0 = 0;
  appNames.forEach(n => {
    const a = rosterNameTokens(n);
    const common = t.filter(x => a.some(y => y === x || (x.length >= 3 && y.length >= 3 && x.slice(0, 3) === y.slice(0, 3)))).length;
    // A matching first name breaks ties between people who share a family name.
    const s2 = common + (t[0] && a[0] && t[0] === a[0] ? 0.5 : 0);
    if (s2 > score) { score = s2; best = n; common0 = common; }
  });
  return common0 >= 2 ? best : null;
}
function importRosterExcel() {
  const f = $('sbExcel').files && $('sbExcel').files[0];
  if (!f) return msg('sbImportMsg', 'اختر ملف Excel أولاً', false);
  const ym = ($('sbExcelMonth').value || '').match(/^(\d{4})-(\d{2})$/);
  if (!ym) return msg('sbImportMsg', 'اختر الشهر', false);
  const key = f.name + '|' + ym[1] + '-' + ym[2];
  const reader = new FileReader();
  reader.onerror = () => msg('sbImportMsg', 'تعذّر قراءة الملف', false);
  reader.onload = () => {
    try {
      const wb = XLSX.read(reader.result, { type: 'array' });
      const grid = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '' });
      const isDay = v => v !== '' && Number.isInteger(+v) && +v >= 1 && +v <= 31;
      // The day header row is the row with the most day numbers.
      let hdr = -1, best = 0;
      grid.forEach((r, i) => { const n = r.filter(isDay).length; if (n > best) { best = n; hdr = i; } });
      if (hdr < 0 || best < 5) return msg('sbImportMsg', 'لم أجد صف أرقام الأيام في الملف', false);
      const dayCol = {};
      grid[hdr].forEach((v, c) => { if (isDay(v)) dayCol[c] = +v; });
      const appNames = S.namesText.split('\n').map(x => x.trim()).filter(Boolean);
      // The car always comes from each person's own group (or his PM car when he is alone in one).
      const carId = '', sbs = sbCars();
      const out = [], unmatched = [];
      grid.forEach((r, i) => {
        if (i <= hdr) return;
        const raw = String(r[0] || '').trim();
        if (!raw) return;
        const marks = Object.keys(dayCol).filter(c => ['S', 'P'].includes(String(r[c]).trim().toUpperCase()));
        if (!marks.length) return;
        const person = matchStaffName(raw, appNames);
        if (!person) { unmatched.push(raw); return; }
        if ((S.exempt || []).includes(person)) return;
        marks.forEach(c => {
          const date = ym[1] + '-' + ym[2] + '-' + String(dayCol[c]).padStart(2, '0');
          let cid = carId;
          if (!cid) {
            const solo = !soloRuleOn() ? [] : S.cars.filter(c => c.type === 'PM' && groupArrNow(c).length === 1 && shortName(groupArrNow(c)[0]) === shortName(person));
            if (solo.length === 1) cid = solo[0].id;
          }
          if (!cid && !soloPmShortNames().has(shortName(person))) { const own = sbs.filter(s => ((S.sbGroups || {})[s.id] || []).includes(person)); if (own.length === 1) cid = own[0].id; }
          const code = String(r[c]).trim().toUpperCase();
          out.push({ id: uid(), date, person, carId: cid, src: key, kind: code === 'P' ? 'packup' : 'standby' });
        });
      });
      if (!out.length) return msg('sbImportMsg', 'لم أجد أي يوم مناوبة (S أو P)' + (unmatched.length ? '. أسماء لم تُطابق: ' + unmatched.join('، ') : ''), false);
      // Only the rows of this same file are replaced; the other months stay.
      const replaceAll = false;
      S.roster = onePerDay((replaceAll ? [] : S.roster.filter(r => r.src !== key)).concat(out));
      S.rosterFiles = (replaceAll ? [] : (S.rosterFiles || []).filter(x => x.key !== key))
        .concat([{ key, name: f.name, month: ym[1] + '-' + ym[2], count: out.length }]);
      let text = 'استُورد ' + out.length + ' يوم مناوبة';
      if (unmatched.length) text += '، ولم تُطابق أسماء: ' + unmatched.join('، ');
      finish('sbImportMsg', text, !unmatched.length);
    } catch (e) {
      msg('sbImportMsg', 'تعذّر قراءة الملف: ' + e.message, false);
    }
  };
  reader.readAsArrayBuffer(f);
}

// Remove one imported file and its rows.
function delRosterFile(key) {
  S.roster = S.roster.filter(r => r.src !== key);
  S.rosterFiles = (S.rosterFiles || []).filter(x => x.key !== key);
  finish('sbImportMsg', 'حُذف الملف ومناوباته', true);
}
// Remove every person from the standby roster.
function clearRoster() {
  S.roster = [];
  S.rosterFiles = [];
  finish('sbImportMsg', 'حُذف كل الأشخاص من المناوبة', true);
}

// Standby roster: date, employee, standby car.
function importRosterRows() {
  const rows = readTable($('sbPaste').value);
  if (!rows.length) return msg('sbImportMsg', 'الصق الجدول أولاً', false);
  const sbs = sbCars();
  const findSb = txt => {
    const t = (txt || '').toLowerCase().trim();
    if (!t) return null;
    return sbs.find(c => c.name.toLowerCase() === t)
      || (/^\d+$/.test(t) ? sbs[+t - 1] : null)
      || sbs.find(c => c.name.toLowerCase().includes(t))
      || null;
  };
  const out = [];
  let bad = 0, noCar = 0;
  rows.forEach(r => {
    const p = parseAny(r[0] || ''), person = (r[1] || '').trim();
    if (!p || !person) { bad++; return; }
    const car = findSb(r[2]);
    if ((r[2] || '').trim() && !car) noCar++;
    let cid = car ? car.id : '';
    if (!cid) { const own = sbs.filter(c => ((S.sbGroups || {})[c.id] || []).includes(person)); if (own.length === 1) cid = own[0].id; }
    out.push({ id: uid(), date: p.date, person, carId: cid });
  });
  if (!out.length) return msg('sbImportMsg', 'لم أجد سطراً صحيحاً. الأعمدة: التاريخ، الموظف، السيارة', false);
  S.roster = onePerDay($('sbReplace') && $('sbReplace').checked ? out : S.roster.concat(out));
  $('sbPaste').value = '';
  let text = `استُورد ${out.length} مناوبة`;
  if (bad) text += `، وتعذّر قراءة ${bad} سطر`;
  if (noCar) text += `، و${noCar} سطر بسيارة غير معروفة (حُفظ بدون سيارة)`;
  finish('sbImportMsg', text, !bad && !noCar);
}

// Excel or CSV file chosen from an import button: its first sheet is read as rows
// and given to that section's importer, the same way pasted rows were.
const FILE_IMPORTERS = {
  cars:  t => importCars(t),
  svc:   t => importSvc(t),
  staff: t => importStaff(t)
};
function importFromFile(input) {
  const file = input.files && input.files[0];
  input.value = '';
  const run = FILE_IMPORTERS[input.dataset.importFile];
  const id = input.dataset.msg;
  if (!file || !run) return;
  const reader = new FileReader();
  reader.onerror = () => msg(id, 'تعذّر قراءة الملف', false);
  reader.onload = () => {
    try {
      if (/\.csv$/i.test(file.name)) return run(String(reader.result));
      if (typeof XLSX === 'undefined') return msg(id, 'مكتبة Excel لم تُحمَّل، تأكد من الاتصال بالإنترنت ثم أعد المحاولة', false);
      const wb = XLSX.read(new Uint8Array(reader.result), { type: 'array' });
      const grid = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: '', raw: true });
      run(grid.map(r => r.join('\t')).join('\n'));
    } catch (e) { msg(id, 'تعذّر قراءة الملف: ' + e.message, false); }
  };
  reader.readAsArrayBuffer(file);
}

// Roster month: from the 25th of a month, the next month is chosen by default (the roster for next month is imported then).
(function setDefaultRosterMonth() {
  const el = document.getElementById('sbExcelMonth');
  if (!el) return;
  const d = new Date();
  if (d.getDate() >= 25) d.setMonth(d.getMonth() + 1);
  el.value = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
})();
