// Пример на первом экране: сообщения прилетают в чат и встают на полки.
const MESSAGES = [
  ['server', 'Айдар', 'С утра не открывается сайт, ошибка 500'],
  ['ask', 'Олег', 'Сколько стоит подключить ещё 5 мест?'],
  ['net', 'Марина', 'Интернет в офисе еле грузит'],
  ['urgent', 'Дана', 'Срочно! Касса встала, теряем клиентов'],
  ['server', 'Тимур', 'Не можем зайти в 1С, сервер молчит'],
  ['net', 'Алина', 'Wi-Fi в переговорке отваливается'],
  ['ask', 'Руслан', 'Когда сможете приехать настроить?'],
  ['urgent', 'Сергей', 'Всё упало перед сдачей отчёта!'],
];
const chat = document.querySelector('#chat');
const shelves = document.querySelector('#shelves');
const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const shelf = (id) => shelves.querySelector(`[data-shelf="${id}"]`);
let next = 0;

function bubble([to, name, text], isNew) {
  const li = document.createElement('li');
  li.className = isNew ? 'bubble new' : 'bubble';
  li.style.setProperty('--c', shelf(to).style.getPropertyValue('--c'));
  const b = document.createElement('b');
  b.textContent = name;
  li.append(b, text);
  chat.append(li);
  while (chat.children.length > 6) chat.firstElementChild.remove();
  return li;
}
function box([to, name, text]) {
  const li = document.createElement('li');
  li.className = 'box';
  const b = document.createElement('b');
  b.textContent = name;
  const span = document.createElement('span');
  span.textContent = text;
  li.append(b, span);
  const list = shelf(to).querySelector('ul');
  list.prepend(li);
  while (list.children.length > 4) list.lastElementChild.remove();
  return li;
}

// начальное состояние: полки не пустые
for (; next < 5; next++) {
  bubble(MESSAGES[next]);
  box(MESSAGES[next]);
}

function step() {
  const message = MESSAGES[next++ % MESSAGES.length];
  const from = bubble(message, true);
  setTimeout(() => {
    const list = shelf(message[0]).querySelector('ul');
    const others = [...list.children].map((n) => [n, n.getBoundingClientRect().left]);
    const target = box(message);
    for (const [node, left] of others) {
      if (!node.isConnected) continue;
      const dx = left - node.getBoundingClientRect().left;
      node.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 500, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
    const a = from.getBoundingClientRect();
    const b = target.getBoundingClientRect();
    const flyer = target.cloneNode(true);
    flyer.classList.add('flyer');
    Object.assign(flyer.style, { left: `${b.left}px`, top: `${b.top}px`, width: `${b.width}px` });
    document.body.append(flyer);
    target.style.visibility = 'hidden';
    const fly = flyer.animate(
      [
        { transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(.9)`, opacity: 0.4 },
        { transform: `translate(${(a.left - b.left) * 0.35}px, ${(a.top - b.top) * 0.35 - 46}px) scale(1.04)`, opacity: 1, offset: 0.6 },
        { transform: 'none', opacity: 1 },
      ],
      { duration: 850, easing: 'cubic-bezier(.45,0,.2,1)' },
    );
    const land = () => { flyer.remove(); target.style.visibility = ''; };
    fly.onfinish = land;
    fly.oncancel = land;
  }, 700);
}

let visible = true;
let paused = false;
setInterval(() => {
  if (visible && !paused && !document.hidden && !reduced.matches) step();
}, 2600);
new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe(shelves);
// пока идёт прокрутка, полёт отменяем, чтобы карточка не летела мимо
addEventListener('scroll', () => {
  for (const f of document.querySelectorAll('.flyer')) f.getAnimations().forEach((a) => a.finish());
}, { passive: true });

const pause = document.querySelector('#pause');
pause.hidden = reduced.matches;
pause.addEventListener('click', () => {
  paused = !paused;
  pause.textContent = paused ? 'Продолжить' : 'Остановить';
  pause.setAttribute('aria-pressed', String(paused));
});

for (const button of document.querySelectorAll('.copy')) {
  button.addEventListener('click', async () => {
    const text = button.parentElement.querySelector('code').textContent;
    try {
      await navigator.clipboard.writeText(text);
      button.textContent = 'Скопировано';
    } catch {
      button.textContent = 'Выделите и скопируйте';
    }
    setTimeout(() => { button.textContent = 'Копировать'; }, 2000);
  });
}
