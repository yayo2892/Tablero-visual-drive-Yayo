import { del, get, keys, set } from 'idb-keyval';
import type { BoardFile } from './model';

// Todo se guarda en IndexedDB, la base de datos del navegador.
// Aguanta mucho más que localStorage (importante para las imágenes).
const BOARD_KEY = 'board:main';
const IMG_PREFIX = 'img:';

export async function loadBoard(): Promise<BoardFile | undefined> {
  return get<BoardFile>(BOARD_KEY);
}

export async function saveBoard(board: BoardFile): Promise<void> {
  await set(BOARD_KEY, board);
}

export async function saveImage(id: string, blob: Blob): Promise<void> {
  await set(IMG_PREFIX + id, blob);
}

export async function loadImage(id: string): Promise<Blob | undefined> {
  return get<Blob>(IMG_PREFIX + id);
}

/** Borra imágenes que ya no usa ninguna tarjeta. */
export async function pruneImages(usedIds: Set<string>): Promise<void> {
  for (const k of await keys()) {
    if (typeof k === 'string' && k.startsWith(IMG_PREFIX) && !usedIds.has(k.slice(IMG_PREFIX.length))) {
      await del(k);
    }
  }
}

/** Pide al navegador que no borre los datos si falta espacio. */
export async function requestPersistence(): Promise<void> {
  try {
    await navigator.storage?.persist?.();
  } catch {
    /* no disponible */
  }
}

/** Reduce fotos grandes para que el tablero no pese demasiado. */
export async function prepareImage(file: Blob): Promise<Blob> {
  const MAX = 1600;
  if (file.size < 1_000_000) return file;
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, MAX / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const out = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
    return out && out.size < file.size ? out : file;
  } catch {
    return file;
  }
}

const imageUrlCache = new Map<string, string>();

export async function imageUrl(id: string): Promise<string | undefined> {
  if (imageUrlCache.has(id)) return imageUrlCache.get(id);
  const blob = await loadImage(id);
  if (!blob) return undefined;
  const url = URL.createObjectURL(blob);
  imageUrlCache.set(id, url);
  return url;
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  return (await fetch(dataUrl)).blob();
}
