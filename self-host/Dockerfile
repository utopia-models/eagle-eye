# Eagle Eye server + UI in one image. Built by docker-compose.yml from the repo root (context ..).
FROM node:24-slim
ENV NODE_ENV=production NPM_CONFIG_UPDATE_NOTIFIER=false
WORKDIR /app/server
COPY eagle/server/package.json eagle/server/package-lock.json ./
# tsx (a devDependency) runs the TypeScript sources directly, so the full install is kept
RUN npm ci --include=dev --no-audit --no-fund && npm cache clean --force
COPY eagle/server/ ./
COPY eagle/ui/static/ /app/ui/static/
COPY self-host/entrypoint.sh /usr/local/bin/eagle-entrypoint
RUN chmod +x /usr/local/bin/eagle-entrypoint && mkdir -p /data /kit && chown -R node:node /data
USER node
EXPOSE 8798
ENTRYPOINT ["eagle-entrypoint"]
