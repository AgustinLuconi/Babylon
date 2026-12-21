# API de Babylon. Se construye en GitHub Actions (.github/workflows/imagenes.yml) y el servidor solo la descarga.
# Contexto de construcción: esta carpeta (server/).

# --- Base: Node 24 (Debian "slim", no Alpine: bcrypt y los binarios de Prisma son nativos y en glibc no dan problemas)
# con la misma versión de pnpm que fija package.json y OpenSSL, que Prisma necesita para elegir su motor de consultas.
FROM node:24-slim AS base
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/* \
 && npm install -g pnpm@11.24.0
WORKDIR /app

# --- Dependencias de producción + cliente de Prisma. Esta etapa solo depende de package.json, del lockfile y del schema:
# mientras no cambien, su resultado (la capa más pesada de la imagen) es idéntico y el servidor no lo vuelve a descargar.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile --prod
COPY prisma ./prisma
RUN pnpm exec prisma generate

# --- Compilación: necesita las dependencias de desarrollo (TypeScript) y el cliente generado para tipar; solo aporta dist/.
FROM base AS build
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY prisma ./prisma
RUN pnpm exec prisma generate
COPY tsconfig.json ./
COPY src ./src
RUN pnpm build

# --- Imagen final: Node + OpenSSL, sin pnpm, sin compilador y sin el código fuente.
FROM node:24-slim AS final
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl \
 && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=deps --chown=node:node /app/prisma ./prisma
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
# Carpeta de los archivos subidos (documentos de los alumnos). Un volumen nuevo de Docker toma el dueño de esta carpeta de la imagen:
# sin esto quedaría de root y la API (usuario node) no podría escribir.
RUN mkdir -p /app/archivos && chown node:node /app/archivos
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
