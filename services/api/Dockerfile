# Stage 1: Install production dependencies
FROM node:24.20.0-alpine3.24 AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Stage 2: Final minimal runtime image
FROM node:24.20.0-alpine3.24 AS runner
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
ARG GIT_COMMIT=unknown
ARG BUILD_TIME=unknown
ARG GITHUB_USER=unknown

ENV NODE_ENV=production \
    GIT_COMMIT=$GIT_COMMIT \
    BUILD_TIME=$BUILD_TIME \
    GITHUB_USER=$GITHUB_USER

# Copy only production dependencies and application source
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src
COPY migrations ./migrations

# Run as non-root user (built-in 'node' user in node:alpine)
USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "-c", "node src/migrate.js && node src/index.js"]
