# BizFinder backend: REST API and background worker (one image, several commands).
#
# Build from the repository root (the API uses the shared workspace and the lockfile):
#   docker build -f backend/Dockerfile -t bizfinder-backend .
#
# Run:
#   API       docker run -p 4000:4000 --env-file backend/.env.production bizfinder-backend
#   worker    docker run --env-file backend/.env.production bizfinder-backend node dist/worker.js
#   migrate   docker run --env-file backend/.env.production bizfinder-backend node dist/migrate.js
#   data      ... node dist/load-geography.js && node dist/seed.js && node dist/import-osm.js

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace backend --include-workspace-root=false --no-audit --no-fund

FROM deps AS build
COPY shared shared
COPY backend backend
RUN npm run build --workspace backend

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --omit=dev --workspace backend --include-workspace-root=false --no-audit --no-fund && npm cache clean --force

WORKDIR /app/backend
COPY --from=build /app/backend/dist ./dist
COPY backend/src/database/migrations ./src/database/migrations
# Uploaded files, error reports and downloaded datasets. Mount volumes here in production.
RUN mkdir -p storage data && chown -R node:node storage data
USER node

EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
