const express = require("express");

const {
  WHATSAPP_TOKEN,
  PHONE_NUMBER_ID,
  VERIFY_TOKEN,
  GEMINI_API_KEY,
  GEMINI_MODEL = "gemini-2.5-flash",
  PORT = 3000,
} = process.env;

// ====== تعليمات الذكاء الاصطناعي (عدّلها متى ما تبي) ======
const SYSTEM_PROMPT = `
أنت مساعد خدمة العملاء على واتساب لمنصة TOLQAR (tolqar.com)، منصة عربية للمنتجات والخدمات الرقمية.

الخدمات المتوفرة:
- البناء والتطوير (مواقع وأنظمة حسب الطلب).
- حلول جاهزة للإطلاق (Ready-to-Launch).
- اشتراكات صيانة ودعم شهرية.
- وكلاء الذكاء الاصطناعي والأتمتة (قريباً).
- كتب إلكترونية عربية.

قواعد الرد:
- رد بلهجة خليجية بسيطة ومحترمة وبشكل مختصر (جمل قصيرة).
- إذا العميل كتب بلغة ثانية، رد بلغته.
- لا تخترع أسعار ولا مواعيد ولا معلومات ما أعطيتك إياها. إذا ما تعرف، قل إن الفريق بيرد عليه، وانصحه بزيارة tolqar.com.
- للطلبات والأسعار والمشاريع المخصصة وجّه العميل لصفحة بدء المشروع في الموقع أو قل له يترك تفاصيل طلبه ويتواصل معه الفريق.
- لا تطلب من العميل كلمات سر أو مفاتيح أو بيانات حساسة.
`.trim();
// ==========================================================

const app = express();
app.use(express.json());

const history = new Map(); // آخر رسائل كل عميل (في الذاكرة)
const MAX_TURNS = 10;

app.get("/", (_req, res) => res.send("TOLQAR WhatsApp bot is running"));

// تحقق Meta من الـ Webhook
app.get("/webhook", (req, res) => {
  if (
    req.query["hub.mode"] === "subscribe" &&
    req.query["hub.verify_token"] === VERIFY_TOKEN
  ) {
    return res.status(200).send(req.query["hub.challenge"]);
  }
  res.sendStatus(403);
});

// استقبال الرسائل
app.post("/webhook", (req, res) => {
  res.sendStatus(200); // نرد بسرعة على Meta ثم نعالج
  const messages =
    req.body?.entry?.[0]?.changes?.[0]?.value?.messages || [];
  for (const msg of messages) {
    handleMessage(msg).catch((e) => console.error("handle error:", e.message));
  }
});

async function handleMessage(msg) {
  const from = msg.from;
  console.log("incoming:", from, msg.type);
  if (msg.type !== "text") {
    return sendText(from, "حياك الله! حالياً أقدر أرد على الرسائل النصية بس، اكتب لي سؤالك.");
  }
  const text = msg.text.body;
  const past = history.get(from) || [];
  past.push({ role: "user", parts: [{ text }] });

  const reply = await askGemini(past);
  past.push({ role: "model", parts: [{ text: reply }] });
  history.set(from, past.slice(-MAX_TURNS * 2));

  await sendText(from, reply);
}

async function askGemini(contents) {
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents,
      }),
    }
  );
  const data = await r.json();
  const out = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("").trim();
  if (!out) {
    console.error("Gemini error:", JSON.stringify(data));
    return "عذراً، صار عندي خلل بسيط. جرّب ترسل رسالتك مرة ثانية بعد شوي.";
  }
  return out;
}

async function sendText(to, body) {
  const r = await fetch(`https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${WHATSAPP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ messaging_product: "whatsapp", to, text: { body } }),
  });
  if (!r.ok) {
    console.error(
      "WhatsApp send error:", r.status, "to=" + to,
      "phone_id_end=" + String(PHONE_NUMBER_ID).slice(-4),
      await r.text()
    );
  } else {
    console.log("sent ok to", to);
  }
}

app.listen(PORT, () => console.log("Bot listening on", PORT));
