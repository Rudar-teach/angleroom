const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const helmet = require('helmet');
const compression = require('compression');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const { rateLimit } = require('express-rate-limit');
const { Server } = require('socket.io');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const {
  TERMS_VERSION,
  ensureDir,
  sanitizeText,
  safeId,
  isValidEmail,
  hashPassword,
  verifyPassword,
  safeTokenCompare,
  hasDangerousMagicBytes,
  createSecurityLogger,
} = require('./server-security');

const PORT = Number(process.env.PORT) || 3002;
const IS_PROD = process.env.NODE_ENV === 'production';
const ENFORCE_HTTPS = process.env.ENFORCE_HTTPS === 'true';
const ROOM_RETENTION_HOURS = Math.max(1, Number(process.env.ROOM_RETENTION_HOURS) || 24);
const ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || 'admin@angleroom.local').toLowerCase();

const DEFAULT_ORIGINS = [
  `http://localhost:${PORT}`,
  `http://127.0.0.1:${PORT}`,
  'http://localhost:3000',
  'http://127.0.0.1:3000',
  'http://localhost:3002',
  'http://127.0.0.1:3002',
  'http://localhost:5173',
  ...(process.env.RENDER_EXTERNAL_URL ? [process.env.RENDER_EXTERNAL_URL] : []),
];
const ALLOWED_ORIGINS = new Set([
  ...(process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
    : DEFAULT_ORIGINS),
  ...(process.env.RENDER_EXTERNAL_URL ? [process.env.RENDER_EXTERNAL_URL] : []),
]);

const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(process.env.UPLOAD_DIR)
  : path.join(__dirname, 'uploads');
const DEMO_DIR = path.join(__dirname, 'client', 'public', 'demo');
const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');
const CLIENT_DIST = path.join(__dirname, 'dist');
const ROOMS_FILE = path.join(DATA_DIR, 'rooms.json');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const SECURITY_LOG = path.join(DATA_DIR, 'security.log');

const MAX_UPLOAD_BYTES = 500 * 1024 * 1024; // 500 MB
const ALLOWED_VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv', '.avi', '.ogv', '.ogg']);
const MAX_HISTORY = 30;
const SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const RESET_TTL_MS = 15 * 60 * 1000;

ensureDir(UPLOAD_DIR);
ensureDir(DATA_DIR);
const logSecurity = createSecurityLogger(SECURITY_LOG);

// Background job queue for retention & file cleanup without blocking request paths
const bgQueue = [];
let bgRunning = false;
function enqueueJob(name, fn) {
  bgQueue.push({ name, fn });
  if (!bgRunning) processQueue();
}
async function processQueue() {
  bgRunning = true;
  while (bgQueue.length) {
    const job = bgQueue.shift();
    try {
      await job.fn();
    } catch (err) {
      logSecurity('BG_JOB_ERROR', null, { job: job.name, message: err.message });
    }
  }
  bgRunning = false;
}

// Persistent stores
const rooms = new Map();
const users = new Map(); // userId -> user record
const sessions = new Map(); // sid -> { userId, expiresAt }
const resetTokens = new Map(); // tokenHash -> { userId, expiresAt }

function atomicWriteJson(filePath, data) {
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, filePath);
}

function loadRooms() {
  if (!fs.existsSync(ROOMS_FILE)) return;
  try {
    const raw = JSON.parse(fs.readFileSync(ROOMS_FILE, 'utf8'));
    if (!raw || typeof raw !== 'object') return;
    for (const [id, data] of Object.entries(raw)) {
      rooms.set(id, {
        angles: Array.isArray(data.angles) ? data.angles : [],
        ownerId: data.ownerId || null,
        host: null,
        hostAngleId: null,
        users: [],
        chat: Array.isArray(data.chat) ? data.chat : [],
        alignmentHistory: Array.isArray(data.alignmentHistory) ? data.alignmentHistory : [],
        alignmentRedo: Array.isArray(data.alignmentRedo) ? data.alignmentRedo : [],
        createdAt: data.createdAt || Date.now(),
        expiresAt: data.expiresAt || (data.createdAt || Date.now()) + ROOM_RETENTION_HOURS * 3600 * 1000,
      });
    }
  } catch (err) {
    console.warn('Could not load persisted rooms:', err.message);
  }
}

function saveRooms() {
  const out = {};
  for (const [id, room] of rooms.entries()) {
    out[id] = {
      angles: room.angles,
      ownerId: room.ownerId || null,
      chat: room.chat.slice(-200),
      alignmentHistory: room.alignmentHistory.slice(-MAX_HISTORY),
      alignmentRedo: room.alignmentRedo.slice(-MAX_HISTORY),
      createdAt: room.createdAt,
      expiresAt: room.expiresAt,
    };
  }
  atomicWriteJson(ROOMS_FILE, out);
}

function loadUsers() {
  if (!fs.existsSync(USERS_FILE)) return;
  try {
    const raw = JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
    if (!raw || typeof raw !== 'object') return;
    for (const [id, u] of Object.entries(raw)) {
      users.set(id, u);
    }
  } catch (err) {
    console.warn('Could not load persisted users:', err.message);
  }
}

