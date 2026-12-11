# UniTransfer — Plateforme Internationale de Transferts d’Argent (v2.0)

Plateforme web responsive (PC & Mobile) de gestion de transferts internationaux, retraits/paiements sécurisés, tickets QR, caisses multi-moyens et transferts de liquidités inter-opérateurs.

## Architecture du Monorepo

```text
c:\UniTransfer\
├── apps/
│   ├── api/           # Backend NestJS + Prisma + PostgreSQL + Swagger OpenAPI
│   └── web/           # Frontend Next.js (App Router) + React + Tailwind CSS + TanStack Query
├── packages/
│   └── shared/        # Enums métier, arithmétique monétaire BigInt (zéro float), machines à états, schémas Zod
├── docker-compose.yml # PostgreSQL 16 (port 5433), Redis 7, MinIO (S3 local)
└── .env.example       # Modèle des variables d'environnement
```

## Principes Métier Implémentés

- **Zéro barre latérale (v2.0)** : accueil Propriétaire par **8 grandes cartes d'actions** + KPI temps réel ; accueil Opérateur fidèle à la maquette par **5 cartes colorées** + widget **Ma caisse** + **Notifications**.
- **Précision monétaire exacte** : montants stockés en `BIGINT` (unités mineures) et taux en `NUMERIC(18, 8)`.
- **Instantané financier figé** : toute modification future de taux ou de frais n'altère jamais les transferts existants.
- **Anti-double paiement** : verrouillage pessimiste (`SELECT ... FOR UPDATE`), clé d'idempotence (`Idempotency-Key`) et contrainte `UNIQUE(transferId)` sur `Payout`.
- **Séparation stricte des liquidités** : un compte par *(pays, agence, opérateur, devise, moyen de paiement)*.
- **Validation ticket ≠ Paiement** : valider un ticket ne débite aucune caisse et ne marque jamais un transfert comme payé.
- **Changement de moyen à destination (Option C)** : jamais automatique ; uniquement vers un moyen autorisé/approvisionné avec accord explicite du bénéficiaire tracé en base.
- **Liquidités inter-opérateurs** : même pays, même devise, même moyen ; réservation immédiate à l'acceptation ; blocage en cas de litige jusqu'à arbitrage du propriétaire.
- **Audit inaltérable & Sécurité** : Argon2id, sessions révocables par appareil, contrôles RBAC/ABAC côté serveur, journal d'audit append-only.

## Installation & Lancement Local

### 1. Prérequis
- Node.js >= 20 (`npm workspaces`)
- PostgreSQL 16+ (via Docker Desktop avec `docker compose up -d`, ou instance PostgreSQL locale)

### 2. Configuration de l'environnement (Supabase ou Local/Docker)
```powershell
Copy-Item .env.example .env
```
- **Avec Supabase (recommandé)** : dans **Supabase Dashboard → Connect → ORMs (Prisma)**, copiez :
  - `DATABASE_URL` (Transaction Pooler, port `6543`, avec `?pgbouncer=true&sslmode=require`)
  - `DIRECT_URL` (Session Pooler / Direct connection, port `5432`, avec `?sslmode=require`, indispensable pour `prisma migrate`)
- **Avec Docker Compose / PostgreSQL local** : gardez les valeurs par défaut (`localhost:5433` pour Docker ou `localhost:5432` pour PostgreSQL local).

### 3. Démarrer l'infrastructure Docker (PostgreSQL, Redis, MinIO)
```powershell
npm run infra:up
```

### 4. Installer les dépendances, appliquer les migrations et amorcer la base
```powershell
npm install
npm run db:generate
npm run db:migrate
npm run db:seed
```

### 5. Démarrer le Backend API & le Frontend
Dans deux terminaux distincts :
```powershell
# Terminal 1 — API REST (http://localhost:4000/api/v1 & Swagger http://localhost:4000/api/docs)
npm run dev:api

# Terminal 2 — Frontend Web (http://localhost:3000)
npm run dev:web
```

### Comptes de démonstration (Seed local)
- **Propriétaire** : `owner@unitransfer.local` / `Owner@UniTransfer2026!` (surchargeable via `SEED_OWNER_PASSWORD`)
- **Opérateur Mali (Bamako)** : `ousmane@unitransfer.local` / `Operator@UniTransfer2026!` (surchargeable via `SEED_OPERATOR_PASSWORD`)
- **Opérateur France (Paris)** : `amara@unitransfer.local` / `Operator@UniTransfer2026!`

## Tests & Qualité
```powershell
npm test   # Tests unitaires (arithmétique monétaire, machines à états, règles anti-double paiement & tickets)
npm run build
```

## Documentation API
Une fois le backend lancé, la spécification interactive OpenAPI / Swagger est disponible sur :
`http://localhost:4000/api/docs`
