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
      const value = req.body?.entry?.[0]?.changes?.[0]?.value;

      // Incoming customer message
      const msg = value?.messages?.[0];
      if (msg) {
        const name = value?.contacts?.[0]?.profile?.name || "Unknown";
        const from = msg.from;
        const text = msg.type === "text" ? msg.text.body : `[${msg.type} message]`;

        console.log(`📩 From: ${name} (${from}) | Message: ${text}`);

        // Optional auto-reply (only if token + phone number ID are set)
        if (process.env.WHATSAPP_TOKEN && process.env.PHONE_NUMBER_ID) {
          const version = process.env.GRAPH_VERSION || "v21.0";
          await fetch(
            `https://graph.facebook.com/${version}/${process.env.PHONE_NUMBER_ID}/messages`,
            {
              method: "POST",
              headers: {
                Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                messaging_product: "whatsapp",
                to: from,
                type: "text",
                text: { body: `Hi ${name}! Thanks for your message: "${text}"` },
              }),
            }
          );
        }
      }

      // Delivery status updates
      const status = value?.statuses?.[0];
      if (status) {
        console.log(`📬 Status: ${status.status} | To: ${status.recipient_id}`);
      }
    } catch (err) {
      console.error("Error:", err);
    }
    return res.status(200).send("EVENT_RECEIVED");
  }

  return res.status(405).send("Method not allowed");
}
