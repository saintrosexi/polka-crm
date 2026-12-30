const $ = (s, root = document) => root.querySelector(s);
const COLORS = { red: 'Красный', blue: 'Синий', teal: 'Бирюзовый', amber: 'Янтарный', violet: 'Фиолетовый', pink: 'Розовый', green: 'Зелёный', slate: 'Серый' };

let data = { categories: [], requests: [], counts: {}, bot: {} };
let view = 'open';
let query = '';
let openId = null;
let timer;
let known = null; // номера заявок, которые уже показывали
let seq = 0;
let drawn = ''; // что сейчас на доске, чтобы не перерисовывать зря
let dragging = false;

// --- мелочи --------------------------------------------------------------
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else if (k === 'class') node.className = v;
    else if (k === 'vars') for (const [n, val] of Object.entries(v)) node.style.setProperty(n, val);
    else if (k in node) node[k] = v;
    else node.setAttribute(k, v);
  }
  node.append(...children.filter((c) => c !== null && c !== false && c !== undefined));
  return node;
}
// на янтарном белый текст не читается
const textOn = (name) => (name === 'amber' ? 'var(--ink)' : '#fff');
const colorVar = (name) => `var(--${name in COLORS ? name : 'slate'})`;
const fullName = (r) => [r.first_name, r.last_name].filter(Boolean).join(' ') || 'Без имени';
const initials = (r) => ([r.first_name, r.last_name].filter(Boolean).map((s) => [...s][0]).join('') || '?').toUpperCase();
const AVATARS = ['#14694a', '#2140b8', '#7040c4', '#bf2f70', '#8a5a00', '#0b7583'];
const avatar = (r) => el('span', { class: 'avatar', 'aria-hidden': 'true', vars: { '--a': AVATARS[Number(BigInt(r.tg_id) % BigInt(AVATARS.length))] } }, initials(r));
const fullTime = (iso) => new Date(iso).toLocaleString('ru', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
function ago(iso) {
  const min = Math.floor((Date.now() - new Date(iso)) / 60000);
  if (min < 1) return 'только что';
  if (min < 60) return `${min} мин назад`;
  if (min < 1440) return `${Math.floor(min / 60)} ч назад`;
  return new Date(iso).toLocaleDateString('ru', { day: 'numeric', month: 'short' });
}
// заявка «сортируется», пока ИИ не ответил (показываем не дольше минуты)
const isSorting = (r) => !r.sorted_by && r.status === 'open' && Date.now() - new Date(r.updated_at) < 60000;

let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  // popover держит сообщение поверх открытых панелей
  t.hidePopover();
  t.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.hidePopover(), 3500);
}

async function api(path, method = 'GET', body) {
  const res = await fetch(path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && path !== '/api/login') showLogin();
    throw new Error(out.error || 'Не получилось. Попробуйте ещё раз');
  }
  return out;
}

// --- экраны ----------------------------------------------------------------
function showLogin() {
  clearTimeout(timer);
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  known = null;
  drawn = '';
  $('#app').hidden = true;
  $('#login').hidden = false;
}

async function refresh() {
  clearTimeout(timer);
  const mine = ++seq;
  try {
    const next = await api(`/api/board?status=${view}`);
    if (mine !== seq || dragging) return;
    data = next;
    $('#login').hidden = true;
    $('#app').hidden = false;
    render();
  } catch (e) {
    if (!$('#login').hidden || mine !== seq) return;
    $('#banner').textContent = 'Нет связи с CRM. Проверьте, что Docker запущен.';
    $('#banner').hidden = false;
  }
  if (!document.hidden) timer = setTimeout(refresh, 2000);
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !$('#app').hidden) refresh();
});

