# ============================================================================
# UniTransfer — Dockerfile Tout-en-Un (Web Next.js + API NestJS)
# Port interne Next.js : 7860 (mappé vers 127.0.0.1:3400 sur hp_server)
# Exécution sécurisée en non-root (USER node)
# ============================================================================

FROM node:20-alpine AS builder

WORKDIR /app

RUN apk add --no-cache python3 make g++ openssl

COPY package*.json ./
COPY packages/shared/package*.json ./packages/shared/
COPY apps/api/package*.json ./apps/api/
COPY apps/web/package*.json ./apps/web/

RUN npm ci --maxsockets=3 --fetch-retries=5

COPY packages/shared/ ./packages/shared/
COPY apps/api/ ./apps/api/
COPY apps/web/ ./apps/web/

# 1. Build du package partagé (@unitransfer/shared)
RUN npm run build --workspace=packages/shared

# 2. Génération du client Prisma & Build de l'API NestJS (+ scripts prisma)
WORKDIR /app/apps/api
RUN npx prisma generate
RUN npm run build

# 3. Build du Frontend Next.js (proxy interne vers API 127.0.0.1:4000)
WORKDIR /app/apps/web
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV INTERNAL_API_URL=http://127.0.0.1:4000
RUN npm run build

# ============================================================================
# Image finale d'exécution (Runner) - Non-Root (USER node)
# ============================================================================
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV API_PORT=4000
ENV PORT=7860
ENV INTERNAL_API_URL=http://127.0.0.1:4000

RUN apk add --no-cache openssl dumb-init postgresql-client

COPY package*.json ./
COPY packages/shared/package*.json ./packages/shared/
COPY apps/api/package*.json ./apps/api/
COPY apps/web/package*.json ./apps/web/

RUN npm ci --maxsockets=3 --fetch-retries=5 --omit=dev

# Client Prisma généré + CLI prisma pour exécuter prisma migrate deploy sans accès réseau
COPY --from=builder --chown=node:node /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=node:node /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=builder --chown=node:node /app/node_modules/prisma ./node_modules/prisma

COPY --from=builder --chown=node:node /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=builder --chown=node:node /app/apps/api/prisma ./apps/api/prisma
COPY --from=builder --chown=node:node /app/apps/web/.next ./apps/web/.next
COPY --from=builder --chown=node:node /app/apps/web/public ./apps/web/public
COPY --from=builder --chown=node:node /app/apps/web/next.config.ts ./apps/web/next.config.ts

COPY start-prod.sh /app/start-prod.sh
RUN chmod +x /app/start-prod.sh && \
    mkdir -p /app/apps/api/uploads /app/apps/web/.next/cache && \
    chown -R node:node /app

USER node

EXPOSE 7860

ENTRYPOINT ["/usr/bin/dumb-init", "--"]
CMD ["/app/start-prod.sh"]
