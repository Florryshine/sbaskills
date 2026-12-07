const DB_NAME = 'sba-camera-animation-assets';
const DB_VERSION = 2;
const STORE_NAME = 'assets';

function openAssetDatabase() {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('This browser does not support local asset storage.'));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        const store = database.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('kind', 'kind', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('Could not open the local asset library.'));
  });
}

export async function saveLocalAnimationAsset({ kind, name, blob }) {
  if (!['character', 'environment', 'prop'].includes(kind)) throw new Error('Unsupported asset type.');
  if (!name || !blob) throw new Error('An asset name and file are required.');
  const database = await openAssetDatabase();
  const id = `${kind}:${name.trim().toLowerCase()}:${Date.now().toString(36)}:${Math.random().toString(36).slice(2, 8)}`;
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put({
      id, kind, name: name.trim(), blob, mimeType: blob.type || 'model/gltf-binary', size: blob.size || 0, updatedAt: Date.now(),
    });
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('Could not save this asset.'));
    transaction.onabort = () => reject(transaction.error || new Error('Asset save was cancelled.'));
  });
  database.close();
  return id;
}

export async function listLocalAnimationAssets(kind) {
  const database = await openAssetDatabase();
  const records = await new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).index('kind').getAll(kind);
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error || new Error('Could not read the local asset library.'));
  });
  database.close();
  return records.map(({ id, kind: assetKind, name, mimeType, size, updatedAt }) => ({
    id, kind: assetKind, name, mimeType, size, updatedAt,
  })).sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function getLocalAnimationAsset(id) {
  const database = await openAssetDatabase();
  const record = await new Promise((resolve, reject) => {
    const request = database.transaction(STORE_NAME, 'readonly').objectStore(STORE_NAME).get(id);
    request.onsuccess = () => resolve(request.result || null);
    request.onerror = () => reject(request.error || new Error('Could not load this saved asset.'));
  });
  database.close();
  return record;
}

export async function deleteLocalAnimationAsset(id) {
  const database = await openAssetDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error || new Error('Could not delete this asset.'));
  });
  database.close();
}
