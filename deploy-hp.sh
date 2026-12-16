#!/usr/bin/env bash
set -euo pipefail

echo "=========================================="
echo "  Déploiement UniTransfer sur hp_server"
echo "  Port hôte isolé : 127.0.0.1:3400"
echo "=========================================="

if [ ! -f .env.production ]; then
  echo "[-] ERREUR : .env.production manquant." >&2
  echo "[!] Exécutez d'abord : bash scripts/generate-secrets.sh transfer.unisphere-ai.com votre@email.com" >&2
  exit 1
fi

cp -f .env.production .env
chmod 600 .env

COMPOSE_CMD="docker compose --env-file .env.production -f docker-compose.hp.yml"

echo "[1/3] Construction des images Docker (unitransfer_app)..."
$COMPOSE_CMD build

echo "[2/3] Démarrage de PostgreSQL et de l'application..."
$COMPOSE_CMD up -d --remove-orphans

echo "[3/3] Vérification de santé sur 127.0.0.1:3400..."
HOST_PORT=$(grep -E '^APP_HOST_PORT=' .env.production | head -n1 | cut -d= -f2- | tr -d '[:space:]' || true)
HOST_PORT="${HOST_PORT:-3400}"

for i in $(seq 1 45); do
  if curl -sf -o /dev/null "http://127.0.0.1:${HOST_PORT}/api/v1/health" 2>/dev/null; then
    echo "✅ UniTransfer prêt sur http://127.0.0.1:${HOST_PORT} !"
    $COMPOSE_CMD ps
    exit 0
  fi
  sleep 2
done

echo "[!] Délai d'attente dépassé, vérifiez les journaux : $COMPOSE_CMD logs --tail=80" >&2
$COMPOSE_CMD ps
exit 1
