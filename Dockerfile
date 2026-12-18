FROM node:22-bookworm-slim AS dependencies
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma.config.ts ./
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/src/infrastructure/db/db-url.ts ./apps/api/src/infrastructure/db/db-url.ts
RUN npm ci

FROM dependencies AS build
COPY apps/web ./apps/web
COPY apps/api ./apps/api
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY package.json ./
COPY prisma.config.ts ./
COPY apps/api/prisma ./apps/api/prisma
COPY apps/api/scripts ./apps/api/scripts
COPY apps/api/src ./apps/api/src
USER node
EXPOSE 9000
CMD ["npm", "start"]
