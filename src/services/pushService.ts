// Push oznámení (Web Push / VAPID) – zdarma, bez Firebase Cloud Functions.
// Telefon se přihlásí k odběru a jeho "adresa" (subscription) se uloží do Firestore
// do kolekce push_subscriptions. Oznámení pak odesílá GitHub Action (scripts/send-push.mjs).
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db } from '../firebase';

// Veřejný VAPID klíč (soukromý klíč je jen v GitHub Secrets jako VAPID_PRIVATE_KEY)
export const VAPID_PUBLIC_KEY =
  'BFSky3FNS5_0bcxsHqVaJdYuSOHfgQ3pL0WbFgiSpG2hthg5t3cTD8zreATcUyBsnpSG9AoPNKWRdTt1lwLI7nc';

// 'needs-install' = iPhone/iPad v Safari: oznámení fungují jen po přidání aplikace na plochu (iOS 16.4+)
export type PushStatus = 'unsupported' | 'needs-install' | 'denied' | 'enabled' | 'disabled';

export const isIos = (): boolean =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)); // iPadOS se hlásí jako Mac

export const isStandalone = (): boolean =>
  typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true);

const urlBase64ToUint8Array = (base64: string): Uint8Array => {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const b64 = (base64 + padding).replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
};

// Stabilní ID dokumentu podle endpointu (jeden dokument na zařízení/prohlížeč)
const subscriptionDocId = async (endpoint: string): Promise<string> => {
  const bytes = new TextEncoder().encode(endpoint);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash)).slice(0, 16).map(b => b.toString(16).padStart(2, '0')).join('');
};

export const isPushSupported = (): boolean =>
  typeof window !== 'undefined' &&
  'serviceWorker' in navigator &&
  'PushManager' in window &&
  'Notification' in window;

export const getPushStatus = async (): Promise<PushStatus> => {
  // Na iOS je PushManager dostupný až v aplikaci spuštěné z plochy
  if (isIos() && !isStandalone()) return 'needs-install';
  if (!isPushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return sub && Notification.permission === 'granted' ? 'enabled' : 'disabled';
};

export const enablePush = async (userId: string): Promise<PushStatus> => {
  if (!isPushSupported()) return 'unsupported';

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'denied' : 'disabled';

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) as BufferSource
    });
  }

  const id = await subscriptionDocId(sub.endpoint);
  await setDoc(doc(db, 'push_subscriptions', id), {
    userId,
    subscription: JSON.parse(JSON.stringify(sub)),
    userAgent: navigator.userAgent,
    updatedAt: new Date().toISOString()
  });
  return 'enabled';
};

export const disablePush = async (): Promise<PushStatus> => {
  if (!isPushSupported()) return 'unsupported';
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (sub) {
    const id = await subscriptionDocId(sub.endpoint);
    try {
      await deleteDoc(doc(db, 'push_subscriptions', id));
    } catch (err) {
      console.warn('Smazání odběru ve Firestore selhalo:', err);
    }
    await sub.unsubscribe();
  }
  return 'disabled';
};
