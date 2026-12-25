'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 8080);
const PUBLIC = path.join(__dirname, '..', 'public');
const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'app.sqlite');
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 1_000_000;

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);
db.exec(`
  PRAGMA foreign_keys = ON;
  PRAGMA journal_mode = WAL;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    document TEXT UNIQUE NOT NULL,
    type TEXT NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT,
    balance_cents INTEGER NOT NULL DEFAULT 0,
    total_network INTEGER,
    bank_name TEXT NOT NULL DEFAULT 'Banco do Brasil'
  );
  CREATE TABLE IF NOT EXISTS referrals (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    joined_at TEXT NOT NULL,
    category TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS offers (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    description TEXT NOT NULL,
    neighborhood TEXT NOT NULL,
    distance TEXT NOT NULL,
    price_visitor TEXT NOT NULL,
    price_vip TEXT NOT NULL,
    price_free TEXT NOT NULL,
    image TEXT NOT NULL,
    fallback_icon TEXT NOT NULL,
    note TEXT,
    category TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS transfers (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    amount_cents INTEGER NOT NULL,
    status TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS business_events (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id),
    action TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS plans (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    price_cents INTEGER NOT NULL DEFAULT 0,
    discount_multiplier INTEGER NOT NULL DEFAULT 1,
    description TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS subscriptions (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan_id TEXT NOT NULL REFERENCES plans(id),
    status TEXT NOT NULL,
    started_at TEXT,
    current_period_end TEXT,
    payment_reference TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, plan_id)
  );
  CREATE TABLE IF NOT EXISTS user_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    birth_date TEXT,
    email TEXT,
    postal_code TEXT,
    address TEXT,
    neighborhood TEXT,
    city TEXT,
    state TEXT,
    country TEXT NOT NULL DEFAULT 'Brasil',
    whatsapp TEXT,
    instagram TEXT,
    facebook TEXT
  );
  CREATE TABLE IF NOT EXISTS business_profiles (
    user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    subtype TEXT NOT NULL,
    responsible_name TEXT NOT NULL,
    responsible_document TEXT NOT NULL,
    birth_date TEXT,
    professional_council TEXT,
    professional_number TEXT,
    business_document TEXT,
    legal_name TEXT,
    trade_name TEXT,
    permit_number TEXT,
    postal_code TEXT,
    address TEXT,
    complement TEXT,
    neighborhood TEXT,
    city TEXT,
    state TEXT,
    country TEXT NOT NULL DEFAULT 'Brasil',
    phone TEXT,
    facebook TEXT,
    instagram TEXT,
    website TEXT,
    ecommerce TEXT,
    email TEXT,
    opening_hours TEXT,
    logo_url TEXT
  );
  CREATE TABLE IF NOT EXISTS coupons (
    id INTEGER PRIMARY KEY,
    code TEXT UNIQUE NOT NULL,
    offer_id INTEGER NOT NULL REFERENCES offers(id),
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    plan_id TEXT NOT NULL,
    price_label TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'valid',
    issued_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    expires_at TEXT NOT NULL,
    redeemed_at TEXT,
    validated_by INTEGER REFERENCES users(id)
  );
  CREATE UNIQUE INDEX IF NOT EXISTS coupons_one_valid_per_user_offer
    ON coupons(user_id, offer_id) WHERE status = 'valid';
  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    subscription_id INTEGER REFERENCES subscriptions(id),
    plan_id TEXT NOT NULL,
    amount_cents INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    provider TEXT NOT NULL DEFAULT 'simulated',
    external_reference TEXT UNIQUE NOT NULL,
    event_id TEXT UNIQUE,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    paid_at TEXT,
    refunded_at TEXT,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS support_messages (
    id INTEGER PRIMARY KEY,
    user_id INTEGER REFERENCES users(id),
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS terms_acceptances (
    id INTEGER PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    document_name TEXT NOT NULL,
    document_version TEXT NOT NULL,
    accepted_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(user_id, document_name, document_version)
  );
`);

// Existing databases predate per-user random password salts. Keep them usable;
// their password hash is upgraded after the next successful login.
const userColumns = db.prepare('PRAGMA table_info(users)').all().map(column => column.name);
if (!userColumns.includes('password_salt')) {
  db.exec('ALTER TABLE users ADD COLUMN password_salt TEXT');
}

const offerColumns = db.prepare('PRAGMA table_info(offers)').all().map(column => column.name);
for (const [column, definition] of [
  ['owner_user_id', 'INTEGER REFERENCES users(id)'],
  ['valid_from', 'TEXT'],
  ['valid_until', 'TEXT'],
  ['weekdays', "TEXT NOT NULL DEFAULT '0,1,2,3,4,5,6'"],
  ['holiday', 'INTEGER NOT NULL DEFAULT 1'],
  ['quantity_total', 'INTEGER'],
  ['status', "TEXT NOT NULL DEFAULT 'active'"],
  ['title', 'TEXT'],
  ['discount_percent', 'REAL'],
  ['ethical_restriction', 'INTEGER NOT NULL DEFAULT 0'],
  ['online_service', 'INTEGER NOT NULL DEFAULT 0'],
  ['delivery', 'INTEGER NOT NULL DEFAULT 0'],
  ['complement', 'TEXT'],
  ['city', 'TEXT'],
  ['state', 'TEXT'],
  ['country', "TEXT NOT NULL DEFAULT 'Brasil'"],
  ['regulation', 'TEXT'],
  ['contact_channels', 'TEXT'],
  ['opening_hours', 'TEXT'],
  ['created_at', 'TEXT'],
  ['updated_at', 'TEXT']
]) {
  if (!offerColumns.includes(column)) db.exec(`ALTER TABLE offers ADD COLUMN ${column} ${definition}`);
}

