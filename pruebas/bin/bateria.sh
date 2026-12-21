# Batería de verificación. Uso:
#   bash pruebas/bin/bateria.sh                          todo (la verificación final: ~15 minutos)
#   bash pruebas/bin/bateria.sh --cambios                solo lo que corresponde a lo que cambió (sin commitear)
#   bash pruebas/bin/bateria.sh --cambios --desde main   ...contra otra rama o commit (también lo ya commiteado)
#   bash pruebas/bin/bateria.sh --cambios --archivos a b ...como si hubieran cambiado esos archivos
#   bash pruebas/bin/bateria.sh --cambios --ver          solo muestra qué correría, sin correr nada
#   bash pruebas/bin/bateria.sh _niveles-http e2e-niveles   solo esas pruebas, por nombre
# Con --cambios, cada archivo cambiado activa unas áreas (por su carpeta) y se corren las pruebas que declaran cubrirlas en su
# primera línea (`// cubre: …`); lo compartido o desconocido corre todo. Ver pruebas/bin/seleccion.mjs y pruebas/README.md.
# La compilación y las pruebas puras del servidor se corren siempre; la del client, si cambió algo del client. Para un log:
#   bash pruebas/bin/bateria.sh --cambios > /tmp/bateria.log 2>&1
S="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"

MODO=todo; VER=0; ARGS_SEL=(); NOMBRES=()
while [ $# -gt 0 ]; do
  case "$1" in
    --cambios) MODO=cambios ;;
    --ver) VER=1 ;;
    --desde) ARGS_SEL+=(--desde "$2"); shift ;;
    --archivos) ARGS_SEL+=(--archivos); shift; while [ $# -gt 0 ] && [[ "$1" != --* ]]; do ARGS_SEL+=("$1"); shift; done; continue ;;
    --*) echo "Argumento desconocido: $1" >&2; exit 2 ;;
    *) NOMBRES+=("$1"); MODO=nombres ;;
  esac
  shift
done
cd "$RAIZ/server"
source ~/.nvm/nvm.sh >/dev/null && nvm use >/dev/null
# Las pruebas nunca usan las credenciales reales de YCloud que pueda tener server/.env: dotenv no pisa una variable ya definida
# (aunque esté vacía), así que todo lo que se lance desde acá arranca "sin conectar" salvo la API de :4001, que pone las suyas falsas.
# Telegram igual: sin token ni modo el bot no habla con nadie; el nombre de bot es de mentira para poder pedir enlaces.
export YCLOUD_API_KEY= YCLOUD_NUMERO_REMITENTE= YCLOUD_WEBHOOK_SECRET= WHATSAPP_ENTORNO= WHATSAPP_SOLO_A= WHATSAPP_EN_PAUSA=no LLM_MODE=fake AGENTE_LIMITE_POR_CUENTA=40 AGENTE_VENTANA_MINUTOS=10 AGENTE_TOKENS_POR_MINUTO=1000000 LLM_API_KEY= LLM_FALLBACK_ORDEN= GROQ_API_KEY= GROQ_MODEL= GEMINI_API_KEY= GEMINI_MODEL= OPENROUTER_API_KEY= OPENROUTER_MODEL= ZAI_API_KEY= ZAI_MODEL= TELEGRAM_BOT_TOKEN= TELEGRAM_MODO= TELEGRAM_WEBHOOK_SECRET= TELEGRAM_IGNORAR_FRANJA= TELEGRAM_URL_APP= TELEGRAM_BOT_USUARIO=PruebaBabylonBot ARCHIVOS_DIR=/tmp/babylon-archivos-pruebas

# Qué pruebas se corren: SEL_MODO = todo | seleccion | nada; SELECCION = los nombres elegidos, uno por línea.
SEL_MODO=todo; CLIENTE=si; SELECCION=""
case "$MODO" in
  cambios)
    node "$S"/seleccionar-pruebas.mjs "${ARGS_SEL[@]}" || exit 1
    salida=$(node "$S"/seleccionar-pruebas.mjs --maquina "${ARGS_SEL[@]}") || exit 1
    SEL_MODO=$(sed -n 's/^MODO=//p' <<<"$salida"); CLIENTE=$(sed -n 's/^CLIENTE=//p' <<<"$salida"); SELECCION=$(sed -n 's/^PRUEBA=//p' <<<"$salida")
    echo ;;
  nombres)
    for n in "${NOMBRES[@]}"; do
      [ -f "$RAIZ/server/scripts/$n.ts" ] || [ -f "$RAIZ/pruebas/recorridos/$n.js" ] || { echo "No existe la prueba: $n" >&2; exit 2; }
    done
    SEL_MODO=seleccion; SELECCION=$(printf '%s\n' "${NOMBRES[@]}"); CLIENTE=si ;;
