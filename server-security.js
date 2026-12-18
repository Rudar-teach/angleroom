const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const TERMS_VERSION = '2026-12-18';

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function sanitizeText(val, maxLen = 200) {
  return String(val || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLen);
}

function safeId(value, fallback = '') {
  const cleaned = String(value || '').replace(/[^a-zA-Z0-9_-]/g, '');
  return cleaned || fallback;
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hash] = stored.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const storedBuf = Buffer.from(hash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

function safeTokenCompare(a, b) {
  if (!a || !b) return false;
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function hasDangerousMagicBytes(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(64);
    const bytesRead = fs.readSync(fd, buf, 0, 64, 0);
    fs.closeSync(fd);
    if (bytesRead < 2) return true;
    const headAscii = buf.slice(0, bytesRead).toString('utf8').trimStart().toLowerCase();
    // Reject Windows PE executables, ELF binaries, shell scripts, and HTML/SVG/JS scripts
    if (buf[0] === 0x4d && buf[1] === 0x5a) return true; // MZ
    if (buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) return true; // ELF
    if (
      headAscii.startsWith('<!doctype') ||
      headAscii.startsWith('<html') ||
      headAscii.startsWith('<script') ||
      headAscii.startsWith('<svg') ||
      headAscii.startsWith('#!')
    ) {
      return true;
    }
    return false;
  } catch {
    return true;
  }
}

function createSecurityLogger(logFile) {
  ensureDir(path.dirname(logFile));
  return function logSecurityEvent(event, req, details = {}) {
    const entry = {
      ts: new Date().toISOString(),
      event,
      ip: req?.ip || req?.socket?.remoteAddress || 'unknown',
      path: req?.originalUrl || req?.url || '',
      details,
    };
    try {
      fs.appendFileSync(logFile, JSON.stringify(entry) + '\n');
    } catch {}
  };
}

module.exports = {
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
};
