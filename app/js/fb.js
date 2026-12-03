// Firebase del Studio: una sola instancia en el shell; los módulos la usan a través de caps.js.
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';
import {
  getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager,
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, query, where, orderBy, onSnapshot, limit,
} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-firestore.js';
import { getStorage, ref, uploadBytesResumable, getDownloadURL, deleteObject } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-storage.js';
import { getFunctions, httpsCallable } from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-functions.js';

// Configuración pública de la app web (no es secreta: la seguridad la ponen las reglas y las funciones).
export const config = {
  apiKey: 'AIzaSyDnVRedbO6D6K6WBMqT6immHmXGzwohOAk',
  authDomain: 'sgx-content-hub.firebaseapp.com',
  projectId: 'sgx-content-hub',
  storageBucket: 'sgx-content-hub.firebasestorage.app',
  messagingSenderId: '874784692459',
  appId: '1:874784692459:web:9958adfe7ecc12ea9446ae',
};

export const app = initializeApp(config);
export const auth = getAuth(app);
export const fs = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
export const storage = getStorage(app);
export const functions = getFunctions(app, 'us-central1');
export const call = (name) => { const f = httpsCallable(functions, name, { timeout: 120000 }); return async (data) => (await f(data)).data; };

export function signIn() {
  const p = new GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' });
  return signInWithPopup(auth, p);
}
export { signOut, onAuthStateChanged, collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, addDoc, query, where, orderBy, onSnapshot, limit, ref, uploadBytesResumable, getDownloadURL, deleteObject };
