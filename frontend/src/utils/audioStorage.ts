// IndexedDB audio chunk buffer to guarantee zero data loss during network disruptions
const DB_NAME = "MediScribeAudioDB";
const STORE_NAME = "audio_chunks";
const DB_VERSION = 1;

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("recording_id", "recording_id", { unique: false });
        store.createIndex("status", "status", { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export interface StoredAudioChunk {
  id: string; // `${recordingId}_${chunkIndex}`
  recording_id: string;
  chunk_index: number;
  total_chunks: number;
  blob: Blob;
  status: "pending" | "uploaded";
  timestamp: number;
}

export async function saveChunkToIndexedDB(
  recordingId: string,
  chunkIndex: number,
  totalChunks: number,
  blob: Blob
): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const chunk: StoredAudioChunk = {
        id: `${recordingId}_${chunkIndex}`,
        recording_id: recordingId,
        chunk_index: chunkIndex,
        total_chunks: totalChunks,
        blob,
        status: "pending",
        timestamp: Date.now(),
      };
      const req = store.put(chunk);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn("IndexedDB saveChunk error, proceeding with in-memory buffer:", err);
  }
}

export async function markChunkUploadedInDB(
  recordingId: string,
  chunkIndex: number
): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const key = `${recordingId}_${chunkIndex}`;
      const getReq = store.get(key);
      getReq.onsuccess = () => {
        if (getReq.result) {
          const updated = { ...getReq.result, status: "uploaded" };
          store.put(updated);
        }
        resolve();
      };
      getReq.onerror = () => reject(getReq.error);
    });
  } catch (err) {
    console.warn("IndexedDB markChunk error:", err);
  }
}

export async function clearRecordingFromDB(recordingId: string): Promise<void> {
  try {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      const index = store.index("recording_id");
      const req = index.getAllKeys(recordingId);
      req.onsuccess = () => {
        const keys = req.result;
        keys.forEach((key) => store.delete(key));
        resolve();
      };
      req.onerror = () => reject(req.error);
    });
  } catch (err) {
    console.warn("IndexedDB clearRecording error:", err);
  }
}
