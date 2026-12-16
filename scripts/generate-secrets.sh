#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# UniTransfer — Génération sécurisée des secrets de production (.env.production)
# Usage : ./scripts/generate-secrets.sh [domaine] [email_superadmin]
# ==============================================================================

ENV_FILE=".env.production"
ENV_EXAMPLE=".env.production.example"
DOMAIN_ARG="${1:-}"
ADMIN_EMAIL_ARG="${2:-}"
DOMAIN_ARG="${DOMAIN_ARG#https://}"
DOMAIN_ARG="${DOMAIN_ARG#http://}"
DOMAIN_ARG="${DOMAIN_ARG%/}"

if ! command -v openssl >/dev/null 2>&1; then
  echo "[-] Erreur : openssl est requis mais n'est pas installé." >&2
  exit 1
fi

echo "[+] Génération des secrets cryptographiques UniTransfer..."

JWT_ACCESS=$(openssl rand -hex 48)
JWT_REFRESH=$(openssl rand -hex 48)
ENC_KEY_HEX=$(openssl rand -hex 32)
PG_PASS=$(openssl rand -base64 32 | tr -dc 'a-zA-Z0-9' | head -c 24)
ADMIN_PASS=$(openssl rand -base64 32 | tr -dc 'a-zA-Z0-9!@#%^*_-' | head -c 20)

if [ -f "$ENV_FILE" ]; then
  BACKUP_FILE="${ENV_FILE}.backup.$(date +%Y%m%d%H%M%S)"
  echo "[!] $ENV_FILE existe déjà. Sauvegarde vers $BACKUP_FILE..."
  cp "$ENV_FILE" "$BACKUP_FILE"
fi

if [ -f "$ENV_EXAMPLE" ]; then
  cp "$ENV_EXAMPLE" "$ENV_FILE"
else
  echo "[-] Erreur : $ENV_EXAMPLE introuvable." >&2
  exit 1
fi

if [ -n "$DOMAIN_ARG" ]; then
  sed -i "s|^DOMAIN=.*|DOMAIN=${DOMAIN_ARG}|" "$ENV_FILE"
  sed -i "s|^CORS_ORIGIN=.*|CORS_ORIGIN=https://${DOMAIN_ARG}|" "$ENV_FILE"
  sed -i "s|^VAPID_SUBJECT=.*|VAPID_SUBJECT=\"mailto:admin@${DOMAIN_ARG}\"|" "$ENV_FILE"
fi

if [ -n "$ADMIN_EMAIL_ARG" ]; then
  sed -i "s|^SUPERADMIN_EMAIL=.*|SUPERADMIN_EMAIL=${ADMIN_EMAIL_ARG}|" "$ENV_FILE"
fi

sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=${PG_PASS}|" "$ENV_FILE"
sed -i "s|^DATABASE_URL=.*|DATABASE_URL=\"postgresql://unitransfer:${PG_PASS}@unitransfer_postgres:5432/unitransfer?schema=public\"|" "$ENV_FILE"
sed -i "s|^DIRECT_URL=.*|DIRECT_URL=\"postgresql://unitransfer:${PG_PASS}@unitransfer_postgres:5432/unitransfer?schema=public\"|" "$ENV_FILE"
sed -i "s|^JWT_ACCESS_SECRET=.*|JWT_ACCESS_SECRET=${JWT_ACCESS}|" "$ENV_FILE"
sed -i "s|^JWT_REFRESH_SECRET=.*|JWT_REFRESH_SECRET=${JWT_REFRESH}|" "$ENV_FILE"
sed -i "s|^ENCRYPTION_KEY_HEX=.*|ENCRYPTION_KEY_HEX=${ENC_KEY_HEX}|" "$ENV_FILE"
sed -i "s|^SUPERADMIN_PASSWORD=.*|SUPERADMIN_PASSWORD=${ADMIN_PASS}|" "$ENV_FILE"

chmod 600 "$ENV_FILE" 2>/dev/null || true

CONFIGURED_DOMAIN=$(grep -E '^DOMAIN=' "$ENV_FILE" | head -n1 | cut -d= -f2- || true)
CONFIGURED_ADMIN=$(grep -E '^SUPERADMIN_EMAIL=' "$ENV_FILE" | head -n1 | cut -d= -f2- || true)

echo "[+] $ENV_FILE généré avec succès (chmod 600) !"
echo "[+] Domaine configuré : ${CONFIGURED_DOMAIN:-non défini}"
echo "[+] Super Admin       : ${CONFIGURED_ADMIN:-non défini}"
echo "[+] Mot de passe initial lisible via : grep SUPERADMIN_PASSWORD $ENV_FILE"
