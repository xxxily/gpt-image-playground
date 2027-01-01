FROM node:22-bookworm-slim AS deps
WORKDIR /app
COPY package*.json ./
RUN npm ci

FROM deps AS build
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production \
    HOST=127.0.0.1 \
    TASK_SERVICE_PORT=8787 \
    TASK_SERVICE_ASSET_ROOT_DIR=/app/data/assets
RUN groupadd --system --gid 1001 tasksvc \
    && useradd --system --uid 1001 --gid tasksvc --home-dir /app --shell /usr/sbin/nologin tasksvc \
    && mkdir -p /app/data/assets \
    && chown -R tasksvc:tasksvc /app/data
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
USER tasksvc
EXPOSE 8787
CMD ["node", "dist/index.js"]
