// Заглушка Telegram и Gemini для проверки без настоящих ключей.
const http = require('http');
let updates = [], uid = 1000, mid = 0, sent = [], aiFail = false, token = '123456:test-token';
const people = [['Айдар','Сейтов','aidar_s',501001],['Марина',null,'marina_k',501002],['Олег','Ким',null,501003],['Дана','Әлиева','dana_a',501004],['Тимур','Ахметов','timur',501005]];
const json = (res, code, d) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const u = new URL(req.url, 'http://x'); const body = b ? JSON.parse(b) : {};
    if (u.pathname === '/push') {
      const [first_name, last_name, username, id] = people[body.who % people.length];
      updates.push({ update_id: ++uid, message: { message_id: ++mid, date: 0, chat: { id, type: 'private' }, from: { id, is_bot: false, first_name, last_name, username, language_code: 'ru' }, text: body.text } });
      return json(res, 200, { ok: true });
    }
    if (u.pathname === '/reset') { uid = body.uid; updates = []; token = body.token || token; return json(res, 200, {}); }
    if (u.pathname === '/sent') return json(res, 200, sent);
    if (u.pathname === '/aifail') { aiFail = !!body.on; return json(res, 200, {}); }
    const m = /^\/bot([^/]+)\/(\w+)/.exec(u.pathname);
    if (m) {
      if (m[1] !== token) return json(res, 401, { ok: false, error_code: 401, description: 'Unauthorized' });
      if (m[2] === 'getUpdates') { const off = Number(u.searchParams.get('offset') || 0); updates = updates.filter((x) => x.update_id >= off); return json(res, 200, { ok: true, result: updates }); }
      if (m[2] === 'sendMessage') { sent.push(body); return json(res, 200, { ok: true, result: {} }); }
    }
    if (u.pathname.includes(':generateContent')) {
      if (req.headers['x-goog-api-key'] !== 'test-gemini') return json(res, 400, { error: { message: 'API key not valid' } });
      if (/взлом/.test(JSON.stringify(body.contents))) return json(res, 200, { promptFeedback: { blockReason: 'SAFETY' } });
      if (aiFail) return json(res, 429, { error: { message: 'Resource exhausted' } });
      const sys = body.systemInstruction.parts[0].text, t = body.contents[0].parts[0].text.toLowerCase();
      const ids = Object.fromEntries([...sys.matchAll(/^(\d+)\. ([^:]+):/gm)].map((x) => [x[2], Number(x[1])]));
      const cat = /срочно|теряем|все встало|всё встало/.test(t) ? 'Важное' : /сайт|сервер|ошибк/.test(t) ? 'Сервер' : /интернет|wi-fi|вайфай|связь/.test(t) ? 'Интернет' : /оплат|плат[её]ж/.test(t) && ids['Оплата'] ? 'Оплата' : /сколько|цена|когда|можно ли/.test(t) ? 'Вопросы' : null;
      return setTimeout(() => json(res, 200, { candidates: [{ content: { parts: [{ text: JSON.stringify({ category_id: ids[cat] || 0 }) }] } }] }), 2500);
    }
    json(res, 404, {});
  });
}).listen(8080);
