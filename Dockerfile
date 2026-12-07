# QTMCoin Explorer frontend (Next.js standalone build).
# NEXT_PUBLIC_* values are inlined at build time, so pass them as build args.

FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS build
WORKDIR /app
ARG NEXT_PUBLIC_DEFAULT_NETWORK=local
ARG NEXT_PUBLIC_RPC_URL=ws://127.0.0.1:9944
ARG NEXT_PUBLIC_INDEXER_URL=http://127.0.0.1:4000
ARG NEXT_PUBLIC_MAINNET_RPC_URL
ARG NEXT_PUBLIC_MAINNET_INDEXER_URL
ARG NEXT_PUBLIC_TESTNET_RPC_URL
ARG NEXT_PUBLIC_TESTNET_INDEXER_URL
ARG NEXT_PUBLIC_SITE_URL=http://localhost:3000
ARG NEXT_PUBLIC_TOKEN_SYMBOL
ENV NEXT_TELEMETRY_DISABLED=1
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