function saveUsers() {
  const out = {};
  for (const [id, u] of users.entries()) {
    out[id] = u;
  }
  atomicWriteJson(USERS_FILE, out);
}

loadRooms();
loadUsers();

function deleteRoomFiles(roomId) {
  const dir = path.resolve(UPLOAD_DIR, safeId(roomId));
  if (dir.startsWith(path.resolve(UPLOAD_DIR)) && fs.existsSync(dir)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function runRetentionSweep() {
  const now = Date.now();
  let removed = 0;
  for (const [id, room] of rooms.entries()) {
    if (room.expiresAt && room.expiresAt < now && room.users.length === 0) {
      rooms.delete(id);
      deleteRoomFiles(id);
      removed++;
    }
  }
  for (const [sid, s] of sessions.entries()) {
    if (s.expiresAt < now) sessions.delete(sid);
  }
  for (const [tok, r] of resetTokens.entries()) {
    if (r.expiresAt < now) resetTokens.delete(tok);
  }
  if (removed > 0) saveRooms();
}

setInterval(() => enqueueJob('retention-sweep', runRetentionSweep), 30 * 60 * 1000).unref();

// Spatial & Alignment helpers
function clamp(num, min, max) {
  return Math.max(min, Math.min(max, num));
}

function computeAzimuth(x, y) {
  const dx = x - 50;
  const dy = 50 - y;
  return ((Math.atan2(dx, dy) * 180) / Math.PI + 360) % 360;
}

function defaultAnglePosition(index) {
  const presets = [
    { x: 50, y: 86 },
    { x: 14, y: 50 },
    { x: 86, y: 50 },
    { x: 50, y: 14 },
    { x: 22, y: 78 },
    { x: 78, y: 78 },
    { x: 22, y: 22 },
    { x: 78, y: 22 },
  ];
  const p = presets[index % presets.length];
  return { x: p.x, y: p.y, azimuth: computeAzimuth(p.x, p.y) };
}

function snapshotOffsets(room) {
  return room.angles.map((a) => ({
    id: a.id,
    offsetMs: a.offsetMs || 0,
    confidence: a.confidence ?? null,
    alignSource: a.alignSource ?? null,
    precisionMs: a.precisionMs ?? null,
  }));
}

function pushAlignmentSnapshot(room) {
  room.alignmentHistory.push(snapshotOffsets(room));
  if (room.alignmentHistory.length > MAX_HISTORY) room.alignmentHistory.shift();
  room.alignmentRedo = [];
}

function applyOffsetSnapshot(room, snap) {
  const map = new Map(snap.map((s) => [s.id, s]));
  room.angles.forEach((a) => {
    const entry = map.get(a.id);
    if (entry) {
      a.offsetMs = entry.offsetMs;
      a.confidence = entry.confidence;
      a.alignSource = entry.alignSource ?? null;
      a.precisionMs = entry.precisionMs ?? null;
    }
  });
}

function roomPayload(room, socketId = null) {
  return {
    angles: room.angles,
    host: room.host,
    hostAngleId: room.hostAngleId,
    users: room.users,
    chat: room.chat.slice(-50),
    canUndo: room.alignmentHistory.length > 0,
    canRedo: room.alignmentRedo.length > 0,
    expiresAt: room.expiresAt,
    youAreHost: socketId ? socketId === room.host : false,
  };
}

function publicUser(u) {
  if (!u) return null;
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    role: u.role,
    acceptedTermsAt: u.acceptedTermsAt,
    acceptedTermsVersion: u.acceptedTermsVersion,
    marketingOptIn: Boolean(u.marketingOptIn),
    createdAt: u.createdAt,
  };
}

// Express App & Socket.io Setup
const app = express();
const server = http.createServer(app);
app.disable('x-powered-by');
app.set('trust proxy', 1);

const io = new Server(server, {
  cors: {
    origin: (origin, cb) => {
      if (!origin || ALLOWED_ORIGINS.has(origin)) return cb(null, true);
      cb(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
  },
});

// HTTPS redirect in production if enabled
if (ENFORCE_HTTPS) {
  app.use((req, res, next) => {
    if (req.secure || req.headers['x-forwarded-proto'] === 'https') return next();
    res.redirect(301, `https://${req.headers.host}${req.originalUrl}`);
  });
}

// Security headers (strict CSP, frame-ancestors none, nosniff, referrer policy)
app.use(
  helmet({
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        fontSrc: ["'self'", 'data:'],
        imgSrc: ["'self'", 'data:', 'blob:'],
        mediaSrc: ["'self'", 'blob:'],
        connectSrc: ["'self'", 'ws:', 'wss:'],
        frameAncestors: ["'none'"],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
      },
    },
  })
);

// Server-Timing header for performance observability (runs before compression)
app.use((req, res, next) => {
  const start = process.hrtime.bigint();
  const origWriteHead = res.writeHead;
  res.writeHead = function (...args) {
    if (!res.headersSent) {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      res.setHeader('Server-Timing', `app;dur=${ms.toFixed(2)}`);
    }
    return origWriteHead.apply(this, args);
  };
  next();
});

// Gzip compression
app.use(compression());

// Restricted CORS
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || ALLOWED_ORIGINS.has(origin)) return cb(null, true);
      logSecurity('CORS_BLOCKED', null, { origin });
      cb(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
  })
);

