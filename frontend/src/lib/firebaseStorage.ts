import { getStorage, type FirebaseStorage } from 'firebase/storage';
import { firebaseApp } from './firebase';
import { isFirebaseStorageConfigured } from './firebaseConfig';

export { isFirebaseStorageConfigured };

// Storage lives in its own module so importing `@/lib/firebase` (auth +
// firestore) does not pull the storage chunk into routes that never upload.
export const firebaseStorage: FirebaseStorage | null =
  firebaseApp && isFirebaseStorageConfigured ? getStorage(firebaseApp) : null;