function passwordHash(password, salt) {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function hashesMatch(actual, expected) {
  if (typeof actual !== 'string' || typeof expected !== 'string') return false;
  const actualBytes = Buffer.from(actual, 'hex');
  const expectedBytes = Buffer.from(expected, 'hex');
  return actualBytes.length === expectedBytes.length && actualBytes.length > 0 &&
    crypto.timingSafeEqual(actualBytes, expectedBytes);
}

function verifyPassword(user, password) {
  if (user.password_salt) {
    return hashesMatch(passwordHash(password, user.password_salt), user.password_hash);
  }

  // Compatibility with the original deterministic document-based salt.
  if (!hashesMatch(passwordHash(password, user.document), user.password_hash)) return false;
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ? AND password_salt IS NULL')
    .run(salt, passwordHash(password, salt), user.id);
  return true;
}

function isValidCpf(document) {
  if (!/^\d{11}$/.test(document) || /^(\d)\1{10}$/.test(document)) return false;
  const digit = (slice, startWeight) => {
    const sum = [...slice].reduce((total, value, index) => total + Number(value) * (startWeight - index), 0);
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  return digit(document.slice(0, 9), 10) === Number(document[9]) &&
    digit(document.slice(0, 10), 11) === Number(document[10]);
}

function isValidCnpj(document) {
  if (!/^\d{14}$/.test(document) || /^(\d)\1{13}$/.test(document)) return false;
  const digit = (slice, weights) => {
    const sum = [...slice].reduce((total, value, index) => total + Number(value) * weights[index], 0);
    const remainder = sum % 11;
    return remainder < 2 ? 0 : 11 - remainder;
  };
  const first = digit(document.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const second = digit(document.slice(0, 12) + first, [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return first === Number(document[12]) && second === Number(document[13]);
}

const demoUsers = [
  {
    document: '11111111111', type: 'pf', name: 'João Silva', balance: 150000,
    referrals: [
      ['Padaria do Zé', '10/10', 'Master'], ['Maria Silva', '11/10', 'Vip'],
      ['Pedro Alves', '11/10', 'Vip'], ['Ana Costa', '12/10', 'Vip'],
      ['Carlos Edu', '12/10', 'Free'], ['Bia Santos', '13/10', 'Vip'],
      ['Rui Barbosa', '14/10', 'Vip'], ['Lara Croft', '15/10', 'Vip'],
      ['Bruce Wayne', '16/10', 'Free'], ['Clark Kent', '17/10', 'Vip']
    ]
  },
  {
    document: '22222222222', type: 'pf', name: 'Maria Souza', balance: 400000, total: 40,
    referrals: [
      ['Salão Beleza Elegance', '01/10', 'Master'], ['Dentista Dr. Paulo', '05/10', 'Master'],
      ['Oficina do Tonho', '10/10', 'Master'], ['Indicado Vip 1', '02/10', 'Vip'],
      ['Indicado Vip 2', '03/10', 'Vip'], ['+35 Indicados Diversos', 'Vários', 'Vip']
    ]
  },
  {
    document: '33333333333', type: 'pf', name: 'Pedro Alves', balance: 80000,
    referrals: [['Amigo 1', '02/10', 'Vip'], ['Primo 2', '03/10', 'Free'], ['Vizinho 3', '04/10', 'Vip']]
  },
  { document: '11111111000111', type: 'pj', name: "Restaurante D'Friends", balance: 0, referrals: [] }
];

for (const user of demoUsers) {
  let row = db.prepare('SELECT id FROM users WHERE document = ?').get(user.document);
  let userId = row?.id;
  if (!row) {
    const salt = crypto.randomBytes(16).toString('hex');
    userId = db.prepare(`
      INSERT INTO users(document, type, name, password_hash, password_salt, balance_cents, total_network)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      user.document, user.type, user.name, passwordHash('123456', salt), salt,
      user.balance, user.total ?? null
    ).lastInsertRowid;
  }
  if (!db.prepare('SELECT 1 FROM referrals WHERE user_id = ? LIMIT 1').get(userId)) {
    const insertReferral = db.prepare('INSERT INTO referrals(user_id, name, joined_at, category) VALUES (?, ?, ?, ?)');
    for (const referral of user.referrals) insertReferral.run(userId, ...referral);
  }
}

const planSeed = [
  ['visitor', 'Visitante', 0, 1, 'Compra com desconto 1x, conforme a oferta.'],
  ['free', 'Free', 0, 2, 'Cadastro gratuito com descontos 2x, conforme a oferta.'],
  ['vip', 'VIP', 2999, 4, 'Assinatura mensal com descontos 4x e bônus por indicações.'],
  ['master', 'Master', 14999, 4, 'Assinatura mensal para anunciar produtos e serviços e receber bônus por indicações.']
];
const insertPlan = db.prepare(`
  INSERT INTO plans(id, name, price_cents, discount_multiplier, description) VALUES (?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET name = excluded.name, price_cents = excluded.price_cents,
    discount_multiplier = excluded.discount_multiplier, description = excluded.description
`);
for (const plan of planSeed) insertPlan.run(...plan);

// Contas anteriores ganham uma assinatura compatível sem apagar o histórico da POC.
// As contas de demonstração preservam o comportamento já conhecido.
for (const existingUser of db.prepare('SELECT id, document, type FROM users').all()) {
  if (db.prepare('SELECT 1 FROM subscriptions WHERE user_id = ? LIMIT 1').get(existingUser.id)) continue;
  const isDemo = ['11111111111','22222222222','33333333333','11111111000111'].includes(existingUser.document);
  const planId = existingUser.type === 'pj' ? 'master' : (isDemo ? 'vip' : 'free');
  const status = isDemo || planId === 'free' ? 'active' : 'pending_payment';
  db.prepare(`
    INSERT INTO subscriptions(user_id, plan_id, status, started_at)
    VALUES (?, ?, ?, CASE WHEN ? = 'active' THEN CURRENT_TIMESTAMP ELSE NULL END)
  `).run(existingUser.id, planId, status, status);
}

// Add a small, realistic wallet history to the released demo account once.
// Each seeded withdrawal is reflected in the remaining wallet balance.
const releasedDemoUser = db.prepare('SELECT id FROM users WHERE document = ?').get('11111111111');
if (releasedDemoUser && !db.prepare('SELECT 1 FROM transfers WHERE user_id = ? LIMIT 1').get(releasedDemoUser.id)) {
  const demoTransfers = [
    [25000, 'concluido', '2026-11-05 14:25:00'],
    [18540, 'concluido', '2026-10-21 10:12:00'],
    [12000, 'agendado', '2026-10-09 16:40:00'],
    [7500, 'concluido', '2026-09-16 09:05:00']
  ];
  const totalSeededCents = demoTransfers.reduce((total, [amount]) => total + amount, 0);
  db.exec('BEGIN IMMEDIATE');
  try {
    const insertTransfer = db.prepare(
      'INSERT INTO transfers(user_id, amount_cents, status, created_at) VALUES (?, ?, ?, ?)'
    );
    for (const [amount, status, createdAt] of demoTransfers) {
      insertTransfer.run(releasedDemoUser.id, amount, status, createdAt);
    }
    db.prepare('UPDATE users SET balance_cents = MAX(0, balance_cents - ?) WHERE id = ?')
      .run(totalSeededCents, releasedDemoUser.id);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

const offers = [
  [1, "D'FRIENDS", 'Bacalhau, carnes e drinks em um ambiente acolhedor.', 'Taquara', '2,5 Km', '120,00', '96,00', '108,00', '/images/empresas/d-friends.svg', 'ph-fork-knife', null, 'gastronomia'],
  [2, 'CLÍNICA DR. JACOB', 'Odontologia estética e cuidado preventivo.', 'Barra', '8 Km', 'Consulte', '-20%', '-10%', '/images/empresas/clinica-dr-jacob.svg', 'ph-tooth', 'Sujeito às normas do conselho.', 'saude'],
  [3, 'COLÉGIO APRENDER', 'Educação infantil com experiências práticas.', 'Freguesia', '3,2 Km', '1.000,00', '800,00', '900,00', '/images/empresas/colegio-aprender.svg', 'ph-student', null, 'educacao'],
  [4, 'MORADA URBANA', 'Consultoria para encontrar seu próximo lar.', 'Tijuca', '4,1 Km', 'Consulte', 'Avaliação grátis', 'Visita exclusiva', '/images/empresas/morada-urbana.svg', 'ph-buildings', 'Atendimento com hora marcada.', 'imoveis'],
  [5, 'SABOR & BRASA', 'Grelhados, pratos da casa e almoço executivo.', 'Vila Isabel', '3,8 Km', '89,90', '71,92', '80,91', '/images/empresas/sabor-e-brasa.svg', 'ph-fire', null, 'gastronomia'],
  [6, 'CLÍNICA BEM VIVER', 'Consultas integradas para cuidar da sua saúde.', 'Méier', '6,4 Km', '180,00', '144,00', '162,00', '/images/empresas/clinica-bem-viver.svg', 'ph-heartbeat', null, 'saude'],
  [7, 'PASSO LEVE', 'Treinos funcionais e planos de atividade física.', 'Grajaú', '2,9 Km', '149,90', '119,92', '134,91', '/images/empresas/passo-leve.svg', 'ph-barbell', 'Consulte horários disponíveis.', 'fitness'],
  [8, 'CASA CORA', 'Peças de decoração e presentes feitos à mão.', 'Botafogo', '7,2 Km', 'Consulte', '-20%', '-10%', '/images/empresas/casa-cora.svg', 'ph-armchair', null, 'casa'],
  [9, 'GIRO CERTO AUTO', 'Revisão, alinhamento e serviços para seu carro.', 'Pechincha', '5,6 Km', '320,00', '256,00', '288,00', '/images/empresas/giro-certo-auto.svg', 'ph-car', 'Peças cobradas à parte.', 'auto'],
  [10, 'PETAL & PATA', 'Banho, tosa e cuidado gentil para seu pet.', 'Andaraí', '4,7 Km', '95,00', '76,00', '85,50', '/images/empresas/petal-e-pata.svg', 'ph-paw-print', null, 'pet'],
  [11, 'REFÚGIO DA SERRA', 'Hospedagem charmosa para descansar perto da natureza.', 'Teresópolis', '72 Km', '420,00', '336,00', '378,00', '/images/empresas/refugio-da-serra.svg', 'ph-mountains', 'Valores variam conforme a temporada.', 'turismo'],
  [12, 'MERCADO RAIZ', 'Produtos frescos, orgânicos e itens da feira local.', 'Laranjeiras', '9,3 Km', 'Consulte', '-15%', '-8%', '/images/empresas/mercado-raiz.svg', 'ph-basket', null, 'mercado'],
  [13, 'ESPAÇO NUVEM', 'Salas privativas e espaços flexíveis para trabalhar.', 'Centro', '10 Km', '80,00', '64,00', '72,00', '/images/empresas/espaco-nuvem.svg', 'ph-laptop', null, 'servicos'],
  [14, 'JARDIM SOLAR', 'Imóveis residenciais com atendimento personalizado.', 'Recreio', '12 Km', 'Consulte', 'Análise grátis', 'Visita VIP', '/images/empresas/jardim-solar.svg', 'ph-house-line', null, 'imoveis'],
  [15, 'GRÃO DE AFETO', 'Cafés especiais, pães artesanais e doces frescos.', 'Catete', '8,1 Km', '32,00', '25,60', '28,80', '/images/empresas/grao-de-afeto.svg', 'ph-coffee', null, 'gastronomia'],
  [16, 'BRILHO NATURAL', 'Cuidado para unhas, pele e bem-estar.', 'Copacabana', '6,8 Km', '110,00', '88,00', '99,00', '/images/empresas/brilho-natural.svg', 'ph-sparkle', null, 'beleza']
];
const insertOffer = db.prepare(`
  INSERT INTO offers(id, name, description, neighborhood, distance, price_visitor, price_vip, price_free, image, fallback_icon, note, category) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name, description = excluded.description, neighborhood = excluded.neighborhood,
    distance = excluded.distance, price_visitor = excluded.price_visitor, price_vip = excluded.price_vip,
    price_free = excluded.price_free, image = excluded.image, fallback_icon = excluded.fallback_icon,
    note = excluded.note, category = excluded.category
`);
for (const offer of offers) insertOffer.run(...offer);
db.prepare(`
  UPDATE offers SET valid_from = COALESCE(valid_from, '2026-01-01'),
    valid_until = COALESCE(valid_until, '2027-12-31'),
    weekdays = COALESCE(NULLIF(weekdays, ''), '0,1,2,3,4,5,6'),
    status = COALESCE(NULLIF(status, ''), 'active')
`).run();
const demoBusiness = db.prepare("SELECT id FROM users WHERE document = '11111111000111'").get();
if (demoBusiness) db.prepare('UPDATE offers SET owner_user_id = ? WHERE id = 1').run(demoBusiness.id);

const categories = [
  { id: 'todos', label: 'Todos', icon: 'ph-squares-four' },
  { id: 'gastronomia', label: 'Comida', icon: 'ph-fork-knife' },
  { id: 'saude', label: 'Saúde', icon: 'ph-heartbeat' },
  { id: 'educacao', label: 'Educação', icon: 'ph-student' },
  { id: 'imoveis', label: 'Imóveis', icon: 'ph-buildings' },
  { id: 'fitness', label: 'Esportes', icon: 'ph-barbell' },
  { id: 'casa', label: 'Casa', icon: 'ph-armchair' },
  { id: 'auto', label: 'Veículos', icon: 'ph-car' },
  { id: 'pet', label: 'Pets', icon: 'ph-paw-print' },
  { id: 'turismo', label: 'Turismo', icon: 'ph-mountains' },
  { id: 'mercado', label: 'Mercados', icon: 'ph-basket' },
  { id: 'servicos', label: 'Serviços', icon: 'ph-laptop' },
  { id: 'beleza', label: 'Beleza', icon: 'ph-sparkle' }
];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(res, status, data, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...headers
  });
  res.end(JSON.stringify(data));
}

function readCookies(req) {
  const result = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0) continue;
    const key = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    try { result[key] = decodeURIComponent(value); } catch { /* Ignore malformed cookie values. */ }
  }
  return result;
}

function tokenHash(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function currentUser(req) {
  const token = readCookies(req).eq_session;
  if (!token) return null;
  const hash = tokenHash(token);
  const session = db.prepare('SELECT user_id, expires_at FROM sessions WHERE token_hash = ?').get(hash);
  if (!session) return null;
  if (session.expires_at <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash);
    return null;
  }
  return db.prepare('SELECT * FROM users WHERE id = ?').get(session.user_id) || null;
}

function subscriptionFor(userId) {
  return db.prepare(`
    SELECT s.plan_id AS planId, p.name AS planName, p.price_cents AS priceCents,
      p.discount_multiplier AS discountMultiplier, s.status, s.started_at AS startedAt,
      s.current_period_end AS currentPeriodEnd
    FROM subscriptions s JOIN plans p ON p.id = s.plan_id
    WHERE s.user_id = ?
    ORDER BY CASE s.status WHEN 'active' THEN 0 WHEN 'pending_payment' THEN 1 ELSE 2 END, s.id DESC
    LIMIT 1
  `).get(userId) || null;
}

function refreshExpiredCoupons() {
  db.prepare(`
    UPDATE coupons SET status = 'expired'
    WHERE status = 'valid' AND date(expires_at) < date('now', 'localtime')
  `).run();
}

function couponView(row) {
  return {
    id: row.id,
    code: row.code,
    offerId: row.offer_id,
    offerName: row.offer_name,
    neighborhood: row.neighborhood,
    plan: row.plan_id,
    priceLabel: row.price_label,
    status: row.status,
    issuedAt: row.issued_at,
    expiresAt: row.expires_at,
    redeemedAt: row.redeemed_at,
    validatedBy: row.validated_by
  };
}

function couponById(id) {
  const row = db.prepare(`
    SELECT c.*, o.name AS offer_name, o.neighborhood
    FROM coupons c JOIN offers o ON o.id = c.offer_id WHERE c.id = ?
  `).get(id);
  return row ? couponView(row) : null;
}

function saoPauloWeekday() {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Sao_Paulo', weekday: 'short' }).format(new Date());
  return { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[parts];
}

function saoPauloDate() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

function businessOfferView(row) {
  const today = saoPauloDate();
  const current = row.status === 'active' && (!row.valid_from || row.valid_from <= today) && (!row.valid_until || row.valid_until >= today);
  return {
    id: row.id, ownerUserId: row.owner_user_id, name: row.name, title: row.title || row.name,
    description: row.description, neighborhood: row.neighborhood, distance: row.distance,
    priceVisitor: row.price_visitor, priceFree: row.price_free, priceVip: row.price_vip,
    image: row.image, note: row.note, category: row.category, validFrom: row.valid_from,
    validUntil: row.valid_until, weekdays: String(row.weekdays || '').split(',').filter(Boolean).map(Number),
    holiday: Boolean(row.holiday), quantityTotal: row.quantity_total, status: row.status, current,
    discountPercent: row.discount_percent, ethicalRestriction: Boolean(row.ethical_restriction),
    onlineService: Boolean(row.online_service), delivery: Boolean(row.delivery),
    complement: row.complement, city: row.city, state: row.state, country: row.country,
    regulation: row.regulation, contactChannels: row.contact_channels, openingHours: row.opening_hours,
    couponsValid: row.coupons_valid || 0, couponsRedeemed: row.coupons_redeemed || 0,
    couponsExpired: row.coupons_expired || 0
  };
}

function validateBusinessOffer(data, user) {
  const category = cleanText(data.category, 40);
  if (!categories.some(item => item.id === category && item.id !== 'todos')) {
    throw new HttpError(400, 'Escolha uma categoria válida para o anúncio.');
  }
  const validFrom = cleanText(data.validFrom, 10);
  const validUntil = cleanText(data.validUntil, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(validFrom) || !/^\d{4}-\d{2}-\d{2}$/.test(validUntil) || validUntil < validFrom) {
    throw new HttpError(400, 'Informe datas inicial e final válidas para a promoção.');
  }
  const weekdays = Array.isArray(data.weekdays) ? [...new Set(data.weekdays.map(Number))] : [];
  if (!weekdays.length || weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6)) {
    throw new HttpError(400, 'Escolha pelo menos um dia da semana para a promoção.');
  }
  const quantityTotal = data.quantityTotal === '' || data.quantityTotal === null || data.quantityTotal === undefined
    ? null : Number(data.quantityTotal);
  if (quantityTotal !== null && (!Number.isInteger(quantityTotal) || quantityTotal < 1 || quantityTotal > 1000000)) {
    throw new HttpError(400, 'Informe uma quantidade válida de cupons ou deixe em branco.');
  }
  const discountPercent = data.discountPercent === '' || data.discountPercent === null || data.discountPercent === undefined
    ? null : Number(data.discountPercent);
  if (discountPercent !== null && (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100)) {
    throw new HttpError(400, 'Informe um percentual de desconto entre 0 e 100.');
  }
  const state = cleanText(data.state, 2).toUpperCase();
  if (state && !/^[A-Z]{2}$/.test(state)) throw new HttpError(400, 'Informe a UF com 2 letras.');
  const image = validUrl(data.image, 'a foto do produto') || '/images/empresas/d-friends.svg';
  const categoryIcon = categories.find(item => item.id === category)?.icon || 'ph-storefront';
  return {
    name: requiredText(data.name || user.name, 'o nome do anunciante', 120),
    title: requiredText(data.title, 'o nome do produto ou serviço', 160),
    description: requiredText(data.description, 'a descrição do anúncio', 500),
    neighborhood: requiredText(data.neighborhood, 'o bairro da promoção', 100),
    distance: optionalText(data.distance, 30) || 'Consulte',
    priceVisitor: requiredText(data.priceVisitor, 'o preço ou desconto do Visitante', 60),
    priceFree: requiredText(data.priceFree, 'o preço ou desconto Free', 60),
    priceVip: requiredText(data.priceVip, 'o preço ou desconto VIP', 60),
    image, fallbackIcon: categoryIcon,
    note: optionalText(data.note, 300), category,
    validFrom, validUntil, weekdays: weekdays.sort().join(','),
    holiday: data.holiday === true ? 1 : 0, quantityTotal,
    discountPercent,
    ethicalRestriction: data.ethicalRestriction === true ? 1 : 0,
    onlineService: data.onlineService === true ? 1 : 0,
    delivery: data.delivery === true ? 1 : 0,
    complement: optionalText(data.complement, 160),
    city: optionalText(data.city, 100), state: state || null,
    country: optionalText(data.country, 60) || 'Brasil',
    regulation: optionalText(data.regulation, 1000),
    contactChannels: optionalText(data.contactChannels, 500),
    openingHours: optionalText(data.openingHours, 500)
  };
}

function requireActiveMaster(user) {
  if (user.type !== 'pj') throw new HttpError(403, 'Esta área está disponível para anunciantes Master.');
  if (!subscriptionIsActive(subscriptionFor(user.id))) {
    throw new HttpError(403, 'O plano Master está pendente de pagamento. Os anúncios serão liberados após a confirmação.');
  }
}

function subscriptionIsActive(subscription) {
  if (!subscription) return false;
  if (subscription.status === 'active') return true;
  return subscription.status === 'cancelled' && subscription.currentPeriodEnd &&
    subscription.currentPeriodEnd >= saoPauloDate();
}

function paymentView(row) {
  return {
    id: row.id, plan: row.plan_id, amountCents: row.amount_cents, status: row.status,
    provider: row.provider, externalReference: row.external_reference, eventId: row.event_id,
    createdAt: row.created_at, paidAt: row.paid_at, refundedAt: row.refunded_at
  };
}

function processSimulatedPaymentEvent({ paymentId, externalReference, eventId, status }) {
  if (!['approved', 'refused', 'expired', 'refunded'].includes(status)) {
    throw new HttpError(400, 'Status de pagamento simulado inválido.');
  }
  const cleanEventId = cleanText(eventId, 120);
  if (!cleanEventId) throw new HttpError(400, 'Informe o identificador do evento.');
  const already = db.prepare('SELECT * FROM payments WHERE event_id = ?').get(cleanEventId);
  if (already) return { payment: paymentView(already), duplicate: true };
  const payment = paymentId
    ? db.prepare('SELECT * FROM payments WHERE id = ?').get(Number(paymentId))
    : db.prepare('SELECT * FROM payments WHERE external_reference = ?').get(cleanText(externalReference, 120));
  if (!payment) throw new HttpError(404, 'Pagamento não encontrado.');
  if (payment.provider !== 'simulated') throw new HttpError(400, 'Este pagamento não é simulado.');
  if (payment.status !== 'pending' && !(status === 'refunded' && payment.status === 'approved')) {
    return { payment: paymentView(payment), duplicate: true };
  }
  db.exec('BEGIN IMMEDIATE');
  try {
    const raced = db.prepare('SELECT * FROM payments WHERE event_id = ?').get(cleanEventId);
    if (raced) {
      db.exec('COMMIT');
      return { payment: paymentView(raced), duplicate: true };
    }
    db.prepare(`
      UPDATE payments SET status = ?, event_id = ?, updated_at = CURRENT_TIMESTAMP,
        paid_at = CASE WHEN ? = 'approved' THEN CURRENT_TIMESTAMP ELSE paid_at END,
        refunded_at = CASE WHEN ? = 'refunded' THEN CURRENT_TIMESTAMP ELSE refunded_at END
      WHERE id = ?
    `).run(status, cleanEventId, status, status, payment.id);
    if (status === 'approved') {
      db.prepare(`
        UPDATE subscriptions SET status = 'active', started_at = COALESCE(started_at, CURRENT_TIMESTAMP),
          current_period_end = date('now', 'localtime', '+30 days'), payment_reference = ?,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = ?
      `).run(payment.external_reference, payment.subscription_id);
    } else if (status === 'refunded') {
      db.prepare(`
        UPDATE subscriptions SET status = 'refunded', updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `).run(payment.subscription_id);
    }
    const updated = db.prepare('SELECT * FROM payments WHERE id = ?').get(payment.id);
    db.exec('COMMIT');
    return { payment: paymentView(updated), duplicate: false };
  } catch (error) {
    db.exec('ROLLBACK');
    if (error.code === 'ERR_SQLITE_CONSTRAINT_UNIQUE') {
      const raced = db.prepare('SELECT * FROM payments WHERE event_id = ?').get(cleanEventId);
      if (raced) return { payment: paymentView(raced), duplicate: true };
    }
    throw error;
  }
}

function cleanText(value, maxLength = 200) {
  const text = String(value ?? '').trim().replace(/\s+/g, ' ');
  return text.slice(0, maxLength);
}

function requiredText(value, label, maxLength = 200) {
  const text = cleanText(value, maxLength);
  if (text.length < 2) throw new HttpError(400, `Informe ${label}.`);
  return text;
}

function optionalText(value, maxLength = 200) {
  const text = cleanText(value, maxLength);
  return text || null;
}

function validBirthDate(value) {
  const text = cleanText(value, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T12:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text || date > new Date()) return null;
  return text;
}

function validEmail(value, required = false) {
  const email = cleanText(value, 160).toLowerCase();
  if (!email && !required) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new HttpError(400, 'Informe um e-mail válido.');
  return email;
}

function validUrl(value, label) {
  const url = optionalText(value, 300);
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('protocol');
  } catch {
    throw new HttpError(400, `Informe uma URL válida para ${label}.`);
  }
  return url;
}

function publicUser(user) {
  const subscription = subscriptionFor(user.id);
  const profile = db.prepare('SELECT * FROM user_profiles WHERE user_id = ?').get(user.id) || null;
  const businessProfile = db.prepare('SELECT * FROM business_profiles WHERE user_id = ?').get(user.id) || null;
  return {
    id: user.id,
    type: user.type,
    name: user.name,
    document: user.document,
    balanceCents: user.balance_cents,
    bankName: user.bank_name,
    plan: subscription?.planId || (user.type === 'pj' ? 'master' : 'free'),
    planName: subscription?.planName || (user.type === 'pj' ? 'Master' : 'Free'),
    subscriptionStatus: subscription?.status || 'active',
    subscription,
    profile,
    businessProfile
  };
}

function dashboard(user) {
  const network = db.prepare(`
    SELECT name, joined_at AS data, category AS cat
    FROM referrals WHERE user_id = ? ORDER BY id DESC
  `).all(user.id);
  const masters = network.filter(person => person.cat === 'Master').length;
  const total = user.total_network ?? network.length;
  const meta = Math.ceil(total * 0.1);
  const releaseRatio = meta ? Math.min(1, masters / meta) : 0;
  const percent = Math.round(releaseRatio * 100);
  const transferredCents = db.prepare(`
    SELECT COALESCE(SUM(amount_cents), 0) AS total
    FROM transfers WHERE user_id = ?
  `).get(user.id).total;
  const generatedCents = user.balance_cents + transferredCents;
  const earnedReleaseCents = Math.floor(generatedCents * releaseRatio);
  const releasedCents = Math.max(0, Math.min(user.balance_cents, earnedReleaseCents - transferredCents));

  return {
    user: publicUser(user),
    network,
    totalPeople: total,
    masters,
    meta,
    percent,
    generatedCents,
    releasedCents,
    retainedCents: user.balance_cents - releasedCents
  };
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(Date.now());
  db.prepare('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)')
    .run(tokenHash(token), userId, Date.now() + SESSION_TTL_MS);
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return {
    token,
    cookie: `eq_session=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${secure}`
  };
}

function clearSessionCookie() {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `eq_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure}`;
}

async function readJsonBody(req) {
  const chunks = [];
  let size = 0;
  let tooLarge = false;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) {
      tooLarge = true;
      chunks.length = 0;
      continue;
    }
    if (!tooLarge) chunks.push(Buffer.from(chunk));
  }
  if (tooLarge) throw new HttpError(413, 'A solicitação excede o tamanho permitido.');
  if (size === 0) return {};
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new HttpError(400, 'Envie um JSON válido.'); }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new HttpError(400, 'Envie um objeto JSON válido.');
  }
  return data;
}

function getOfferCounts() {
  return Object.fromEntries(categories.map(category => [
    category.id,
    category.id === 'todos'
      ? db.prepare('SELECT COUNT(*) AS count FROM offers').get().count
      : db.prepare('SELECT COUNT(*) AS count FROM offers WHERE category = ?').get(category.id).count
  ]));
}

async function handleApi(req, res, url) {
  const route = url.pathname;

  if (['POST', 'PUT', 'DELETE'].includes(req.method)) {
    const contentTypeHeader = String(req.headers['content-type'] || '').toLowerCase();
    if (!contentTypeHeader.startsWith('application/json')) {
      throw new HttpError(415, 'Esta rota aceita apenas JSON.');
    }
    const origin = req.headers.origin;
    if (origin) {
      let originHost;
      try { originHost = new URL(origin).host; } catch { throw new HttpError(403, 'Origem não permitida.'); }
      if (originHost.toLowerCase() !== String(req.headers.host || '').toLowerCase()) {
        throw new HttpError(403, 'Origem não permitida.');
      }
    }
  }

  if (req.method === 'GET' && route === '/api/plans') {
    const plans = db.prepare(`
      SELECT id, name, price_cents AS priceCents, discount_multiplier AS discountMultiplier, description
      FROM plans ORDER BY CASE id WHEN 'visitor' THEN 0 WHEN 'free' THEN 1 WHEN 'vip' THEN 2 ELSE 3 END
    `).all();
    return sendJson(res, 200, { plans });
  }

  if (req.method === 'GET' && route === '/api/offers') {
    const category = url.searchParams.get('category') || 'todos';
    const validCategory = categories.some(item => item.id === category);
    if (!validCategory) throw new HttpError(400, 'Categoria de oferta inválida.');
    const rows = db.prepare(`
      SELECT id, name, description AS desc, neighborhood AS bairro, distance,
        price_visitor AS priceVis, price_vip AS priceVip, price_free AS priceFree,
        image AS img, fallback_icon AS fallbackIcon, note, category AS cat,
        owner_user_id AS ownerUserId, valid_from AS validFrom, valid_until AS validUntil,
        weekdays, holiday, quantity_total AS quantityTotal, status, title, discount_percent AS discountPercent, ethical_restriction AS ethicalRestriction, online_service AS onlineService, delivery, city, state, regulation, contact_channels AS contactChannels, opening_hours AS openingHours
      FROM offers WHERE (category = ? OR ? = 'todos') AND status = 'active' AND (valid_from IS NULL OR valid_from <= date('now', 'localtime')) AND (valid_until IS NULL OR valid_until >= date('now', 'localtime')) ORDER BY id
    `).all(category, category);
    return sendJson(res, 200, { categories, offers: rows, counts: getOfferCounts() });
  }

  if (req.method === 'GET' && route === '/api/me') {
    const user = currentUser(req);
    return user
      ? sendJson(res, 200, { dashboard: dashboard(user) })
      : sendJson(res, 401, { error: 'Não autenticado' });
  }

  if (req.method === 'POST' && route === '/api/logout') {
    const token = readCookies(req).eq_session;
    if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash(token));
    return sendJson(res, 200, { ok: true }, { 'Set-Cookie': clearSessionCookie() });
  }

  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(req.method)) {
    throw new HttpError(405, 'Método não permitido.');
  }

  const data = ['POST', 'PUT', 'DELETE'].includes(req.method) ? await readJsonBody(req) : {};

  if (req.method === 'POST' && route === '/api/register') {
    const planId = cleanText(data.plan || (data.type === 'pj' ? 'master' : 'free'), 20).toLowerCase();
    if (!['free', 'vip', 'master'].includes(planId)) {
      throw new HttpError(400, 'Escolha um plano válido: Free, VIP ou Master.');
    }
    const type = planId === 'master' ? 'pj' : 'pf';
    const password = String(data.password || '');
    const passwordConfirmation = String(data.passwordConfirmation || '');
    if (password.length < 8 || password.length > 128) {
      throw new HttpError(400, 'Crie uma senha com pelo menos 8 caracteres.');
    }
    if (password !== passwordConfirmation) {
      throw new HttpError(400, 'A repetição da senha não confere.');
    }
    if (data.acceptedManual !== true || data.acceptedContract !== true) {
      throw new HttpError(400, 'Aceite o Manual de Normas e o contrato para concluir o cadastro.');
    }

    const profile = data.profile && typeof data.profile === 'object' ? data.profile : {};
    const business = data.business && typeof data.business === 'object' ? data.business : {};
    let name;
    let document;
    let userProfile = null;
    let businessProfile = null;

    if (planId !== 'master') {
      name = requiredText(data.name, 'seu nome completo', 100);
      document = String(data.document || '').replace(/\D/g, '');
      if (!isValidCpf(document)) throw new HttpError(400, 'Informe um CPF válido.');
      const birthDate = validBirthDate(profile.birthDate);
      if (!birthDate) throw new HttpError(400, 'Informe uma data de nascimento válida.');
      const postalCode = String(profile.postalCode || '').replace(/\D/g, '');
      if (postalCode.length !== 8) throw new HttpError(400, 'Informe um CEP válido com 8 dígitos.');
      const state = cleanText(profile.state, 2).toUpperCase();
      if (!/^[A-Z]{2}$/.test(state)) throw new HttpError(400, 'Informe a UF do estado com 2 letras.');
      const whatsapp = String(profile.whatsapp || '').replace(/\D/g, '');
      if (![10, 11].includes(whatsapp.length)) throw new HttpError(400, 'Informe um WhatsApp válido com DDD.');
      userProfile = {
        birthDate,
        email: validEmail(profile.email),
        postalCode,
        address: requiredText(profile.address, 'seu endereço', 200),
        neighborhood: requiredText(profile.neighborhood, 'seu bairro', 100),
        city: requiredText(profile.city, 'sua cidade', 100),
        state,
        country: optionalText(profile.country, 60) || 'Brasil',
        whatsapp,
        instagram: optionalText(profile.instagram, 80),
        facebook: optionalText(profile.facebook, 120)
      };
    } else {
      const subtype = cleanText(business.subtype, 20).toLowerCase();
      if (!['autonomous', 'company'].includes(subtype)) {
        throw new HttpError(400, 'Escolha se o Master é autônomo ou empresa.');
      }
      const responsibleName = requiredText(business.responsibleName, 'o nome do responsável', 100);
      const responsibleDocument = String(business.responsibleDocument || '').replace(/\D/g, '');
      if (!isValidCpf(responsibleDocument)) throw new HttpError(400, 'Informe um CPF válido para o responsável.');
      const birthDate = validBirthDate(business.birthDate);
      if (!birthDate) throw new HttpError(400, 'Informe a data de nascimento do responsável.');
      const businessDocument = String(business.businessDocument || '').replace(/\D/g, '');
      if (subtype === 'company') {
        if (businessDocument.length === 14 && !isValidCnpj(businessDocument)) {
          throw new HttpError(400, 'Informe um CNPJ válido.');
        }
        if (![11, 12, 14].includes(businessDocument.length)) {
          throw new HttpError(400, 'Informe o CNPJ, CEI ou MEI da empresa.');
        }
      }
      const legalName = subtype === 'company' ? requiredText(business.legalName, 'a razão social', 160) : optionalText(business.legalName, 160);
      const tradeName = requiredText(business.tradeName || responsibleName, 'o nome fantasia', 160);
      const postalCode = String(business.postalCode || '').replace(/\D/g, '');
      if (postalCode.length !== 8) throw new HttpError(400, 'Informe um CEP válido com 8 dígitos.');
      const state = cleanText(business.state, 2).toUpperCase();
      if (!/^[A-Z]{2}$/.test(state)) throw new HttpError(400, 'Informe a UF do estado com 2 letras.');
      const phone = String(business.phone || '').replace(/\D/g, '');
      if (![10, 11].includes(phone.length)) throw new HttpError(400, 'Informe um telefone válido com DDD.');
      name = tradeName;
      document = subtype === 'company' ? businessDocument : responsibleDocument;
      businessProfile = {
        subtype,
        responsibleName,
        responsibleDocument,
        birthDate,
        professionalCouncil: optionalText(business.professionalCouncil, 40),
        professionalNumber: optionalText(business.professionalNumber, 60),
        businessDocument: businessDocument || null,
        legalName,
        tradeName,
        permitNumber: optionalText(business.permitNumber, 60),
        postalCode,
        address: requiredText(business.address, 'o endereço', 200),
        complement: optionalText(business.complement, 120),
        neighborhood: requiredText(business.neighborhood, 'o bairro', 100),
        city: requiredText(business.city, 'a cidade', 100),
        state,
        country: optionalText(business.country, 60) || 'Brasil',
        phone,
        facebook: optionalText(business.facebook, 120),
        instagram: optionalText(business.instagram, 80),
        website: validUrl(business.website, 'o site'),
        ecommerce: validUrl(business.ecommerce, 'o e-commerce'),
        email: validEmail(business.email, true),
        openingHours: optionalText(business.openingHours, 500),
        logoUrl: validUrl(business.logoUrl, 'a logo ou fachada')
      };
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const subscriptionStatus = planId === 'free' ? 'active' : 'pending_payment';
    let user;
    let session;
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = db.prepare(`
        INSERT INTO users(document, type, name, password_hash, password_salt, balance_cents, total_network)
        VALUES (?, ?, ?, ?, ?, 0, 0)
      `).run(document, type, name, passwordHash(password, salt), salt);
      const userId = result.lastInsertRowid;
      db.prepare(`
        INSERT INTO subscriptions(user_id, plan_id, status, started_at)
        VALUES (?, ?, ?, CASE WHEN ? = 'active' THEN CURRENT_TIMESTAMP ELSE NULL END)
      `).run(userId, planId, subscriptionStatus, subscriptionStatus);
      if (userProfile) {
        db.prepare(`
          INSERT INTO user_profiles(user_id, birth_date, email, postal_code, address, neighborhood, city, state, country, whatsapp, instagram, facebook)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(userId, userProfile.birthDate, userProfile.email, userProfile.postalCode, userProfile.address,
          userProfile.neighborhood, userProfile.city, userProfile.state, userProfile.country,
          userProfile.whatsapp, userProfile.instagram, userProfile.facebook);
      }
      if (businessProfile) {
        db.prepare(`
          INSERT INTO business_profiles(
            user_id, subtype, responsible_name, responsible_document, birth_date, professional_council,
            professional_number, business_document, legal_name, trade_name, permit_number, postal_code,
            address, complement, neighborhood, city, state, country, phone, facebook, instagram,
            website, ecommerce, email, opening_hours, logo_url
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(userId, businessProfile.subtype, businessProfile.responsibleName, businessProfile.responsibleDocument,
          businessProfile.birthDate, businessProfile.professionalCouncil, businessProfile.professionalNumber,
          businessProfile.businessDocument, businessProfile.legalName, businessProfile.tradeName,
          businessProfile.permitNumber, businessProfile.postalCode, businessProfile.address,
          businessProfile.complement, businessProfile.neighborhood, businessProfile.city, businessProfile.state,
          businessProfile.country, businessProfile.phone, businessProfile.facebook, businessProfile.instagram,
          businessProfile.website, businessProfile.ecommerce, businessProfile.email,
          businessProfile.openingHours, businessProfile.logoUrl);
      }
      const insertAcceptance = db.prepare(`
        INSERT INTO terms_acceptances(user_id, document_name, document_version) VALUES (?, ?, ?)
      `);
      insertAcceptance.run(userId, 'manual_de_normas', '2026-12-25');
      insertAcceptance.run(userId, 'contrato', '2026-12-25');
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId);
      session = createSession(user.id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      if (error.code === 'ERR_SQLITE_CONSTRAINT_UNIQUE') {
        throw new HttpError(409, 'Este documento já possui cadastro. Faça login.');
      }
      throw error;
    }
    return sendJson(res, 201, { dashboard: dashboard(user) }, { 'Set-Cookie': session.cookie });
  }

  if (req.method === 'POST' && route === '/api/login') {
    const document = String(data.document || '').replace(/\D/g, '');
    const type = data.type;
    const password = String(data.password || '');
    if (!['pf', 'pj'].includes(type) || document.length > 14 || password.length > 128) {
      throw new HttpError(401, 'CPF/CNPJ ou senha inválidos.');
    }
    const user = db.prepare('SELECT * FROM users WHERE document = ?').get(document);
    if (!user || !verifyPassword(user, password)) {
      return sendJson(res, 401, { error: 'CPF/CNPJ ou senha inválidos.' });
    }
    const session = createSession(user.id);
    const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    return sendJson(res, 200, { dashboard: dashboard(freshUser) }, { 'Set-Cookie': session.cookie });
  }

  if (req.method === 'POST' && route === '/api/payments/simulated-webhook') {
    if (process.env.PAYMENT_MODE && process.env.PAYMENT_MODE !== 'simulated') {
      throw new HttpError(404, 'Webhook simulado desativado.');
    }
    const expectedSecret = process.env.SIMULATED_WEBHOOK_SECRET;
    if (expectedSecret && req.headers['x-simulated-webhook-secret'] !== expectedSecret) {
      throw new HttpError(401, 'Assinatura do webhook simulado inválida.');
    }
    const result = processSimulatedPaymentEvent({
      paymentId: data.paymentId,
      externalReference: data.externalReference,
      eventId: data.eventId,
      status: cleanText(data.status, 30)
    });
    return sendJson(res, 200, { ok: true, duplicate: result.duplicate, payment: result.payment });
  }

  if (req.method === 'POST' && route === '/api/support') {
    const maybeUser = currentUser(req);
    const name = requiredText(data.name, 'seu nome', 100);
    const email = validEmail(data.email, true);
    const subject = requiredText(data.subject, 'o assunto', 120);
    const message = requiredText(data.message, 'a mensagem', 2000);
    const result = db.prepare(`
      INSERT INTO support_messages(user_id, name, email, subject, message) VALUES (?, ?, ?, ?, ?)
    `).run(maybeUser?.id || null, name, email, subject, message);
    return sendJson(res, 201, { ok: true, protocol: `EQ-${String(result.lastInsertRowid).padStart(6, '0')}` });
  }

  const user = currentUser(req);
  if (!user) return sendJson(res, 401, { error: 'Faça login para continuar.' });

  if (req.method === 'GET' && route === '/api/dashboard') {
    return sendJson(res, 200, { dashboard: dashboard(user) });
  }

  if (req.method === 'PUT' && route === '/api/profile') {
    const name = requiredText(data.name, 'seu nome', 120);
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, user.id);
      if (user.type === 'pf') {
        const profile = data.profile && typeof data.profile === 'object' ? data.profile : {};
        const birthDate = validBirthDate(profile.birthDate);
        if (!birthDate) throw new HttpError(400, 'Informe uma data de nascimento válida.');
        const postalCode = String(profile.postalCode || '').replace(/\D/g, '');
        if (postalCode.length !== 8) throw new HttpError(400, 'Informe um CEP válido com 8 dígitos.');
        const state = cleanText(profile.state, 2).toUpperCase();
        if (!/^[A-Z]{2}$/.test(state)) throw new HttpError(400, 'Informe a UF com 2 letras.');
        const whatsapp = String(profile.whatsapp || '').replace(/\D/g, '');
        if (![10, 11].includes(whatsapp.length)) throw new HttpError(400, 'Informe um WhatsApp válido com DDD.');
        db.prepare(`
          INSERT INTO user_profiles(user_id, birth_date, email, postal_code, address, neighborhood, city, state, country, whatsapp, instagram, facebook)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT(user_id) DO UPDATE SET birth_date = excluded.birth_date, email = excluded.email,
            postal_code = excluded.postal_code, address = excluded.address, neighborhood = excluded.neighborhood,
            city = excluded.city, state = excluded.state, country = excluded.country, whatsapp = excluded.whatsapp,
            instagram = excluded.instagram, facebook = excluded.facebook
        `).run(user.id, birthDate, validEmail(profile.email), postalCode,
          requiredText(profile.address, 'seu endereço', 200), requiredText(profile.neighborhood, 'seu bairro', 100),
          requiredText(profile.city, 'sua cidade', 100), state, optionalText(profile.country, 60) || 'Brasil',
          whatsapp, optionalText(profile.instagram, 80), optionalText(profile.facebook, 120));
      } else {
        const business = data.business && typeof data.business === 'object' ? data.business : {};
        const existing = db.prepare('SELECT * FROM business_profiles WHERE user_id = ?').get(user.id);
        const phone = String(business.phone || existing?.phone || '').replace(/\D/g, '');
        if (![10, 11].includes(phone.length)) throw new HttpError(400, 'Informe um telefone válido com DDD.');
        if (existing) {
          db.prepare(`
            UPDATE business_profiles SET trade_name = ?, phone = ?, email = ?, instagram = ?, facebook = ?,
              website = ?, ecommerce = ?, opening_hours = ?, logo_url = ? WHERE user_id = ?
          `).run(name, phone, validEmail(business.email || existing.email, true),
            optionalText(business.instagram, 80), optionalText(business.facebook, 120),
            validUrl(business.website, 'o site'), validUrl(business.ecommerce, 'o e-commerce'),
            optionalText(business.openingHours, 500), validUrl(business.logoUrl, 'a logo ou fachada'), user.id);
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    return sendJson(res, 200, { dashboard: dashboard(freshUser) });
  }

  if (req.method === 'GET' && route === '/api/identification') {
    const subscription = subscriptionFor(user.id);
    return sendJson(res, 200, {
      identification: {
        memberCode: `EQ-${String(user.id).padStart(6, '0')}`,
        name: user.name,
        document: user.document,
        plan: subscription?.planName || 'Free',
        status: subscription?.status || 'active',
        validUntil: subscription?.currentPeriodEnd || null
      }
    });
  }

  if (req.method === 'GET' && route === '/api/economies') {
    if (user.type !== 'pf') throw new HttpError(403, 'Economias está disponível para contas de clientes.');
    refreshExpiredCoupons();
    const rows = db.prepare(`
      SELECT c.*, o.name AS offer_name, o.neighborhood, o.price_visitor
      FROM coupons c JOIN offers o ON o.id = c.offer_id
      WHERE c.user_id = ? AND c.status = 'redeemed' ORDER BY c.redeemed_at DESC, c.id DESC
    `).all(user.id);
    const parseMoney = value => {
      const text = String(value || '').trim();
      if (!/^\d{1,3}(?:\.\d{3})*,\d{2}$|^\d+,\d{2}$/.test(text)) return null;
      return Math.round(Number(text.replace(/\./g, '').replace(',', '.')) * 100);
    };
    let totalSavingsCents = 0;
    let pricedCount = 0;
    const items = rows.map(row => {
      const visitorCents = parseMoney(row.price_visitor);
      const paidCents = parseMoney(row.price_label);
      const savingsCents = visitorCents !== null && paidCents !== null ? Math.max(0, visitorCents - paidCents) : null;
      if (savingsCents !== null) { totalSavingsCents += savingsCents; pricedCount += 1; }
      return {
        ...couponView(row), visitorPrice: row.price_visitor, savingsCents
      };
    });
    return sendJson(res, 200, { items, redeemedCount: rows.length, pricedCount, totalSavingsCents });
  }

  if (req.method === 'GET' && route === '/api/payments') {
    const payments = db.prepare('SELECT * FROM payments WHERE user_id = ? ORDER BY id DESC').all(user.id).map(paymentView);
    return sendJson(res, 200, { payments, subscription: subscriptionFor(user.id), simulated: true });
  }

  if (req.method === 'POST' && route === '/api/checkout') {
    const planId = cleanText(data.plan, 20).toLowerCase();
    if (!['vip', 'master'].includes(planId)) throw new HttpError(400, 'Escolha VIP ou Master para assinar.');
    if ((planId === 'vip' && user.type !== 'pf') || (planId === 'master' && user.type !== 'pj')) {
      throw new HttpError(403, 'Este plano não corresponde ao tipo da sua conta.');
    }
    const plan = db.prepare('SELECT * FROM plans WHERE id = ?').get(planId);
    let subscription = db.prepare('SELECT * FROM subscriptions WHERE user_id = ? AND plan_id = ?').get(user.id, planId);
    if (!subscription) {
      const result = db.prepare(`
        INSERT INTO subscriptions(user_id, plan_id, status) VALUES (?, ?, 'pending_payment')
      `).run(user.id, planId);
      subscription = db.prepare('SELECT * FROM subscriptions WHERE id = ?').get(result.lastInsertRowid);
    }
    if (subscriptionIsActive(subscriptionFor(user.id)) && subscription.plan_id === planId && subscription.status === 'active') {
      throw new HttpError(409, 'Sua assinatura já está ativa.');
    }
    const existingPending = db.prepare(`
      SELECT * FROM payments WHERE user_id = ? AND plan_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1
    `).get(user.id, planId);
    if (existingPending) return sendJson(res, 200, { payment: paymentView(existingPending), simulated: true, reused: true });
    const externalReference = `sim_${crypto.randomBytes(12).toString('hex')}`;
    const result = db.prepare(`
      INSERT INTO payments(user_id, subscription_id, plan_id, amount_cents, provider, external_reference)
      VALUES (?, ?, ?, ?, 'simulated', ?)
    `).run(user.id, subscription.id, planId, plan.price_cents, externalReference);
    const payment = db.prepare('SELECT * FROM payments WHERE id = ?').get(result.lastInsertRowid);
    return sendJson(res, 201, { payment: paymentView(payment), simulated: true, reused: false });
  }

  const simulateMatch = route.match(/^\/api\/payments\/(\d+)\/simulate$/);
  if (req.method === 'POST' && simulateMatch) {
    const payment = db.prepare('SELECT * FROM payments WHERE id = ? AND user_id = ?').get(Number(simulateMatch[1]), user.id);
    if (!payment) throw new HttpError(404, 'Pagamento não encontrado na sua conta.');
    const outcome = cleanText(data.outcome, 30);
    const result = processSimulatedPaymentEvent({
      paymentId: payment.id,
      eventId: cleanText(data.eventId, 120) || `sim-event-${payment.id}-${outcome}`,
      status: outcome
    });
    const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    return sendJson(res, 200, {
      payment: result.payment, duplicate: result.duplicate, simulated: true,
      dashboard: dashboard(freshUser)
    });
  }

  if (req.method === 'POST' && route === '/api/subscriptions/cancel') {
    const subscription = subscriptionFor(user.id);
    if (!subscription || !['vip', 'master'].includes(subscription.planId)) {
      throw new HttpError(400, 'Você não tem uma assinatura paga para cancelar.');
    }
    if (!subscriptionIsActive(subscription)) throw new HttpError(409, 'Sua assinatura não está ativa.');
    db.prepare(`
      UPDATE subscriptions SET status = 'cancelled', updated_at = CURRENT_TIMESTAMP
      WHERE user_id = ? AND plan_id = ?
    `).run(user.id, subscription.planId);
    const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    return sendJson(res, 200, {
      message: 'Assinatura cancelada. O acesso continua até o fim do período já pago.',
      dashboard: dashboard(freshUser)
    });
  }

  const redeemMatch = route.match(/^\/api\/offers\/(\d+)\/redeem$/);
  if (req.method === 'POST' && redeemMatch) {
    if (user.type !== 'pf') throw new HttpError(403, 'Apenas clientes podem resgatar ofertas.');
    refreshExpiredCoupons();
    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(Number(redeemMatch[1]));
    if (!offer || offer.status !== 'active') throw new HttpError(404, 'Oferta não encontrada ou encerrada.');
    const today = saoPauloDate();
    if ((offer.valid_from && today < offer.valid_from) || (offer.valid_until && today > offer.valid_until)) {
      throw new HttpError(400, 'Esta promoção não está vigente hoje.');
    }
    const weekdays = String(offer.weekdays || '').split(',').map(Number);
    if (!weekdays.includes(saoPauloWeekday())) {
      throw new HttpError(400, 'Esta promoção não é válida no dia de hoje.');
    }
    const existing = db.prepare(`
      SELECT id FROM coupons WHERE user_id = ? AND offer_id = ? AND status = 'valid' LIMIT 1
    `).get(user.id, offer.id);
    if (existing) {
      return sendJson(res, 200, { coupon: couponById(existing.id), alreadyIssued: true });
    }
    if (offer.quantity_total !== null) {
      const issued = db.prepare('SELECT COUNT(*) AS count FROM coupons WHERE offer_id = ?').get(offer.id).count;
      if (issued >= offer.quantity_total) throw new HttpError(409, 'Os cupons desta promoção se esgotaram.');
    }
    const subscription = subscriptionFor(user.id);
    const effectivePlan = subscription?.planId === 'vip' && subscriptionIsActive(subscription) ? 'vip' : 'free';
    const priceLabel = effectivePlan === 'vip' ? offer.price_vip : offer.price_free;
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let coupon = null;
    for (let attempt = 0; attempt < 20 && !coupon; attempt += 1) {
      const suffix = Array.from(crypto.randomBytes(6), byte => alphabet[byte % alphabet.length]).join('');
      const code = `EQ-${suffix}`;
      try {
        const result = db.prepare(`
          INSERT INTO coupons(code, offer_id, user_id, plan_id, price_label, expires_at)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(code, offer.id, user.id, effectivePlan, priceLabel, offer.valid_until || today);
        coupon = couponById(result.lastInsertRowid);
      } catch (error) {
        if (error.code !== 'ERR_SQLITE_CONSTRAINT_UNIQUE') throw error;
        const raced = db.prepare(`
          SELECT id FROM coupons WHERE user_id = ? AND offer_id = ? AND status = 'valid' LIMIT 1
        `).get(user.id, offer.id);
        if (raced) coupon = couponById(raced.id);
      }
    }
    if (!coupon) throw new HttpError(500, 'Não foi possível gerar o cupom. Tente novamente.');
    return sendJson(res, 201, { coupon, alreadyIssued: false });
  }

  if (req.method === 'GET' && route === '/api/coupons') {
    if (user.type !== 'pf') throw new HttpError(403, 'Meus cupons está disponível para contas de clientes.');
    refreshExpiredCoupons();
    const status = url.searchParams.get('status') || 'all';
    if (!['all', 'valid', 'redeemed', 'expired', 'cancelled'].includes(status)) {
      throw new HttpError(400, 'Status de cupom inválido.');
    }
    const rows = db.prepare(`
      SELECT c.*, o.name AS offer_name, o.neighborhood
      FROM coupons c JOIN offers o ON o.id = c.offer_id
      WHERE c.user_id = ? AND (? = 'all' OR c.status = ?)
      ORDER BY c.id DESC
    `).all(user.id, status, status);
    const counts = Object.fromEntries(['valid', 'redeemed', 'expired', 'cancelled'].map(item => [
      item,
      db.prepare('SELECT COUNT(*) AS count FROM coupons WHERE user_id = ? AND status = ?').get(user.id, item).count
    ]));
    return sendJson(res, 200, { coupons: rows.map(couponView), counts });
  }

  if (req.method === 'POST' && route === '/api/business/coupons/validate') {
    if (user.type !== 'pj') throw new HttpError(403, 'A validação está disponível para anunciantes Master.');
    if (!subscriptionIsActive(subscriptionFor(user.id))) {
      throw new HttpError(403, 'O plano Master está pendente de pagamento. A validação será liberada após a confirmação.');
    }
    refreshExpiredCoupons();
    const code = cleanText(data.code, 40).toUpperCase();
    if (!code) throw new HttpError(400, 'Informe o código do cupom.');
    const row = db.prepare(`
      SELECT c.*, o.name AS offer_name, o.neighborhood, o.owner_user_id
      FROM coupons c JOIN offers o ON o.id = c.offer_id WHERE UPPER(c.code) = ?
    `).get(code);
    if (!row) throw new HttpError(404, 'Cupom não encontrado.');
    if (row.owner_user_id !== null && row.owner_user_id !== user.id) {
      throw new HttpError(403, 'Este cupom pertence a outro anunciante.');
    }
    if (row.status === 'redeemed') throw new HttpError(409, 'Este cupom já foi resgatado.');
    if (row.status === 'expired') throw new HttpError(410, 'Este cupom está vencido.');
    if (row.status !== 'valid') throw new HttpError(409, 'Este cupom não está válido para uso.');
    const update = db.prepare(`
      UPDATE coupons SET status = 'redeemed', redeemed_at = CURRENT_TIMESTAMP, validated_by = ?
      WHERE id = ? AND status = 'valid'
    `).run(user.id, row.id);
    if (update.changes !== 1) throw new HttpError(409, 'Este cupom já foi resgatado.');
    db.prepare('INSERT INTO business_events(user_id, action, details) VALUES (?, ?, ?)')
      .run(user.id, 'coupon_validated', code);
    return sendJson(res, 200, { coupon: couponById(row.id), message: 'Cupom validado com sucesso.' });
  }

  if (req.method === 'GET' && route === '/api/transfers') {
    if (user.type !== 'pf') throw new HttpError(403, 'O extrato está disponível para contas de clientes.');
    const transfers = db.prepare(`
      SELECT id, amount_cents AS amountCents, status, created_at AS createdAt
      FROM transfers WHERE user_id = ?
      ORDER BY datetime(created_at) DESC, id DESC
    `).all(user.id);
    const summary = transfers.reduce((result, transfer) => ({
      count: result.count + 1,
      totalCents: result.totalCents + transfer.amountCents,
      pendingCount: result.pendingCount + (['agendado', 'processando'].includes(transfer.status) ? 1 : 0)
    }), { count: 0, totalCents: 0, pendingCount: 0 });
    return sendJson(res, 200, { transfers, summary });
  }

  if (req.method === 'GET' && route === '/api/business/offers') {
    requireActiveMaster(user);
    refreshExpiredCoupons();
    const filter = url.searchParams.get('status') || 'all';
    if (!['all', 'current', 'ended'].includes(filter)) throw new HttpError(400, 'Filtro de anúncios inválido.');
    const rows = db.prepare(`
      SELECT o.*,
        SUM(CASE WHEN c.status = 'valid' THEN 1 ELSE 0 END) AS coupons_valid,
        SUM(CASE WHEN c.status = 'redeemed' THEN 1 ELSE 0 END) AS coupons_redeemed,
        SUM(CASE WHEN c.status = 'expired' THEN 1 ELSE 0 END) AS coupons_expired
      FROM offers o LEFT JOIN coupons c ON c.offer_id = o.id
      WHERE o.owner_user_id = ? AND o.status != 'archived'
      GROUP BY o.id ORDER BY o.id DESC
    `).all(user.id).map(businessOfferView);
    const offers = rows.filter(offer => filter === 'all' || (filter === 'current' ? offer.current : !offer.current));
    return sendJson(res, 200, {
      offers,
      counts: { current: rows.filter(offer => offer.current).length, ended: rows.filter(offer => !offer.current).length }
    });
  }

  if (req.method === 'POST' && route === '/api/business/offers') {
    requireActiveMaster(user);
    const offer = validateBusinessOffer(data, user);
    const result = db.prepare(`
      INSERT INTO offers(
        name, description, neighborhood, distance, price_visitor, price_vip, price_free, image,
        fallback_icon, note, category, owner_user_id, valid_from, valid_until, weekdays, holiday,
        quantity_total, status, title, discount_percent, ethical_restriction, online_service, delivery,
        complement, city, state, country, regulation, contact_channels, opening_hours, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
    `).run(offer.name, offer.description, offer.neighborhood, offer.distance, offer.priceVisitor,
      offer.priceVip, offer.priceFree, offer.image, offer.fallbackIcon, offer.note, offer.category,
      user.id, offer.validFrom, offer.validUntil, offer.weekdays, offer.holiday, offer.quantityTotal,
      offer.title, offer.discountPercent, offer.ethicalRestriction, offer.onlineService, offer.delivery,
      offer.complement, offer.city, offer.state, offer.country, offer.regulation, offer.contactChannels,
      offer.openingHours);
    const row = db.prepare('SELECT * FROM offers WHERE id = ?').get(result.lastInsertRowid);
    return sendJson(res, 201, { offer: businessOfferView(row) });
  }

  const businessOfferMatch = route.match(/^\/api\/business\/offers\/(\d+)$/);
  if (businessOfferMatch && ['PUT', 'DELETE'].includes(req.method)) {
    requireActiveMaster(user);
    const existing = db.prepare('SELECT * FROM offers WHERE id = ?').get(Number(businessOfferMatch[1]));
    if (!existing || existing.owner_user_id !== user.id || existing.status === 'archived') {
      throw new HttpError(404, 'Anúncio não encontrado na sua conta.');
    }
    if (req.method === 'DELETE') {
      db.prepare("UPDATE offers SET status = 'archived', updated_at = CURRENT_TIMESTAMP WHERE id = ?").run(existing.id);
      return sendJson(res, 200, { ok: true, message: 'Anúncio arquivado. O histórico de cupons foi preservado.' });
    }
    const offer = validateBusinessOffer(data, user);
    db.prepare(`
      UPDATE offers SET name = ?, description = ?, neighborhood = ?, distance = ?, price_visitor = ?,
        price_vip = ?, price_free = ?, image = ?, fallback_icon = ?, note = ?, category = ?,
        valid_from = ?, valid_until = ?, weekdays = ?, holiday = ?, quantity_total = ?, title = ?,
        discount_percent = ?, ethical_restriction = ?, online_service = ?, delivery = ?, complement = ?,
        city = ?, state = ?, country = ?, regulation = ?, contact_channels = ?, opening_hours = ?,
        status = 'active', updated_at = CURRENT_TIMESTAMP
      WHERE id = ? AND owner_user_id = ?
    `).run(offer.name, offer.description, offer.neighborhood, offer.distance, offer.priceVisitor,
      offer.priceVip, offer.priceFree, offer.image, offer.fallbackIcon, offer.note, offer.category,
      offer.validFrom, offer.validUntil, offer.weekdays, offer.holiday, offer.quantityTotal, offer.title,
      offer.discountPercent, offer.ethicalRestriction, offer.onlineService, offer.delivery, offer.complement,
      offer.city, offer.state, offer.country, offer.regulation, offer.contactChannels, offer.openingHours,
      existing.id, user.id);
    const row = db.prepare('SELECT * FROM offers WHERE id = ?').get(existing.id);
    return sendJson(res, 200, { offer: businessOfferView(row) });
  }

  if (req.method === 'GET' && route === '/api/business/summary' && user.type === 'pj') {
    refreshExpiredCoupons();
    const registered = db.prepare(`
      SELECT COUNT(*) AS count FROM coupons c JOIN offers o ON o.id = c.offer_id
      WHERE c.status = 'redeemed' AND (o.owner_user_id IS NULL OR o.owner_user_id = ?)
    `).get(user.id).count;
    const couponCounts = Object.fromEntries(['valid', 'redeemed', 'expired'].map(status => [
      status,
      db.prepare(`
        SELECT COUNT(*) AS count FROM coupons c JOIN offers o ON o.id = c.offer_id
        WHERE c.status = ? AND (o.owner_user_id IS NULL OR o.owner_user_id = ?)
      `).get(status, user.id).count
    ]));
    const events = db.prepare(`
      SELECT action, details, created_at FROM business_events
      WHERE user_id = ? ORDER BY id DESC LIMIT 20
    `).all(user.id);
    return sendJson(res, 200, { registered, couponCounts, events });
  }

  if (req.method === 'POST' && route === '/api/transfers') {
    if (user.type !== 'pf') throw new HttpError(403, 'Apenas clientes podem solicitar saque.');
    const amount = Number(data.amount);
    const password = String(data.password || '');
    if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
      throw new HttpError(400, 'Digite um valor válido para transferir.');
    }
    const cents = Math.round(amount * 100);
    if (!Number.isSafeInteger(cents) || cents < 1) {
      throw new HttpError(400, 'O valor mínimo para transferir é R$ 0,01.');
    }
    if (!verifyPassword(user, password)) throw new HttpError(401, 'Senha da conta inválida.');

    let updatedUser;
    db.exec('BEGIN IMMEDIATE');
    try {
      const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      if (!freshUser) throw new HttpError(401, 'Faça login para continuar.');
      const current = dashboard(freshUser);
      if (cents > current.releasedCents) {
        throw new HttpError(400, 'Saldo insuficiente. Consulte seu saldo liberado na carteira.');
      }
      const update = db.prepare(`
        UPDATE users SET balance_cents = balance_cents - ?
        WHERE id = ? AND balance_cents >= ?
      `).run(cents, user.id, cents);
      if (update.changes !== 1) throw new HttpError(400, 'Saldo insuficiente. Consulte sua carteira.');
      db.prepare('INSERT INTO transfers(user_id, amount_cents, status) VALUES (?, ?, ?)')
        .run(user.id, cents, 'agendado');
      updatedUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }

    const formattedAmount = (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2 });
    return sendJson(res, 201, {
      message: `Solicitação de R$ ${formattedAmount} registrada para sua conta no ${updatedUser.bank_name}. Esta transferência é simulada nesta versão.`,
      dashboard: dashboard(updatedUser)
    });
  }

  if (req.method === 'POST' && route === '/api/dna/simulate') {
    if (user.type !== 'pf') throw new HttpError(403, 'Simulação disponível para clientes.');
    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(`
        UPDATE users
        SET total_network = COALESCE(total_network, (SELECT COUNT(*) FROM referrals WHERE user_id = ?)) + 2,
            balance_cents = balance_cents + 15000
        WHERE id = ?
      `).run(user.id, user.id);
      const insertReferral = db.prepare('INSERT INTO referrals(user_id, name, joined_at, category) VALUES (?, ?, ?, ?)');
      insertReferral.run(user.id, 'Restaurante Simulado (Add)', 'Agora', 'Master');
      insertReferral.run(user.id, 'Novo Amigo VIP (Add)', 'Agora', 'Vip');
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return sendJson(res, 200, { dashboard: dashboard(db.prepare('SELECT * FROM users WHERE id = ?').get(user.id)) });
  }

  if (req.method === 'POST' && route === '/api/business/action') {
    if (!subscriptionIsActive(subscriptionFor(user.id))) {
      throw new HttpError(403, 'O plano Master está pendente de pagamento. As ações de anunciante serão liberadas após a confirmação.');
    }
    if (user.type !== 'pj') throw new HttpError(403, 'Ação disponível para empresas.');
    const labels = {
      coupon: 'Use a validação de cupom para registrar o resgate',
      profile: 'Perfil da empresa consultado',
      report: 'Relatório de demonstração preparado',
      promotion: 'Solicitação de impulsionamento registrada nesta demonstração',
      support: 'Solicitação de suporte registrada nesta demonstração'
    };
    if (!Object.hasOwn(labels, data.action)) throw new HttpError(400, 'Ação desconhecida.');
    let details = String(data.details || labels[data.action]).trim();
    if (!details || details.length > 200) throw new HttpError(400, 'Informe um detalhe de até 200 caracteres.');
    if (data.action === 'coupon') {
      details = details.toUpperCase();
      if (db.prepare(`
        SELECT 1 FROM business_events
        WHERE user_id = ? AND action = 'coupon' AND UPPER(details) = ? LIMIT 1
      `).get(user.id, details)) {
        throw new HttpError(409, 'Este código já foi registrado nesta demonstração.');
      }
    }
    db.prepare('INSERT INTO business_events(user_id, action, details) VALUES (?, ?, ?)')
      .run(user.id, data.action, details);
    refreshExpiredCoupons();
    const registered = db.prepare(`
      SELECT COUNT(*) AS count FROM coupons c JOIN offers o ON o.id = c.offer_id
      WHERE c.status = 'redeemed' AND (o.owner_user_id IS NULL OR o.owner_user_id = ?)
    `).get(user.id).count;
    const couponCounts = Object.fromEntries(['valid', 'redeemed', 'expired'].map(status => [
      status,
      db.prepare(`
        SELECT COUNT(*) AS count FROM coupons c JOIN offers o ON o.id = c.offer_id
        WHERE c.status = ? AND (o.owner_user_id IS NULL OR o.owner_user_id = ?)
      `).get(status, user.id).count
    ]));
    return sendJson(res, 201, { message: labels[data.action], registered });
  }

  throw new HttpError(404, 'Rota não encontrada.');
}

function contentType(filePath) {
  const types = {
    '.html': 'text/html; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.ico': 'image/x-icon'
  };
  return types[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
}

async function handleRequest(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) return await handleApi(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      throw new HttpError(405, 'Método não permitido.');
    }

    let relativePath;
    try { relativePath = decodeURIComponent(url.pathname === '/' ? '/index.html' : url.pathname); }
    catch { throw new HttpError(400, 'Caminho inválido.'); }
    const filePath = path.resolve(PUBLIC, `.${relativePath}`);
    if (filePath !== PUBLIC && !filePath.startsWith(PUBLIC + path.sep)) {
      throw new HttpError(403, 'Proibido.');
    }
    const contents = await fs.promises.readFile(filePath).catch(() => null);
    if (!contents) throw new HttpError(404, 'Não encontrado.');
    res.writeHead(200, {
      'Content-Type': contentType(filePath),
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'strict-origin-when-cross-origin'
    });
    return res.end(req.method === 'HEAD' ? undefined : contents);
  } catch (error) {
    if (res.destroyed) return;
    if (res.headersSent) return res.destroy();
    if (error instanceof HttpError) return sendJson(res, error.status, { error: error.message });
    console.error(error);
    return sendJson(res, 500, { error: 'Erro interno.' });
  }
}

const server = http.createServer(handleRequest);
server.listen(PORT, '0.0.0.0', () => {
  console.log(`EuQuero Vantagens disponível na porta ${PORT}; SQLite: ${DB_PATH}`);
});
