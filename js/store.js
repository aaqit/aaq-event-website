/* AAQ HRMS — Firebase data layer (CRUD + realtime) */
import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {
  getFirestore, collection, getDocs, getDoc, doc, setDoc, addDoc,
  updateDoc, onSnapshot, serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { FIREBASE_CONFIG } from './config.js';

const app = getApps().length ? getApp() : initializeApp(FIREBASE_CONFIG);
export const db = getFirestore(app);

export function ref(name) { return collection(db, name); }

export async function list(name) {
  const snap = await getDocs(ref(name));
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export function watch(name, cb, onErr) {
  return onSnapshot(ref(name),
    snap => cb(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    err => { if (onErr) onErr(err); }
  );
}

export async function create(name, data) {
  const payload = { ...data, createdAt: serverTimestamp(), updatedAt: serverTimestamp() };
  const r = await addDoc(ref(name), payload);
  return r.id;
}

export async function update(name, id, data) {
  await updateDoc(doc(db, name, id), { ...data, updatedAt: serverTimestamp() });
}

/* Deterministic ID — duplicate records kabhi nahi banenge */
export async function get(name, id) {
  const snap = await getDoc(doc(db, name, id));
  return snap.exists() ? { id: snap.id, ...snap.data() } : null;
}
export async function upsert(name, id, data) {
  await setDoc(doc(db, name, id), { ...data, updatedAt: serverTimestamp() }, { merge: true });
  return id;
}

/* Data layer me delete nahi — record hamesha Archive (status:'Archived', active:false) hota hai */

export async function findAdmins(email) {
  const snap = await getDocs(ref('admins'));
  return snap.docs.map(d => ({ id: d.id, ...d.data() })).filter(a => a.email === email);
}

export async function ping() {
  await getDocs(ref('staffs'));
  return true;
}
