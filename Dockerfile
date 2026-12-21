FROM node:22-alpine AS base
WORKDIR /app
COPY package*.json ./
COPY scripts/normalize-npm-lock-registry.cjs ./scripts/normalize-npm-lock-registry.cjs

FROM base AS build
RUN node scripts/normalize-npm-lock-registry.cjs && npm ci --no-audit --no-fund
COPY . .
RUN node scripts/normalize-npm-lock-registry.cjs \
    && npx prisma generate \
    && npm run build \
    && npm prune --omit=dev

FROM node:22-alpine AS production
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/public ./public
COPY --from=build /app/scripts/initialize-production.cjs ./scripts/initialize-production.cjs
COPY --from=build /app/scripts/bootstrap-platform-admin-prod.cjs ./scripts/bootstrap-platform-admin-prod.cjs
COPY package*.json ./
EXPOSE 3000
USER node
CMD ["node", "dist/main"]
