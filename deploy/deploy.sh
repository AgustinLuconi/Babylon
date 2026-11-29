#!/usr/bin/env bash
# Despliegue manual de una versión nueva. Uso:   ./deploy.sh sha-1a2b3c4      (la etiqueta de la imagen en GitHub)
#                                                ./deploy.sh                  (vuelve a aplicar la TAG que ya está en .env)
# Orden: respalda la base -> baja las imágenes -> aplica migraciones -> reinicia -> verifica -> limpia imágenes viejas.
# Nunca se actualiza solo: lo corre una persona, a propósito.
set -euo pipefail
cd "$(dirname "$0")"

if docker info >/dev/null 2>&1; then D=(docker); else D=(sudo docker); fi

[ -f .env ] || { echo "Falta deploy/.env (copiarlo de .env.example)." >&2; exit 1; }
[ -f api.env ] || { echo "Falta deploy/api.env (copiarlo de api.env.example)." >&2; exit 1; }

TAG_ANTERIOR="$(grep -E '^TAG=' .env | cut -d= -f2- || true)"
if [ "${1:-}" != "" ]; then
  NUEVA="$1"
  if ! [[ "$NUEVA" =~ ^[A-Za-z0-9._-]+$ ]]; then echo "Etiqueta inválida: $NUEVA" >&2; exit 1; fi
  if [ "$NUEVA" != "$TAG_ANTERIOR" ]; then
    echo "$TAG_ANTERIOR" > .tag-anterior
    sed -i "s|^TAG=.*|TAG=$NUEVA|" .env
  fi
fi
TAG_NUEVA="$(grep -E '^TAG=' .env | cut -d= -f2-)"
echo "==> Versión: ${TAG_ANTERIOR:-ninguna} -> $TAG_NUEVA"

echo "==> 1/6 Respaldo de la base"
if "${D[@]}" compose ps --status running --services 2>/dev/null | grep -qx postgres; then
  ./respaldar.sh
else
  echo "    (la base todavía no está corriendo: primer despliegue, no hay nada que respaldar)"
fi

echo "==> 2/6 Descargando imágenes"
"${D[@]}" compose pull

echo "==> 3/6 Base de datos"
"${D[@]}" compose up -d --wait postgres

echo "==> 4/6 Migraciones"
"${D[@]}" compose run --rm --no-deps api node_modules/.bin/prisma migrate deploy

echo "==> 5/6 Reiniciando"
"${D[@]}" compose up -d --wait

echo "==> 6/6 Limpiando imágenes sin uso"
# Solo imágenes: NUNCA "docker system prune --volumes" (borraría la base de datos).
"${D[@]}" image prune -f >/dev/null

"${D[@]}" compose ps
echo
echo "Listo: $TAG_NUEVA."
if [ -f .tag-anterior ]; then
  echo "Para volver a la versión anterior:  ./deploy.sh $(cat .tag-anterior)"
  echo "(Ojo: volver el código atrás NO deshace una migración de la base; si la versión nueva migró,"
  echo " la anterior puede no funcionar. El respaldo previo está en ~/respaldos.)"
fi
