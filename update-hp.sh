#!/usr/bin/env bash
set -euo pipefail

cd /opt/unitransfer

echo "=========================================="
echo "  Mise à jour UniTransfer (hp_server)"
echo "=========================================="

echo "[1/4] Récupération des derniers commits Git..."
git pull --ff-only origin main

COMPOSE_CMD="docker compose --env-file .env.production -f docker-compose.hp.yml"

echo "[2/4] Reconstruction de l'image unitransfer_app..."
$COMPOSE_CMD build unitransfer_app

echo "[3/4] Redémarrage de unitransfer_app (migrations Prisma auto au démarrage)..."
$COMPOSE_CMD up -d --no-build --force-recreate --no-deps unitransfer_app

echo "[4/4] Vérification de santé locale..."
HOST_PORT=$(grep -E '^APP_HOST_PORT=' .env.production | head -n1 | cut -d= -f2- | tr -d '[:space:]' || true)
HOST_PORT="${HOST_PORT:-3400}"

for i in $(seq 1 45); do
  if curl -sf -o /dev/null "http://127.0.0.1:${HOST_PORT}/api/v1/health" 2>/dev/null; then
    echo "✅ UniTransfer mis à jour et opérationnel sur http://127.0.0.1:${HOST_PORT} !"
    $COMPOSE_CMD ps
    exit 0
  fi
  sleep 2
done

echo "[!] Vérifiez les logs : $COMPOSE_CMD logs --tail=80 unitransfer_app" >&2
exit 1
