import { isAuthed, sendToWhatsApp, saveMessage, hasDb } from "./_lib.js";

const cut = (s, n) => String(s || "").trim().slice(0, n);

function header(b) {
  if (b.imageUrl) return { type: "image", image: { link: cut(b.imageUrl, 2000) } };
  if (b.headerText) return { type: "text", text: cut(b.headerText, 60) };
  return undefined;
}

// Build a WhatsApp payload + a short preview text from the portal form
function build(b) {
  const to = String(b.to || "").replace(/\D/g, "");
  if (to.length < 11 || to.length > 15) throw new Error("Enter the number with country code, e.g. 917079972484");
  const base = { messaging_product: "whatsapp", to };
  const body = cut(b.body, 1024);
  const footer = b.footer ? { text: cut(b.footer, 60) } : undefined;

  switch (b.kind) {
    case "text":
      if (!cut(b.body, 4096)) throw new Error("Message is empty");
      return { payload: { ...base, type: "text", text: { body: cut(b.body, 4096) } }, text: cut(b.body, 4096) };

    case "image":
      if (!b.imageUrl) throw new Error("Image URL is required");
      return {
        payload: { ...base, type: "image", image: { link: cut(b.imageUrl, 2000), caption: cut(b.caption, 1024) || undefined } },
        text: b.caption ? `📷 ${cut(b.caption, 80)}` : "📷 Photo",
      };

    case "buttons": {
      const titles = (b.buttons || []).map((t) => cut(t, 20)).filter(Boolean).slice(0, 3);
      if (!body) throw new Error("Card text is required");
      if (!titles.length) throw new Error("Add at least one button");
      return {
        payload: {
          ...base, type: "interactive",
          interactive: {
            type: "button", header: header(b), body: { text: body }, footer,
            action: { buttons: titles.map((t, i) => ({ type: "reply", reply: { id: `btn_${i + 1}`, title: t } })) },
          },
        },
        text: body,
      };
    }

    case "cta": {
      if (!body) throw new Error("Card text is required");
      if (!/^https?:\/\//i.test(b.url || "")) throw new Error("Link must start with https://");
      return {
        payload: {
          ...base, type: "interactive",
          interactive: {
            type: "cta_url", header: header(b), body: { text: body }, footer,
            action: { name: "cta_url", parameters: { display_text: cut(b.buttonText || "Open", 20), url: cut(b.url, 2000) } },
          },
        },
        text: body,
      };
    }

    case "list": {
      const rows = (b.rows || [])
        .filter((r) => cut(r.title, 24))
        .slice(0, 10)
        .map((r, i) => ({ id: `row_${i + 1}`, title: cut(r.title, 24), description: cut(r.description, 72) || undefined }));
      if (!body) throw new Error("List text is required");
      if (!rows.length) throw new Error("Add at least one option");
      return {
        payload: {
          ...base, type: "interactive",
          interactive: {
            type: "list",
            header: b.headerText ? { type: "text", text: cut(b.headerText, 60) } : undefined,
            body: { text: body }, footer,
            action: { button: cut(b.buttonText || "View options", 20), sections: [{ title: cut(b.sectionTitle || "Options", 24), rows }] },
          },
        },
        text: body,
      };
    }

    case "template":
      return {
        payload: {
          ...base, type: "template",
          template: { name: cut(b.templateName || "hello_world", 512), language: { code: cut(b.lang || "en_US", 15) } },
        },
        text: `📝 Template: ${cut(b.templateName || "hello_world", 60)}`,
      };

    default:
      throw new Error("Unknown message type");
  }
}

export default async function handler(req, res) {
  if (!isAuthed(req)) return res.status(401).json({ error: "Wrong or missing password" });
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  if (!process.env.WHATSAPP_TOKEN || !process.env.PHONE_NUMBER_ID) {
    return res.status(500).json({ error: "WHATSAPP_TOKEN or PHONE_NUMBER_ID missing in Vercel" });
  }

  let built;
  try {
    built = build(req.body || {});
  } catch (err) {
    return res.status(400).json({ error: err.message });
  }

  try {
    const out = await sendToWhatsApp(built.payload);
    const id = out.messages?.[0]?.id;
    if (hasDb()) {
      await saveMessage(built.payload.to, {
        id, dir: "out", kind: req.body.kind, text: built.text, card: built.payload, status: "sent",
      });
    }
    return res.status(200).json({ ok: true, id });
  } catch (err) {
    const hints = {
      190: "Token expired or invalid. Update WHATSAPP_TOKEN in Vercel and redeploy.",
      131047: "24-hour window closed. Send a Template instead.",
      131030: "Number not in the allowed list for the test number.",
      131031: "Business account locked.",
    };
    return res.status(400).json({ error: err.message, code: err.code, hint: hints[err.code] || "" });
  }
}
