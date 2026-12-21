# Client de Babylon: compila la SPA y la sirve con Caddy, que además hace de entrada HTTPS y reenvía /api a la API.
# Se construye en GitHub Actions (.github/workflows/imagenes.yml). Contexto de construcción: esta carpeta (client/).

FROM node:24-slim AS build
RUN npm install -g pnpm@11.24.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
# Vacío a propósito: el client y la API comparten dominio, así que los pedidos van al mismo origen (/api/...).
ARG VITE_API_URL=""
ENV VITE_API_URL=$VITE_API_URL
RUN pnpm build

FROM caddy:2-alpine
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
