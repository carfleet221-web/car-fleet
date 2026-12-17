// car-alerts: every second day, pushes a maintenance alert to the authorized people
// and to the group that uses each car that month. Runs daily from pg_cron; sends only on even days.
import webpush from "npm:web-push@3.6.7";

const SB = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") || "mailto:carfleet221@gmail.com",
  Deno.env.get("VAPID_PUBLIC_KEY")!,
  Deno.env.get("VAPID_PRIVATE_KEY")!,
);

const DAY = 86400000;
const ANCHOR = "2026-12-17";  // the first sending day; every second day after it
const H = { apikey: KEY, Authorization: `Bearer ${KEY}` };

// Dubai calendar date (UTC+4) for a timestamp.
const ymd = (ms: number) => new Date(ms + 4 * 3600000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
const addDays = (s: string, n: number) => ymd(Date.parse(s) + n * DAY);

Deno.serve(async (req) => {
  // Testing only: ?force=<TEST_TOKEN> sends now, on any day. Without the token the function only runs on sending days.
  const TEST = Deno.env.get("TEST_TOKEN") || "";
  const force = !!TEST && new URL(req.url).searchParams.get("force") === TEST;
  const today = ymd(Date.now());
  const since = daysBetween(ANCHOR, today);
  if (!force && (since < 0 || since % 2 !== 0)) return new Response("skip: not a sending day");

  // At most one run per day, even if the schedule fires twice.
  const claim = await fetch(`${SB}/rest/v1/push_runs`, {
    method: "POST",
    headers: { ...H, "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ run_date: today }),
  });
  if (claim.status === 409 && !force) return new Response("skip: already ran today");

  const rows = await (await fetch(`${SB}/rest/v1/fleet_state?id=eq.main&select=data`, { headers: H })).json();
  const S = rows[0]?.data;
  if (!S || !Array.isArray(S.cars)) return new Response("no fleet state");

  const cars: any[] = S.cars;
  const logs: any[] = S.logs || [];

  // Same rules as the page: average km per day from the last 30 days of returns.
  const avgKm = (car: any) => {
    const from = Date.now() - 30 * DAY, to = Date.now() + DAY;
    let sum = 0;
    logs.forEach((l) => {
      if (l.carId !== car.id || !l.retAt || l.retKm == null) return;
      const t = Date.parse(l.retAt);
      if (t >= from && t <= to) sum += Math.max(0, +l.retKm - (+l.recvKm || 0));
    });
    return sum > 0 ? sum / 30 : Math.max(1, +car.dailyKm || 1);
  };

  const statusOf = (car: any) => {
    const avg = avgKm(car);
    const alertKm = +car.alertKm || 0, alertDays = +car.alertDays || 0;
    const kmLeft = (+car.lastSvcKm || 0) + (+car.intervalKm || 0) - (+car.km || 0);
    const kmDays = kmLeft <= 0 ? 0 : Math.floor(kmLeft / avg);
    const last = car.lastSvcDate || today;
    const due = car.maintDate || addDays(last, +car.intervalDays || 0);
    const dateLeft = daysBetween(today, due);
    const daysLeft = kmDays <= dateLeft ? kmDays : dateLeft;
    if (kmLeft <= 0 || dateLeft < 0) return "over";
    if (kmLeft <= alertKm || daysLeft <= alertDays) return "soon";
    return "ok";
  };

  // Groups and PM rotation, as the page computes them.
  const groups: string[][] = String(S.groupsText || "").split("\n").map((x) => x.trim()).filter(Boolean)
    .map((l) => l.split(/\s*[+&]\s*/).map((x) => x.trim()).filter(Boolean)).filter((a) => a.length);
  const rot = (c: any) => (c.order === undefined || c.order === null || c.order === "" || !isFinite(+c.order)) ? Infinity : +c.order;
  const pm: any[] = cars.map((c, i) => ({ c, i })).filter((x) => x.c.type === "PM")
    .sort((a, b) => { const x = rot(a.c), y = rot(b.c); return x === y ? a.i - b.i : (x < y ? -1 : 1); })
    .map((x) => x.c);
  const m0 = String(S.settings?.pmStart || "").match(/^(\d{4})-(\d{2})$/);
  const nowD = new Date(Date.now() + 4 * 3600000);
  const curMonths = nowD.getUTCFullYear() * 12 + nowD.getUTCMonth();
  const startMonths = m0 ? (+m0[1]) * 12 + (+m0[2] - 1) : curMonths;
  const months = Math.min(36, Math.max(1, parseInt(S.settings?.pmMonths, 10) || 12));
  const m = curMonths - startMonths;
  const G = groups.length;
  const groupFor = (car: any): string[] => {
    if (car.type === "PM") {
      const c = pm.indexOf(car);
      if (!G || c < 0 || m < 0 || m >= months) return [];
      return groups[(c + m) % G] || [];
    }
    return (S.sbGroups || {})[car.id] || [];
  };

  // Who gets what: staff number -> lines about the cars.
  const empIds: Record<string, string> = S.empIds || {};
  const authorized = new Set<string>([...(S.authorized || []), ...(S.admins || [])].map(String));
  const perStaff = new Map<string, string[]>();
  const add = (sno: string, line: string) => {
    if (!sno) return;
    if (!perStaff.has(sno)) perStaff.set(sno, []);
    perStaff.get(sno)!.push(line);
  };
  for (const car of cars) {
    const st = statusOf(car);
    if (st === "ok") continue;
    const line = `${car.name}: ${st === "over" ? "تجاوزت موعد الصيانة" : "قرب موعد الصيانة"}`;
    const people = new Set<string>(authorized);
    groupFor(car).forEach((name) => { const id = String(empIds[name] || ""); if (id) people.add(id); });
    people.forEach((sno) => add(sno, line));
  }

  // Send to every saved phone of those people; remove phones whose subscription has expired.
  const subs: any[] = await (await fetch(`${SB}/rest/v1/push_subs?select=endpoint,staff_no,subscription`, { headers: H })).json();
  let sent = 0, removed = 0;
  for (const s of subs) {
    const lines = perStaff.get(String(s.staff_no));
    if (!lines || !lines.length) continue;
    const payload = JSON.stringify({ title: "تنبيه صيانة سيارات القسم", body: lines.join("\n"), url: "./" });
    try {
      await webpush.sendNotification(s.subscription, payload);
      sent++;
    } catch (e) {
      const code = (e as any)?.statusCode;
      if (code === 404 || code === 410) {
        await fetch(`${SB}/rest/v1/push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: "DELETE", headers: H });
        removed++;
      }
    }
  }
  return new Response(JSON.stringify({ today, sent, removed, phones: subs.length, staff_flagged: perStaff.size }), {
    headers: { "Content-Type": "application/json" },
  });
});