esac
[ "$VER" = 1 ] && { [ "$MODO" = cambios ] || { echo "Pruebas elegidas (${MODO}): ${SELECCION:-todas}" | tr '\n' ' '; echo; }; exit 0; }
quiero() { [ "$SEL_MODO" = todo ] || { [ "$SEL_MODO" = seleccion ] && grep -qx -- "$1" <<<"$SELECCION"; }; }
hay_recorridos() { [ "$SEL_MODO" = todo ] || { [ "$SEL_MODO" = seleccion ] && grep -q '^e2e-' <<<"$SELECCION"; }; }

crear() { pnpm exec tsx scripts/_mundo-avisos.ts crear --sin-cuotas >/dev/null; }
# Corre una prueba y resume su resultado en una línea. Si la prueba se cae (código de salida distinto de 0) lo dice como ERROR:
# `chequear.py` solo cuenta las comprobaciones que llegaron a imprimirse y mostraría "0 mal" aunque la prueba no haya terminado.
correr() {
  local nombre="$1"; shift
  local salida; salida=$(mktemp)
  "$@" > "$salida" 2>&1; local rc=$?
  if [ $rc -ne 0 ]; then echo "== $nombre: ERROR (salió con código $rc): $(tail -3 "$salida" | tr '\n' ' ' | cut -c1-300)"
  else echo "== $nombre: $(python3 "$S"/chequear.py < "$salida" | tail -3)"; fi
  rm -f "$salida"
}

echo "== server typecheck+build+test: $(pnpm typecheck >/dev/null && pnpm build >/dev/null && pnpm test 2>&1 | grep -E '^ℹ (pass|fail)' | tr '\n' ' ')"
if [ "$CLIENTE" = si ]; then
echo "== client typecheck+build: $(cd ../client && pnpm typecheck >/dev/null && pnpm build >/dev/null 2>&1 && echo ok || echo FALLA) / lint: $(cd ../client && pnpm lint 2>&1 | grep problems)"
fi
for s in _autoria _cambios-destinatarios _cambios-difusion _cambios-claves _cambios-mensajes _cambios-programador _autor-observacion _chat-repo _chat-servicio _chat-editar _avisos-chat _suscripciones _visto _canal _tablero _reconciliar _faltantes _criterios _avisos-servicio _lector-sse _resolver-lote _preferencia-bloqueo _historial-cursor _descuento-avisos _descuento-revision _ciclo-bloqueo _ciclo-guarda _ciclo-inscribir _ciclo-guardas-servicios _pase-de-anio _aviso-ciclo-por-cerrar _pase-de-anio-detalles _pase-de-anio-alertas _automatizacion-bloqueos _ciclo-carrera-inscribir _categoria-pase _automatizacion-reglas _automatizacion-servicio _automatizacion-avisos _automatizacion-reglas-extra _automatizacion-avisos-extra _ciclo-calendario-datos _ciclo-calendario-servicio _ciclo-calendario-asistencia _cuota-calendario _asistencia-sin-clases-datos _asistencia-sin-clases _whatsapp-repo _whatsapp-encolar _whatsapp-enviar _whatsapp-ycloud _whatsapp-pausa _acciones _telegram _telegram-avisos _telegram-asistente _agente _depuracion _dispositivo _menores _sesion-repo _uso; do quiero "$s" || continue; correr "$s" timeout 170 pnpm exec tsx scripts/$s.ts; done
for s in _3d-validacion-http _3d-parcial _3d-responsable _3d-incompletos _3d-menores _notas-numericas _sin-correo _cuentas-crear _cuentas-editar _cuentas-revision _cuentas-menores _chat-editar-http _cambios-publicados _cambios-privacidad _nomina-activos _chat-en-vivo _tiempo-real _carrera-login _descuento-hermanos _ciclo-bloqueado _nomina-inscripciones _historial-cursos _automatizacion-http _asistencia-justificada _asistencia-sin-clases-http _niveles-cursos _niveles-http _documentos-archivos _agente-http _telegram-http; do quiero "$s" || continue; "$S"/api.sh start; correr "$s" timeout 170 pnpm exec tsx scripts/$s.ts; done
# WhatsApp con credenciales FALSAS de YCloud (sin números de prueba: nunca llama a YCloud) y el secreto del webhook: necesitan una API aparte (:4001) y la
# bajan por PID al terminar. Arrancar con credenciales fija whatsappActivadoDesde: se deja otra vez en null.
if quiero _whatsapp-http || quiero _whatsapp-webhook-http; then
  (PORT=4001 YCLOUD_API_KEY=CLAVE-SECRETA-FALSA YCLOUD_NUMERO_REMITENTE=+5493584000000 WHATSAPP_ENTORNO=prueba YCLOUD_WEBHOOK_SECRET=whsec_prueba nohup node --import tsx src/server.ts > /tmp/babylon-api-whatsapp.log 2>&1 & echo $! > /tmp/babylon-api-whatsapp.pid)
  for i in $(seq 1 60); do curl -s -o /dev/null localhost:4001/api/auth/yo && break; sleep 0.5; done
  for s in _whatsapp-http _whatsapp-webhook-http; do quiero "$s" || continue; correr "$s" env API_URL=http://localhost:4001 timeout 170 pnpm exec tsx scripts/$s.ts; done
  kill $(cat /tmp/babylon-api-whatsapp.pid) 2>/dev/null; rm -f /tmp/babylon-api-whatsapp.pid
  docker exec babylon-postgres psql -U babylon -d babylon -tAc "update \"Configuracion\" set \"whatsappActivadoDesde\"=null, \"whatsappSinSaldoDesde\"=null" >/dev/null
