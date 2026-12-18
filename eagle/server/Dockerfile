# Eagle Eye server image (UTO-19885): the API, the worker and the web app on one port. Apache-2.0.
# Built by eagle/self-host/docker-compose.yml; the database runs in its own postgres:18 container.
FROM node:24-bookworm-slim
WORKDIR /app/server
# tsx runs the TypeScript sources directly (package.json "start"), so the dev dependencies are installed too
COPY server/package.json server/package-lock.json ./
RUN npm ci --include=dev --no-audit --no-fund && npm cache clean --force
COPY server/tsconfig.json ./
COPY server/src ./src
COPY server/migrations ./migrations
COPY server/web ./web
COPY ui/static /app/ui/static
ENV NODE_ENV=production \
    EAGLE_HOST=0.0.0.0 \
    EAGLE_PORT=8798 \
    EAGLE_NO_VAULT=1 \
    TWENTY_DEALS=0
USER node
EXPOSE 8798
HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=12 CMD node -e "fetch('http://127.0.0.1:8798/api/app/signin-options').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node_modules/.bin/tsx", "src/server.ts"]
