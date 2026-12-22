import { isAuthed } from "./_lib.js";

// Downloads a received photo/video/audio/document from WhatsApp and passes it to the inbox
export default async function handler(req, res) {
  if (!isAuthed(req)) return res.status(401).json({ error: "Wrong or missing password" });
  const id = String(req.query.id || "").replace(/[^\w.-]/g, "");
  if (!id) return res.status(400).json({ error: "Missing media id" });

  const version = process.env.GRAPH_VERSION || "v25.0";
  const auth = { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` };

  try {
    // Step 1: ask Meta for a temporary download URL
    const infoRes = await fetch(`https://graph.facebook.com/${version}/${id}`, { headers: auth });
    const info = await infoRes.json().catch(() => ({}));
    if (!infoRes.ok || !info.url) {
      return res.status(404).json({ error: info.error?.message || "Media not found or expired" });
    }

    // Step 2: download the file (the token is required here too)
    const fileRes = await fetch(info.url, { headers: auth });
    if (!fileRes.ok) return res.status(502).json({ error: `Download failed (${fileRes.status})` });

    const buf = Buffer.from(await fileRes.arrayBuffer());
    res.setHeader("Content-Type", info.mime_type || fileRes.headers.get("content-type") || "application/octet-stream");
    res.setHeader("Cache-Control", "private, max-age=3600");
    return res.status(200).send(buf);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
