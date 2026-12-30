# Полка

Клиент пишет боту в Telegram, ИИ кладёт заявку в нужную категорию, CRM показывает, кто написал и что случилось. Всё запускается на своём компьютере: n8n, Postgres и CRM в Docker.

## Запуск

Нужен [Docker Desktop](https://www.docker.com/products/docker-desktop/).

```bash
git clone https://github.com/saintrosexi/polka-crm.git
cd polka-crm
cp .env.example .env
```

В `.env` впишите:

- `CRM_LOGIN` и `CRM_PASSWORD`: придумайте сами;
- `TELEGRAM_BOT_TOKEN`: команда `/newbot` у [@BotFather](https://t.me/BotFather);
- `GEMINI_API_KEY`: ключ из [Google AI Studio](https://aistudio.google.com/apikey).

```bash
docker compose up -d
```

- CRM: http://localhost:3000
- n8n: http://localhost:5678 (при первом входе попросит создать локальный аккаунт)

Напишите своему боту, и заявка появится на доске.

## Что где

| Папка | Что внутри |
| --- | --- |
| `crm/` | CRM: сервер на Node без фреймворков и страница без сборки |
| `n8n/workflows/` | два сценария: приём сообщений и сортировка заявки |
| `db/init.sql` | таблицы и стартовые категории |
| `landing/` | лендинг с гайдом, статика для Vercel (корень проекта `landing`) |
| `test/` | проверка без настоящих ключей |

## Если что-то не так

- Красная плашка в CRM говорит, что именно не работает: токен бота или ключ Gemini.
- Логи: `docker compose logs n8n crm`.
- Начать с чистой базы: `docker compose down -v` (удалит все заявки).

## Данные

Заявки хранятся в вашей базе. Текст заявки уходит в Google Gemini для выбора категории; на бесплатном уровне Google может использовать его для улучшения своих продуктов. Для настоящих клиентов включите платный тариф. CRM и n8n открыты только на этом компьютере; чтобы вынести на сервер, нужен HTTPS.
