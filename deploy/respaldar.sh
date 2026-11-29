#!/usr/bin/env bash
# Respaldo de la base de Babylon: un pg_dump en formato comprimido (se restaura con pg_restore) en ~/respaldos.
# Se conservan los de los últimos 14 días. Lo llama deploy.sh antes de cada actualización y se puede programar con cron.
# Esto es un respaldo EN EL MISMO servidor: no reemplaza una copia afuera (ver docs/despliegue.md).
set -euo pipefail
cd "$(dirname "$0")"

if docker info >/dev/null 2>&1; then D=(docker); else D=(sudo docker); fi

DESTINO="${RESPALDOS:-$HOME/respaldos}"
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

find "$DESTINO" -name 'babylon-*.dump' -mtime +14 -delete
echo "Respaldo listo: $ARCHIVO ($(du -h "$ARCHIVO" | cut -f1))"
