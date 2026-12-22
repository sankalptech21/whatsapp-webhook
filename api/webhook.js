import { hasDb, saveMessage, saveStatus, sendToWhatsApp } from "./_lib.js";

// Turn any incoming WhatsApp message into { kind, text, media }
function readIncoming(msg) {
  switch (msg.type) {
    case "text":
      return { kind: "text", text: msg.text?.body || "" };
    case "interactive": {
      const r = msg.interactive?.button_reply || msg.interactive?.list_reply;
      return { kind: "reply", text: r ? `🔘 ${r.title}` : "[interactive reply]" };
    }
    case "button":
      return { kind: "reply", text: `🔘 ${msg.button?.text || ""}` };
    case "image":
    case "video":
    case "document":
    case "audio":
    case "sticker": {
      const m = msg[msg.type] || {};
      const label = { image: "📷 Photo", video: "🎥 Video", document: "📄 Document", audio: "🎵 Audio", sticker: "🙂 Sticker" }[msg.type];
      return {
        kind: msg.type,
        text: m.caption ? `${label}: ${m.caption}` : label,
        media: { id: m.id, mime: m.mime_type || "", filename: m.filename || "", caption: m.caption || "" },
      };
    }
    case "location":
      return { kind: "location", text: `📍 Location ${msg.location?.latitude}, ${msg.location?.longitude}` };
    default:
      return { kind: msg.type || "unknown", text: `[${msg.type || "unknown"} message]` };
  }
}

export default async function handler(req, res) {
  // 1) Meta verification (GET)
  if (req.method === "GET") {
    const mode = req.query["hub.mode"];
    const token = req.query["hub.verify_token"];
    const challenge = req.query["hub.challenge"];
    if (mode === "subscribe" && token === process.env.VERIFY_TOKEN) {
      return res.status(200).send(challenge);
    }
    return res.status(403).send("Verification failed");
  }

  // 2) Incoming events (POST)
  if (req.method === "POST") {
    try {
      for (const entry of req.body?.entry || []) {
        for (const change of entry.changes || []) {
          const value = change.value || {};

          for (const msg of value.messages || []) {
            const contact = (value.contacts || []).find((c) => c.wa_id === msg.from);
            const name = contact?.profile?.name || "";
            const { kind, text, media } = readIncoming(msg);
            console.log(`📩 From: ${name || "Unknown"} (${msg.from}) | ${text}`);

            if (hasDb()) {
              await saveMessage(msg.from, {
                id: msg.id, dir: "in", kind, text, ...(media ? { media } : {}),
                ts: Number(msg.timestamp) * 1000 || Date.now(),
              }, name);
            }

            // Optional auto-reply: set AUTO_REPLY=true in Vercel to enable
            if (process.env.AUTO_REPLY === "true" && process.env.WHATSAPP_TOKEN) {
              const reply = `Hi ${name || "there"}! Thanks for your message. We'll reply soon.`;
              const out = await sendToWhatsApp({
                messaging_product: "whatsapp", to: msg.from, type: "text", text: { body: reply },
              });
              if (hasDb()) {
                await saveMessage(msg.from, { id: out.messages?.[0]?.id, dir: "out", kind: "text", text: reply });
              }
            }
          }

          for (const st of value.statuses || []) {
            const errTitle = st.errors?.[0]?.title;
            console.log(`📬 Status: ${st.status} | To: ${st.recipient_id}${errTitle ? " | " + errTitle : ""}`);
            if (hasDb()) await saveStatus(st.recipient_id, st.id, st.status, errTitle);
          }
        }
      }
    } catch (err) {
      console.error("Webhook error:", err);
    }
    return res.status(200).send("EVENT_RECEIVED");
  }

  return res.status(405).send("Method not allowed");
}
