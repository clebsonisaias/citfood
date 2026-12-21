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
ARG APP=api
ENV NODE_ENV=production CITFOOD_APP=${APP}
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4000
# APP=api roda dist/server.js; APP=worker roda dist/index.js (dispensa sobrescrever o comando no Coolify)
CMD ["sh", "-c", "if [ \"$CITFOOD_APP\" = worker ]; then exec node dist/index.js; else exec node dist/server.js; fi"]
