# Stage 1: Build static frontend assets
FROM node:20.18-alpine3.20 AS builder
WORKDIR /app
COPY package.json build.js ./
COPY src ./src
RUN npm run build

# Stage 2: Serve static files + reverse proxy with unprivileged Nginx (non-root)
FROM nginxinc/nginx-unprivileged:1.27-alpine3.20 AS runner

# Remove default site and copy built assets + custom nginx config
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