app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));

// Block access to hidden dotfiles or internal server/data files
app.use((req, res, next) => {
  const p = req.path.toLowerCase();
  if (
    p.includes('/.') ||
    p.startsWith('/data') ||
    p.startsWith('/client') ||
    p === '/server.js' ||
    p === '/server-security.js' ||
    p === '/package.json'
  ) {
    logSecurity('EXPOSED_FILE_PROBE', req);
    return res.status(404).json({ error: 'Not found' });
  }
  next();
});

// Attach authenticated user from session cookie if present
app.use((req, res, next) => {
  const sid = req.cookies?.angleroom_sid;
  if (sid) {
    const sess = sessions.get(sid);
    if (sess && sess.expiresAt > Date.now()) {
      req.user = users.get(sess.userId) || null;
      req.sessionId = sid;
    } else if (sess) {
      sessions.delete(sid);
    }
  }
  next();
});

// Rate limiters
const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logSecurity('RATE_LIMIT_API', req);
    res.status(429).json({ error: 'Too many requests, please try again shortly.' });
  },
});

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    logSecurity('RATE_LIMIT_AUTH', req);
    res.status(429).json({ error: 'Too many authentication attempts, please wait.' });
  },
});

const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, uptime: Math.round(process.uptime()) });
});

app.use('/api', apiLimiter);

// CSRF protection (double-submit cookie + header check)
function ensureCsrfCookie(req, res) {
  let token = req.cookies?.angleroom_csrf;
  if (!token || typeof token !== 'string' || token.length < 32) {
    token = crypto.randomBytes(24).toString('hex');
    res.cookie('angleroom_csrf', token, {
      httpOnly: false,
      sameSite: 'lax',
      secure: IS_PROD && req.secure,
      maxAge: SESSION_TTL_MS,
    });
  }
  return token;
}

function verifyCsrf(req, res, next) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return next();
  const cookieTok = req.cookies?.angleroom_csrf;
  const headerTok = req.headers['x-csrf-token'];
  if (!cookieTok || !headerTok || !safeTokenCompare(cookieTok, headerTok)) {
    logSecurity('CSRF_FAILED', req);
    return res.status(403).json({ error: 'Invalid or missing CSRF token' });
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  next();
}

function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Authentication required' });
  if (req.user.role !== 'admin') {
    logSecurity('ADMIN_UNAUTHORIZED', req, { userId: req.user.id });
    return res.status(403).json({ error: 'Admin access required' });
  }
  next();
}

app.get('/api/csrf-token', (req, res) => {
  const csrfToken = ensureCsrfCookie(req, res);
  res.json({ csrfToken });
});

app.use('/api', verifyCsrf);

// Static files with browser caching headers
app.use(
  '/uploads',
  express.static(UPLOAD_DIR, {
    maxAge: '1h',
    setHeaders: (res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
    },
  })
);