fi
if quiero _sesiones; then
  ESTADO_P6=$(docker exec babylon-postgres psql -U babylon -d babylon -tAc "select estado from \"Usuario\" where email='p6@prueba.babylon.test'")
  docker exec babylon-postgres psql -U babylon -d babylon -tAc "update \"Usuario\" set estado='activo' where email='p6@prueba.babylon.test'" >/dev/null
  "$S"/api.sh start; correr _sesiones timeout 170 pnpm exec tsx scripts/_sesiones.ts
  docker exec babylon-postgres psql -U babylon -d babylon -tAc "update \"Usuario\" set estado='$ESTADO_P6' where email='p6@prueba.babylon.test'" >/dev/null
fi
if quiero _version; then correr _version timeout 170 pnpm exec tsx scripts/_version.ts; fi
if hay_recorridos; then
  "$S"/api.sh start; "$S"/client.sh start
  for f in "$S"/../recorridos/e2e-*.js; do e=$(basename "$f" .js); quiero "$e" || continue; pnpm exec tsx scripts/_mundo-avisos.ts borrar >/dev/null; crear; lim=$(head -5 "$f" | sed -n 's#^// tiempo-maximo: \([0-9][0-9]*\)$#\1#p'); correr "$e" timeout "${lim:-280}" bash "$S"/e2e.sh "$f"; "$S"/api.sh start; done
fi
pnpm exec tsx scripts/_mundo-avisos.ts borrar >/dev/null && pnpm exec tsx scripts/_mundo-avisos.ts sincronizar >/dev/null
docker exec babylon-postgres psql -U babylon -d babylon -tAc "update \"Configuracion\" set \"valorCuota\"=null, \"whatsappActivadoDesde\"=null" >/dev/null
echo "== BASE: padres reales/alumnos reales/prueba-tmp/valorCuota/p6: $(docker exec babylon-postgres psql -U babylon -d babylon -tAc "select (select count(*) from \"Padre\" where id not like 'prueba-%') || '/' || (select count(*) from \"Alumno\" where id not like 'prueba-%') || '/' || (select count(*) from \"Alumno\" where id like 'prueba-tmp%') || '/' || coalesce((select \"valorCuota\"::text from \"Configuracion\"),'null') || '/' || (select estado from \"Usuario\" where email='p6@prueba.babylon.test')")"
"$S"/api.sh stop; "$S"/client.sh stop
echo terminado

