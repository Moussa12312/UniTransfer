#!/bin/sh
set -e

echo "=== UniTransfer — Initialisation & Démarrage Production ==="

# 1. Attente de disponibilité PostgreSQL
PG_HOST="${POSTGRES_HOST:-unitransfer_postgres}"
PG_PORT="${POSTGRES_PORT:-5432}"
PG_USER="${POSTGRES_USER:-unitransfer}"
PG_DB="${POSTGRES_DB:-unitransfer}"

echo "[1/4] Attente de PostgreSQL (${PG_HOST}:${PG_PORT})..."
i=0
until pg_isready -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d "$PG_DB" >/dev/null 2>&1; do
  i=$((i + 1))
  if [ "$i" -ge 30 ]; then
    echo "[-] ERREUR : PostgreSQL injoignable après 60s." >&2
    exit 1
  fi
  sleep 2
done

# 2. Application des migrations Prisma
echo "[2/4] Application des migrations Prisma..."
cd /app/apps/api
node /app/node_modules/prisma/build/index.js migrate deploy --schema=prisma/schema.prisma

# 3. Initialisation du Super Admin uniquement s'il n'existe pas encore
if [ -n "${SUPERADMIN_EMAIL:-}" ] && [ -n "${SUPERADMIN_PASSWORD:-}" ]; then
  echo "[3/4] Vérification du compte Super Admin initial..."
  node dist/prisma/create-superadmin.js --if-missing
else
  echo "[3/4] SUPERADMIN_EMAIL/SUPERADMIN_PASSWORD non définis, étape ignorée."
fi

# 4. Démarrage de l'API NestJS en arrière-plan (port interne 4000)
echo "[4/4] Démarrage de l'API (127.0.0.1:${API_PORT:-4000}) et du Frontend (0.0.0.0:${PORT:-7860})..."
node dist/src/main.js &
API_PID=$!

# Attendre que l'API soit prête avant d'exposer le frontend
j=0
until node -e "fetch('http://127.0.0.1:${API_PORT:-4000}/api/v1/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" >/dev/null 2>&1; do
  if ! kill -0 "$API_PID" 2>/dev/null; then
    echo "[-] ERREUR : Le processus API NestJS s'est arrêté prématurément." >&2
    exit 1
  fi
  j=$((j + 1))
  if [ "$j" -ge 30 ]; then
    echo "[-] Avertissement : l'API met du temps à répondre, lancement du frontend..." >&2
    break
  fi
  sleep 1
done

cd /app/apps/web
/app/node_modules/.bin/next start -p "${PORT:-7860}" -H 0.0.0.0 &
WEB_PID=$!

trap 'kill -TERM "$API_PID" "$WEB_PID" 2>/dev/null || true' INT TERM

# Surveiller les deux processus : quitter si l'un des deux s'arrête
while kill -0 "$API_PID" 2>/dev/null && kill -0 "$WEB_PID" 2>/dev/null; do
  sleep 2
done

echo "[-] Un processus UniTransfer s'est arrêté, arrêt du conteneur..." >&2
kill -TERM "$API_PID" "$WEB_PID" 2>/dev/null || true
wait || true
exit 1
