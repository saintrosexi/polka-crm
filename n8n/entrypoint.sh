#!/bin/sh
# Перед стартом n8n: подключает базу и загружает сценарии «Полки».
set -eu

mkdir -p /tmp/polka
node -e '
  require("fs").writeFileSync("/tmp/polka/credentials.json", JSON.stringify([{
    id: "polkaDb", name: "Polka DB", type: "postgres",
    data: { host: "db", port: 5432, database: "polka", user: "polka", password: process.env.PGPASSWORD, ssl: "disable" },
  }]))'
n8n import:credentials --input=/tmp/polka/credentials.json
rm -rf /tmp/polka

# Сценарии перезаливаются только когда файлы в репозитории изменились,
# чтобы ваши правки в редакторе n8n не пропадали при перезапуске.
mark=/home/node/.n8n/polka-workflows.sha
version=$(cat /polka/workflows/*.json | sha256sum | cut -d' ' -f1)
if [ "$(cat "$mark" 2>/dev/null || true)" != "$version" ]; then
  n8n import:workflow --separate --input=/polka/workflows
  n8n publish:workflow --id=polkaProcess001
  n8n publish:workflow --id=polkaIntake001
  echo "$version" > "$mark"
fi

exec n8n start