function render() {
  const { bot, counts, requests, categories } = data;
  $('#count-open').textContent = counts.open;
  $('#count-done').textContent = counts.done;

  const botEl = $('#bot');
  botEl.classList.toggle('alive', bot.alive && !bot.poll_error);
  botEl.textContent = bot.poll_error ? 'Бот с ошибкой' : bot.alive ? 'Бот на связи' : bot.seen ? 'Бот молчит' : 'Бот запускается';

  const problem = bot.poll_error
    ? `Бот не может забрать сообщения: ${bot.poll_error}. Проверьте TELEGRAM_BOT_TOKEN в .env.`
    : bot.ai_error
      ? `${bot.ai_error} Заявки ждут в «Разобрать», бот сам попробует ещё раз.`
      : bot.seen && !bot.alive
        ? 'Бот давно не проверял сообщения. Посмотрите: docker compose logs n8n'
        : '';
  $('#banner').textContent = problem;
  $('#banner').hidden = !problem;

  const hint = $('#hint');
  hint.hidden = !(view === 'open' && counts.open === 0 && counts.done === 0);
  hint.textContent = 'Напишите вашему боту в Telegram, например: «у нас не открывается сайт». Заявка появится здесь и сама встанет на нужную полку.';

  // минута в ключе обновляет «5 мин назад»
  const key = JSON.stringify([categories, requests, view, query, Math.floor(Date.now() / 60000)]);
  if (key !== drawn) {
    drawn = key;
    renderBoard(categories, requests);
  }
  if (openId !== null) syncCardPanel();
}

function matches(r) {
  if (!query) return true;
  return `№${r.id} ${fullName(r)} @${r.username || ''} ${r.tg_id} ${r.body}`.toLowerCase().includes(query);
}

function renderBoard(categories, requests) {
  const board = $('#board');
  const columns = [{ id: null, name: 'Разобрать', color: 'slate' }, ...categories];
  const ids = new Set(categories.map((c) => c.id));
  const before = new Map([...board.querySelectorAll('.card')].map((c) => [c.dataset.id, c.getBoundingClientRect()]));
  const scroll = new Map([...board.querySelectorAll('.column')].map((c) => [c.dataset.id, $('.stack', c).scrollTop]));
  const left = board.scrollLeft;
  const focused = document.activeElement?.closest?.('.card')?.dataset.id;

  board.replaceChildren(...columns.map((col) => {
    const list = requests.filter((r) => (ids.has(r.category_id) ? r.category_id : null) === col.id && matches(r));
    const stack = el('div', { class: 'stack' },
      ...list.map((r) => cardNode(r, col)),
      !list.length && el('p', { class: 'empty' }, query ? 'Ничего не нашлось' : col.id === null ? 'Всё разложено' : 'Пока пусто'),
    );
    const node = el('section', { class: 'column', vars: { '--c': colorVar(col.color), '--t': textOn(col.color) }, 'aria-label': col.name },
      el('header', {}, el('h2', { title: col.description || '' }, col.name), el('span', { class: 'n' }, String(list.length)),
        col.id === null && view === 'open' && !query && list.some((r) => !isSorting(r)) && el('button', { type: 'button', class: 'resort', onclick: resort }, 'Разложить заново')),
      el('div', { class: 'shelf' }),
      stack,
    );
    node.dataset.id = String(col.id);
    node.addEventListener('dragover', (e) => { e.preventDefault(); node.classList.add('over'); });
    node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('over'); });
    node.addEventListener('drop', (e) => {
      e.preventDefault();
      node.classList.remove('over');
      const id = Number(e.dataTransfer.getData('text/polka'));
      dragging = false;
      if (id) move(id, col.id);
    });
    return node;
  }));

  board.scrollLeft = left;
  for (const c of board.querySelectorAll('.column')) $('.stack', c).scrollTop = scroll.get(c.dataset.id) || 0;

  // карточка, сменившая полку, переезжает на глазах
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const card of board.querySelectorAll('.card')) {
    const old = before.get(card.dataset.id);
    if (!old || still) continue;
    const now = card.getBoundingClientRect();
    const dx = old.left - now.left;
    const dy = old.top - now.top;
    if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
      card.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 600, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
  }
  if (focused) board.querySelector(`.card[data-id="${focused}"]`)?.focus({ preventScroll: true });
  if (view === 'open') known = new Set(requests.map((r) => r.id).concat([...(known || [])]));
}

