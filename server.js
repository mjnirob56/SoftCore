require('dotenv').config();
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const rateLimit = require('express-rate-limit');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 10000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const pool = process.env.DATABASE_URL ? new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: false } : undefined,
  max: 5,
}) : null;
const sessions = new Map();
let chatbotEnabled = process.env.CHATBOT_ENABLED !== 'false';
const chatLimiter = rateLimit({ windowMs: 60 * 1000, limit: 12, standardHeaders: 'draft-7', legacyHeaders: false });

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: 'cross-origin' } }));
app.use(compression());
app.use(express.json({ limit: '30kb' }));
app.use(express.urlencoded({ extended: false, limit: '30kb' }));
app.use(express.static(path.join(__dirname, 'public'), { maxAge: '1h' }));

const inquiryLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: 'draft-7', legacyHeaders: false, message: { error: 'Too many requests. Please try again later.' } });
const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 8, standardHeaders: 'draft-7', legacyHeaders: false });

async function initDb() {
  if (!pool) return;
  await pool.query(`CREATE TABLE IF NOT EXISTS inquiries (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(120) NOT NULL,
    email VARCHAR(254) NOT NULL,
    phone VARCHAR(40),
    service VARCHAR(80) NOT NULL,
    budget VARCHAR(80),
    timeline VARCHAR(80),
    details TEXT NOT NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'New',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`);
}
function parseCookies(req) {
  const raw = req.headers.cookie || '';
  return Object.fromEntries(raw.split(';').map(v => v.trim()).filter(Boolean).map(v => {
    const i = v.indexOf('='); return [v.slice(0, i), decodeURIComponent(v.slice(i + 1))];
  }));
}
function requireAdmin(req, res, next) {
  const token = parseCookies(req).sc_admin;
  const record = token && sessions.get(token);
  if (!record || record.expires < Date.now()) {
    if (token) sessions.delete(token);
    return res.status(401).json({ error: 'Please sign in again.' });
  }
  next();
}

const CHAT_SYSTEM = `You are SoftCore AI, the bilingual (Bangla and English) visitor assistant for SoftCore Limited, an independent Bangladesh-based digital studio. Help visitors understand services (game development, Android apps, websites, custom software), discuss project requirements, guide them through the portfolio and GlowStrike (https://glowstrike.onrender.com/), and collect project inquiry details. Reply in the language the visitor uses; understand Banglish too. Be friendly, concise, and honest. Never invent prices, delivery promises, clients, capabilities, or company facts. For a quote, ask about scope, features, platform, budget and timeline, then direct them to the project inquiry form at /#order or limited.softcore@gmail.com. Do not request passwords, payment card details, or sensitive personal data. You cannot actually submit an order from chat; explain that the visitor must use the project inquiry form.`;
function localAssistantReply(message) {
  const m = String(message).toLowerCase();
  if (/glowstrike/.test(m)) return 'GlowStrike is a SoftCore portfolio game. You can explore it here: https://glowstrike.onrender.com/ . বাংলায়: GlowStrike আমাদের portfolio-র একটি game।';
  if (/price|cost|budget|দাম|খরচ|কত টাকা/.test(m)) return 'Project-এর দাম scope, features, platform ও timeline-এর ওপর নির্ভর করে। আপনার প্রয়োজন, budget এবং deadline লিখে /#order ফর্মে পাঠান। A team member can review it and discuss a quote.';
  if (/order|project|build|বানাতে|তৈরি|ওয়েবসাইট|website|app|game/.test(m)) return 'We can discuss game, Android app, website and custom software projects. আপনার project-এর idea, required features, budget ও timeline /#order ফর্মে লিখে পাঠান।';
  if (/contact|email|যোগাযোগ/.test(m)) return 'You can contact SoftCore Limited at limited.softcore@gmail.com or through our Facebook page: https://www.facebook.com/profile.php?id=61597624001604 .';
  if (/service|সেবা|কাজ করেন/.test(m)) return 'SoftCore works on game development, Android applications, websites and custom software. কোন ধরনের project করতে চান?';
  return 'Thanks for contacting SoftCore! I can help with our services, GlowStrike portfolio and project planning. আপনার project-এর কথা বলুন, অথবা /#order ফর্মে বিস্তারিত পাঠান। (বাংলা বা English—দুই ভাষাতেই লিখতে পারেন।)';
}
app.get('/api/chat/status', (req, res) => res.json({ enabled: chatbotEnabled }));
app.post('/api/chat', chatLimiter, async (req, res) => {
  try {
    if (!chatbotEnabled) return res.status(503).json({ error: 'Chat assistant is temporarily unavailable.' });
    const message = String(req.body?.message || '').trim();
    if (!message || message.length > 1500) return res.status(400).json({ error: 'Please enter a message (up to 1500 characters).' });
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return res.json({ reply: localAssistantReply(message), mode: 'fallback' });
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=' + encodeURIComponent(apiKey), {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: CHAT_SYSTEM }] }, contents: [{ role: 'user', parts: [{ text: message }] }], generationConfig: { temperature: 0.5, maxOutputTokens: 350 } }),
      signal: AbortSignal.timeout(18000)
    });
    if (!response.ok) {
      console.error('Gemini chat error:', response.status);
      return res.json({ reply: localAssistantReply(message), mode: 'fallback' });
    }
    const data = await response.json();
    const reply = data.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim();
    res.json({ reply: reply || localAssistantReply(message), mode: 'ai' });
  } catch (e) {
    console.error('Chat error:', e.message);
    res.json({ reply: localAssistantReply(req.body?.message || ''), mode: 'fallback' });
  }
});
app.get('/api/admin/chatbot', requireAdmin, (req, res) => res.json({ enabled: chatbotEnabled, providerConfigured: !!process.env.GEMINI_API_KEY }));
app.patch('/api/admin/chatbot', requireAdmin, (req, res) => {
  chatbotEnabled = !!req.body?.enabled;
  res.json({ ok: true, enabled: chatbotEnabled });
});

