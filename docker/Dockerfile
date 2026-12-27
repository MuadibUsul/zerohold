# syntax=docker/dockerfile:1.7
# ==============================================================================
# Zerohold Production Multi-Stage Image (Local linux/amd64 Build Only)
# CRITICAL DEPLOYMENT RULE:
# Never run `docker build` or `docker compose build` on the 4 GB production VPS.
# Always build locally for `linux/amd64` via `docker/build-local-amd64.ps1`,
# upload the exported tarball, and load via `docker/deploy-vps-load.sh`.
# ==============================================================================

ARG BUILDPLATFORM=linux/amd64
ARG TARGETPLATFORM=linux/amd64

FROM --platform=${TARGETPLATFORM} node:22-alpine AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

FROM --platform=${BUILDPLATFORM} node:22-alpine AS host-meta
# Build metadata reference stage acknowledging $BUILDPLATFORM while keeping target musl binaries native to linux/amd64

FROM base AS deps
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml turbo.json tsconfig.base.json ./
COPY apps/api-gateway/package.json ./apps/api-gateway/
COPY apps/worker-indexer/package.json ./apps/worker-indexer/
COPY apps/web-dashboard/package.json ./apps/web-dashboard/
COPY apps/checkout-hosted/package.json ./apps/checkout-hosted/
COPY packages/db/package.json ./packages/db/
COPY packages/core-ledger/package.json ./packages/core-ledger/
COPY packages/contracts-evm/package.json ./packages/contracts-evm/
COPY packages/solana-pay/package.json ./packages/solana-pay/
COPY packages/sdk-node/package.json ./packages/sdk-node/
RUN pnpm install --frozen-lockfile && pnpm store prune

FROM deps AS builder
ARG NEXT_PUBLIC_SITE_URL=https://zeroholdpay.com
ARG NEXT_PUBLIC_DASHBOARD_URL=https://zeroholdpay.com
ARG NEXT_PUBLIC_CHECKOUT_URL=https://checkout.zeroholdpay.com
ARG NEXT_PUBLIC_API_URL=https://api.zeroholdpay.com
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
ENV NEXT_PUBLIC_DASHBOARD_URL=${NEXT_PUBLIC_DASHBOARD_URL}
ENV NEXT_PUBLIC_CHECKOUT_URL=${NEXT_PUBLIC_CHECKOUT_URL}
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_OPTIONS="--max-old-space-size=1536"
COPY . .
RUN pnpm turbo run build \
  && rm -rf \
    apps/*/.next/cache \
    .turbo \
    apps/*/.turbo \
    packages/*/.turbo \
    /root/.cache \
    /root/.local/share/pnpm/store \
    /tmp/*

FROM base AS runner
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=builder --chown=node:node /app /app
# LOW-01: Run all runtime services as unprivileged non-root user
USER node
EXPOSE 3000 3001 4000
