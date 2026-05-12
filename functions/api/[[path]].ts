type Env = {
  DB: D1Database;
};

type User = {
  id: string;
  phone: string | null;
  email: string | null;
  display_name: string | null;
};

const defaultCategories = [
  ['购物', '#D95D39'],
  ['检查', '#3A6EA5'],
  ['药品', '#7A6F9B'],
  ['营养品', '#2F8F6B'],
  ['住院', '#C44E63'],
  ['其他', '#6B7280']
];

export const onRequest: PagesFunction<Env> = async (context) => {
  const url = new URL(context.request.url);
  const path = url.pathname.replace(/^\/api/, '') || '/';

  try {
    if (context.request.method === 'OPTIONS') return json(context.request, { ok: true });

    if (path === '/auth/register' && context.request.method === 'POST') return register(context);
    if (path === '/auth/login' && context.request.method === 'POST') return login(context);
    if (path === '/auth/reset-password' && context.request.method === 'POST') return resetPassword(context);
    if (path === '/auth/logout' && context.request.method === 'POST') return logout(context);
    if (path === '/auth/me' && context.request.method === 'GET') return me(context);

    const user = await requireUser(context);

    if (path === '/auth/password' && context.request.method === 'POST') return changePassword(context, user);

    if (path === '/expense-categories' && context.request.method === 'GET') return listCategories(context, user);
    if (path === '/expense-categories' && context.request.method === 'POST') return createCategory(context, user);
    if (path === '/expenses' && context.request.method === 'GET') return listExpenses(context, user);
    if (path === '/expenses' && context.request.method === 'POST') return createExpense(context, user);
    if (path === '/expenses/stats' && context.request.method === 'GET') return expenseStats(context, user);
    if (path.startsWith('/expenses/') && context.request.method === 'DELETE') {
      return deleteExpense(context, user, path.split('/')[2]);
    }

    if (path === '/glucose-records' && context.request.method === 'GET') return listGlucose(context, user);
    if (path === '/glucose-records' && context.request.method === 'POST') return createGlucose(context, user);
    if (path === '/glucose-records/stats' && context.request.method === 'GET') return glucoseStats(context, user);
    if (path.startsWith('/glucose-records/') && context.request.method === 'DELETE') {
      return deleteGlucose(context, user, path.split('/')[2]);
    }

    return json(context.request, { error: '接口不存在' }, 404);
  } catch (error) {
    const message = error instanceof ApiError ? error.message : '服务暂时不可用';
    const status = error instanceof ApiError ? error.status : 500;
    return json(context.request, { error: message }, status);
  }
};

class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function corsHeaders(request: Request): HeadersInit {
  const origin = request.headers.get('Origin') || '';
  const allowedOrigins = new Set([
    'https://mom.12356.online',
    'https://maternal-monitor.pages.dev',
    'https://502ee100.maternal-monitor.pages.dev',
    'http://127.0.0.1:5173',
    'http://127.0.0.1:8788',
    'http://localhost:5173',
    'http://localhost:8788'
  ]);
  if (!allowedOrigins.has(origin)) {
    return {
      Vary: 'Origin'
    };
  }
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    Vary: 'Origin'
  };
}

function json(request: Request, data: unknown, status = 200, headers: HeadersInit = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(request),
      ...headers
    }
  });
}

async function readBody<T>(request: Request): Promise<T> {
  try {
    return await request.json();
  } catch {
    throw new ApiError(400, '请求格式错误');
  }
}

function nowIso() {
  return new Date().toISOString();
}

function id() {
  return crypto.randomUUID();
}

function accountType(account: string) {
  const value = account.trim().toLowerCase();
  if (/^\+?\d{6,20}$/.test(value)) return { phone: value, email: null };
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return { phone: null, email: value };
  throw new ApiError(400, '请输入有效手机号或邮箱地址');
}

