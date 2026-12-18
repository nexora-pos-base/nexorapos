/* NEXORA POS · avisos en el celular (Firebase Cloud Messaging).
   Muestra las notificaciones que manda el servidor (por ejemplo, una cita nueva por WhatsApp)
   aunque la app esté cerrada. No guarda nada en caché ni cambia cómo carga la app. */

/* al tocar un aviso: si la app ya está abierta se trae al frente y abre la cita; si no, se abre.
   Va antes de cargar Firebase para que esto se encargue de todos los toques. */
self.addEventListener('notificationclick', e => {
  e.stopImmediatePropagation();
  e.notification.close();
  const d = (e.notification && e.notification.data) || {}, fcm = d.FCM_MSG || {};
  const link = (fcm.fcmOptions && fcm.fcmOptions.link) || (fcm.data && fcm.data.link) || d.link || self.registration.scope;
  e.waitUntil((async () => {
    const l = await clients.matchAll({ type: 'window', includeUncontrolled: true });
    const w = l.find(c => c.url.startsWith(self.registration.scope));
    if (w) {
      try { await w.focus(); } catch (x) { }
      try { w.postMessage({ tipo: 'abrirLink', link }); } catch (x) { }
      return;
    }
    return clients.openWindow(link);
  })());
});

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

importScripts(
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js',
  'https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging-compat.js'
);
firebase.initializeApp({
  apiKey: 'AIzaSyCnBZoQCA5MruqLNvFuK-5oB5VsZ-isJ1A',
  authDomain: 'nexora-pos-4bc3b.firebaseapp.com',
  projectId: 'nexora-pos-4bc3b',
  storageBucket: 'nexora-pos-4bc3b.firebasestorage.app',
  messagingSenderId: '99456077026',
  appId: '1:99456077026:web:91e7429d704dc2eb33e2bb'
});
/* los avisos traen título y texto: Firebase los muestra solo cuando la app no está a la vista */
firebase.messaging();
