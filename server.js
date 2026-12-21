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

app.disable('x-powered-by');
app.set('trust proxy', 1);

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.PGSSL === 'true'
        ? { rejectUnauthorized: false }
        : undefined,
      max: 5
    })
  : null;

const sessions = new Map();
let chatbotEnabled = process.env.CHATBOT_ENABLED !== 'false';

const chatLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

const inquiryLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Too many requests. Please try again later.' }
});

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: 'draft-7',
  legacyHeaders: false
});

app.use(helmet({
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(compression());
app.use(express.json({ limit: '30kb' }));
app.use(express.urlencoded({ extended: false, limit: '30kb' }));
app.use((req, res, next) => {
  const blocked = new Set([
    '/server.js', '/package.json', '/package-lock.json',
    '/.env', '/.env.example', '/README.txt'
  ]);
  if (blocked.has(req.path) || req.path.startsWith('/.git')) {
    return res.sendStatus(404);
  }
  next();
});
app.use(express.static(__dirname, { maxAge: '1h', index: false }));

async function initDb() {
  if (!pool) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS inquiries (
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
    )
  `);
}

function parseCookies(req) {
  const raw = req.headers.cookie || '';
  const result = {};

  raw.split(';').forEach(part => {
    const i = part.indexOf('=');
    if (i < 0) return;

    try {
      result[part.slice(0, i).trim()] =
        decodeURIComponent(part.slice(i + 1).trim());
    } catch (err) {
      // Ignore malformed cookie values.
    }
  });

  return result;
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
  const m = String(message).toLowerCase().trim();

  // Common questions should receive useful answers even without a Gemini key.
  if (/what\s+(do|does)\s+(you|softcore)\s+do|what are your services|আপনারা কী করেন|তোমরা কী কাজ করো/.test(m)) {
    return 'SoftCore Limited works on game development, Android apps, websites and custom software. We can also discuss business automation based on your workflow. আপনি কী ধরনের solution খুঁজছেন?';
  }

  if (/coffee\s*shop|কফি\s*শপ/.test(m) && /automat|system|app|software|manage|order|inventory|অটোমেশন|সিস্টেম|অ্যাপ/.test(m)) {
    return 'A coffee shop system could help manage digital orders, menu updates, inventory, sales reports, customer loyalty and order notifications. To suggest the right setup, tell me: do you need a website, an Android app, a POS/inventory system, or a combination? You can also send the requirements through /#order.';
  }

  if (/automat|automation|অটোমেশন/.test(m)) {
    return 'SoftCore can discuss custom business-automation solutions. Examples include order management, customer records, inventory tracking, notifications and reporting. Which part of your business would you like to automate?';
  }

  if (/what\s+can\s+you\s+help|help\s+with|কীভাবে\s+সাহায্য/.test(m)) {
    return 'I can explain SoftCore services, discuss GlowStrike, and help outline a game, Android app, website or custom-software project. Tell me what you are planning and I will help you shape the requirements.';
  }

  if (/glowstrike/.test(m)) {
    return 'GlowStrike is a SoftCore portfolio game. You can explore it here: https://glowstrike.onrender.com/ . বাংলায়: GlowStrike আমাদের portfolio-র একটি game।';
  }
  if (/price|cost|budget|দাম|খরচ|কত টাকা/.test(m)) {
    return 'Project-এর দাম scope, features, platform ও timeline-এর ওপর নির্ভর করে। আপনার প্রয়োজন, budget এবং deadline লিখে /#order ফর্মে পাঠান। A team member can review it and discuss a quote.';
  }
  if (/order|project|build|বানাতে|তৈরি|ওয়েবসাইট|website|app|game/.test(m)) {
    return 'We can discuss game, Android app, website and custom software projects. আপনার project-এর idea, required features, budget ও timeline /#order ফর্মে লিখে পাঠান।';
  }
  if (/contact|email|যোগাযোগ/.test(m)) {
    return 'You can contact SoftCore Limited at limited.softcore@gmail.com or through our Facebook page: https://www.facebook.com/profile.php?id=61597624001604 .';
  }
  if (/service|সেবা|কাজ করেন/.test(m)) {
    return 'SoftCore works on game development, Android applications, websites and custom software. কোন ধরনের project করতে চান?';
  }

  return 'Thanks for contacting SoftCore. We work on games, Android apps, websites and custom software. Tell me what you want to build, who will use it, and the main features you need. I can help outline the project before you submit it through /#order. (বাংলা বা English—দুই ভাষাতেই লিখতে পারেন।)';
}

app.get('/api/chat/status', (req, res) => {
  res.json({ enabled: chatbotEnabled });
});

app.post('/api/chat', chatLimiter, async (req, res) => {
  try {
    if (!chatbotEnabled) {
      return res.status(503).json({ error: 'Chat assistant is temporarily unavailable.' });
    }

    const message = String(req.body?.message || '').trim();
    if (!message || message.length > 1500) {
      return res.status(400).json({ error: 'Please enter a message (up to 1500 characters).' });
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.json({ reply: localAssistantReply(message), mode: 'fallback' });
    }

    const response = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=' + encodeURIComponent(apiKey),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: CHAT_SYSTEM }] },
          contents: [{ role: 'user', parts: [{ text: message }] }],
          generationConfig: { temperature: 0.5, maxOutputTokens: 350 }
        }),
        signal: AbortSignal.timeout(18000)
      }
    );

    if (!response.ok) {
      console.error('Gemini chat error:', response.status);
      return res.json({ reply: localAssistantReply(message), mode: 'fallback' });
    }

    const data = await response.json();
    const reply = data.candidates?.[0]?.content?.parts
      ?.map(part => part.text || '')
      .join('')
      .trim();

    return res.json({
      reply: reply || localAssistantReply(message),
      mode: reply ? 'ai' : 'fallback'
    });
  } catch (err) {
    console.error('Chat error:', err.message);
    return res.json({
      reply: localAssistantReply(req.body?.message || ''),
      mode: 'fallback'
    });
  }
});

app.get('/api/admin/chatbot', requireAdmin, (req, res) => {
  res.json({
    enabled: chatbotEnabled,
    providerConfigured: !!process.env.GEMINI_API_KEY
  });
});

app.patch('/api/admin/chatbot', requireAdmin, (req, res) => {
  if (typeof req.body?.enabled !== 'boolean') {
    return res.status(400).json({ error: 'A boolean enabled value is required.' });
  }

  chatbotEnabled = req.body.enabled;
  res.json({ ok: true, enabled: chatbotEnabled });
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'SoftCore Studio',
    database: !!pool
  });
});

app.post('/api/inquiries', inquiryLimiter, async (req, res) => {
  try {
    const {
      name, email, phone = '', service, budget = '',
      timeline = '', details, website = ''
    } = req.body || {};

    // Honeypot field: bots often fill hidden website input.
    if (website) {
      return res.status(200).json({ ok: true, message: 'Inquiry received.' });
    }

    if (!name || !email || !service || !details) {
      return res.status(400).json({ error: 'Please complete all required fields.' });
    }

    if (
      String(name).length > 120 ||
      String(email).length > 254 ||
      String(phone).length > 40 ||
      String(service).length > 80 ||
      String(budget).length > 80 ||
      String(timeline).length > 80 ||
      String(details).length > 5000
    ) {
      return res.status(400).json({ error: 'One or more fields are too long.' });
    }

    if (!/^\S+@\S+\.\S+$/.test(String(email))) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    if (!pool) {
      return res.status(503).json({
        error: 'Project inquiry storage is not configured yet. Please email limited.softcore@gmail.com.'
      });
    }

    await pool.query(
      `INSERT INTO inquiries (name,email,phone,service,budget,timeline,details)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        String(name).trim(),
        String(email).trim(),
        String(phone).trim(),
        String(service).trim(),
        String(budget).trim(),
        String(timeline).trim(),
        String(details).trim()
      ]
    );

    return res.status(201).json({
      ok: true,
      message: 'Thanks! Your project inquiry has been submitted.'
    });
  } catch (err) {
    console.error('Inquiry error:', err.message);
    return res.status(500).json({ error: 'Could not submit your inquiry. Please try again.' });
  }
});