async function register(context: EventContext<Env, string, unknown>) {
  const body = await readBody<{ account?: string; password?: string; displayName?: string }>(context.request);
  const account = body.account?.trim();
  const password = body.password || '';
  if (!account) throw new ApiError(400, '请输入手机号或邮箱');
  if (password.length < 8) throw new ApiError(400, '密码至少需要 8 位');

  const { phone, email } = accountType(account);
  const existing = await context.env.DB.prepare(
    'SELECT id FROM users WHERE (phone IS NOT NULL AND phone = ?) OR (email IS NOT NULL AND email = ?)'
  )
    .bind(phone, email)
    .first();
  if (existing) throw new ApiError(409, '账号已注册');

  const user = await createUser(context.env.DB, phone, email, password, body.displayName?.trim() || null);
  return createSessionResponse(context, user, 201);
}

async function login(context: EventContext<Env, string, unknown>) {
  const body = await readBody<{ account?: string; password?: string }>(context.request);
  const account = body.account?.trim();
  const password = body.password || '';
  if (!account || !password) throw new ApiError(400, '请输入账号和密码');

  const { phone, email } = accountType(account);
  const row = await context.env.DB.prepare(
    'SELECT id, phone, email, password_hash, display_name FROM users WHERE (phone IS NOT NULL AND phone = ?) OR (email IS NOT NULL AND email = ?)'
  )
    .bind(phone, email)
    .first<User & { password_hash: string }>();
  if (!row) {
    if (password.length < 8) throw new ApiError(400, '密码至少需要 8 位');
    const user = await createUser(context.env.DB, phone, email, password, null);
    return createSessionResponse(context, user, 201);
  }
  if (!(await verifyPassword(password, row.password_hash))) {
    return json(context.request, { error: '账号或密码错误' }, 401);
  }

  return createSessionResponse(context, row);
}

async function resetPassword(context: EventContext<Env, string, unknown>) {
  const body = await readBody<{ account?: string; password?: string }>(context.request);
  const account = body.account?.trim();
  const password = body.password || '';
  if (!account) throw new ApiError(400, '请输入手机号或邮箱');
  if (password.length < 8) throw new ApiError(400, '密码至少需要 8 位');

  const { phone, email } = accountType(account);
  const row = await context.env.DB.prepare(
    'SELECT id, phone, email, display_name FROM users WHERE (phone IS NOT NULL AND phone = ?) OR (email IS NOT NULL AND email = ?)'
  )
    .bind(phone, email)
    .first<User>();

  if (!row) {
    const user = await createUser(context.env.DB, phone, email, password, null);
    return createSessionResponse(context, user, 201);
  }

  const passwordHash = await hashPassword(password);
  await context.env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
    .bind(passwordHash, nowIso(), row.id)
    .run();
  return createSessionResponse(context, row);
}

