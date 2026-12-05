# NEXORA POS · Citas por WhatsApp

Función de Firebase que recibe los mensajes de WhatsApp (Cloud API de Meta),
responde con el asistente y agenda en la misma agenda de la app.

- `functions/bot.js`: la conversación (servicios, especialistas, días y horas libres).
- `functions/index.js`: la conexión con WhatsApp y Firestore.
- `functions/.env`: `WA_NEGOCIO` es el nombre del link del negocio (el `?n=` del link) y
  `WA_VERIFY` la palabra para conectar el webhook en Meta.

Instalar (desde Google Cloud Shell, proyecto nexora-pos-4bc3b, plan Blaze):

    cd whatsapp
    firebase functions:secrets:set WA_TOKEN        # token permanente de Meta
    firebase functions:secrets:set WA_APP_SECRET   # clave secreta de la app de Meta
    firebase deploy --only functions --project nexora-pos-4bc3b

Las pruebas y el simulador se guardan aparte (no hacen falta para instalar).