const staticDir = fs.existsSync(CLIENT_DIST) ? CLIENT_DIST : path.join(__dirname, 'public');
app.use(
  express.static(staticDir, {
    maxAge: '7d',
    immutable: true,
    setHeaders: (res, filePath) => {
      if (path.basename(filePath) === 'index.html') {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  })
);

// ---------- Authentication & Privacy / Data Rights Routes ----------
function setSessionCookie(req, res, user) {
  const sid = crypto.randomBytes(32).toString('hex');
  sessions.set(sid, { userId: user.id, expiresAt: Date.now() + SESSION_TTL_MS });
  res.cookie('angleroom_sid', sid, {
    httpOnly: true,
    sameSite: 'lax',
    secure: IS_PROD && (req.secure || req.headers['x-forwarded-proto'] === 'https'),
    maxAge: SESSION_TTL_MS,
  });
  return sid;
}

app.get('/api/auth/me', (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.post('/api/auth/register', authLimiter, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const name = sanitizeText(req.body.name || email.split('@')[0], 40);
  const acceptedTerms = req.body.acceptedTerms === true;
  const ageConfirmed = req.body.ageConfirmed === true;
  const marketingOptIn = req.body.marketingOptIn === true;

  if (!isValidEmail(email)) return res.status(400).json({ error: 'Valid email is required' });
  if (password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  if (!acceptedTerms) {
    return res.status(400).json({ error: 'You must accept the Privacy Policy and Terms of Service' });
  }
  if (!ageConfirmed) {
    return res.status(400).json({ error: 'Age confirmation or parental consent is required' });
  }

  for (const existing of users.values()) {
    if (existing.email === email) {
      return res.status(409).json({ error: 'An account with this email already exists' });
    }
  }

  const user = {
    id: uuidv4(),
    email,
    name: name || 'Member',
    role: email === ADMIN_EMAIL ? 'admin' : 'user',
    passwordHash: hashPassword(password),
    acceptedTermsAt: new Date().toISOString(),
    acceptedTermsVersion: TERMS_VERSION,
    ageConfirmed: true,
    marketingOptIn,
    createdAt: Date.now(),
  };
  users.set(user.id, user);
  saveUsers();
  setSessionCookie(req, res, user);
  res.status(201).json({ user: publicUser(user) });
});

app.post('/api/auth/login', authLimiter, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  let found = null;
  for (const u of users.values()) {
    if (u.email === email) {
      found = u;
      break;
    }
  }
  if (!found || !verifyPassword(password, found.passwordHash)) {
    logSecurity('LOGIN_FAILED', req, { email });
    return res.status(401).json({ error: 'Invalid email or password' });
  }
  if (req.sessionId) sessions.delete(req.sessionId);
  setSessionCookie(req, res, found);
  res.json({ user: publicUser(found) });
});

app.post('/api/auth/logout', (req, res) => {
  if (req.sessionId) sessions.delete(req.sessionId);
  res.clearCookie('angleroom_sid');
  res.json({ ok: true });
});

app.post('/api/auth/forgot-password', authLimiter, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  let found = null;
  for (const u of users.values()) {
    if (u.email === email) {
      found = u;
      break;
    }
  }
  if (found) {
    const rawToken = crypto.randomBytes(24).toString('hex');
    const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
    resetTokens.set(tokenHash, { userId: found.id, expiresAt: Date.now() + RESET_TTL_MS });
    if (!IS_PROD) {
      return res.json({
        ok: true,
        message: 'Reset link created (expires in 15 minutes).',
        devResetToken: rawToken,
      });
    }
  }
  res.json({ ok: true, message: 'If an account exists for that email, a reset link has been sent.' });
});

app.post('/api/auth/reset-password', authLimiter, (req, res) => {
  const rawToken = String(req.body.token || '');
  const newPassword = String(req.body.password || '');
  if (newPassword.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  const tokenHash = crypto.createHash('sha256').update(rawToken).digest('hex');
  const record = resetTokens.get(tokenHash);
  if (!record || record.expiresAt < Date.now()) {
    resetTokens.delete(tokenHash);
    logSecurity('RESET_TOKEN_INVALID', req);
    return res.status(400).json({ error: 'Reset link is invalid or expired' });
  }
  const user = users.get(record.userId);
  if (!user) return res.status(404).json({ error: 'Account not found' });
  user.passwordHash = hashPassword(newPassword);
  saveUsers();
  resetTokens.delete(tokenHash);
  for (const [sid, s] of sessions.entries()) {
    if (s.userId === user.id) sessions.delete(sid);
  }
  res.json({ ok: true });
});

app.post('/api/auth/unsubscribe', requireAuth, (req, res) => {
  req.user.marketingOptIn = false;
  saveUsers();
  res.json({ ok: true, user: publicUser(req.user) });
});

app.post('/api/auth/marketing', requireAuth, (req, res) => {
  req.user.marketingOptIn = req.body.marketingOptIn === true;
  saveUsers();
  res.json({ ok: true, user: publicUser(req.user) });
});

// Data access / portability export
app.get('/api/account/export', requireAuth, (req, res) => {
  const ownedRooms = [];
  for (const [id, r] of rooms.entries()) {
    if (r.ownerId === req.user.id) {
      ownedRooms.push({ roomId: id, createdAt: r.createdAt, expiresAt: r.expiresAt, angles: r.angles, chat: r.chat });
    }
  }
  res.json({
    exportedAt: new Date().toISOString(),
    account: publicUser(req.user),
    rooms: ownedRooms,
  });
});

// Account & personal data deletion
app.delete('/api/account', requireAuth, (req, res) => {
  const uid = req.user.id;
  for (const [id, r] of rooms.entries()) {
    if (r.ownerId === uid) {
      rooms.delete(id);
      enqueueJob(`delete-room-${id}`, () => deleteRoomFiles(id));
    }
  }
  saveRooms();
  users.delete(uid);
  saveUsers();
  for (const [sid, s] of sessions.entries()) {
    if (s.userId === uid) sessions.delete(sid);
  }
  res.clearCookie('angleroom_sid');
  res.json({ ok: true });
});

// Locked-down Admin security summary
app.get('/api/admin/security-summary', requireAdmin, (req, res) => {
  res.json({
    roomsCount: rooms.size,
    usersCount: users.size,
    activeSessions: sessions.size,
    retentionHours: ROOM_RETENTION_HOURS,
    termsVersion: TERMS_VERSION,
  });
});

// ---------- Upload Storage & Validation ----------
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const roomId = safeId(req.body.roomId);
    if (!roomId || !rooms.has(roomId)) {
      return cb(new Error('Valid roomId is required before file upload'));
    }
    const dir = path.join(UPLOAD_DIR, roomId);
    ensureDir(dir);
    cb(null, dir);
  },
  filename: (req, file, cb) => {
    const angleId = safeId(req.body.angleId, uuidv4().slice(0, 12));
    const ext = path.extname(file.originalname || '').toLowerCase();
    const safeExt = ALLOWED_VIDEO_EXTS.has(ext) ? ext : '.mp4';
    cb(null, `${angleId}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const isVideoMime = typeof file.mimetype === 'string' && file.mimetype.startsWith('video/');
    if (isVideoMime && ALLOWED_VIDEO_EXTS.has(ext)) {
      return cb(null, true);
    }
    logSecurity('UPLOAD_REJECTED_TYPE', req, { filename: file.originalname, mime: file.mimetype });
    cb(new Error('Only valid video files (.mp4, .webm, .mov, .m4v, .mkv, .avi, .ogv) are allowed'));
  },
});

// ---------- Room APIs ----------
app.post('/api/rooms', (req, res) => {
  const roomId = uuidv4().slice(0, 8);
  const now = Date.now();
  rooms.set(roomId, {
    angles: [],
    ownerId: req.user?.id || null,
    host: null,
    hostAngleId: null,
    users: [],
    chat: [],
    alignmentHistory: [],
    alignmentRedo: [],
    createdAt: now,
    expiresAt: now + ROOM_RETENTION_HOURS * 3600 * 1000,
  });
  saveRooms();
  res.json({ roomId, expiresAt: rooms.get(roomId).expiresAt });
});

// Load built-in 2-angle demo clips into a room
app.post('/api/rooms/:roomId/demo', (req, res) => {
  const roomId = safeId(req.params.roomId);
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Room not found' });

  const demoSpecs = [
    { id: 'front-view', name: 'Front View', fileName: 'front.webm', pos: { x: 50, y: 86, azimuth: 180 } },
    { id: 'side-view', name: 'Side View', fileName: 'side.webm', pos: { x: 14, y: 50, azimuth: 270 } },
  ];

  const dir = path.join(UPLOAD_DIR, roomId);
  ensureDir(dir);

  demoSpecs.forEach((spec) => {
    const src = path.join(DEMO_DIR, spec.fileName);
    if (!fs.existsSync(src)) return;
    const dstName = `${spec.id}.webm`;
    fs.copyFileSync(src, path.join(dir, dstName));
    const existing = room.angles.find((a) => a.id === spec.id);
    const angle = {
      id: spec.id,
      name: spec.name,
      file: `/uploads/${roomId}/${dstName}`,
      offsetMs: 0,
      confidence: null,
      alignSource: null,
      precisionMs: null,
      durationMs: null,
      x: spec.pos.x,
      y: spec.pos.y,
      azimuth: spec.pos.azimuth,
    };
    if (existing) Object.assign(existing, angle);
    else room.angles.push(angle);
  });

  saveRooms();
  io.to(roomId).emit('anglesUpdated', {
    angles: room.angles,
    canUndo: room.alignmentHistory.length > 0,
    canRedo: room.alignmentRedo.length > 0,
  });
  res.json({ angles: room.angles });
});

app.get('/api/rooms/:roomId', (req, res) => {
  const room = rooms.get(safeId(req.params.roomId));
  if (!room) return res.status(404).json({ error: 'Room not found' });
  res.json(roomPayload(room));
});

// Paginated chat history endpoint
app.get('/api/rooms/:roomId/chat', (req, res) => {
  const room = rooms.get(safeId(req.params.roomId));
  if (!room) return res.status(404).json({ error: 'Room not found' });
  const before = req.query.before ? Number(req.query.before) : Infinity;
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  const filtered = room.chat.filter((m) => m.ts < before);
  const page = filtered.slice(-limit);
  res.json({
    messages: page,
    hasMore: filtered.length > page.length,
  });
});

app.delete('/api/rooms/:roomId', (req, res) => {
  const roomId = safeId(req.params.roomId);
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  if (room.ownerId && (!req.user || (req.user.id !== room.ownerId && req.user.role !== 'admin'))) {
    return res.status(403).json({ error: 'Only the room owner can delete this room' });
  }
  rooms.delete(roomId);
  saveRooms();
  enqueueJob(`delete-room-${roomId}`, () => deleteRoomFiles(roomId));
  io.to(roomId).emit('error', { message: 'Room deleted by owner' });
  res.json({ ok: true });
});

app.post('/api/upload', uploadLimiter, upload.single('video'), (req, res) => {
  const roomId = safeId(req.body.roomId);
  const angleId = safeId(req.body.angleId);
  const name = sanitizeText(req.body.name, 80);
  if (!roomId || !angleId || !req.file) {
    return res.status(400).json({ error: 'roomId, angleId and video are required' });
  }
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Room not found' });

  // Magic-byte sanity check against disguised executables/HTML/scripts
  if (hasDangerousMagicBytes(req.file.path)) {
    try { fs.unlinkSync(req.file.path); } catch {}
    logSecurity('UPLOAD_DANGEROUS_MAGIC', req, { filename: req.file.originalname });
    return res.status(400).json({ error: 'Uploaded file failed media signature verification' });
  }

  const existing = room.angles.find((a) => a.id === angleId);
  const pos = existing && typeof existing.x === 'number'
    ? { x: existing.x, y: existing.y, azimuth: existing.azimuth }
    : defaultAnglePosition(room.angles.length);

  const angle = {
    id: angleId,
    name: name || angleId,
    file: `/uploads/${roomId}/${req.file.filename}`,
    offsetMs: existing ? existing.offsetMs : 0,
    confidence: existing ? existing.confidence : null,
    durationMs: null,
    x: pos.x,
    y: pos.y,
    azimuth: pos.azimuth,
  };
  if (existing) Object.assign(existing, angle);
  else room.angles.push(angle);

  saveRooms();
  io.to(roomId).emit('anglesUpdated', {
    angles: room.angles,
    canUndo: room.alignmentHistory.length > 0,
    canRedo: room.alignmentRedo.length > 0,
  });
  res.json({ angle, roomId });
});

app.delete('/api/rooms/:roomId/angles/:angleId', (req, res) => {
  const roomId = safeId(req.params.roomId);
  const angleId = safeId(req.params.angleId);
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  const idx = room.angles.findIndex((a) => a.id === angleId);
  if (idx < 0) return res.status(404).json({ error: 'Angle not found' });

  const [removed] = room.angles.splice(idx, 1);
  if (removed?.file) {
    const rel = removed.file.replace(/^\/uploads\//, '');
    const fullPath = path.resolve(UPLOAD_DIR, rel);
    if (fullPath.startsWith(path.resolve(UPLOAD_DIR)) && fs.existsSync(fullPath)) {
      enqueueJob(`unlink-${angleId}`, () => {
        if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
      });
    }
  }
  saveRooms();
  io.to(roomId).emit('angleRemoved', { angleId: removed.id, angles: room.angles });
  res.json({ ok: true, angles: room.angles });
});

app.post('/api/rooms/:roomId/angles/:angleId/position', (req, res) => {
  const roomId = safeId(req.params.roomId);
  const angleId = safeId(req.params.angleId);
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  const angle = room.angles.find((a) => a.id === angleId);
  if (!angle) return res.status(404).json({ error: 'Angle not found' });
  const x = clamp(Number(req.body.x), 4, 96);
  const y = clamp(Number(req.body.y), 4, 96);
  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return res.status(400).json({ error: 'Invalid coordinates' });
  }
  angle.x = Math.round(x * 10) / 10;
  angle.y = Math.round(y * 10) / 10;
  angle.azimuth = Math.round(computeAzimuth(angle.x, angle.y));
  saveRooms();
  io.to(roomId).emit('angleMoved', {
    angleId: angle.id,
    x: angle.x,
    y: angle.y,
    azimuth: angle.azimuth,
  });
  res.json({ angle });
});

app.post('/api/rooms/:roomId/angles/reorder', (req, res) => {
  const roomId = safeId(req.params.roomId);
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  const order = Array.isArray(req.body.order) ? req.body.order.map((id) => safeId(id)) : [];
  const byId = new Map(room.angles.map((a) => [a.id, a]));
  const reordered = [];
  order.forEach((id) => {
    const a = byId.get(id);
    if (a) { reordered.push(a); byId.delete(id); }
  });
  byId.forEach((a) => reordered.push(a));
  room.angles = reordered;
  saveRooms();
  io.to(roomId).emit('anglesUpdated', {
    angles: room.angles,
    canUndo: room.alignmentHistory.length > 0,
    canRedo: room.alignmentRedo.length > 0,
  });
  res.json({ angles: room.angles });
});

app.post('/api/rooms/:roomId/angles/:angleId/offset', (req, res) => {
  const roomId = safeId(req.params.roomId);
  const angleId = safeId(req.params.angleId);
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  const angle = room.angles.find((a) => a.id === angleId);
  if (!angle) return res.status(404).json({ error: 'Angle not found' });
  const offset = Number(req.body.offsetMs);
  if (!Number.isFinite(offset) || Math.abs(offset) > 3600 * 1000) {
    return res.status(400).json({ error: 'Invalid offsetMs' });
  }
  if (!req.body.skipHistory) pushAlignmentSnapshot(room);
  angle.offsetMs = offset;
  if (req.body.confidence !== undefined) {
    angle.confidence = req.body.confidence === null ? null : clamp(Number(req.body.confidence) || 0, 0, 100);
  }
  if (req.body.alignSource !== undefined) {
    angle.alignSource = req.body.alignSource ? sanitizeText(req.body.alignSource, 24) : null;
  }
  if (req.body.precisionMs !== undefined) {
    angle.precisionMs = req.body.precisionMs === null ? null : Math.max(1, Math.round(Number(req.body.precisionMs) || 0));
  }
  saveRooms();
  res.json({
    angle,
    canUndo: room.alignmentHistory.length > 0,
    canRedo: room.alignmentRedo.length > 0,
  });
});

app.post('/api/rooms/:roomId/alignment/batch', (req, res) => {
  const roomId = safeId(req.params.roomId);
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  const updates = Array.isArray(req.body.updates) ? req.body.updates : [];
  if (!updates.length) return res.status(400).json({ error: 'updates array is required' });

  pushAlignmentSnapshot(room);
  updates.forEach(({ angleId, offsetMs, confidence, alignSource, precisionMs }) => {
    const angle = room.angles.find((a) => a.id === safeId(angleId));
    const val = Number(offsetMs);
    if (!angle || !Number.isFinite(val) || Math.abs(val) > 3600 * 1000) return;
    angle.offsetMs = val;
    if (confidence !== undefined) {
      angle.confidence = confidence === null ? null : clamp(Number(confidence) || 0, 0, 100);
    }
    if (alignSource !== undefined) angle.alignSource = alignSource ? sanitizeText(alignSource, 24) : null;
    if (precisionMs !== undefined) angle.precisionMs = precisionMs === null ? null : Math.max(1, Math.round(Number(precisionMs) || 0));
  });
  saveRooms();
  const payload = {
    angles: room.angles,
    canUndo: room.alignmentHistory.length > 0,
    canRedo: room.alignmentRedo.length > 0,
  };
  io.to(roomId).emit('anglesUpdated', payload);
  res.json(payload);
});

app.post('/api/rooms/:roomId/alignment/undo', (req, res) => {
  const roomId = safeId(req.params.roomId);
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  if (!room.alignmentHistory.length) return res.status(400).json({ error: 'Nothing to undo' });
  room.alignmentRedo.push(snapshotOffsets(room));
  applyOffsetSnapshot(room, room.alignmentHistory.pop());
  saveRooms();
  const payload = {
    angles: room.angles,
    canUndo: room.alignmentHistory.length > 0,
    canRedo: room.alignmentRedo.length > 0,
  };
  io.to(roomId).emit('anglesUpdated', payload);
  res.json(payload);
});

app.post('/api/rooms/:roomId/alignment/redo', (req, res) => {
  const roomId = safeId(req.params.roomId);
  const room = rooms.get(roomId);
  if (!room) return res.status(404).json({ error: 'Room not found' });
  if (!room.alignmentRedo.length) return res.status(400).json({ error: 'Nothing to redo' });
  room.alignmentHistory.push(snapshotOffsets(room));
  applyOffsetSnapshot(room, room.alignmentRedo.pop());
  saveRooms();
  const payload = {
    angles: room.angles,
    canUndo: room.alignmentHistory.length > 0,
    canRedo: room.alignmentRedo.length > 0,
  };
  io.to(roomId).emit('anglesUpdated', payload);
  res.json(payload);
});

// Error handler (never leak stack traces in production)
app.use((err, req, res, next) => {
  if (!err) return next();
  const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
  logSecurity('REQUEST_ERROR', req, { status, message: err.message });
  res.status(status).json({
    error: IS_PROD && status >= 500 ? 'Internal server error' : err.message || 'Request failed',
  });
});

// ---------- Socket.io (Validated & Host-Gated) ----------
io.on('connection', (socket) => {
  let currentRoom = null;

  socket.on('join', ({ roomId, userName }) => {
    const cleanRoomId = safeId(roomId);
    const room = rooms.get(cleanRoomId);
    if (!room) {
      socket.emit('error', { message: 'Room not found' });
      return;
    }
    socket.join(cleanRoomId);
    currentRoom = cleanRoomId;
    if (!room.host) {
      room.host = socket.id;
      room.hostAngleId = room.angles[0]?.id || null;
      socket.emit('youAreHost', true);
    } else {
      socket.emit('youAreHost', false);
    }
    const cleanName = sanitizeText(userName, 40) || `User ${socket.id.slice(0, 4)}`;
    room.users.push({
      id: socket.id,
      name: cleanName,
      socketId: socket.id,
      activeAngleId: room.angles[0]?.id || null,
    });
    io.to(cleanRoomId).emit('roomState', roomPayload(room, socket.id));
    io.to(cleanRoomId).emit('presence', { users: room.users, host: room.host, hostAngleId: room.hostAngleId });
  });

  socket.on('alignAuto', ({ roomId, angleId, onsetMs, referenceOnsetMs, confidence }) => {
    const cleanRoomId = safeId(roomId);
    const room = rooms.get(cleanRoomId);
    if (!room) return;
    const angle = room.angles.find((a) => a.id === safeId(angleId));
    const offset = Number(referenceOnsetMs) - Number(onsetMs);
    if (!angle || !Number.isFinite(offset)) return;
    angle.offsetMs = offset;
    angle.confidence = confidence != null ? clamp(Number(confidence) || 0, 0, 100) : null;
    saveRooms();
    io.to(cleanRoomId).emit('aligned', {
      roomId: cleanRoomId,
      angleId: angle.id,
      offsetMs: angle.offsetMs,
      confidence: angle.confidence,
      canUndo: room.alignmentHistory.length > 0,
      canRedo: room.alignmentRedo.length > 0,
    });
  });

  socket.on('alignManual', ({ roomId, angleId, offsetMs }) => {
    const cleanRoomId = safeId(roomId);
    const room = rooms.get(cleanRoomId);
    if (!room) return;
    const angle = room.angles.find((a) => a.id === safeId(angleId));
    const val = Number(offsetMs);
    if (!angle || !Number.isFinite(val)) return;
    angle.offsetMs = val;
    angle.confidence = null;
    saveRooms();
    io.to(cleanRoomId).emit('aligned', {
      roomId: cleanRoomId,
      angleId: angle.id,
      offsetMs: angle.offsetMs,
      confidence: null,
      canUndo: room.alignmentHistory.length > 0,
      canRedo: room.alignmentRedo.length > 0,
    });
  });

  socket.on('offsetTune', ({ roomId, angleId, offsetMs }) => {
    const cleanRoomId = safeId(roomId);
    const room = rooms.get(cleanRoomId);
    if (!room) return;
    const angle = room.angles.find((a) => a.id === safeId(angleId));
    const val = Number(offsetMs);
    if (!angle || !Number.isFinite(val)) return;
    angle.offsetMs = val;
    saveRooms();
    io.to(cleanRoomId).emit('aligned', {
      roomId: cleanRoomId,
      angleId: angle.id,
      offsetMs: angle.offsetMs,
      confidence: angle.confidence,
      canUndo: room.alignmentHistory.length > 0,
      canRedo: room.alignmentRedo.length > 0,
    });
  });

  socket.on('chatMessage', ({ roomId, user, text }) => {
    const cleanRoomId = safeId(roomId);
    const room = rooms.get(cleanRoomId);
    if (!room) return;
    const cleanText = sanitizeText(text, 500);
    if (!cleanText) return;
    const sender = room.users.find((u) => u.id === socket.id);
    const cleanUser = sanitizeText(user || sender?.name || 'Guest', 40) || 'Guest';
    const msg = { user: cleanUser, text: cleanText, ts: Date.now() };
    room.chat.push(msg);
    if (room.chat.length > 200) room.chat.shift();
    saveRooms();
    io.to(cleanRoomId).emit('chatMessage', msg);
  });

  socket.on('syncPlay', ({ roomId, angleId, currentTime }) => {
    const cleanRoomId = safeId(roomId);
    const room = rooms.get(cleanRoomId);
    if (!room || room.host !== socket.id) return;
    socket.to(cleanRoomId).emit('remotePlay', { angleId: safeId(angleId), currentTime: Number(currentTime) || 0, by: socket.id });
  });

  socket.on('syncPause', ({ roomId, angleId, currentTime }) => {
    const cleanRoomId = safeId(roomId);
    const room = rooms.get(cleanRoomId);
    if (!room || room.host !== socket.id) return;
    socket.to(cleanRoomId).emit('remotePause', { angleId: safeId(angleId), currentTime: Number(currentTime) || 0, by: socket.id });
  });

  socket.on('syncSeek', ({ roomId, angleId, currentTime }) => {
    const cleanRoomId = safeId(roomId);
    const room = rooms.get(cleanRoomId);
    if (!room || room.host !== socket.id) return;
    socket.to(cleanRoomId).emit('remoteSeek', { angleId: safeId(angleId), currentTime: Number(currentTime) || 0, by: socket.id });
  });

  socket.on('activeAngle', ({ roomId, angleId }) => {
    const cleanRoomId = safeId(roomId);
    const room = rooms.get(cleanRoomId);
    if (!room) return;
    const cleanAngleId = safeId(angleId);
    const user = room.users.find((u) => u.id === socket.id);
    if (user) user.activeAngleId = cleanAngleId;
    if (room.host === socket.id) {
      room.hostAngleId = cleanAngleId;
      socket.to(cleanRoomId).emit('hostAngleChanged', { angleId: cleanAngleId });
    }
    io.to(cleanRoomId).emit('presence', { users: room.users, host: room.host, hostAngleId: room.hostAngleId });
  });

  socket.on('updateName', ({ roomId, userName }) => {
    const cleanRoomId = safeId(roomId);
    const room = rooms.get(cleanRoomId);
    if (!room) return;
    const user = room.users.find((u) => u.id === socket.id);
    const clean = sanitizeText(userName, 40);
    if (user && clean) {
      user.name = clean;
      io.to(cleanRoomId).emit('presence', { users: room.users, host: room.host, hostAngleId: room.hostAngleId });
    }
  });

  socket.on('transferHost', ({ roomId, toSocketId }) => {
    const cleanRoomId = safeId(roomId);
    const room = rooms.get(cleanRoomId);
    if (!room || socket.id !== room.host) return;
    const target = room.users.find((u) => u.id === toSocketId);
    if (!target) return;
    const prevHost = room.host;
    room.host = target.id;
    room.hostAngleId = target.activeAngleId || room.hostAngleId;
    io.to(cleanRoomId).emit('presence', { users: room.users, host: room.host, hostAngleId: room.hostAngleId });
    if (prevHost !== target.id) {
      io.to(prevHost).emit('youAreHost', false);
      io.to(target.id).emit('youAreHost', true);
    }
  });

  socket.on('disconnect', () => {
    if (!currentRoom) return;
    const room = rooms.get(currentRoom);
    if (!room) return;
    room.users = room.users.filter((u) => u.id !== socket.id);
    if (room.host === socket.id) {
      const next = room.users[0];
      if (next) {
        room.host = next.id;
        room.hostAngleId = next.activeAngleId || room.hostAngleId;
        socket.to(next.id).emit('youAreHost', true);
      } else {
        room.host = null;
        room.hostAngleId = null;
      }
    }
    io.to(currentRoom).emit('presence', { users: room.users, host: room.host, hostAngleId: room.hostAngleId });
  });
});

server.listen(PORT, () => {
  console.log(`AngleRoom server listening on http://localhost:${PORT}`);
});