function cardNode(r, col) {
  const fresh = view === 'open' && known !== null && !known.has(r.id);
  // div, а не button: кнопки не перетаскиваются в Firefox
  const node = el('div', { role: 'button', tabIndex: 0, class: fresh ? 'card fresh' : 'card', draggable: view === 'open', onclick: () => openCard(r.id) },
    el('span', { class: 'meta' }, el('span', {}, `№${r.id}`), el('time', { dateTime: r.created_at, title: fullTime(r.created_at) }, ago(r.created_at))),
    isSorting(r) && el('span', { class: 'sorting' }, el('i'), 'ИИ сортирует'),
    el('span', { class: 'text' }, r.body),
    el('span', { class: 'who' }, avatar(r), el('span', {},
      el('b', {}, fullName(r)),
      el('small', {}, `${r.username ? `@${r.username} · ` : ''}ID ${r.tg_id}`),
    )),
    r.from_client > 1 && el('span', { class: 'tag' }, `Всего заявок от клиента: ${r.from_client}`),
  );
  node.dataset.id = String(r.id);
  node.style.setProperty('--c', colorVar(col.color));
  node.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCard(r.id); }
  });
  // пока карточку несут, доска не перерисовывается, иначе перенос оборвётся
  node.addEventListener('dragstart', (e) => {
    dragging = true;
    clearTimeout(timer);
    e.dataTransfer.setData('text/polka', String(r.id));
    e.dataTransfer.effectAllowed = 'move';
    node.classList.add('dragging');
  });
  node.addEventListener('dragend', () => { dragging = false; node.classList.remove('dragging'); refresh(); });
  return node;
}

async function change(id, patch, message) {
  try {
    await api(`/api/requests/${id}`, 'PATCH', patch);
    if (message) toast(message);
  } catch (e) {
    toast(e.message);
  }
  await refresh();
}
async function resort() {
  try {
    const { count } = await api('/api/resort', 'POST', {});
    toast(`Отправлено ИИ на разбор: ${count}`);
  } catch (e) {
    toast(e.message);
  }
  await refresh();
}
const move = (id, categoryId) => change(id, { category_id: categoryId });

// --- панель заявки ----------------------------------------------------------
let shownCard = '';
function openCard(id) {
  openId = id;
  shownCard = '';
  syncCardPanel();
  $('#card-panel').showModal();
}
function syncCardPanel() {
  const r = data.requests.find((x) => x.id === openId);
  const panel = $('#card-panel');
  if (!r) return;
  const snapshot = JSON.stringify([r, data.categories]);
  if (snapshot === shownCard) return;
  shownCard = snapshot;

  const chips = [{ id: null, name: 'Разобрать', color: 'slate' }, ...data.categories].map((c) => {
    const chip = el('button', { type: 'button', class: 'chip', 'aria-pressed': String((r.category_id ?? null) === c.id), onclick: () => move(r.id, c.id) }, c.name);
    chip.style.setProperty('--c', colorVar(c.color));
    return chip;
  });
  const copy = el('button', { type: 'button', class: 'copy', onclick: () => navigator.clipboard?.writeText(r.tg_id).then(() => toast('ID скопирован')) }, 'Скопировать');
  const done = r.status === 'done';

  panel.replaceChildren(
    el('header', { class: 'panel-head' }, el('h2', { id: 'card-title' }, `Заявка №${r.id}`), el('button', { type: 'button', class: 'btn btn-quiet', onclick: () => panel.close() }, 'Закрыть')),
    el('p', { class: 'message' }, r.body),
    el('dl', { class: 'facts' },
      el('dt', {}, 'Клиент'), el('dd', {}, fullName(r)),
      el('dt', {}, 'Username'), el('dd', {}, r.username ? el('a', { href: `https://t.me/${encodeURIComponent(r.username)}`, target: '_blank', rel: 'noreferrer' }, `@${r.username}`) : 'не указан'),
      el('dt', {}, 'Telegram ID'), el('dd', {}, r.tg_id, copy),
      el('dt', {}, 'Язык'), el('dd', {}, r.language_code || 'неизвестен'),
      el('dt', {}, 'Пришла'), el('dd', {}, fullTime(r.created_at)),
      el('dt', {}, 'Заявок всего'), el('dd', {}, String(r.from_client)),
      el('dt', {}, 'Разложил'), el('dd', {}, { ai: 'ИИ', manual: 'сотрудник', error: 'никто: ИИ не ответил' }[r.sorted_by] || 'ещё сортируется'),
    ),
    el('h3', {}, 'Полка'),
    el('div', { class: 'chips' }, ...chips),
    el('button', {
      type: 'button',
      class: done ? 'btn' : 'btn btn-primary',
      onclick: async () => {
        panel.close();
        await change(r.id, { status: done ? 'open' : 'done' }, done ? `Заявка №${r.id} снова на доске` : `Заявка №${r.id} закрыта`);
      },
    }, done ? 'Вернуть на доску' : 'Заявка решена, закрыть'),
  );
}
$('#card-panel').addEventListener('close', () => { openId = null; });