app.get('/api/health', (req, res) => res.json({ ok: true, service: 'SoftCore Studio', database: !!pool }));
app.post('/api/inquiries', inquiryLimiter, async (req, res) => {
  try {
    const { name, email, phone = '', service, budget = '', timeline = '', details, website = '' } = req.body || {};
    // Honeypot field: bots often fill hidden website input.
    if (website) return res.status(200).json({ ok: true, message: 'Inquiry received.' });
    if (!name || !email || !service || !details) return res.status(400).json({ error: 'Please complete all required fields.' });
    if (String(name).length > 120 || String(email).length > 254 || String(phone).length > 40 || String(details).length > 5000) return res.status(400).json({ error: 'One or more fields are too long.' });
    if (!/^\S+@\S+\.\S+$/.test(String(email))) return res.status(400).json({ error: 'Please enter a valid email address.' });
    if (!pool) return res.status(503).json({ error: 'Project inquiry storage is not configured yet. Please email limited.softcore@gmail.com.' });
    await pool.query('INSERT INTO inquiries (name,email,phone,service,budget,timeline,details) VALUES ($1,$2,$3,$4,$5,$6,$7)', [String(name).trim(), String(email).trim(), String(phone).trim(), String(service), String(budget), String(timeline), String(details).trim()]);
    res.status(201).json({ ok: true, message: 'Thanks! Your project inquiry has been submitted.' });
  } catch (e) { console.error('Inquiry error:', e.message); res.status(500).json({ error: 'Could not submit your inquiry. Please try again.' }); }
});
app.post('/api/admin/login', loginLimiter, async (req, res) => {
  if (!ADMIN_PASSWORD) return res.status(503).json({ error: 'Admin password is not configured on the server.' });
  const supplied = String(req.body?.password || '');
  const valid = supplied.length <= 200 && (await bcrypt.compare(supplied, await bcrypt.hash(ADMIN_PASSWORD, 4)));
  if (!valid) return res.status(401).json({ error: 'Incorrect password.' });
  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, { expires: Date.now() + 8 * 60 * 60 * 1000 });
  res.setHeader('Set-Cookie', `sc_admin=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`);
  res.json({ ok: true });
});
app.post('/api/admin/logout', requireAdmin, (req, res) => {
  const token = parseCookies(req).sc_admin; sessions.delete(token);
  res.setHeader('Set-Cookie', 'sc_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0');
  res.json({ ok: true });
});
app.get('/api/admin/inquiries', requireAdmin, async (req, res) => {
  if (!pool) return res.status(503).json({ error: 'Database is not configured.' });
  const result = await pool.query('SELECT id,name,email,phone,service,budget,timeline,details,status,created_at FROM inquiries ORDER BY created_at DESC LIMIT 300');
  res.json({ inquiries: result.rows });
});
app.patch('/api/admin/inquiries/:id', requireAdmin, async (req, res) => {
  if (!pool) return res.status(503).json({ error: 'Database is not configured.' });
  const allowed = ['New', 'Contacted', 'In progress', 'Completed', 'Declined'];
  const status = String(req.body?.status || '');
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid status.' });
  const result = await pool.query('UPDATE inquiries SET status=$1 WHERE id=$2 RETURNING id,status', [status, req.params.id]);
  if (!result.rowCount) return res.status(404).json({ error: 'Inquiry not found.' });
  res.json({ ok: true, inquiry: result.rows[0] });
});
app.get('/admin', (req, res) => res.sendFile(path.join(__dirname, 'public', 'admin.html')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));

initDb().then(() => {
  app.listen(PORT, () => console.log(`SoftCore Studio running on ${PORT}`));
}).catch(err => { console.error('Database initialization failed:', err); process.exit(1); });
