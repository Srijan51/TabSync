FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Provide build-time placeholders for Next.js static prerendering only;
# real runtime credentials are injected via env_file / environment at container boot.
ENV DATABASE_URL=postgresql://build:build@localhost:5432/tabsync
ENV OWNER_SESSION_SECRET=build-only-placeholder-secret-at-least-32-chars
ENV MAGIC_LINK_ENCRYPTION_KEY=0000000000000000000000000000000000000000000000000000000000000000
ENV NEXT_PUBLIC_APP_URL=http://localhost:3000

RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV HOSTNAME=0.0.0.0
ENV PORT=3000

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/package-lock.json ./package-lock.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/src ./src
COPY --from=builder /app/next.config.ts ./next.config.ts
COPY --from=builder /app/drizzle.config.ts ./drizzle.config.ts
COPY --from=builder /app/tsconfig.json ./tsconfig.json

EXPOSE 3000

ENTRYPOINT ["node", "scripts/docker-entrypoint.mjs"]
CMD ["npx", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
