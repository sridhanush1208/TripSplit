import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";

let app: App | undefined;
let db: Firestore | undefined;

function ensure(): App {
  if (app) return app;
  if (getApps().length) {
    app = getApps()[0];
    return app;
  }
  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    app = initializeApp({ projectId });
  } else {
    const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
    const privateKey = process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n").replace(/^"|"$/g, "");
    if (!projectId || !clientEmail || !privateKey) {
      throw new Error("Firebase Admin credentials are missing (FIREBASE_PROJECT_ID / FIREBASE_CLIENT_EMAIL / FIREBASE_PRIVATE_KEY)");
    }
    app = initializeApp({ credential: cert({ projectId, clientEmail, privateKey }), projectId });
  }
  return app;
}

export function adminDb(): Firestore {
  if (!db) {
    db = getFirestore(ensure());
    try {
      db.settings({ ignoreUndefinedProperties: true });
    } catch {
      // settings can only be applied once
    }
  }
  return db;
}

export function adminAuth() {
  return getAuth(ensure());
}
