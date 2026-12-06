import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const CACHE_PREFIX = 'north-pole-bowling-models-';
// Bump the version whenever a file in /models changes: cached models are never re-downloaded otherwise
const CACHE_NAME = `${CACHE_PREFIX}v3`;

// Free the storage held by model caches from earlier versions
if (typeof window !== 'undefined' && 'caches' in window) {
  caches
    .keys()
    .then((names) =>
      Promise.all(
        names
          .filter((name) => name.startsWith(CACHE_PREFIX) && name !== CACHE_NAME)
          .map((name) => caches.delete(name))
      )
    )
    .catch(() => {});
}

/**
 * Loads a GLB model using the browser's persistent Cache API so models are
 * downloaded once and served instantaneously from local cache on subsequent visits.
 */
export async function loadCachedGLB(url, onProgress) {
  const loader = new GLTFLoader();

  try {
    if ('caches' in window) {
      const cache = await caches.open(CACHE_NAME);
      let response = await cache.match(url);

      if (!response) {
        // early-load.js may have started this download before this script was even parsed
        const early = window.__npbEarly && window.__npbEarly.models[url];
        if (early) delete window.__npbEarly.models[url];
        response = await (early ? early.catch(() => fetch(url)) : fetch(url));
        if (!response.ok) {
          throw new Error(`HTTP ${response.status} fetching ${url}`);
        }
        // Store a clone in persistent Cache Storage
        cache.put(url, response.clone()).catch(() => {});
      }

      const contentLength = Number(response.headers.get('content-length') || 0);
      let arrayBuffer;

      if (onProgress && contentLength > 0 && response.body && response.body.getReader) {
        const reader = response.body.getReader();
        const chunks = [];
        let received = 0;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          chunks.push(value);
          received += value.length;
          onProgress(Math.min(100, Math.round((received / contentLength) * 100)));
        }
        const combined = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
          combined.set(chunk, offset);
          offset += chunk.length;
        }
        arrayBuffer = combined.buffer;
      } else {
        arrayBuffer = await response.arrayBuffer();
        if (onProgress) onProgress(100);
      }

      return await new Promise((resolve, reject) => {
        loader.parse(arrayBuffer, '', resolve, reject);
      });
    }
  } catch (err) {
    console.warn(`[modelCache] Cache API fallback for ${url}:`, err);
  }

  // Fallback to standard GLTFLoader
  return await new Promise((resolve, reject) => {
    loader.load(
      url,
      resolve,
      (xhr) => {
        if (onProgress && xhr.total) {
          onProgress(Math.round((xhr.loaded / xhr.total) * 100));
        }
      },
      reject
    );
  });
}
