# Imagem para api e worker. Uso: docker build -f docker/node.Dockerfile --build-arg APP=api .
FROM node:22-alpine AS base
RUN corepack enable
WORKDIR /repo

FROM base AS build
ARG APP
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm turbo run build --filter=@citfood/${APP}...
RUN pnpm --filter=@citfood/${APP} deploy --prod --legacy /out

FROM node:22-alpine AS run
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4000
# api: node dist/server.js (padrão) · worker: sobrescreva com node dist/index.js
CMD ["node", "dist/server.js"]