app.post('/api/admin/login', loginLimiter, async (req, res) => {
  try {
    if (!ADMIN_PASSWORD) {
      return res.status(503).json({ error: 'Admin password is not configured on the server.' });
    }

    const supplied = String(req.body?.password || '');
    const valid = supplied.length <= 200 &&
      (await bcrypt.compare(supplied, await bcrypt.hash(ADMIN_PASSWORD, 10)));

    if (!valid) {
      return res.status(401).json({ error: 'Incorrect password.' });
    }

    const token = crypto.randomBytes(32).toString('hex');
    sessions.set(token, { expires: Date.now() + 8 * 60 * 60 * 1000 });

    res.setHeader(
      'Set-Cookie',
      `sc_admin=${token}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=28800`
    );

    return res.json({ ok: true });
  } catch (err) {
    console.error('Admin login error:', err.message);
    return res.status(500).json({ error: 'Could not sign in. Please try again.' });
  }
});

app.post('/api/admin/logout', requireAdmin, (req, res) => {
  const token = parseCookies(req).sc_admin;
  sessions.delete(token);

  res.setHeader(
    'Set-Cookie',
    'sc_admin=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0'
  );

  res.json({ ok: true });
});

app.get('/api/admin/inquiries', requireAdmin, async (req, res) => {
  try {
    if (!pool) {
      return res.status(503).json({ error: 'Database is not configured.' });
    }

    const result = await pool.query(
      `SELECT id,name,email,phone,service,budget,timeline,details,status,created_at
       FROM inquiries ORDER BY created_at DESC LIMIT 300`
    );

    return res.json({ inquiries: result.rows });
  } catch (err) {
    console.error('Admin inquiry read error:', err.message);
    return res.status(500).json({ error: 'Could not load inquiries.' });
  }
});

app.patch('/api/admin/inquiries/:id', requireAdmin, async (req, res) => {
  try {
    if (!pool) {
      return res.status(503).json({ error: 'Database is not configured.' });
    }

    if (!/^\d+$/.test(req.params.id)) {
      return res.status(400).json({ error: 'Invalid inquiry ID.' });
    }

    const allowed = ['New', 'Contacted', 'In progress', 'Completed', 'Declined'];
    const status = String(req.body?.status || '');

    if (!allowed.includes(status)) {
      return res.status(400).json({ error: 'Invalid status.' });
    }

    const result = await pool.query(
      'UPDATE inquiries SET status=$1 WHERE id=$2 RETURNING id,status',
      [status, req.params.id]
    );

    if (!result.rowCount) {
      return res.status(404).json({ error: 'Inquiry not found.' });
    }

    return res.json({ ok: true, inquiry: result.rows[0] });
  } catch (err) {
    console.error('Admin inquiry update error:', err.message);
    return res.status(500).json({ error: 'Could not update inquiry status.' });
  }
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

initDb()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`SoftCore Studio running on port ${PORT}`);
    });
  })
  .catch(err => {
    console.error('Database initialization failed:', err);
    process.exit(1);
  });

process.on('SIGTERM', async () => {
  if (pool) await pool.end();
  process.exit(0);
});
