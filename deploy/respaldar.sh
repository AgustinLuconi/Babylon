#!/usr/bin/env bash
# Respaldo de la base de Babylon: un pg_dump en formato comprimido (se restaura con pg_restore) en la carpeta respaldos de quien tiene el servidor
# (la que queda dos niveles arriba de deploy/: ~/babylon/deploy -> ~/respaldos), corra quien corra el script, con o sin sudo.
# Se conservan los de los últimos 14 días. Lo llama deploy.sh antes de cada actualización y se puede programar con cron.
# Esto es un respaldo EN EL MISMO servidor: no reemplaza una copia afuera (ver docs/despliegue.md).
set -euo pipefail
cd "$(dirname "$0")"

if docker info >/dev/null 2>&1; then D=(docker); else D=(sudo docker); fi

# Fija a propósito: con sudo $HOME es /root y el respaldo iría a parar a otra carpeta.
DESTINO="${RESPALDOS:-$(cd ../.. && pwd)/respaldos}"
mkdir -p "$DESTINO"
chmod 700 "$DESTINO"
ARCHIVO="$DESTINO/babylon-$(date +%Y-%m-%d-%H%M%S).dump"

# -T: sin terminal (la salida va a un archivo). Si pg_dump falla, no se deja un archivo a medias.
if ! "${D[@]}" compose exec -T postgres pg_dump -U babylon -Fc babylon > "$ARCHIVO"; then
  rm -f "$ARCHIVO"
  echo "ERROR: no se pudo respaldar la base." >&2
  exit 1
fi
if [ ! -s "$ARCHIVO" ]; then
  rm -f "$ARCHIVO"
  echo "ERROR: el respaldo salió vacío." >&2
  exit 1
fi
chmod 600 "$ARCHIVO"
# Con sudo el archivo nacería de root: se lo deja del dueño de la carpeta (es quien lo va a leer y copiar).
if [ "$(id -u)" = 0 ]; then chown --reference="$DESTINO" "$ARCHIVO"; fi

# FreeLLMAPI (asistente de IA): su carpeta de datos (claves de proveedores cifradas, perfiles). Sirve solo junto con
# FREELLMAPI_ENCRYPTION_KEY de deploy/.env. Si el contenedor no corre, se saltea sin fallar: perderlo solo obliga a recargar las claves.
if [ -n "$("${D[@]}" compose ps -q freellmapi 2>/dev/null)" ]; then
  IA="$DESTINO/freellmapi-$(date +%Y-%m-%d-%H%M%S).tar"
  if "${D[@]}" compose cp freellmapi:/app/server/data - > "$IA" 2>/dev/null && [ -s "$IA" ]; then
    chmod 600 "$IA"
    if [ "$(id -u)" = 0 ]; then chown --reference="$DESTINO" "$IA"; fi
    echo "Respaldo de FreeLLMAPI: $IA"
  else
    rm -f "$IA"
    echo "AVISO: no se pudo respaldar FreeLLMAPI (la base sí quedó respaldada)." >&2
  fi
fi

find "$DESTINO" -name 'babylon-*.dump' -mtime +14 -delete
find "$DESTINO" -name 'freellmapi-*.tar' -mtime +14 -delete
echo "Respaldo listo: $ARCHIVO ($(du -h "$ARCHIVO" | cut -f1))"
