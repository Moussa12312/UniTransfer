# UniTransfer — Plateforme Internationale de Transferts d’Argent (v2.0)

Plateforme web & PWA responsive (PC & Mobile) de gestion de transferts internationaux, retraits/paiements sécurisés, tickets QR, caisses multi-moyens et transferts de liquidités inter-opérateurs.

## Architecture du Monorepo

```text
UniTransfer/
├── apps/
│   ├── api/           # Backend NestJS + Prisma + PostgreSQL + Swagger OpenAPI + Cron Scheduler
│   └── web/           # Frontend Next.js 15 (App Router) + React + Tailwind CSS + TanStack Query + PWA
├── packages/
│   └── shared/        # Enums métier, arithmétique monétaire BigInt (zéro float), machines à états, schémas Zod
├── docker-compose.yml # PostgreSQL 16.8-alpine local (lié à 127.0.0.1:5433)
└── .env.example       # Modèle des variables d'environnement (ne jamais committer .env)
```

## Principes Métier & Sécurité Implémentés

- **Zéro barre latérale (v2.0)** : accueil Propriétaire par **8 grandes cartes d'actions** + KPI temps réel ; accueil Opérateur par **5 cartes colorées** + widget **Ma caisse** + **Notifications**.
- **Précision monétaire exacte** : montants stockés en `BIGINT` (unités mineures), rejet strict des décimales excédentaires et support de la virgule française.
- **Instantané financier figé & Devis signés** : `quoteToken` signé HMAC-SHA256 (5 min) garantissant l'exactitude des taux et frais ; tables `TransferFinancialSnapshot`, `Payout`, `AuditLog`, `CashMovement`, `TransferEvent` protégées contre toute modification/suppression/TRUNCATE en base.
- **Anti-double paiement & Idempotence composite** : verrouillage pessimiste (`SELECT ... FOR UPDATE`), clé d'idempotence composite `(actorId, endpoint, key)` avec hash SHA-256 (`422` en cas de divergence) et contrainte `UNIQUE(transferId)`.
- **Authentification & MFA** : Argon2id, cookies `HttpOnly`, refresh rotatif automatique (plafond 30j), anti-énumération en temps constant, **MFA TOTP RFC 6238** chiffrée AES-256-GCM, verrouillage atomique et actions Propriétaire de déverrouillage / réinitialisation MDP.
- **Sécurité Plateforme** : RLS activé sur 100% des tables PostgreSQL, en-têtes `CSP`, `X-Frame-Options: DENY`, `HSTS`, Web Push anti-SSRF (liste blanche HTTPS stricte), Service Worker sans cache d'API et purge complète à la déconnexion.

## Installation & Lancement Local

### 1. Prérequis
- Node.js >= 20 (`npm workspaces`)
- PostgreSQL 16+ (Supabase recommandé ou Docker local `127.0.0.1:5433`)

### 2. Configuration de l'environnement
```powershell
Copy-Item .env.example .env
```
Renseignez `DATABASE_URL`, `DIRECT_URL`, des secrets forts (>= 32 caractères) pour `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET`, une clé 64 hex pour `ENCRYPTION_KEY_HEX` et vos clés Web Push `VAPID_*`.

### 3. Installation, compilation du package partagé et migrations
```powershell
npm install
npm run build --workspace=@unitransfer/shared
npm run db:generate
npm run db:migrate
```

### 4. Amorçage et création d'un compte Super Admin
```powershell
# Amorçage développement (définir SEED_OWNER_PASSWORD et SEED_OPERATOR_PASSWORD en production)
npm run db:seed

# Provisionner ou réinitialiser un compte Super Admin (rôle OWNER)
npm run db:superadmin
```

### 5. Démarrer l'API & le Frontend
```powershell
# Développement
npm run dev:api
npm run dev:web

# Production
npm run build
npm run start --workspace=@unitransfer/api
npm run start --workspace=@unitransfer/web
```

## Tests & Qualité
```powershell
npm test   # Compile @unitransfer/shared puis exécute toute la suite Vitest (shared + api)
npm run build
```

## Sauvegarde, Rétention & Exploitation (Section 16–17)
- **Sauvegardes** : activer les sauvegardes quotidiennes PITR sur Supabase (rétention >= 30 jours) et tester périodiquement une restauration sur une branche dédiée.
- **Rétention** : les journaux financiers (`AuditLog`, `CashMovement`, `TransferEvent`, `Payout`, `TransferFinancialSnapshot`) sont immuables et conservés conformément aux obligations réglementaires (5 à 10 ans). Les clés d'idempotence et sessions expirées sont purgées automatiquement par le planificateur (`ExpiryService`).
- **Swagger OpenAPI** : disponible sur `/api/docs` en développement (`ENABLE_SWAGGER=true` requis pour l'exposer en production).

## Déploiement Production sur `hp_server` (Docker isolé, port `127.0.0.1:3400`)

Pour éviter tout conflit de port avec `Lycee_AI` (`3000` / `4000` / `5432`), `ShopControl` (`3200`), `Noura TV` (`3300`) et `UniSphere AI` (`80` / `443`), `docker-compose.hp.yml` encapsule PostgreSQL et l'application dans un réseau isolé et expose uniquement `127.0.0.1:3400` sur l'hôte (prêt pour le tunnel Cloudflare `hp_server`).

```bash
# 1. Cloner dans /opt/unitransfer
git clone https://github.com/Moussa12312/UniTransfer.git /opt/unitransfer
cd /opt/unitransfer

# 2. Générer les secrets de production (.env.production, chmod 600)
bash scripts/generate-secrets.sh transfer.unisphere-ai.com votre@email.com

# 3. Construire et démarrer (migrations Prisma + Super Admin auto au 1er lancement)
bash deploy-hp.sh

# 4. Mises à jour ultérieures
bash update-hp.sh
```
