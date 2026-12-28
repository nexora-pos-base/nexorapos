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
if [ "$1" = "saldo" ]; then   # saldo de la cuenta de YCloud (los mensajes automáticos se pagan de ahí)
  cd functions
  K="$(npx -y firebase-tools@latest functions:secrets:access YC_API_KEY --project nexora-pos-4bc3b 2>/dev/null)"
  echo "Saldo YCloud: $(curl -s -H "X-API-Key: $K" https://api.ycloud.com/v2/balance)"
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
if [ "$1" = "chats" ]; then   # conversaciones recientes (solo lectura): C = clienta, S = salón a mano, A = lo que contestó el asistente
  export TZ=America/Bogota; NID=drZ028x4BYbehCY56axtvyzH9Eq1; H=${2:-24}; DESDE=$(( ($(date +%s) - H*3600) * 1000 )); TOK=$(gcloud auth print-access-token)
  BASE="https://firestore.googleapis.com/v1/projects/nexora-pos-4bc3b/databases/(default)/documents/negocios/$NID"
  curl -s -X POST -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' "$BASE:runQuery" \
    -d "{\"structuredQuery\":{\"from\":[{\"collectionId\":\"waChats\"}],\"where\":{\"fieldFilter\":{\"field\":{\"fieldPath\":\"ult\"},\"op\":\"GREATER_THAN\",\"value\":{\"integerValue\":\"$DESDE\"}}},\"orderBy\":[{\"field\":{\"fieldPath\":\"ult\"},\"direction\":\"DESCENDING\"}],\"limit\":${3:-12}}}" > /tmp/chats.json
  for d in $(jq -r '.[] | select(.document) | .document.fields as $f | ($f.tel.stringValue) + "_" + ($f.dia.stringValue)' /tmp/chats.json); do
    tel=${d%_*}; ses=$(curl -s -H "Authorization: Bearer $TOK" "$BASE/waSesiones/57$tel" | jq -r '.fields // {} | "calla hasta: " + (if .manualHasta then (.manualHasta.integerValue|tonumber/1000|strflocaltime("%d/%m %H:%M")) else "-" end) + " · pidió persona hasta: " + (if .humanoHasta then (.humanoHasta.integerValue|tonumber/1000|strflocaltime("%d/%m %H:%M")) else "-" end)')
    echo; echo "=== ...${tel: -4}  ${d#*_}   ($ses)"
    jq -r --arg d "$d" '.[] | select(.document) | .document.fields | select((.tel.stringValue + "_" + .dia.stringValue) == $d) | .turnos.arrayValue.values[]?.mapValue.fields |
      (.t.integerValue|tonumber/1000|strflocaltime("%H:%M:%S")) + (if .salon then "  S: " + ((.salon.stringValue // "")[0:90]|gsub("\n";" ")) else "  C: " + ((.cliente.stringValue // "")[0:90]|gsub("\n";" ")) end) +
      (((.respuesta.arrayValue.values // []) | length) as $n | if $n > 0 then "\n           A(" + ($n|tostring) + "): " + ((.respuesta.arrayValue.values[0].stringValue // "")[0:80]|gsub("\n";" ")) else "" end)' /tmp/chats.json
  done
  exit 0
fi
if [ "$1" = "citas" ]; then   # citas y ventas de un día (solo lectura), filtradas por un nombre: bash desplegar.sh citas yepes [2026-12-21]
  export TZ=America/Bogota; NID=drZ028x4BYbehCY56axtvyzH9Eq1; Q=${2:-}; F=${3:-$(date +%F)}; TOK=$(gcloud auth print-access-token)
  BASE="https://firestore.googleapis.com/v1/projects/nexora-pos-4bc3b/databases/(default)/documents/negocios/$NID"
  q() { curl -s -X POST -H "Authorization: Bearer $TOK" -H 'Content-Type: application/json' "$BASE:runQuery" -d "$1"; }
  echo "== CITAS $F"
  q "{\"structuredQuery\":{\"from\":[{\"collectionId\":\"citas\"}],\"where\":{\"fieldFilter\":{\"field\":{\"fieldPath\":\"fecha\"},\"op\":\"EQUAL\",\"value\":{\"stringValue\":\"$F\"}}}}}" |
    jq -r --arg q "$Q" '.[] | select(.document) | (.document.name|split("/")|last) as $id | .document.fields | select(((.clienteNombre.stringValue // "")|ascii_downcase|contains($q|ascii_downcase))) |
      "\($id[0:8]) \(.hora.stringValue // "-") \(.estado.stringValue // "-") | \(.clienteNombre.stringValue // "") cli:\((.clienteId.stringValue // "-")[0:8]) tel:\((.telefono.stringValue // "")[-4:]) | \(.estilistaNombre.stringValue // "-") | \([.servicios.arrayValue.values[]?.mapValue.fields.nombre.stringValue] | join(", ")) | venta:\(.ventaNumero.integerValue // .ventaId.stringValue // "-") grupo:\((.grupoId.stringValue // "-")[0:6]) origen:\(.origen.stringValue // "-")"'
  DESDE=$(date -d "$F 00:00" +%s)000
  echo "== VENTAS $F"
  q "{\"structuredQuery\":{\"from\":[{\"collectionId\":\"ventas\"}],\"where\":{\"fieldFilter\":{\"field\":{\"fieldPath\":\"cerradaEn\"},\"op\":\"GREATER_THAN_OR_EQUAL\",\"value\":{\"integerValue\":\"$DESDE\"}}}}}" |
    jq -r --arg q "$Q" '.[] | select(.document) | (.document.name|split("/")|last) as $id | .document.fields | select(((.cliente.mapValue.fields.nombre.stringValue // .clienteNombre.stringValue // "")|ascii_downcase|contains($q|ascii_downcase))) |
      "#\(.numero.integerValue // "-") \($id[0:8]) \(.estado.stringValue // "-") \((.cerradaEn.integerValue // .cerradaEn.doubleValue // 0)|tonumber/1000|strflocaltime("%d/%m %H:%M")) | \(.cliente.mapValue.fields.nombre.stringValue // "-") cli:\((.clienteId.stringValue // "-")[0:8]) | subtotal:\(.subtotal.integerValue // .subtotal.doubleValue // "-") desc:\(.descuentoValor.integerValue // .descuentoValor.doubleValue // 0) total:\(.total.integerValue // .total.doubleValue // "-") | pagos: \([.pagos.arrayValue.values[]?.mapValue.fields | ((.medio.stringValue // "") + " " + ((.monto.integerValue // .monto.doubleValue // "")|tostring))] | join(", "))\n   " + ([.items.arrayValue.values[]?.mapValue.fields | ("· " + (.nombre.stringValue // "") + " x" + ((.cant.integerValue // .cant.doubleValue // 1)|tostring) + " $" + ((.precio.integerValue // .precio.doubleValue // 0)|tostring) + " (" + (.estilistaNombre.stringValue // "-") + ")" + (if .estado.stringValue == "anulado" then " ANULADO" else "" end))] | join("\n   "))'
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
