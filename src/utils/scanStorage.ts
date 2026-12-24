import type { CropInsets, ScanFilter } from './scanImage';

export interface ScannedPageRecord {
  id: string;
  originalDataUrl: string;
  processedDataUrl: string;
  width: number;
  height: number;
  rotation: number;
  crop: CropInsets;
  filter: ScanFilter;
}

export interface ExtractedDocData {
  documentType: string;
  fullText: string;
  summary: string;
  merchantOutlet?: string;
  mid?: string;
  tid?: string;
  serialNumber?: string;
  date?: string;
}

export interface SavedScanDocument {
  id: string;
  title: string;
  createdAt: string; // ISO string
  updatedAt: string; // ISO string
  pages: ScannedPageRecord[];
  extracted?: ExtractedDocData;
}

const DB_NAME = 'pos_mobile_scanner_db_v1';
const STORE_NAME = 'scans';
const DB_VERSION = 1;

function openScanDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this browser.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Unable to open scan storage.'));
  });
}

export async function listSavedScans(): Promise<SavedScanDocument[]> {
  const db = await openScanDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => {
      const items = (req.result as SavedScanDocument[]) || [];
      items.sort((a, b) => (b.updatedAt || b.createdAt).localeCompare(a.updatedAt || a.createdAt));
      resolve(items);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to load saved scans.'));
    tx.oncomplete = () => db.close();
  });
}

export async function putSavedScan(doc: SavedScanDocument): Promise<void> {
  const db = await openScanDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(doc);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to save scanned document.'));
    };
  });
}

export async function deleteSavedScan(id: string): Promise<void> {
  const db = await openScanDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error ?? new Error('Failed to delete scanned document.'));
    };
  });
}

export function formatDefaultScanTitle(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Scan ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}-${pad(date.getMinutes())}`;
}
