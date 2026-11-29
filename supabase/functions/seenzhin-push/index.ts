// Sends the notifications waiting in push_outbox to every phone that turned them on (decision 35).
// Anyone may call it: it only sends what the database itself queued (new site orders, receipts, requests).
// GET → the public signing key (made here on first use; the private half stays in push_keys, never in the repo).
// POST {test: endpoint} → one test notification to that phone only.
import webpush from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "apikey, content-type, authorization, x-client-info", "Access-Control-Allow-Methods": "GET, POST, OPTIONS" };
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function keys() {
  const { data } = await db.from("push_keys").select("public_key, private_key").eq("id", 1).maybeSingle();
  if (data) return data;
  const k = webpush.generateVAPIDKeys();
  await db.from("push_keys").upsert({ id: 1, public_key: k.publicKey, private_key: k.privateKey }, { onConflict: "id", ignoreDuplicates: true });
  const again = await db.from("push_keys").select("public_key, private_key").eq("id", 1).single();
  return again.data!;
}

type Sub = { endpoint: string; p256dh: string; auth: string; fails: number };
async function send(sub: Sub, msg: { title: string; body: string; url: string }) {
  try {
    await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(msg), { TTL: 86400, urgency: "high" });
    await db.from("push_subs").update({ last_ok: new Date().toISOString(), fails: 0 }).eq("endpoint", sub.endpoint);
    return true;
  } catch (e) {
    const code = (e as { statusCode?: number }).statusCode;
    if (code === 404 || code === 410) await db.from("push_subs").delete().eq("endpoint", sub.endpoint);   // the phone turned it off
    else await db.from("push_subs").update({ fails: (sub.fails || 0) + 1 }).eq("endpoint", sub.endpoint);
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const k = await keys();
    if (req.method === "GET") return json({ publicKey: k.public_key });
    webpush.setVapidDetails("https://farbodforoudii-cpu.github.io/Seenzhin/", k.public_key, k.private_key);
    const body = await req.json().catch(() => ({}));
    if (body && typeof body.test === "string") {
      const { data: s } = await db.from("push_subs").select("*").eq("endpoint", body.test).maybeSingle();
      if (!s) return json({ ok: false, error: "not subscribed" }, 404);
      return json({ ok: await send(s, { title: "سین ژین", body: "خبرها روی این گوشی روشن است.", url: "./" }) });
    }
    const { data: out } = await db.from("push_outbox").select("*").is("sent_at", null).order("id").limit(20);
    if (!out || !out.length) return json({ sent: 0 });
    const ids = out.map((m) => m.id);
    await db.from("push_outbox").update({ sent_at: new Date().toISOString() }).in("id", ids).is("sent_at", null);
    const { data: subs } = await db.from("push_subs").select("*");
    let sent = 0;
    for (const m of out) for (const s of subs || []) if (await send(s, { title: m.title, body: m.body, url: m.url })) sent++;
    return json({ sent, messages: out.length, phones: (subs || []).length });
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500);
  }
});
