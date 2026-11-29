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

# El docker-compose.yml del servidor es una copia a mano: las imágenes nuevas pueden esperar variables o servicios que la copia
# vieja no trae (así se cayó el sitio una vez: Caddy sin DOMINIO_RAIZ). Antes de tocar nada se lo compara con el del repositorio
# público en el commit de la etiqueta (sha-1a2b3c4 -> 1a2b3c4). Si difiere, se detiene; si no se puede comprobar, avisa y sigue.
# Para saltear la comprobación a propósito:  OMITIR_COMPARACION=1 ./deploy.sh sha-xxxxxxx
comprobar_compose() {
  local etiqueta="$1" commit tmp
  [[ "$etiqueta" =~ ^sha-([0-9a-f]{7,40})$ ]] || { echo "    (la etiqueta no es de un commit: no se compara el compose)"; return 0; }
  commit="${BASH_REMATCH[1]}"; tmp="$(mktemp)"
  if ! curl -fsS -m 20 "https://raw.githubusercontent.com/AgustinLuconi/Babylon/$commit/deploy/docker-compose.yml" -o "$tmp" 2>/dev/null; then
    echo "AVISO: no pude bajar el compose del repositorio para compararlo; sigo sin comprobar." >&2; rm -f "$tmp"; return 0
  fi
  if diff -u docker-compose.yml "$tmp" >/dev/null; then echo "==> docker-compose.yml del servidor igual al del repositorio"; rm -f "$tmp"; return 0; fi
  echo "ALTO: el docker-compose.yml de este servidor no coincide con el del repositorio en $etiqueta. Diferencias" >&2
  echo "      (- servidor, + repositorio):" >&2
  diff -u docker-compose.yml "$tmp" >&2 || true
  echo "      Copiá el del repositorio (deploy/docker-compose.yml) y volvé a correr, o salteá a propósito con OMITIR_COMPARACION=1." >&2
  rm -f "$tmp"; exit 1
}
if [ "${OMITIR_COMPARACION:-}" != "1" ]; then comprobar_compose "${1:-$TAG_ANTERIOR}"; fi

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
