// Живой пример: пишете как клиент, коробка падает на подходящую полку.
// Здесь выбор по ключевым словам; в самой Polka текст читает ИИ.
const RULES = [
  ['urgent', /срочн|теря|вс[её]\s+(встал|упал|сломал|лежит)|горит|катастроф|авари|немедленно|касс/],
  ['net', /интернет|wi-?fi|вай-?фа|связь|сеть|роутер|обрыва|пинг/],
  ['server', /сайт|сервер|ошибк|не\s+(открыва|работа|груз|запуска|заход|могу\s+(войти|зайти))|1с|почт|домен|хостинг|упал|завис/],
  ['ask', /сколько|цен|стои|когда|можно|как\s|почему|где|график|прайс|\?/],
];
const rack = document.querySelector('#rack');
const form = document.querySelector('#try');
const result = document.querySelector('#result');
const still = matchMedia('(prefers-reduced-motion: reduce)');

// первые коробки ложатся по очереди
rack.querySelectorAll('.box').forEach((box, i) => box.style.setProperty('--i', i));

function put(text) {
  const id = RULES.find(([, rule]) => rule.test(text.toLowerCase()))?.[0] ?? 'rest';
  const bay = rack.querySelector(`[data-shelf="${id}"]`);
  const list = bay.querySelector('ul');
  const before = [...list.children].map((n) => [n, n.getBoundingClientRect().left]);

  const box = document.createElement('li');
  box.className = 'box';
  const label = document.createElement('p');
  const name = document.createElement('b');
  name.textContent = 'Вы';
  label.append(name, text.length > 64 ? `${text.slice(0, 62).trimEnd()}…` : text);
  box.append(label);
  list.prepend(box);
  while (list.children.length > 3) list.lastElementChild.remove();

  // соседи подвигаются
  if (!still.matches) {
    for (const [node, left] of before) {
      const dx = node.isConnected ? left - node.getBoundingClientRect().left : 0;
      if (dx) node.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.16,1,.3,1)' });
    }
  }
  bay.classList.add('hit');
  setTimeout(() => bay.classList.remove('hit'), 1600);
  bay.scrollIntoView({ block: 'nearest', behavior: still.matches ? 'auto' : 'smooth' });

  const shelf = document.createElement('b');
  shelf.textContent = `«${bay.querySelector('h2').textContent}»`;
  result.replaceChildren('Легло на полку ', shelf, '. В этом примере полка выбрана по ключевым словам, а в самой Polka заявку читает ИИ.');
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const input = form.message;
  const text = input.value.trim() || input.placeholder;
  input.value = '';
  put(text);
});
result.addEventListener('click', (e) => {
  const example = e.target.closest('button');
  if (!example) return;
  form.message.focus({ preventScroll: true });
  put(example.textContent[0].toUpperCase() + example.textContent.slice(1));
});

for (const button of document.querySelectorAll('.copy')) {
  button.addEventListener('click', async () => {
    const code = button.parentElement.querySelector('code');
    try {
      await navigator.clipboard.writeText(code.textContent);
      button.textContent = 'Скопировано';
    } catch {
      getSelection().selectAllChildren(code);
      button.textContent = 'Выделено, скопируйте';
    }
    setTimeout(() => { button.textContent = 'Скопировать'; }, 2000);
  });
}
