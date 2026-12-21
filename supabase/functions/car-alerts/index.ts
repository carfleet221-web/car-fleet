// Daily reminders at 12:00 (Asia/Dubai = 08:00 UTC).
// 1) Each person who holds a standby car: "كتابة الكيلومتر" for that car.
// 2) Each standby group whose car is not received by any of its members: "استلام السيارة" + "كتابة الكيلومتر".
// Verify JWT must be OFF (cron calls it). Secrets: SB_URL, SB_SERVICE_KEY, VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT, APP_URL.
import webpush from 'npm:web-push@3.6.7';

const SB_URL = Deno.env.get('SB_URL')!;
const SB_KEY = Deno.env.get('SB_SERVICE_KEY')!;
const APP_URL = Deno.env.get('APP_URL') || 'https://carfleet221-web.github.io/car-fleet/';
webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT')!, Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!);

const headers = { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY };
const norm = (s: string) => String(s || '').trim().toLowerCase();
const shortName = (n: string) => String(n || '').trim().split(/\s+/)[0] || '';

async function loadState() {
  const r = await fetch(`${SB_URL}/rest/v1/fleet_state?id=eq.main&select=data`, { headers });
  const [row] = await r.json();
  return row ? row.data : null;
}
async function loadSubs() {
  const r = await fetch(`${SB_URL}/rest/v1/push_subs?select=endpoint,staff_no,subscription`, { headers });
  return await r.json();
}

// Sends one push to every phone of the given staff numbers.
async function notify(staffNos: string[], payload: object, subs: any[]) {
  const targets = subs.filter(s => staffNos.includes(String(s.staff_no)));
  let sent = 0;
  for (const s of targets) {
    try {
      await webpush.sendNotification(s.subscription, JSON.stringify(payload), { TTL: 3600 });
      sent++;
    } catch (e: any) {
      if (e.statusCode === 404 || e.statusCode === 410) {
        await fetch(`${SB_URL}/rest/v1/push_subs?endpoint=eq.${encodeURIComponent(s.endpoint)}`, { method: 'DELETE', headers });
      }
    }
  }
  return sent;
}

Deno.serve(async () => {
  const S = await loadState();
  if (!S || !Array.isArray(S.cars)) return new Response('no state', { status: 500 });
  const subs = await loadSubs();
  const empIds: Record<string, string> = S.empIds || {};
  const noOf = (name: string) => String(empIds[name] || '');
  const today = new Date(Date.now() + 4 * 3600 * 1000).toISOString().slice(0, 10);
  const sbCars = S.cars.filter((c: any) => c.type !== 'PM');
  const openLogs = (S.logs || []).filter((l: any) => !l.retAt);
  let holderSent = 0, groupSent = 0;

  // 1) Holders: write today's kilometre for the car they hold.
  for (const log of openLogs) {
    const car = S.cars.find((c: any) => c.id === log.carId);
    const whos = String(log.person || '').split(/\s*[+&]\s*/).map(x => x.trim()).filter(Boolean);
    if (!car || !whos.length) continue;
    holderSent += await notify(whos.map(noOf).filter(Boolean), {
      title: 'كتابة الكيلومتر',
      body: `اكتب عداد ${car.name} اليوم (${today}). لا يُقبل عداد أقل من آخر قراءة.`,
      url: APP_URL + '#km-' + encodeURIComponent(car.id)
    }, subs);
  }

  // 2) Standby groups whose car is not received by any of its members.
  for (const car of sbCars) {
    const group: string[] = (S.sbGroups || {})[car.id] || [];
    if (!group.length) continue;
    const open = openLogs.find((l: any) => l.carId === car.id);
    const holder = open ? norm(String(open.person).split(/\s*[+&]\s*/)[0]) : '';
    const holderInGroup = group.some(n => norm(n) === holder || norm(shortName(n)) === norm(shortName(holder)));
    if (open && holderInGroup) continue;  // a member holds it: no reminder
    groupSent += await notify(group.map(noOf).filter(Boolean), {
      title: 'استلام السيارة',
      body: `لم تُستلم ${car.name} بعد. استلمها واكتب عدادها، أو اطلب من حاملها تسليمها.`,
      url: APP_URL + '#recv-' + encodeURIComponent(car.id)
    }, subs);
  }

  return Response.json({ ok: true, holderSent, groupSent, date: today });
});
