'use strict';
// RicoTheDealer server. No packages to install: `node server.js`.
// Customer requests and documents are encrypted on disk with DATA_KEY.
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const DATA = process.env.DATA_DIR || path.join(__dirname, 'data');
const PUBLIC = path.join(__dirname, 'public');
const PROD = process.env.NODE_ENV === 'production';
const { ADMIN_PASSWORD, DATA_KEY } = process.env;
if (!ADMIN_PASSWORD || ADMIN_PASSWORD.length < 12 || !DATA_KEY || DATA_KEY.length < 32) {
  console.error('Set ADMIN_PASSWORD (12+ characters) and DATA_KEY (32+ random characters) before starting.');
  process.exit(1);
}

const KEEP_DAYS = 30;                    // requests and documents are deleted after this
const MAX_DOC = 12 * 1024 * 1024;        // per uploaded file
const MAX_STORE = 850 * 1024 * 1024;     // stop accepting uploads before a 1 GB disk fills
const DOCS = ['license', 'insurance'];
const LEADS = path.join(DATA, 'leads'), PHOTOS = path.join(DATA, 'photos');
for (const d of [LEADS, PHOTOS]) fs.mkdirSync(d, { recursive: true, mode: 0o700 });

/* ---------- storage ---------- */
const KEY = crypto.scryptSync(DATA_KEY, 'ricothedealer-v1', 32);
function writeFile(file, buf) {          // write beside, then rename, so a crash never leaves half a file
  const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, buf, { mode: 0o600 });
  fs.renameSync(tmp, file);
}
function seal(file, buf) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  c.setAAD(Buffer.from(path.basename(file)));
  const body = Buffer.concat([c.update(buf), c.final()]);
  writeFile(file, Buffer.concat([iv, c.getAuthTag(), body]));
}
function unseal(file) {
  const b = fs.readFileSync(file), d = crypto.createDecipheriv('aes-256-gcm', KEY, b.subarray(0, 12));
  d.setAAD(Buffer.from(path.basename(file)));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]);
}
const readJson = (f, fallback) => fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : fallback;
const carsFile = path.join(DATA, 'cars.json'), settingsFile = path.join(DATA, 'settings.json');
let cars = readJson(carsFile, null) || JSON.parse(fs.readFileSync(path.join(__dirname, 'cars.json'), 'utf8'));
let settings = { phone: '909-832-0455', email: '', docFee: 85, filingFee: 37, ...readJson(settingsFile, {}) };
const saveCars = () => writeFile(carsFile, JSON.stringify(cars, null, 1));

const leadFile = id => path.join(LEADS, `${id}.enc`), docFile = (id, kind) => path.join(LEADS, `${id}.${kind}.enc`);
const getLead = id => fs.existsSync(leadFile(id)) ? JSON.parse(unseal(leadFile(id))) : null;
const putLead = l => seal(leadFile(l.id), Buffer.from(JSON.stringify(l)));
function dropLead(id) { for (const f of [leadFile(id), ...DOCS.map(k => docFile(id, k))]) fs.rmSync(f, { force: true }); }
const leadIds = () => fs.readdirSync(LEADS).filter(f => /^[0-9a-f-]{36}\.enc$/.test(f)).map(f => f.slice(0, 36));
function allLeads() {
  const out = [];
  for (const id of leadIds()) try { out.push(getLead(id)); } catch (e) { console.error('Cannot read request', id, e.message); }
  return out.sort((a, b) => b.at - a.at);
}
function sweep() {
  for (const l of allLeads()) if (Date.now() - l.at > KEEP_DAYS * 864e5) { dropLead(l.id); audit(`auto-deleted ${l.id}`); }
}
function stored() { let n = 0; for (const f of fs.readdirSync(LEADS)) try { n += fs.statSync(path.join(LEADS, f)).size; } catch {} return n; }
const audit = line => fs.appendFileSync(path.join(DATA, 'access.log'), `${new Date().toISOString()} ${line}\n`, { mode: 0o600 });

/* ---------- sign-in: password plus a 6-digit authenticator code ---------- */
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const newSecret = () => Array.from(crypto.randomBytes(32), b => B32[b & 31]).join('');
function totp(secret, step) {
  let bits = ''; for (const ch of secret) bits += B32.indexOf(ch).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map(b => parseInt(b, 2)));
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', key).update(msg).digest(), o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}
const same = (a, b) => crypto.timingSafeEqual(crypto.createHash('sha256').update(String(a)).digest(), crypto.createHash('sha256').update(String(b)).digest());
const totpFile = path.join(DATA, 'authenticator.enc');
let pending = null, lastStep = 0;
function codeOk(secret, code) {
  const now = Math.floor(Date.now() / 30000);
  for (const s of [now - 1, now, now + 1]) if (s > lastStep && same(totp(secret, s), code)) { lastStep = s; return true; }
  return false;
}
const sessions = new Map();
const cookie = req => (/(?:^|;\s*)rtd=([0-9a-f]{64})/.exec(req.headers.cookie || '') || [])[1];
const signedIn = req => { const c = cookie(req), t = c && sessions.get(c); if (t > Date.now()) return true; if (c) sessions.delete(c); return false; };

