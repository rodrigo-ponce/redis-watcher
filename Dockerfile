# Etapa 1: construcción del frontend
FROM node:24-slim AS build-frontend

WORKDIR /app/frontend

COPY frontend/package*.json ./
RUN npm ci

COPY frontend/ ./
RUN npm run build

# Etapa 2: dependencias de producción del backend
FROM node:24-slim AS backend-deps

WORKDIR /app/backend

COPY backend/package*.json ./
RUN npm ci --omit=dev

# Etapa 3: imagen final, solo con lo necesario para ejecutar
FROM node:24-slim

ENV NODE_ENV=production \
    PORT=5000 \
    REDIS_CONFIG_PATH=/app/config/redis-config.json

WORKDIR /app/backend

COPY --from=backend-deps /app/backend/node_modules ./node_modules
COPY backend/package.json ./
COPY backend/src ./src
COPY --from=build-frontend /app/frontend/build ./public

# Archivo de configuración de Redis como volumen (opcional si se usa REDIS_URL)
VOLUME ["/app/config"]

# No ejecutar como root
USER node

EXPOSE 5000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["node", "src/app.js"]
