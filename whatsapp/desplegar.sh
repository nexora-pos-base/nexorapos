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
(cd functions && npm ci --silent >/dev/null 2>&1 || true)
npx -y firebase-tools@latest deploy --only functions --project nexora-pos-4bc3b --non-interactive 2>&1 | tail -14
if [ "$1" = "plantillas" ]; then
  cd functions
  export YC_API_KEY="$(npx -y firebase-tools@latest functions:secrets:access YC_API_KEY --project nexora-pos-4bc3b 2>/dev/null)"
  node scripts/plantillas.mjs crear
fi