const hits = new Map();
function tooMany(name, max, minutes) {
  const now = Date.now(), list = (hits.get(name) || []).filter(t => now - t < minutes * 6e4);
  list.push(now); hits.set(name, list); return list.length > max;
}
const ipOf = req => (PROD && req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
setInterval(() => { for (const [k, l] of hits) if (Date.now() - l[l.length - 1] > 36e5) hits.delete(k); try { sweep(); } catch (e) { console.error(e); } }, 36e5).unref();

/* ---------- http helpers ---------- */
class Bad extends Error { constructor(status, msg) { super(msg); this.status = status; } }
function send(res, status, body, headers = {}) {
  const json = !(Buffer.isBuffer(body) || typeof body === 'string');
  res.writeHead(status, {
    'Content-Type': json ? 'application/json' : 'text/plain; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    ...(PROD ? { 'Strict-Transport-Security': 'max-age=31536000' } : {}), ...headers });
  res.end(json ? JSON.stringify(body) : body);
}
function readBody(req, max) {
  return new Promise((ok, no) => {
    let size = 0; const parts = [];
    if (+req.headers['content-length'] > max) { req.resume(); return no(new Bad(413, 'That file is too big.')); }
    req.on('data', d => { size += d.length; if (size > max) { no(new Bad(413, 'That file is too big.')); req.destroy(); } else parts.push(d); });
    req.on('end', () => ok(Buffer.concat(parts))); req.on('error', no);
  });
}
async function readJsonBody(req, max = 2e4) {
  let v; try { v = JSON.parse(await readBody(req, max)); } catch (e) { throw e instanceof Bad ? e : new Bad(400, 'That request could not be read.'); }
  if (!v || typeof v !== 'object') throw new Bad(400, 'That request could not be read.');
  return v;
}
const text = (v, max) => typeof v === 'string' ? v.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').trim().slice(0, max) : '';
const pick = (v, list) => list.includes(v) ? v : list[0];
const num = v => { const n = parseInt(String(v ?? '').replace(/[$,\s]/g, ''), 10); return Number.isFinite(n) && n >= 0 && n < 1e7 ? n : null; };
// The type comes from the file's own first bytes, never from what the browser claims.
function sniff(b) {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (b.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png';
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  return null;
}
function cleanCar(v, old = {}) {
  const c = { ...old, year: num(v.year), make: text(v.make, 40), model: text(v.model, 60), trim: text(v.trim, 80), body: text(v.body, 40), drive: text(v.drive, 20),
    shape: pick(v.shape, ['suv', 'boxy', 'sedan', 'coupe', 'truck']), price: num(v.price), miles: num(v.miles), stock: text(v.stock, 30), vin: text(v.vin, 17).toUpperCase(),
    url: /^https:\/\//.test(v.url || '') ? text(v.url, 400) : '', show: v.show === true };
  if (!c.year || c.year < 1950 || c.year > 2100 || !c.make || !c.model || !c.price) throw new Bad(400, 'A car needs at least a year, make, model and price.');
  return c;
}
const publicCar = c => ({ ...c, show: undefined, photo: fs.existsSync(path.join(PHOTOS, c.id)) ? `/photos/${c.id}` : '' });

/* ---------- routes ---------- */
const FILES = { '/style.css': 'text/css', '/app.js': 'text/javascript', '/admin.js': 'text/javascript' };
async function handle(req, res) {
  const url = new URL(req.url, 'http://x'), p = url.pathname, m = req.method; let r;
  if (p === '/healthz') return send(res, 200, 'ok');
  if (m === 'GET' && p === '/') return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8').replace('data-mode="preview"', 'data-mode="live"'), { 'Content-Type': 'text/html; charset=utf-8' });
  if (m === 'GET' && p === '/admin') return send(res, 200, fs.readFileSync(path.join(PUBLIC, 'admin.html')), { 'Content-Type': 'text/html; charset=utf-8', 'X-Robots-Tag': 'noindex' });
  if (m === 'GET' && FILES[p]) return send(res, 200, fs.readFileSync(path.join(PUBLIC, p)), { 'Content-Type': `${FILES[p]}; charset=utf-8`, 'Cache-Control': 'no-cache' });
  if (m === 'GET' && p === '/api/site') return send(res, 200, { cars: cars.filter(c => c.show).map(publicCar), settings });
  if (m === 'GET' && (r = /^\/photos\/([a-z0-9-]{1,40})$/.exec(p))) {
    const f = path.join(PHOTOS, r[1]); if (!fs.existsSync(f)) throw new Bad(404, 'Not found');
    const b = fs.readFileSync(f); return send(res, 200, b, { 'Content-Type': sniff(b), 'Cache-Control': 'public, max-age=300' });
  }

  // Changes are accepted only from this site's own pages.
  if (m !== 'GET') { let o; try { o = new URL(req.headers.origin).host; } catch {} if (o !== req.headers.host) throw new Bad(403, 'Please use the website to do that.'); }

  if (m === 'POST' && p === '/api/leads') {
    if (tooMany('lead:' + ipOf(req), 10, 60) || tooMany('leads', 200, 60)) throw new Bad(429, 'Too many requests right now. Please try again in an hour.');
    const v = await readJsonBody(req), stock = text(v.stock, 20).toUpperCase().replace(/[^A-Z0-9-]/g, '');
    const car = cars.find(c => c.show && c.id === v.car) || (stock && cars.find(c => c.show && c.stock.toUpperCase() === stock));
    const l = { id: crypto.randomUUID(), ref: Array.from(crypto.randomBytes(6), b => B32[b & 31]).join(''), at: Date.now(), done: false,
      name: text(v.name, 100), phone: text(v.phone, 30), email: text(v.email, 120), reach: pick(v.reach, ['Text', 'Call', 'Email']), pay: pick(v.pay, ['Not sure yet', 'Finance', 'Cash']),
      trade: text(v.trade, 200), note: text(v.note, 1000), warranty: pick(v.warranty, ['No thanks', 'Engine and transmission', 'Broader coverage', 'Explain it to me']),
      gap: v.pay === 'Cash' ? 'No thanks' : pick(v.gap, ['No thanks', 'Quote me', 'Explain it to me']),
      car: car ? { id: car.id, title: [car.year, car.make, car.model, car.trim].filter(Boolean).join(' '), stock: car.stock, total: car.price + settings.docFee + settings.filingFee } : null, stock: car ? '' : stock, docs: {} };
    if (!l.name) throw new Bad(400, 'Please enter your name.');
    if (l.phone.replace(/\D/g, '').length < 10) throw new Bad(400, 'Please enter a phone number with area code.');
    if (l.email && !/^\S+@\S+\.\S+$/.test(l.email)) throw new Bad(400, 'That email address does not look right.');
    if (l.reach === 'Email' && !l.email) throw new Bad(400, 'Please enter an email address, or pick text or call.');
    if (v.consent !== true) throw new Bad(400, 'Please tick the box to agree before sending.');
    const token = crypto.randomBytes(32).toString('hex');
    l.upload = { hash: crypto.createHash('sha256').update(token).digest('hex'), until: Date.now() + 36e5 };
    putLead(l); return send(res, 201, { id: l.id, ref: l.ref, token });
  }
  if (m === 'PUT' && (r = /^\/api\/leads\/([0-9a-f-]{36})\/(license|insurance)$/.exec(p))) {
    if (tooMany('doc:' + ipOf(req), 40, 60)) throw new Bad(429, 'Too many uploads right now. Please try again in an hour.');
    const allowed = l => l && l.upload.until > Date.now() && same(l.upload.hash, crypto.createHash('sha256').update(String(req.headers['x-upload-token'])).digest('hex'));
    if (!allowed(getLead(r[1]))) throw new Bad(403, 'This upload has expired. Please start again.');
    const b = await readBody(req, MAX_DOC), type = sniff(b);
    if (!type) throw new Bad(415, 'Please use a JPG or PNG photo, or a PDF.');
    if (stored() + b.length > MAX_STORE) throw new Bad(507, 'Uploads are paused. Please bring this document with you.');
    const l = getLead(r[1]); if (!allowed(l)) throw new Bad(403, 'This upload has expired. Please start again.');
    seal(docFile(l.id, r[2]), b); l.docs[r[2]] = { type, size: b.length }; putLead(l);
    return send(res, 200, { ok: true });
  }

  /* ---------- Rico only ---------- */
  if (m === 'POST' && p === '/api/admin/login') {
    if (tooMany('login:' + ipOf(req), 10, 15) || tooMany('logins', 200, 15)) throw new Bad(429, 'Too many tries. Wait 15 minutes.');
    const v = await readJsonBody(req);
    if (!same(v.password, ADMIN_PASSWORD)) { audit('failed sign-in'); throw new Bad(401, 'Wrong password or code.'); }
    const isNew = !fs.existsSync(totpFile), secret = isNew ? (pending ||= newSecret()) : unseal(totpFile).toString(), code = text(v.code, 10).replace(/\s/g, '');
    if (isNew && !code) return send(res, 200, { setup: secret });
    if (!codeOk(secret, code)) { audit('failed sign-in'); throw new Bad(401, 'Wrong password or code.'); }
    if (isNew) { seal(totpFile, Buffer.from(secret)); pending = null; }
    const s = crypto.randomBytes(32).toString('hex'); sessions.set(s, Date.now() + 8 * 36e5); audit('signed in');
    return send(res, 200, { ok: true }, { 'Set-Cookie': `rtd=${s}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${PROD ? '; Secure' : ''}` });
  }
  if (p.startsWith('/api/admin/')) {
    if (!signedIn(req)) throw new Bad(401, 'Please sign in.');
    if (m === 'POST' && p === '/api/admin/logout') { sessions.delete(cookie(req)); return send(res, 200, { ok: true }); }
    if (m === 'GET' && p === '/api/admin/all') return send(res, 200, { leads: allLeads().map(l => ({ ...l, upload: undefined })), cars: cars.map(c => ({ ...publicCar(c), show: c.show })), settings, keepDays: KEEP_DAYS });
    if (m === 'PUT' && p === '/api/admin/settings') {
      const v = await readJsonBody(req);
      settings = { phone: text(v.phone, 30), email: text(v.email, 120), docFee: num(v.docFee) ?? 0, filingFee: num(v.filingFee) ?? 0 };
      writeFile(settingsFile, JSON.stringify(settings)); return send(res, 200, settings);
    }
    if (m === 'POST' && p === '/api/admin/cars') {
      const v = await readJsonBody(req, 4e6), list = Array.isArray(v.cars) ? v.cars : [v]; let added = 0, updated = 0; const skipped = [], next = [...cars];
      list.forEach((x, i) => { try {
        const c = cleanCar(x || {}), at = next.findIndex(o => (c.vin && o.vin === c.vin) || (c.stock && o.stock === c.stock));
        if (at >= 0) { next[at] = { ...c, id: next[at].id }; updated++; } else { next.push({ ...c, id: crypto.randomUUID() }); added++; }
      } catch (e) { if (list.length === 1) throw e; skipped.push(i + 2); } });
      cars = next; saveCars(); return send(res, 200, { added, updated, skipped });
    }
    if (r = /^\/api\/admin\/cars\/([a-z0-9-]{1,40})(\/photo)?$/.exec(p)) {
      const i = cars.findIndex(c => c.id === r[1]); if (i < 0) throw new Bad(404, 'That car is gone.');
      const photo = path.join(PHOTOS, r[1]);
      if (r[2] && m === 'PUT') { const b = await readBody(req, MAX_DOC), t = sniff(b); if (!t || t === 'application/pdf') throw new Bad(415, 'Please use a JPG or PNG photo.'); writeFile(photo, b); return send(res, 200, { ok: true }); }
      if (!r[2] && m === 'PUT') { const v = await readJsonBody(req), at = cars.findIndex(c => c.id === r[1]); if (at < 0) throw new Bad(404, 'That car is gone.'); cars[at] = cleanCar({ ...cars[at], ...v }, { id: r[1] }); saveCars(); return send(res, 200, { ok: true }); }
      if (!r[2] && m === 'DELETE') { cars.splice(i, 1); saveCars(); fs.rmSync(photo, { force: true }); return send(res, 200, { ok: true }); }
    }
    if (r = /^\/api\/admin\/leads\/([0-9a-f-]{36})(?:\/(license|insurance))?$/.exec(p)) {
      const l = getLead(r[1]); if (!l) throw new Bad(404, 'That request is gone.');
      if (m === 'GET' && r[2] && l.docs[r[2]]) {
        audit(`opened ${r[2]} of ${l.id}`); const t = l.docs[r[2]].type, ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'application/pdf': 'pdf' }[t];
        return send(res, 200, unseal(docFile(l.id, r[2])), { 'Content-Type': t, 'Content-Disposition': `${t === 'application/pdf' ? 'attachment' : 'inline'}; filename="${l.ref}-${r[2]}.${ext}"` });
      }
      if (m === 'PUT' && !r[2]) { l.done = (await readJsonBody(req)).done === true; putLead(l); return send(res, 200, { ok: true }); }
      if (m === 'DELETE' && !r[2]) { dropLead(l.id); audit(`deleted ${l.id}`); return send(res, 200, { ok: true }); }
    }
  }
  throw new Bad(404, 'Not found');
}

sweep();
http.createServer((req, res) => handle(req, res).catch(e => {
  if (!(e instanceof Bad)) console.error(e);
  if (!res.headersSent) send(res, e.status || 500, { error: e instanceof Bad ? e.message : 'Something went wrong. Please try again.' });
})).listen(PORT, () => console.log(`RicoTheDealer is running on port ${PORT}`));
