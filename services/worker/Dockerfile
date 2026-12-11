# Stage 1: Install production dependencies
FROM node:24.20.0-alpine3.24 AS runner
RUN apk upgrade --no-cache \
 && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Stage 2: Final minimal runtime image
FROM node:24.20.0-alpine3.24 AS runner
WORKDIR /app
ENV NODE_ENV=production

# Copy only production dependencies and worker source
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY src ./src

# Run as non-root user
USER node

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ps -ef | grep -q '[n]ode src/index.js' || exit 1

CMD ["node", "src/index.js"]
