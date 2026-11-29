#!/usr/bin/env bash
# Crea el PRIMER administrador de un sistema recién desplegado (la base nace sin ninguna cuenta y el servidor no crea
# usuarios al arrancar). Pide el email, el nombre y la contraseña por teclado: la contraseña no se muestra, no viaja por
# argumentos de línea de comandos (no aparece en `ps`) y no queda en el historial de la terminal.
#
# Solo funciona con la tabla de cuentas VACÍA: cuando ya hay cuentas se niega, así no sirve de puerta trasera. Las demás
# cuentas se crean desde la aplicación (Usuarios).
# Reglas = las de la API: email en minúsculas, contraseña de 8 a 72 bytes que no sea solo espacios, bcrypt con costo 10.
set -euo pipefail
cd "$(dirname "$0")"

if docker info >/dev/null 2>&1; then D=(docker); else D=(sudo docker); fi

"${D[@]}" compose ps --status running --services 2>/dev/null | grep -qx api \
  || { echo "ERROR: la API no está corriendo (primero ./deploy.sh)." >&2; exit 1; }

read -r -p "Email del administrador: " EMAIL
EMAIL="$(printf '%s' "$EMAIL" | tr '[:upper:]' '[:lower:]' | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
# Misma regla que la API (z.email de zod): solo caracteres ASCII, sin punto al inicio ni dos puntos seguidos. Un email que
# acá pasara y la API rechazara dejaría una cuenta que no puede iniciar sesión.
LOCAL="${EMAIL%@*}"; DOMINIO="${EMAIL#*@}"
if ! { [[ "$EMAIL" == *@* ]] \
  && [[ "$LOCAL" =~ ^[A-Za-z0-9_+\'.-]*[A-Za-z0-9_+-]$ ]] && [[ "$LOCAL" != .* ]] && [[ "$LOCAL" != *..* ]] \
  && [[ "$DOMINIO" =~ ^([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$ ]]; }; then
  echo "ERROR: email inválido (solo letras sin tilde ni ñ, números y . _ + - ')." >&2; exit 1
fi

read -r -p "Nombre y apellido: " NOMBRE
NOMBRE="$(printf '%s' "$NOMBRE" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
{ [ -n "$NOMBRE" ] && [ "${#NOMBRE}" -le 60 ]; } || { echo "ERROR: el nombre es obligatorio (hasta 60 caracteres)." >&2; exit 1; }

read -r -s -p "Contraseña (no se muestra): " CLAVE; echo
read -r -s -p "Repetila: " CLAVE2; echo
[ "$CLAVE" = "$CLAVE2" ] || { echo "ERROR: las contraseñas no coinciden." >&2; exit 1; }
[ "$(printf '%s' "$CLAVE" | LC_ALL=C wc -c)" -ge 8 ] || { echo "ERROR: mínimo 8 caracteres." >&2; exit 1; }
[ "$(printf '%s' "$CLAVE" | LC_ALL=C wc -c)" -le 72 ] || { echo "ERROR: máximo 72 bytes." >&2; exit 1; }
[ -n "$(printf '%s' "$CLAVE" | tr -d '[:space:]')" ] || { echo "ERROR: la contraseña no puede ser solo espacios." >&2; exit 1; }

# La contraseña entra por la entrada estándar; el hash se calcula dentro del contenedor de la API (con su propio bcrypt).
HASH="$(printf '%s' "$CLAVE" | "${D[@]}" compose exec -T api node -e \
  'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>process.stdout.write(require("bcrypt").hashSync(s,10)))')"
unset CLAVE CLAVE2
[[ "$HASH" =~ ^\$2[aby]\$10\$ ]] || { echo "ERROR: no se pudo calcular el hash." >&2; exit 1; }

# Valores como variables de psql (:'x' las escapa): ni el email ni el nombre pueden inyectar SQL.
RESULTADO="$("${D[@]}" compose exec -T postgres psql -U babylon -d babylon -v ON_ERROR_STOP=1 \
  -v email="$EMAIL" -v nombre="$NOMBRE" -v hash="$HASH" <<'SQL'
insert into "Usuario" (id, nombre, email, "passwordHash", roles, estado, "fechaCreacion")
select gen_random_uuid()::text, :'nombre', :'email', :'hash', array['admin']::"Rol"[], 'activo', now()
where not exists (select 1 from "Usuario");
SQL
)"

case "$RESULTADO" in
  *"INSERT 0 1"*) echo "Listo: administrador $EMAIL creado. Ya podés iniciar sesión." ;;
  *"INSERT 0 0"*) echo "ERROR: ya existen cuentas; este script solo crea la primera. Usá la pantalla Usuarios." >&2; exit 1 ;;
  *) echo "ERROR inesperado: $RESULTADO" >&2; exit 1 ;;
esac
