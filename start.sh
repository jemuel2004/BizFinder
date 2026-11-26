#!/usr/bin/env sh
# BizFinder starter for macOS and Linux.
#   ./start.sh setup | dev | backend | frontend | prod   [--skip-data]
# Uses your own PostgreSQL + PostGIS: set DATABASE_URL in backend/.env.local first
# (or run the whole stack with: docker compose up -d --build).
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null 2>&1 || { echo "Node.js 22.13 or newer is required: https://nodejs.org"; exit 1; }
if [ $# -eq 0 ]; then set -- dev; fi
exec node scripts/start.mjs "$@"