// --- категории --------------------------------------------------------------
function categoryForm(form, category) {
  const isNew = !category;
  const c = category || { name: '', description: '', color: 'violet' };
  const uid = isNew ? 'new' : c.id;
  const error = el('p', { class: 'error', role: 'alert' });
  const name = el('input', { name: 'name', value: c.name, maxLength: 40, required: true, placeholder: 'Название, например «Оплата»', 'aria-label': 'Название категории' });
  const description = el('textarea', { name: 'description', value: c.description, maxLength: 500, placeholder: 'Что сюда попадает: не проходит платёж, двойное списание, нужен чек', 'aria-label': 'Что попадает в категорию' });
  const swatches = el('div', { class: 'swatches', role: 'radiogroup', 'aria-label': 'Цвет полки' }, ...Object.entries(COLORS).map(([value, label]) =>
    el('input', { type: 'radio', name: `color-${uid}`, value, checked: value === c.color, title: label, 'aria-label': label, vars: { '--c': colorVar(value) } })));

  async function send(path, method, body, message, then) {
    error.textContent = '';
    try {
      await api(path, method, body);
      toast(message);
      await refresh();
      then?.();
    } catch (e) {
      error.textContent = e.message;
    }
  }

  let remove = null;
  if (!isNew) {
    let armed = false;
    remove = el('button', { type: 'button', class: 'btn btn-quiet btn-danger', onclick: () => {
      if (!armed) {
        armed = true;
        remove.textContent = 'Точно? Заявки уйдут в «Разобрать»';
        return;
      }
      send(`/api/categories/${c.id}`, 'DELETE', {}, 'Категория удалена', () => form.remove());
    } }, 'Удалить');
  }

  form.onsubmit = (e) => {
    e.preventDefault();
    const body = { name: name.value, description: description.value, color: form.querySelector(`[name="color-${uid}"]:checked`)?.value };
    send(isNew ? '/api/categories' : `/api/categories/${c.id}`, isNew ? 'POST' : 'PATCH', body, isNew ? 'Категория добавлена' : 'Сохранено', isNew ? () => {
      const shown = new Set([...$('#category-list').children].map((f) => f.dataset.id));
      for (const x of data.categories) if (!shown.has(String(x.id))) $('#category-list').append(categoryForm(el('form', { class: 'category' }), x));
      categoryForm(form);
    } : undefined);
  };
  form.dataset.id = uid;
  form.replaceChildren(name, description, swatches, el('div', { class: 'row' }, error, remove, el('button', { class: isNew ? 'btn btn-primary' : 'btn' }, isNew ? 'Добавить' : 'Сохранить')));
  return form;
}
function renderSettings() {
  $('#category-list').replaceChildren(...data.categories.map((c) => categoryForm(el('form', { class: 'category' }), c)));
  categoryForm($('#category-new'));
}
$('#open-settings').addEventListener('click', () => { renderSettings(); $('#settings').showModal(); });
$('#settings [data-close]').addEventListener('click', () => $('#settings').close());

// клик по затемнению закрывает панель
for (const d of document.querySelectorAll('dialog')) {
  d.addEventListener('mousedown', (e) => {
    if (e.target === d && e.clientX < d.getBoundingClientRect().left) d.close();
  });
}

// --- верхняя панель и вход ----------------------------------------------------
$('#search').addEventListener('input', (e) => { query = e.target.value.trim().toLowerCase(); render(); });
for (const b of document.querySelectorAll('[data-view]')) {
  b.addEventListener('click', () => {
    view = b.dataset.view;
    for (const x of document.querySelectorAll('[data-view]')) x.setAttribute('aria-pressed', String(x === b));
    refresh();
  });
}
$('#logout').addEventListener('click', async () => { await api('/api/logout', 'POST', {}).catch(() => {}); showLogin(); });
$('#login-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  $('#login-error').textContent = '';
  try {
    await api('/api/login', 'POST', { login: form.login.value, password: form.password.value });
    form.reset();
    await refresh();
  } catch (err) {
    $('#login-error').textContent = err.message;
  }
});

api('/api/board').then(refresh, showLogin);
