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

# Archivos subidos (volumen archivos_data): se usa la imagen de la API, que anda aunque el contenedor esté detenido.
ARCHIVOS="$DESTINO/babylon-archivos-$(date +%Y-%m-%d-%H%M%S).tar.gz"
# Una imagen anterior a la subida de documentos no tiene /app/archivos (sale con 3): no hay nada que respaldar y
# el despliegue sigue (deploy.sh llama a este script antes de bajar la imagen nueva, también al volver atrás).
set +e
"${D[@]}" compose run --rm --no-deps -T --entrypoint sh api -c '[ -d /app/archivos ] || exit 3; tar -czf - -C /app/archivos .' > "$ARCHIVOS"
CODIGO=$?
set -e
if [ "$CODIGO" = 3 ]; then
  rm -f "$ARCHIVOS"
  ARCHIVOS=""
  echo "Aviso: esta versión de la API no guarda archivos subidos; no hay archivos que respaldar."
elif [ "$CODIGO" != 0 ]; then
  rm -f "$ARCHIVOS"
  echo "ERROR: no se pudieron respaldar los archivos subidos." >&2
  exit 1
else
  chmod 600 "$ARCHIVOS"
fi

# Con sudo los archivos nacerían de root: se los deja del dueño de la carpeta (es quien los va a leer y copiar).
if [ "$(id -u)" = 0 ]; then chown --reference="$DESTINO" "$ARCHIVO" ${ARCHIVOS:+"$ARCHIVOS"}; fi

find "$DESTINO" -name 'babylon-*.dump' -mtime +14 -delete
find "$DESTINO" -name 'babylon-archivos-*.tar.gz' -mtime +14 -delete
if [ -n "$ARCHIVOS" ]; then
  echo "Respaldo listo: $ARCHIVO ($(du -h "$ARCHIVO" | cut -f1)) y $ARCHIVOS ($(du -h "$ARCHIVOS" | cut -f1))"
else
  echo "Respaldo listo: $ARCHIVO ($(du -h "$ARCHIVO" | cut -f1))"
fi
