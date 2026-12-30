// CRM «Полка»: вход по паролю, доска заявок, настройка категорий.
import { createServer } from 'node:http';
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const { CRM_LOGIN = 'admin', CRM_PASSWORD = '', PORT = '3000' } = process.env;
if (!CRM_PASSWORD) {
  console.error('Задайте CRM_PASSWORD в файле .env');
  process.exit(1);
}

const COLORS = ['red', 'blue', 'teal', 'amber', 'violet', 'pink', 'green', 'slate'];
const SESSION_DAYS = 7;
const pool = new pg.Pool({ max: 5 });
pool.on('error', (e) => console.error('База:', e.message));

// --- сессии ---------------------------------------------------------------
let secret;
async function loadSecret() {
  await pool.query(
    "INSERT INTO app_secrets (key, value) VALUES ('session', $1) ON CONFLICT DO NOTHING",
    [randomBytes(32).toString('hex')],
  );
  const { rows } = await pool.query("SELECT value FROM app_secrets WHERE key = 'session'");
  // Смена пароля разлогинивает всех
  secret = createHash('sha256').update(rows[0].value + '\0' + CRM_LOGIN + '\0' + CRM_PASSWORD).digest();
}
const sign = (v) => createHmac('sha256', secret).update(v).digest('base64url');
const same = (a, b) => timingSafeEqual(
  createHash('sha256').update(String(a)).digest(),
  createHash('sha256').update(String(b)).digest(),
);
function isAuthed(req) {
  const m = /(?:^|;\s*)polka=(\d+)\.([\w-]+)/.exec(req.headers.cookie || '');
  return Boolean(m) && Number(m[1]) > Date.now() && same(sign(m[1]), m[2]);
}
function sessionCookie(req, value, maxAge) {
  const secure = req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : '';
  return `polka=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure}`;
}

// не больше 8 неверных паролей в минуту с одного адреса
const fails = new Map();
function tooManyFails(ip) {
  const f = fails.get(ip);
  if (f && Date.now() - f.since > 60_000) fails.delete(ip);
  return (fails.get(ip)?.n || 0) >= 8;
}
function noteFail(ip) {
  const f = fails.get(ip) || { n: 0, since: Date.now() };
  f.n += 1;
  fails.set(ip, f);
}

// --- ответы ----------------------------------------------------------------
const SECURITY = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};
function json(res, status, data, headers = {}) {
  res.writeHead(status, { ...SECURITY, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(data));
}
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
async function readJson(req) {
  if (!String(req.headers['content-type']).startsWith('application/json')) throw new HttpError(415, 'Нужен JSON');
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 20_000) throw new HttpError(413, 'Слишком большой запрос');
    chunks.push(c);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString() || '{}');
    if (body && typeof body === 'object') return body;
  } catch { /* ниже */ }
  throw new HttpError(400, 'Не получилось прочитать запрос');
}

// --- статика: всё читается один раз при запуске -----------------------------
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
const files = new Map();
async function loadStatic() {
  const root = fileURLToPath(new URL('./public/', import.meta.url));
  for (const e of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!e.isFile()) continue;
    const path = join(e.parentPath, e.name);
    const raw = await readFile(path);
    const type = TYPES[extname(path)] || 'application/octet-stream';
    files.set('/' + relative(root, path).split(sep).join('/'), {
      type,
      raw,
      gz: extname(path) === '.woff2' ? null : gzipSync(raw),
      etag: `"${createHash('sha1').update(raw).digest('base64url')}"`,
    });
  }
}
function serveStatic(req, res, path) {
  const file = files.get(path === '/' ? '/index.html' : path);
  if (!file) return json(res, 404, { error: 'Не найдено' });
  const headers = { ...SECURITY, 'Content-Type': file.type, ETag: file.etag, 'Cache-Control': 'no-cache' };
  if (req.headers['if-none-match'] === file.etag) return res.writeHead(304, headers).end();
  const gz = file.gz && /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  if (gz) headers['Content-Encoding'] = 'gzip';
  res.writeHead(200, headers);
  res.end(gz ? file.gz : file.raw);
}

// --- API ---------------------------------------------------------------------
async function board(status) {
  const [categories, requests, counts, bot] = await Promise.all([
    pool.query('SELECT id, name, description, color FROM categories ORDER BY id'),
    pool.query(
      `SELECT r.id, r.tg_user_id::text AS tg_id, r.first_name, r.last_name, r.username, r.language_code,
              r.body, r.category_id, r.sorted_by, r.status, r.created_at, r.updated_at,
              (SELECT count(*)::int FROM requests x WHERE x.tg_user_id = r.tg_user_id) AS from_client
         FROM requests r WHERE r.status = $1 ORDER BY r.id DESC LIMIT 300`,
      [status],
    ),
    pool.query("SELECT count(*) FILTER (WHERE status = 'open')::int AS open, count(*) FILTER (WHERE status = 'done')::int AS done FROM requests"),
    pool.query(
      `SELECT last_poll_at IS NOT NULL AND now() - last_poll_at < interval '30 seconds' AS alive,
              last_poll_at IS NOT NULL AS seen, poll_error, ai_error FROM bot_state WHERE id = 1`,
    ),
  ]);
  return { categories: categories.rows, requests: requests.rows, counts: counts.rows[0], bot: bot.rows[0] };
}

