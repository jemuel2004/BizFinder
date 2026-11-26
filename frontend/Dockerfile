# BizFinder frontend: Next.js standalone server. It holds no database credentials;
# every page and the browser's /api calls go to the backend at BACKEND_URL.
#
# Build from the repository root:
#   docker build -f frontend/Dockerfile -t bizfinder-frontend .
# Run:
#   docker run -p 3000:3000 -e BACKEND_URL=http://api.internal:4000 bizfinder-frontend

ARG NODE_VERSION=22

FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --workspace frontend --include-workspace-root=false --no-audit --no-fund

FROM deps AS build
# NEXT_PUBLIC_* values are compiled into the browser bundle, so they are build arguments.
ARG NEXT_PUBLIC_MAP_STYLE_LIGHT
ARG NEXT_PUBLIC_MAP_STYLE_DARK
ARG NEXT_PUBLIC_MAP_STYLE_STREETS
ENV NEXT_OUTPUT=standalone NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_MAP_STYLE_LIGHT=${NEXT_PUBLIC_MAP_STYLE_LIGHT} \
    NEXT_PUBLIC_MAP_STYLE_DARK=${NEXT_PUBLIC_MAP_STYLE_DARK} \
    NEXT_PUBLIC_MAP_STYLE_STREETS=${NEXT_PUBLIC_MAP_STYLE_STREETS}
COPY shared shared
COPY frontend frontend
RUN npm run build --workspace frontend

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000 BACKEND_URL=http://backend:4000
WORKDIR /app
# The standalone output mirrors the monorepo layout (server at frontend/server.js).
COPY --from=build --chown=node:node /app/frontend/.next/standalone ./
COPY --from=build --chown=node:node /app/frontend/.next/static ./frontend/.next/static
COPY --from=build --chown=node:node /app/frontend/public ./frontend/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/login').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "frontend/server.js"]
