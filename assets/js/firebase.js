// The ONE place the Firebase config lives. Every page imports from here.
// (Firebase web API keys are public identifiers, not secrets; access is controlled by firestore.rules.)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.0.0/firebase-app.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/11.0.0/firebase-firestore.js';
import { getAuth, onAuthStateChanged } from 'https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js';
import { getStorage } from 'https://www.gstatic.com/firebasejs/11.0.0/firebase-storage.js';

export const firebaseConfig = {
  apiKey: "AIzaSyA55nT8wJ4wr4YgwqezR9joLoAxk2p3f6U",
  authDomain: "crowdsourcedcooking.firebaseapp.com",
  projectId: "crowdsourcedcooking",
  storageBucket: "crowdsourcedcooking.firebasestorage.app",
  messagingSenderId: "1025589287082",
  appId: "1:1025589287082:web:15569e323aa2781ab858d3"
};

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);
export const auth = getAuth(app);
export const storage = getStorage(app);

// Resolves once Firebase has restored the saved login (or decided there is none).
// Pages must wait for this before deciding someone is logged out; not waiting
// is what caused the old login redirect loop.
let ready;
export function authReady() {
  if (!ready) ready = new Promise(resolve => {
    const stop = onAuthStateChanged(auth, user => { stop(); resolve(user); });
  });
  return ready;
}

// Re-export the SDK functions so every page uses the same SDK version and instance.
export * from 'https://www.gstatic.com/firebasejs/11.0.0/firebase-firestore.js';
export * from 'https://www.gstatic.com/firebasejs/11.0.0/firebase-auth.js';
export { ref as storageRef, uploadBytes, getDownloadURL } from 'https://www.gstatic.com/firebasejs/11.0.0/firebase-storage.js';
