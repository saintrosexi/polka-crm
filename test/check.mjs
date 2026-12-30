// Проверка всей цепочки на заглушках: node test/check.mjs (как поднять, написано в compose.test.yml)
import assert from 'node:assert/strict';

const CRM = process.env.CRM || 'http://127.0.0.1:3000';
const FAKE = 'http://127.0.0.1:8099';
let cookie = '';
const crm = async (path, method = 'GET', body) => {
  const r = await fetch(CRM + path, { method, headers: { cookie, 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
  return { status: r.status, ...(await r.json()) };
};
const fake = (path, body) => fetch(FAKE + path, { method: body ? 'POST' : 'GET', body: body && JSON.stringify(body) }).then((r) => r.json());
const say = (who, text) => fake('/push', { who, text });
async function until(what, fn, seconds = 40) {
  for (let i = 0; i < seconds * 2; i++) {
    const v = await fn();
    if (v) { console.log('✓', what); return v; }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`Не дождались: ${what}`);
}
const find = async (text, status = 'open') => (await crm(`/api/board?status=${status}`)).requests.find((r) => r.body === text);
const shelf = async (text) => {
  const b = await crm('/api/board');
  const r = b.requests.find((x) => x.body === text);
  return r && { ...r, shelf: b.categories.find((c) => c.id === r.category_id)?.name ?? 'Разобрать' };
};
const run = Date.now().toString(36);
const t = (s) => `${s} [${run}]`;

await until('CRM отвечает', () => fetch(CRM).then((r) => r.ok, () => false));
assert.equal((await crm('/api/board')).status, 401);
assert.equal((await crm('/api/login', 'POST', { login: 'admin', password: 'нет' })).status, 401);
assert.equal((await crm('/api/login', 'POST', { login: 'admin', password: 'polka-test-pass' })).status, 200);
await until('бот на связи', async () => (await crm('/api/board')).bot.alive, 90);

// раскладка, данные клиента, необычные символы
const odd = t(`не открывается сайт, "ошибка" 'O''Neil' $1 \\ {{ 1+1 }} 😀\nвторая строка`);
await say(0, odd); await say(1, t('интернет обрывается')); await say(2, t('мяу')); await say(2, '/start'); await say(3, t('взлом'));
const server = await until('заявка на своей полке', async () => { const r = await shelf(odd); return r?.sorted_by && r; });
assert.equal(server.shelf, 'Сервер');
assert.deepEqual([server.first_name, server.username, server.tg_id], ['Айдар', 'aidar_s', '501001']);
await until('интернет разложен', async () => (await shelf(t('интернет обрывается')))?.shelf === 'Интернет');
const cat = await until('непонятное в «Разобрать»', async () => { const r = await shelf(t('мяу')); return r?.sorted_by === 'ai' && r; });
assert.equal(cat.shelf, 'Разобрать');
await until('отказ Google читать текст не считается поломкой', async () => (await shelf(t('взлом')))?.sorted_by === 'ai');
assert.equal((await crm('/api/board')).bot.ai_error, null);
const sent = await fake('/sent');
assert.equal(sent.filter((m) => m.text.includes(`№${server.id}.`)).length, 1);
assert.ok(sent.some((m) => m.chat_id === 501003 && m.text.startsWith('Здравствуйте')));
console.log('✓ клиенту ответили один раз');

// новая категория и «Разложить заново»
await say(4, t('не проходит оплата'));
await until('пока нет категории, оплата в «Разобрать»', async () => (await shelf(t('не проходит оплата')))?.sorted_by === 'ai');
const added = await crm('/api/categories', 'POST', { name: 'Оплата', description: 'Не проходит платёж', color: 'violet' });
assert.ok([201, 409].includes(added.status));
assert.equal((await crm('/api/resort', 'POST', {})).status, 200);
await until('после «Разложить заново» оплата на новой полке', async () => (await shelf(t('не проходит оплата')))?.shelf === 'Оплата');

// Gemini не отвечает, потом оживает
await fake('/aifail', { on: true });
await say(0, t('сервер молчит'));
await until('при отказе ИИ заявка сохранена', async () => (await shelf(t('сервер молчит')))?.sorted_by === 'error');
assert.match((await crm('/api/board')).bot.ai_error, /лимит/);
await fake('/aifail', { on: false });
if (process.env.LONG) await until('бот сам разложил после отказа', async () => (await shelf(t('сервер молчит')))?.shelf === 'Сервер', 240);
else { await crm('/api/resort', 'POST', {}); await until('после отказа разложена заново', async () => (await shelf(t('сервер молчит')))?.shelf === 'Сервер'); }

// ручной перенос и закрытие
const moved = await shelf(t('мяу'));
await crm(`/api/requests/${moved.id}`, 'PATCH', { category_id: server.category_id });
assert.equal((await shelf(t('мяу'))).sorted_by, 'manual');
await crm(`/api/requests/${moved.id}`, 'PATCH', { status: 'done' });
assert.ok(!(await find(t('мяу'))) && (await find(t('мяу'), 'done')));
assert.equal((await crm('/api/requests/999999', 'PATCH', { status: 'done' })).status, 404);
assert.equal((await crm(`/api/requests/${moved.id}`, 'PATCH', { category_id: 99999 })).status, 400);
console.log('✓ перенос и закрытие');

// десять сообщений разом
for (let i = 0; i < 10; i++) await say(i, t(`интернет ${i}`));
await until('десять сообщений разом разложены', async () => (await crm('/api/board')).requests.filter((r) => r.body.startsWith('интернет ') && r.body.endsWith(`[${run}]`) && r.sorted_by === 'ai').length === 11);
console.log('Всё работает');
