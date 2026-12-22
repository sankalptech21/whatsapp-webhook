import { isAuthed, getChats, getConversation } from "./_lib.js";

export default async function handler(req, res) {
  if (!isAuthed(req)) return res.status(401).json({ error: "Wrong or missing password" });
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  try {
    const phone = String(req.query.phone || "").replace(/\D/g, "");
    if (phone) {
      const { meta, messages } = await getConversation(phone);
      return res.status(200).json({ phone, meta, messages });
    }
    return res.status(200).json({ chats: await getChats() });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
}