function categoryFields(body) {
  const name = String(body.name ?? '').trim();
  const description = String(body.description ?? '').trim();
  const color = COLORS.includes(body.color) ? body.color : 'slate';
  if (!name || name.length > 40) throw new HttpError(400, 'Название: от 1 до 40 символов');
  if (description.length > 500) throw new HttpError(400, 'Описание: не длиннее 500 символов');
  return [name, description, color];
}
const idFrom = (s) => {
  const n = Number(s);
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw new HttpError(404, 'Не найдено');
  return n;
};

async function api(req, res, url) {
  const { pathname } = url;
  const ip = req.socket.remoteAddress;

  if (req.method === 'POST' && pathname === '/api/login') {
    if (tooManyFails(ip)) throw new HttpError(429, 'Слишком много попыток. Подождите минуту');
    const { login, password } = await readJson(req);
    const ok = same(login, CRM_LOGIN) & same(password, CRM_PASSWORD);
    if (!ok) {
      noteFail(ip);
      throw new HttpError(401, 'Неверный логин или пароль');
    }
    const exp = String(Date.now() + SESSION_DAYS * 864e5);
    return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, `${exp}.${sign(exp)}`, SESSION_DAYS * 86400) });
  }
  if (!isAuthed(req)) throw new HttpError(401, 'Нужно войти');

  if (req.method === 'POST' && pathname === '/api/logout') {
    await readJson(req);
    return json(res, 200, { ok: true }, { 'Set-Cookie': sessionCookie(req, '', 0) });
  }
  if (req.method === 'GET' && pathname === '/api/board') {
    return json(res, 200, await board(url.searchParams.get('status') === 'done' ? 'done' : 'open'));
  }

  let m = /^\/api\/requests\/(\d+)$/.exec(pathname);
  if (m && req.method === 'PATCH') {
    const id = idFrom(m[1]);
    const body = await readJson(req);
    const sets = [];
    const values = [id];
    if ('category_id' in body) {
      values.push(body.category_id === null ? null : idFrom(body.category_id));
      sets.push(`category_id = $${values.length}`, "sorted_by = 'manual'");
    }
    if (body.status === 'open' || body.status === 'done') {
      values.push(body.status);
      sets.push(`status = $${values.length}`);
    }
    if (!sets.length) throw new HttpError(400, 'Нечего менять');
    const { rowCount } = await pool.query(`UPDATE requests SET ${sets.join(', ')}, updated_at = now() WHERE id = $1`, values);
    if (!rowCount) throw new HttpError(404, 'Заявка не найдена');
    return json(res, 200, { ok: true });
  }

  if (req.method === 'POST' && pathname === '/api/resort') {
    await readJson(req);
    // всё из «Разобрать» снова встаёт в очередь к ИИ, n8n заберёт её за несколько секунд
    const { rowCount } = await pool.query(
      `UPDATE requests SET sorted_by = NULL, attempts = 0, next_try_at = now(), updated_at = now()
        WHERE status = 'open' AND category_id IS NULL`,
    );
    return json(res, 200, { count: rowCount });
  }

  if (req.method === 'POST' && pathname === '/api/categories') {
    const fields = categoryFields(await readJson(req));
    const { rows } = await pool.query('SELECT count(*)::int AS n FROM categories');
    if (rows[0].n >= 12) throw new HttpError(400, 'Не больше 12 категорий: иначе ИИ и люди путаются');
    await pool.query('INSERT INTO categories (name, description, color) VALUES ($1, $2, $3)', fields);
    return json(res, 201, { ok: true });
  }
  m = /^\/api\/categories\/(\d+)$/.exec(pathname);
  if (m && req.method === 'PATCH') {
    const id = idFrom(m[1]);
    const fields = categoryFields(await readJson(req));
    const { rowCount } = await pool.query('UPDATE categories SET name = $2, description = $3, color = $4 WHERE id = $1', [id, ...fields]);
    if (!rowCount) throw new HttpError(404, 'Категория не найдена');
    return json(res, 200, { ok: true });
  }
  if (m && req.method === 'DELETE') {
    await readJson(req);
    // заявки из удалённой категории уезжают в «Разобрать»
    await pool.query('DELETE FROM categories WHERE id = $1', [idFrom(m[1])]);
    return json(res, 200, { ok: true });
  }
  throw new HttpError(404, 'Не найдено');
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://local');
    if (url.pathname.startsWith('/api/')) return await api(req, res, url);
    if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Нельзя');
    return serveStatic(req, res, url.pathname);
  } catch (e) {
    if (e.status) return json(res, e.status, { error: e.message });
    if (e.code === '23505') return json(res, 409, { error: 'Категория с таким названием уже есть' });
    if (e.code === '23503') return json(res, 400, { error: 'Такой категории уже нет' });
    console.error(e);
    return json(res, 500, { error: 'Ошибка сервера. Подробности: docker compose logs crm' });
  }
});

await loadStatic();
await loadSecret();
server.listen(Number(PORT), () => console.log(`CRM «Полка»: порт ${PORT}`));
process.on('SIGTERM', () => process.exit(0));
