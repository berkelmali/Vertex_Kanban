/* ═══════════════════════════════════════════
   FIREBASE CONFIG — fill in to run Vertex in the cloud
   Vertex KANBAN System

   Firebase Console → Project settings → Your apps → Web app.
   Copy apiKey and appId over the placeholders below. These values
   identify the project; they are not secrets (the security rules in
   firestore.rules protect the data), so it is fine to deploy them.

   While apiKey / appId still hold placeholders, Vertex keeps running
   in local mode (data stays in this browser).
   ═══════════════════════════════════════════ */

window.VERTEX_FIREBASE = {
  config: {
    apiKey: 'AIzaSyD4tCRXJsK_AYJmDff9wldpIOtElBqNH1g',
    authDomain: 'vertex-kanban.firebaseapp.com',
    projectId: 'vertex-kanban',
    storageBucket: 'vertex-kanban.firebasestorage.app',
    messagingSenderId: '1062653081485',
    appId: '1:1062653081485:web:6a84f9c18f10d7f8272fc4',
    // Analytics is not loaded by the app; kept here so it can be enabled later.
    measurementId: 'G-PSF9MDL8GE'
  },
  // true: use the Firebase Emulator Suite on this computer instead of the real project
  // (same as opening the app with ?emulator=1).
  useEmulator: false
};
