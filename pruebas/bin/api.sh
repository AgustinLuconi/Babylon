#!/usr/bin/env bash
# api.sh start|stop — levanta o baja la API del server en :4000 (un solo proceso, con PID conocido).
RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$RAIZ/server" || exit 1
PIDF=/tmp/babylon-api.pid
parar() { [ -f $PIDF ] && kill $(cat $PIDF) 2>/dev/null; rm -f $PIDF; for i in $(seq 1 20); do ss -ltn 2>/dev/null | grep -q ":4000 " || break; sleep 0.3; done; }
case "$1" in
  stop) parar ;;
  start)
    parar
    # Si otra API (por ejemplo la de desarrollo, con proveedores reales de modelos) ocupa el puerto, las pruebas le hablarían a ella
    # y gastarían cupo y datos reales: no se sigue.
    if ss -ltn 2>/dev/null | grep -q ":4000 "; then echo "api.sh: el puerto 4000 lo ocupa otra API que no es la de las pruebas: detenela antes." >&2; exit 1; fi
    source ~/.nvm/nvm.sh >/dev/null && nvm use >/dev/null
    # Sin las credenciales reales de YCloud de server/.env (ver bateria.sh): la API de pruebas nunca se conecta.
    YCLOUD_API_KEY= YCLOUD_NUMERO_REMITENTE= YCLOUD_WEBHOOK_SECRET= WHATSAPP_ENTORNO= WHATSAPP_SOLO_A= WHATSAPP_EN_PAUSA=no LLM_MODE=fake AGENTE_LIMITE_POR_CUENTA=40 AGENTE_VENTANA_MINUTOS=10 AGENTE_TOKENS_POR_MINUTO=1000000 LLM_API_KEY= LLM_FALLBACK_ORDEN= GROQ_API_KEY= GROQ_MODEL= GEMINI_API_KEY= GEMINI_MODEL= OPENROUTER_API_KEY= OPENROUTER_MODEL= ZAI_API_KEY= ZAI_MODEL= TELEGRAM_BOT_TOKEN= TELEGRAM_MODO= TELEGRAM_WEBHOOK_SECRET= TELEGRAM_IGNORAR_FRANJA= TELEGRAM_URL_APP= TELEGRAM_BOT_USUARIO=PruebaBabylonBot ARCHIVOS_DIR=/tmp/babylon-archivos-pruebas nohup node --import tsx src/server.ts > /tmp/babylon-api.log 2>&1 &
    echo $! > $PIDF
    for i in $(seq 1 60); do curl -s -o /dev/null localhost:4000/api/auth/yo && break; sleep 0.5; done
    ;;
esac
