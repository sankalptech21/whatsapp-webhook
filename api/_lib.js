// Shared helpers – MongoDB version (files starting with "_" are not public routes)
import { MongoClient } from "mongodb";

const DB_NAME = process.env.MONGODB_DB || "whatsapp";
let clientPromise = globalThis._waMongo; // reuse connection between requests

export const hasDb = () => Boolean(process.env.MONGODB_URI);

async function db() {
  if (!hasDb()) throw new Error("MONGODB_URI missing in Vercel Environment Variables");
  if (!clientPromise) {
    const client = new MongoClient(process.env.MONGODB_URI, { maxPoolSize: 5 });
    clientPromise = globalThis._waMongo = client.connect().then(async (c) => {
      const d = c.db(DB_NAME);
      await Promise.all([
        d.collection("messages").createIndex({ phone: 1, ts: 1 }),
        d.collection("messages").createIndex({ id: 1 }),
        d.collection("chats").createIndex({ lastTs: -1 }),
      ]);
      return c;
    }).catch((e) => { clientPromise = globalThis._waMongo = null; throw e; });
  }
  return (await clientPromise).db(DB_NAME);
}

export function isAuthed(req) {
  const pass = process.env.ADMIN_PASSWORD;
  return Boolean(pass) && req.headers["x-admin-key"] === pass;
}

export async function saveMessage(phone, msg, name) {
  const d = await db();
  const ts = msg.ts || Date.now();
  await d.collection("messages").insertOne({ ...msg, phone, ts });
  const set = { last: (msg.text || `[${msg.kind}]`).slice(0, 80), lastTs: ts };
  if (name) set.name = name;
  if (msg.dir === "in") set.lastIn = ts;
  await d.collection("chats").updateOne(
    { _id: phone },
    { $set: set, $inc: { unread: msg.dir === "in" ? 1 : 0 } },
    { upsert: true }
  );
}

const RANK = { sent: 1, delivered: 2, read: 3, failed: 4 };

export async function saveStatus(phone, id, status, errorTitle) {
  const d = await db();
  const cur = await d.collection("statuses").findOne({ _id: id });
  if ((cur?.rank || 0) >= (RANK[status] || 0)) return;
  await d.collection("statuses").updateOne(
    { _id: id },
    { $set: { phone, status, rank: RANK[status] || 0, error: status === "failed" ? errorTitle || "" : "" } },
    { upsert: true }
  );
}

export async function getChats() {
  const d = await db();
  const rows = await d.collection("chats").find({}).sort({ lastTs: -1 }).limit(100).toArray();
  return rows.map(({ _id, ...r }) => ({ phone: _id, ...r }));
}

export async function getConversation(phone) {
  const d = await db();
  const msgs = await d.collection("messages")
    .find({ phone }, { projection: { _id: 0 } }).sort({ ts: -1 }).limit(300).toArray();
  msgs.reverse();
  const ids = msgs.filter((m) => m.dir === "out" && m.id).map((m) => m.id);
  const sts = ids.length ? await d.collection("statuses").find({ _id: { $in: ids } }).toArray() : [];
  const map = Object.fromEntries(sts.map((s) => [s._id, s]));
  for (const m of msgs) {
    const s = map[m.id];
    if (s) { m.status = s.status; if (s.error) m.error = s.error; }
  }
  const meta = (await d.collection("chats").findOne({ _id: phone })) || {};
  await d.collection("chats").updateOne({ _id: phone }, { $set: { unread: 0 } });
  delete meta._id;
  return { meta, messages: msgs };
}

export async function sendToWhatsApp(payload) {
  const version = process.env.GRAPH_VERSION || "v25.0";
  const r = await fetch(
    `https://graph.facebook.com/${version}/${process.env.PHONE_NUMBER_ID}/messages`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }
  );
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = data.error || {};
    const err = new Error(e.message || `WhatsApp API error ${r.status}`);
    err.code = e.code;
    throw err;
  }
  return data;
}
