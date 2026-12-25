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
`);

// Existing databases predate per-user random password salts. Keep them usable;
// their password hash is upgraded after the next successful login.
const userColumns = db.prepare('PRAGMA table_info(users)').all().map(column => column.name);
if (!userColumns.includes('password_salt')) {
  db.exec('ALTER TABLE users ADD COLUMN password_salt TEXT');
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
  INSERT INTO offers VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    name = excluded.name, description = excluded.description, neighborhood = excluded.neighborhood,
    distance = excluded.distance, price_visitor = excluded.price_visitor, price_vip = excluded.price_vip,
    price_free = excluded.price_free, image = excluded.image, fallback_icon = excluded.fallback_icon,
    note = excluded.note, category = excluded.category
`);
for (const offer of offers) insertOffer.run(...offer);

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

function publicUser(user) {
  return {
    id: user.id,
    type: user.type,
    name: user.name,
    document: user.document,
    balanceCents: user.balance_cents,
    bankName: user.bank_name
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

  if (req.method === 'POST') {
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

  if (req.method === 'GET' && route === '/api/offers') {
    const category = url.searchParams.get('category') || 'todos';
    const validCategory = categories.some(item => item.id === category);
    if (!validCategory) throw new HttpError(400, 'Categoria de oferta inválida.');
    const rows = db.prepare(`
      SELECT id, name, description AS desc, neighborhood AS bairro, distance,
        price_visitor AS priceVis, price_vip AS priceVip, price_free AS priceFree,
        image AS img, fallback_icon AS fallbackIcon, note, category AS cat
      FROM offers WHERE (category = ? OR ? = 'todos') ORDER BY id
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

  if (req.method !== 'GET' && req.method !== 'POST') {
    throw new HttpError(405, 'Método não permitido.');
  }

  const data = req.method === 'POST' ? await readJsonBody(req) : {};

  if (req.method === 'POST' && route === '/api/register') {
    const name = String(data.name || '').trim();
    const document = String(data.document || '').replace(/\D/g, '');
    const type = data.type;
    const password = String(data.password || '');
    if (name.length < 2 || name.length > 100) {
      throw new HttpError(400, 'Informe seu nome (até 100 caracteres).');
    }
    const validDocument = type === 'pf' ? isValidCpf(document) : type === 'pj' ? isValidCnpj(document) : false;
    if (!validDocument) {
      throw new HttpError(400, type === 'pj' ? 'Informe um CNPJ válido.' : 'Informe um CPF válido.');
    }
    if (password.length < 6 || password.length > 128) {
      throw new HttpError(400, 'A senha deve ter entre 6 e 128 caracteres.');
    }

    const salt = crypto.randomBytes(16).toString('hex');
    let user;
    let session;
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = db.prepare(`
        INSERT INTO users(document, type, name, password_hash, password_salt, balance_cents, total_network)
        VALUES (?, ?, ?, ?, ?, 0, 0)
      `).run(document, type, name, passwordHash(password, salt), salt);
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
      session = createSession(user.id);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      if (error.code === 'ERR_SQLITE_CONSTRAINT_UNIQUE') {
        throw new HttpError(409, 'Este CPF/CNPJ já possui cadastro. Faça login.');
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
    const user = db.prepare('SELECT * FROM users WHERE document = ? AND type = ?').get(document, type);
    if (!user || !verifyPassword(user, password)) {
      return sendJson(res, 401, { error: 'CPF/CNPJ ou senha inválidos.' });
    }
    const session = createSession(user.id);
    const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    return sendJson(res, 200, { dashboard: dashboard(freshUser) }, { 'Set-Cookie': session.cookie });
  }

  const user = currentUser(req);
  if (!user) return sendJson(res, 401, { error: 'Faça login para continuar.' });

  if (req.method === 'GET' && route === '/api/dashboard') {
    return sendJson(res, 200, { dashboard: dashboard(user) });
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

  if (req.method === 'GET' && route === '/api/business/summary' && user.type === 'pj') {
    const registered = db.prepare(`
      SELECT COUNT(*) AS count FROM business_events WHERE user_id = ? AND action = 'coupon'
    `).get(user.id).count;
    const events = db.prepare(`
      SELECT action, details, created_at FROM business_events
      WHERE user_id = ? ORDER BY id DESC LIMIT 20
    `).all(user.id);
    return sendJson(res, 200, { registered, events });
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
    if (user.type !== 'pj') throw new HttpError(403, 'Ação disponível para empresas.');
    const labels = {
      coupon: 'Cupom registrado na simulação',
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
    const registered = db.prepare(`
      SELECT COUNT(*) AS count FROM business_events WHERE user_id = ? AND action = 'coupon'
    `).get(user.id).count;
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
