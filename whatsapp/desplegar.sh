#!/usr/bin/env bash
# Actualiza y despliega las funciones de WhatsApp. Con "plantillas" también manda a Meta las plantillas que falten.
# Uso en Cloud Shell (dentro de ~/nexorapos):  git pull -q && bash whatsapp/desplegar.sh plantillas
# "bash desplegar.sh estado" solo muestra cómo van las plantillas en Meta (no despliega nada).
set -e
cd "$(dirname "$0")"
git pull -q || true
git log --oneline -1
if [ "$1" = "estado" ]; then
  cd functions
  export YC_API_KEY="$(npx -y firebase-tools@latest functions:secrets:access YC_API_KEY --project nexora-pos-4bc3b 2>/dev/null)"
  node scripts/plantillas.mjs estado
  exit 0
fi
if [ "$1" = "webhook" ]; then   # revisa que YCloud le avise al asistente cuando el salón contesta a mano (y lo arregla si falta)
  cd functions
  export YC_API_KEY="$(npx -y firebase-tools@latest functions:secrets:access YC_API_KEY --project nexora-pos-4bc3b 2>/dev/null)"
  node scripts/webhook-ycloud.mjs
  exit 0
fi
if [ "$1" = "ecos" ]; then   # lo que el salón escribió a mano desde el celular (cada uno calla al asistente en ese chat)
  gcloud logging read 'resource.labels.service_name="whatsappyc" AND jsonPayload.message=~"^(Eco del salón|Mensaje del salón)"' --project nexora-pos-4bc3b --freshness=${2:-24h} --limit=50 --format='value(timestamp.date("%d/%m %H:%M",tz=America/Bogota),jsonPayload.message,jsonPayload.tel,jsonPayload.tipo,jsonPayload.largo)' | tac
  exit 0
fi
if [ "$1" = "clave-ia" ]; then   # guarda la clave de Gemini (la pega quien la sacó; no se ve en pantalla)
  echo; echo ">> Pega la clave de Gemini y presiona Enter (no se ve mientras la pegas):"
  npx -y firebase-tools@latest functions:secrets:set GEMINI_API_KEY --project nexora-pos-4bc3b
  exit 0
fi
if [ "$1" = "registros" ]; then   # lo que escribieron las clientas hoy y qué entendió la IA
  gcloud logging read 'resource.labels.service_name="whatsappyc" AND jsonPayload.message=~"^IA"' --project nexora-pos-4bc3b --freshness=${2:-10h} --limit=80 --format='value(timestamp.date("%H:%M",tz=America/Bogota),jsonPayload.message,jsonPayload.texto,jsonPayload.intencion,jsonPayload.servicios,jsonPayload.grupo)' | tac
  exit 0
fi
if [ "$1" = "simular" ]; then   # conversaciones de prueba con los datos reales (no escribe nada ni manda mensajes)
  cd functions
  (npm ci --silent >/dev/null 2>&1 || true)
  export GEMINI_API_KEY="$(npx -y firebase-tools@latest functions:secrets:access GEMINI_API_KEY --project nexora-pos-4bc3b 2>/dev/null)"
  export GOOGLE_CLOUD_PROJECT=nexora-pos-4bc3b
  shift; node scripts/simular.mjs "$@"
  exit 0
fi
if [ "$1" = "probar-ia" ]; then  # prueba la clave con unas frases
  cd functions
  export GEMINI_API_KEY="$(npx -y firebase-tools@latest functions:secrets:access GEMINI_API_KEY --project nexora-pos-4bc3b 2>/dev/null)"
  node scripts/probar-ia.mjs
  exit 0
fi
(cd functions && npm ci --silent >/dev/null 2>&1 || true)
npx -y firebase-tools@latest deploy --only functions --project nexora-pos-4bc3b --non-interactive 2>&1 | tail -14
# que YCloud le siga avisando al asistente cuando el salón contesta a mano (si falta el evento, lo agrega)
(cd functions && YC_API_KEY="$(npx -y firebase-tools@latest functions:secrets:access YC_API_KEY --project nexora-pos-4bc3b 2>/dev/null)" node scripts/webhook-ycloud.mjs) || echo "No pude revisar el webhook de YCloud; prueba: bash whatsapp/desplegar.sh webhook"
if [ "$1" = "plantillas" ]; then
  cd functions
  export YC_API_KEY="$(npx -y firebase-tools@latest functions:secrets:access YC_API_KEY --project nexora-pos-4bc3b 2>/dev/null)"
  node scripts/plantillas.mjs crear
fi
