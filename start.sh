#!/usr/bin/env bash
# Запуск Polka одной командой: спрашивает ключи (только в первый раз), поднимает всё в Docker и открывает CRM.
set -euo pipefail
cd "$(dirname "$0")"

say() { printf '\n%s\n' "$*"; }
die() { printf '\n%s\n' "$*" >&2; exit 1; }
trap 'stty echo 2>/dev/null || true' EXIT

# --- Docker -------------------------------------------------------------------
command -v docker >/dev/null || die 'Не нашёл Docker. Поставьте Docker Desktop: https://www.docker.com/products/docker-desktop/ и запустите ./start.sh ещё раз.'
docker compose version >/dev/null 2>&1 || die 'Docker слишком старый: нет команды docker compose. Обновите Docker Desktop.'
if ! docker info >/dev/null 2>&1; then
  if [ "$(uname)" = Darwin ]; then
    say 'Запускаю Docker Desktop…'
    open -a Docker || die 'Откройте Docker Desktop сами и запустите ./start.sh ещё раз.'
  else
    say 'Жду, пока запустится Docker…'
  fi
  for _ in $(seq 60); do docker info >/dev/null 2>&1 && break; sleep 2; done
  docker info >/dev/null 2>&1 || die 'Docker не запустился. Откройте Docker Desktop, дождитесь надписи Engine running и повторите ./start.sh'
fi

# --- ключи --------------------------------------------------------------------
# Секреты уходят в curl через stdin, чтобы их не было видно в списке процессов.
http() { curl -sS --max-time 20 -K - "$@" 2>/dev/null || true; }
ask() { # ask ПЕРЕМЕННАЯ "Вопрос" [скрыть]
  local value=''
  while [ -z "$value" ]; do
    printf '%s: ' "$2"
    if [ -n "${3:-}" ]; then IFS= read -rs value || die 'Ввод прерван.'; echo; else IFS= read -r value || die 'Ввод прерван.'; fi
    value=$(printf '%s' "$value" | tr -d '\r\n' | sed 's/^[[:space:]]*//; s/[[:space:]]*$//')
    case $value in *\'*) echo 'Без одинарных кавычек, пожалуйста.'; value='' ;; esac
  done
  printf -v "$1" '%s' "$value"
}

if [ ! -f .env ]; then
  say 'Первый запуск. Ответьте на четыре вопроса, ответы останутся в файле .env на этом компьютере.'

  say '1 из 4. Логин для входа в CRM, придумайте любой.'
  ask login 'Логин'
  say '2 из 4. Пароль для входа в CRM, тоже придумайте. При вводе он не виден, это нормально.'
  ask password 'Пароль' hide

  say '3 из 4. Токен бота. В Telegram откройте @BotFather, отправьте /newbot и скопируйте длинную строку вида 123456:ABC… Она тоже не будет видна.'
  while :; do
    ask token 'Токен' hide
    case $token in
      *[!A-Za-z0-9:_-]* | *:*:* | :* | *:) echo 'Не похоже на токен. Скопируйте всю строку от BotFather.'; continue ;;
      [0-9]*:*) ;;
      *) echo 'Не похоже на токен. Скопируйте всю строку от BotFather.'; continue ;;
    esac
    reply=$(printf 'url = "https://api.telegram.org/bot%s/getMe"\n' "$token" | http)
    case $reply in
      *'"ok":true'*) bot=$(printf '%s' "$reply" | sed -n 's/.*"username":"\([^"]*\)".*/\1/p'); echo "Бот найден: @$bot"; break ;;
      *'"ok":false'*) echo 'Telegram не узнал этот токен. Проверьте, что скопировали его целиком.' ;;
      *) echo 'Telegram сейчас не отвечает, токен проверю уже при работе.'; break ;;
    esac
  done

  say '4 из 4. Бесплатный ключ Gemini. Создайте его на https://aistudio.google.com/apikey и вставьте сюда.'
  while :; do
    ask key 'Ключ' hide
    case $key in *[!A-Za-z0-9._-]*) echo 'Не похоже на ключ: в нём лишние символы.'; continue ;; esac
    code=$(printf 'url = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite"\nheader = "x-goog-api-key: %s"\n' "$key" | http -o /dev/null -w '%{http_code}')
    case $code in
      200) echo 'Ключ работает.'; break ;;
      400 | 401 | 403) echo "Google не принял этот ключ (ответ $code). Скопируйте его ещё раз." ;;
      *) echo 'Google сейчас не отвечает, ключ проверю уже при работе.'; break ;;
    esac
  done

  (
    umask 077
    printf "CRM_LOGIN='%s'\nCRM_PASSWORD='%s'\nTELEGRAM_BOT_TOKEN='%s'\nGEMINI_API_KEY='%s'\n" "$login" "$password" "$token" "$key" > .env
  )
fi

# --- запуск -------------------------------------------------------------------
port_of() { local v; v=$(sed -n "s/^$1=//p" .env | tail -1 | tr -d "\"'\r"); echo "${v:-$2}"; }
crm="http://localhost:$(port_of CRM_PORT 3000)"
n8n="http://localhost:$(port_of N8N_PORT 5678)"

say 'Поднимаю базу, n8n и CRM. В первый раз это несколько минут: скачиваются образы.'
docker compose up -d --build || die 'Не запустилось. Если выше написано «port is already allocated», впишите в .env другой порт, например CRM_PORT=3001, и повторите ./start.sh'

printf 'Жду, пока проснётся бот'
ready=''
for _ in $(seq 90); do
  if curl -fs -o /dev/null --max-time 3 "$crm/" && curl -fs -o /dev/null --max-time 3 "$n8n/healthz"; then ready=1; break; fi
  printf '.'; sleep 2
done
echo
[ -n "$ready" ] || die 'Что-то не поднялось. Посмотрите причину: docker compose logs --tail 50'

say "Готово.
CRM:  $crm  (логин и пароль те, что вы придумали)
n8n:  $n8n
Напишите своему боту в Telegram, и заявка появится на доске.
Остановить: docker compose stop. Запустить снова: ./start.sh"
if command -v open >/dev/null; then open "$crm"; elif command -v xdg-open >/dev/null; then xdg-open "$crm" >/dev/null 2>&1 || true; fi
