CREATE TABLE categories (
  id          serial PRIMARY KEY,
  name        text NOT NULL,
  description text NOT NULL DEFAULT '',
  color       text NOT NULL DEFAULT 'slate',
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX categories_name ON categories (lower(name));

CREATE TABLE requests (
  id            serial PRIMARY KEY,
  bot_id        text NOT NULL DEFAULT '',
  tg_message_id bigint NOT NULL,
  tg_user_id    bigint NOT NULL,
  chat_id       bigint NOT NULL,
  first_name    text NOT NULL DEFAULT '',
  last_name     text NOT NULL DEFAULT '',
  username      text,
  language_code text,
  body          text NOT NULL,
  category_id   integer REFERENCES categories(id) ON DELETE SET NULL,
  -- NULL: ещё сортируется, 'ai', 'manual', 'error': ИИ не ответил
  sorted_by     text,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done')),
  -- очередь к ИИ: сколько раз пробовали и когда можно снова
  attempts      integer NOT NULL DEFAULT 0,
  next_try_at   timestamptz NOT NULL DEFAULT now(),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (bot_id, chat_id, tg_message_id)
);
CREATE INDEX requests_board ON requests (status, id DESC);
CREATE INDEX requests_user ON requests (tg_user_id);

CREATE TABLE bot_state (
  id             integer PRIMARY KEY CHECK (id = 1),
  bot_id         text,
  last_update_id bigint NOT NULL DEFAULT 0,
  last_update_at timestamptz,
  last_poll_at   timestamptz,
  poll_error     text,
  ai_error       text
);
INSERT INTO bot_state (id) VALUES (1);

CREATE TABLE app_secrets (
  key   text PRIMARY KEY,
  value text NOT NULL
);

-- Стартовые полки. Их можно менять и удалять в CRM.
INSERT INTO categories (name, description, color) VALUES
  ('Важное',  'Срочно: всё встало, клиент теряет деньги или очень недоволен', 'red'),
  ('Сервер',  'Сайт или сервис не открывается, упал сервер, ошибки при работе', 'blue'),
  ('Интернет','Плохая связь: медленно, обрывы, не работает Wi-Fi или сеть', 'teal'),
  ('Вопросы', 'Цены, услуги, сроки, как что-то сделать. Ничего не сломано', 'amber');