async function createUser(db: D1Database, phone: string | null, email: string | null, password: string, displayName: string | null) {
  const userId = id();
  const time = nowIso();
  const passwordHash = await hashPassword(password);
  await db.prepare(
    'INSERT INTO users (id, phone, email, password_hash, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(userId, phone, email, passwordHash, displayName, time, time)
    .run();

  for (const [name, color] of defaultCategories) {
    await db.prepare('INSERT INTO expense_categories (id, user_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(id(), userId, name, color, time)
      .run();
  }

  const user = await getUserById(db, userId);
  if (!user) throw new ApiError(500, '账号创建失败');
  return user;
}

async function logout(context: EventContext<Env, string, unknown>) {
  const token = getCookie(context.request, 'auth_token');
  if (token) {
    await context.env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  }
  return json(context.request, { ok: true }, 200, {
    'Set-Cookie': cookie('auth_token', '', 0, new URL(context.request.url).protocol === 'https:')
  });
}

async function changePassword(context: EventContext<Env, string, unknown>, user: User) {
  const body = await readBody<{ password?: string }>(context.request);
  const password = body.password || '';
  if (password.length < 8) throw new ApiError(400, '密码至少需要 8 位');
  const passwordHash = await hashPassword(password);
  await context.env.DB.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
    .bind(passwordHash, nowIso(), user.id)
    .run();
  return json(context.request, { ok: true });
}

async function me(context: EventContext<Env, string, unknown>) {
  const user = await getCurrentUser(context);
  return json(context.request, { user: user ? publicUser(user) : null });
}

async function requireUser(context: EventContext<Env, string, unknown>) {
  const user = await getCurrentUser(context);
  if (!user) throw new ApiError(401, '请先登录');
  return user;
}

async function getCurrentUser(context: EventContext<Env, string, unknown>) {
  const token = getCookie(context.request, 'auth_token');
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await context.env.DB.prepare(
    `SELECT u.id, u.phone, u.email, u.display_name
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`
  )
    .bind(tokenHash, nowIso())
    .first<User>();
  return row || null;
}

async function createSessionResponse(context: EventContext<Env, string, unknown>, user: User, status = 200) {
  const token = randomHex(32);
  const tokenHash = await sha256(token);
  const time = nowIso();
  const expires = new Date(Date.now() + 1000 * 60 * 60 * 24 * 30).toISOString();
  await context.env.DB.prepare('INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(id(), user.id, tokenHash, expires, time)
    .run();
  return json(context.request, { user: publicUser(user) }, status, {
    'Set-Cookie': cookie('auth_token', token, 60 * 60 * 24 * 30, new URL(context.request.url).protocol === 'https:')
  });
}

function publicUser(user: User) {
  return {
    id: user.id,
    phone: user.phone,
    email: user.email,
    displayName: user.display_name
  };
}

async function getUserById(db: D1Database, userId: string) {
  return db.prepare('SELECT id, phone, email, display_name FROM users WHERE id = ?').bind(userId).first<User>();
}

function getCookie(request: Request, name: string) {
  const source = request.headers.get('Cookie') || '';
  return source
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1);
}

function cookie(name: string, value: string, maxAge: number, secure: boolean) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
}

function randomHex(bytes: number) {
  const values = new Uint8Array(bytes);
  crypto.getRandomValues(values);
  return [...values].map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function sha256(value: string) {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hashPassword(password: string) {
  const salt = randomHex(16);
  const iterations = 100000;
  const key = await derivePassword(password, salt, iterations);
  return `pbkdf2$${iterations}$${salt}$${key}`;
}

async function verifyPassword(password: string, stored: string) {
  const [scheme, iterations, salt, key] = stored.split('$');
  if (scheme !== 'pbkdf2') return false;
  const candidate = await derivePassword(password, salt, Number(iterations));
  return candidate === key;
}

async function derivePassword(password: string, salt: string, iterations: number) {
  const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: hexToBytes(salt), iterations },
    baseKey,
    256
  );
  return [...new Uint8Array(bits)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let index = 0; index < bytes.length; index += 1) bytes[index] = parseInt(hex.slice(index * 2, index * 2 + 2), 16);
  return bytes;
}

async function listCategories(context: EventContext<Env, string, unknown>, user: User) {
  const result = await context.env.DB.prepare(
    `SELECT id, name, color FROM expense_categories WHERE user_id = ?
     ORDER BY CASE name
       WHEN '购物' THEN 1
       WHEN '检查' THEN 2
       WHEN '药品' THEN 3
       WHEN '营养品' THEN 4
       WHEN '住院' THEN 5
       WHEN '其他' THEN 6
       ELSE 20
     END, created_at`
  )
    .bind(user.id)
    .all();
  return json(context.request, { categories: result.results });
}

async function createCategory(context: EventContext<Env, string, unknown>, user: User) {
  const body = await readBody<{ name?: string; color?: string }>(context.request);
  if (!body.name?.trim()) throw new ApiError(400, '请输入分类名称');
  const category = { id: id(), name: body.name.trim(), color: body.color || '#6B7280' };
  await context.env.DB.prepare('INSERT INTO expense_categories (id, user_id, name, color, created_at) VALUES (?, ?, ?, ?, ?)')
    .bind(category.id, user.id, category.name, category.color, nowIso())
    .run();
  return json(context.request, { category }, 201);
}

function dateRange(url: URL) {
  const preset = url.searchParams.get('preset');
  const today = new Date();
  const end = new Date(today);
  const start = new Date(today);
  if (preset === 'today') {
    // unchanged
  } else if (preset === 'week') {
    start.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  } else if (preset === 'month') {
    start.setDate(1);
  } else {
    return {
      start: url.searchParams.get('start'),
      end: url.searchParams.get('end')
    };
  }
  return { start: toDateOnly(start), end: toDateOnly(end) };
}

function toDateOnly(date: Date) {
  return date.toISOString().slice(0, 10);
}

function withDateWhere(base: string, params: unknown[], column: string, url: URL) {
  const range = dateRange(url);
  let sql = base;
  if (range.start) {
    sql += ` AND ${column} >= ?`;
    params.push(range.start);
  }
  if (range.end) {
    sql += ` AND ${column} <= ?`;
    params.push(range.end);
  }
  return sql;
}

async function listExpenses(context: EventContext<Env, string, unknown>, user: User) {
  const url = new URL(context.request.url);
  const params: unknown[] = [user.id];
  let sql = `SELECT e.id, e.category_id AS categoryId, c.name AS categoryName, c.color AS categoryColor,
    e.title, e.amount, e.expense_date AS expenseDate, e.note
    FROM expenses e JOIN expense_categories c ON c.id = e.category_id
    WHERE e.user_id = ?`;
  sql = withDateWhere(sql, params, 'e.expense_date', url);
  const categoryId = url.searchParams.get('categoryId');
  if (categoryId) {
    sql += ' AND e.category_id = ?';
    params.push(categoryId);
  }
  sql += ' ORDER BY e.expense_date DESC, e.created_at DESC LIMIT 500';
  const result = await context.env.DB.prepare(sql).bind(...params).all();
  return json(context.request, { expenses: result.results });
}

async function createExpense(context: EventContext<Env, string, unknown>, user: User) {
  const body = await readBody<{ categoryId?: string; title?: string; amount?: number; expenseDate?: string; note?: string }>(
    context.request
  );
  if (!body.categoryId || !body.title?.trim() || !body.expenseDate) throw new ApiError(400, '请完整填写费用信息');
  if (!Number.isFinite(Number(body.amount)) || Number(body.amount) <= 0) throw new ApiError(400, '费用金额必须大于 0');
  const category = await context.env.DB.prepare('SELECT id FROM expense_categories WHERE id = ? AND user_id = ?')
    .bind(body.categoryId, user.id)
    .first();
  if (!category) throw new ApiError(400, '分类不存在');
  const expenseId = id();
  const time = nowIso();
  await context.env.DB.prepare(
    'INSERT INTO expenses (id, user_id, category_id, title, amount, expense_date, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(expenseId, user.id, body.categoryId, body.title.trim(), Number(body.amount), body.expenseDate, body.note?.trim() || null, time, time)
    .run();
  return listSingleExpense(context, user, expenseId, 201);
}

async function listSingleExpense(context: EventContext<Env, string, unknown>, user: User, expenseId: string, status = 200) {
  const expense = await context.env.DB.prepare(
    `SELECT e.id, e.category_id AS categoryId, c.name AS categoryName, c.color AS categoryColor,
     e.title, e.amount, e.expense_date AS expenseDate, e.note
     FROM expenses e JOIN expense_categories c ON c.id = e.category_id
     WHERE e.id = ? AND e.user_id = ?`
  )
    .bind(expenseId, user.id)
    .first();
  return json(context.request, { expense }, status);
}

async function deleteExpense(context: EventContext<Env, string, unknown>, user: User, expenseId: string) {
  await context.env.DB.prepare('DELETE FROM expenses WHERE id = ? AND user_id = ?').bind(expenseId, user.id).run();
  return json(context.request, { ok: true });
}

async function expenseStats(context: EventContext<Env, string, unknown>, user: User) {
  const url = new URL(context.request.url);
  const params: unknown[] = [user.id];
  let where = 'WHERE e.user_id = ?';
  where = withDateWhere(where, params, 'e.expense_date', url);
  const total = await context.env.DB.prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM expenses e ${where}`)
    .bind(...params)
    .first<{ total: number }>();
  const byCategory = await context.env.DB.prepare(
    `SELECT c.id AS categoryId, c.name, c.color, COALESCE(SUM(e.amount), 0) AS total
     FROM expenses e JOIN expense_categories c ON c.id = e.category_id
     ${where}
     GROUP BY c.id, c.name, c.color
     ORDER BY total DESC`
  )
    .bind(...params)
    .all();
  const byDate = await context.env.DB.prepare(
    `SELECT e.expense_date AS date, COALESCE(SUM(e.amount), 0) AS total
     FROM expenses e ${where}
     GROUP BY e.expense_date
     ORDER BY e.expense_date`
  )
    .bind(...params)
    .all();
  return json(context.request, { total: total?.total || 0, byCategory: byCategory.results, byDate: byDate.results });
}

async function listGlucose(context: EventContext<Env, string, unknown>, user: User) {
  const url = new URL(context.request.url);
  const params: unknown[] = [user.id];
  let sql =
    'SELECT id, record_date AS recordDate, day_period AS dayPeriod, meal_type AS mealType, value, note FROM glucose_records WHERE user_id = ?';
  sql = withDateWhere(sql, params, 'record_date', url);
  const mealType = url.searchParams.get('mealType');
  if (mealType) {
    sql += ' AND meal_type = ?';
    params.push(mealType);
  }
  const dayPeriod = url.searchParams.get('dayPeriod');
  if (dayPeriod) {
    sql += ' AND day_period = ?';
    params.push(dayPeriod);
  }
  sql += ' ORDER BY record_date DESC, created_at DESC LIMIT 500';
  const result = await context.env.DB.prepare(sql).bind(...params).all();
  return json(context.request, { records: result.results });
}

async function createGlucose(context: EventContext<Env, string, unknown>, user: User) {
  const body = await readBody<{ recordDate?: string; dayPeriod?: string; mealType?: string; value?: number; note?: string }>(context.request);
  if (!body.recordDate || !body.dayPeriod || !body.mealType) throw new ApiError(400, '请完整填写血糖信息');
  if (!Number.isFinite(Number(body.value)) || Number(body.value) <= 0) throw new ApiError(400, '血糖值必须大于 0');
  const recordId = id();
  const time = nowIso();
  await context.env.DB.prepare(
    'INSERT INTO glucose_records (id, user_id, record_date, day_period, meal_type, value, note, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(recordId, user.id, body.recordDate, body.dayPeriod, body.mealType, Number(body.value), body.note?.trim() || null, time, time)
    .run();
  const record = await context.env.DB.prepare(
    'SELECT id, record_date AS recordDate, day_period AS dayPeriod, meal_type AS mealType, value, note FROM glucose_records WHERE id = ? AND user_id = ?'
  )
    .bind(recordId, user.id)
    .first();
  return json(context.request, { record }, 201);
}

async function deleteGlucose(context: EventContext<Env, string, unknown>, user: User, recordId: string) {
  await context.env.DB.prepare('DELETE FROM glucose_records WHERE id = ? AND user_id = ?').bind(recordId, user.id).run();
  return json(context.request, { ok: true });
}

async function glucoseStats(context: EventContext<Env, string, unknown>, user: User) {
  const url = new URL(context.request.url);
  const groupBy = url.searchParams.get('groupBy') === 'period' ? 'day_period' : 'meal_type';
  const params: unknown[] = [user.id];
  let where = 'WHERE user_id = ?';
  where = withDateWhere(where, params, 'record_date', url);
  const summary = await context.env.DB.prepare(
    `SELECT ${groupBy} AS "group", COUNT(*) AS count, ROUND(AVG(value), 2) AS average, MIN(value) AS min, MAX(value) AS max
     FROM glucose_records
     ${where}
     GROUP BY ${groupBy}
     ORDER BY ${groupBy}`
  )
    .bind(...params)
    .all();
  const byDate = await context.env.DB.prepare(
    `SELECT record_date AS date, ROUND(AVG(value), 2) AS average, COUNT(*) AS count
     FROM glucose_records
     ${where}
     GROUP BY record_date
     ORDER BY record_date`
  )
    .bind(...params)
    .all();
  return json(context.request, { summary: summary.results, byDate: byDate.results });
}
