FROM node:22-alpine AS deps
WORKDIR /app
RUN apk add --no-cache libc6-compat python3 make g++

COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS builder
COPY . .
ARG NEXT_PUBLIC_IMAGE_STORAGE_MODE
ARG NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY
ARG CLIENT_DIRECT_LINK_PRIORITY
ARG VERCEL
ARG NEXT_PUBLIC_VERCEL_ENV
ARG UMAMI_SCRIPT_URL
ARG UMAMI_WEBSITE_ID
ENV NEXT_PUBLIC_IMAGE_STORAGE_MODE=${NEXT_PUBLIC_IMAGE_STORAGE_MODE}
ENV NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY=${NEXT_PUBLIC_CLIENT_DIRECT_LINK_PRIORITY}
ENV CLIENT_DIRECT_LINK_PRIORITY=${CLIENT_DIRECT_LINK_PRIORITY}
ENV VERCEL=${VERCEL}
ENV NEXT_PUBLIC_VERCEL_ENV=${NEXT_PUBLIC_VERCEL_ENV}
ENV UMAMI_SCRIPT_URL=${UMAMI_SCRIPT_URL}
ENV UMAMI_WEBSITE_ID=${UMAMI_WEBSITE_ID}
ENV NEXT_STANDALONE_BUILD=1
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
RUN apk add --no-cache libc6-compat && \
    addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs && \
    mkdir -p /app/data && \
    chown -R nextjs:nodejs /app

COPY --from=builder --chown=nextjs:nodejs /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
ENV NODE_ENV=production
ENV ADMIN_DATABASE_PATH=/app/data/app.sqlite

CMD ["node", "server.js"]
