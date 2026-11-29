// Notifications on this phone for new site orders, receipts and requests (decision 35). Web Push through the
// installed app: on iPhone only when the app is on the Home Screen (iOS 16.4+). Nothing here is secret: the
// server keeps the signing key; this phone only registers where its notifications go.
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
const FN = SUPABASE_URL + '/functions/v1/seenzhin-push';
const H = { apikey: SUPABASE_KEY, 'Content-Type': 'application/json' };

export const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const fromB64 = s => { const raw = atob((s + '='.repeat((4 - s.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, c => c.charCodeAt(0)); };
async function rpc(fn, args) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers: H, body: JSON.stringify(args) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).message || String(r.status));
  return r.json();
}
async function current() { const r = await navigator.serviceWorker.getRegistration(); return r ? r.pushManager.getSubscription() : null; }

// 'install' (iPhone, not on the Home Screen yet), 'unsupported', 'denied', 'on', 'off'.
export async function pushState() {
  if (!supported()) return isIOS() && !standalone() ? 'install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  try { return (await current()) && Notification.permission === 'granted' ? 'on' : 'off'; } catch { return 'off'; }
}
// Must run inside a tap (the browser asks the person).
export async function pushOn(key, label) {
  if (!supported()) return pushState();
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'off';
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await (await fetch(FN, { headers: { apikey: SUPABASE_KEY } })).json();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64(publicKey) });
  await rpc('push_subscribe', { p_key: key, p_sub: sub.toJSON(), p_label: label || null });
  return 'on';
}
export async function pushOff(key) {
  const sub = await current(); if (!sub) return 'off';
  try { await rpc('push_unsubscribe', { p_key: key, p_endpoint: sub.endpoint }); } catch { /* the server forgets it on its own later */ }
  await sub.unsubscribe();
  return 'off';
}
export async function pushTest() {
  const sub = await current(); if (!sub) return false;
  const r = await fetch(FN, { method: 'POST', headers: H, body: JSON.stringify({ test: sub.endpoint }) });
  return r.ok && (await r.json()).ok === true;
}
