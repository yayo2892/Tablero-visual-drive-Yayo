import { del, get, keys, set } from 'idb-keyval';
import type { BoardFile } from './model';

// Todo se guarda en IndexedDB, la base de datos del navegador.
// Aguanta mucho más que localStorage (importante para las imágenes).
// Hay un pizarrón principal y uno por cada carpeta de Drive que se abre.
export const MAIN_BOARD = 'board:main';
export const folderBoardKey = (folderId: string) => `board:folder:${folderId}`;
const IMG_PREFIX = 'img:';

export async function loadBoard(key = MAIN_BOARD): Promise<BoardFile | undefined> {
  return get<BoardFile>(key);
}

export async function saveBoard(key: string, board: BoardFile): Promise<void> {
  await set(key, board);
}

/** Todos los pizarrones guardados (para no borrar imágenes que usa otro). */
export async function loadAllBoards(): Promise<BoardFile[]> {
  const out: BoardFile[] = [];
  for (const k of await keys()) if (typeof k === 'string' && k.startsWith('board:')) {
    const b = await get<BoardFile>(k);
    if (b) out.push(b);
  }
  return out;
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
    if (typeof k !== 'string') continue;
    const prefix = k.startsWith(IMG_PREFIX) ? IMG_PREFIX : k.startsWith(META_PREFIX) ? META_PREFIX : undefined;
    if (prefix && !usedIds.has(k.slice(prefix.length))) {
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

export type ImageMeta = { width: number; height: number; origWidth: number; origHeight: number };
const META_PREFIX = 'imgmeta:';

export async function loadImageMeta(id: string): Promise<ImageMeta | undefined> {
  return get<ImageMeta>(META_PREFIX + id);
}

/** Prepara y guarda una imagen; recuerda su resolución original. */
export async function storeImageFile(id: string, file: Blob): Promise<void> {
  let orig: { w: number; h: number } | undefined;
  try {
    const bmp = await createImageBitmap(file);
    orig = { w: bmp.width, h: bmp.height };
    bmp.close();
  } catch {
    /* formato que el navegador no sabe medir */
  }
  const blob = await prepareImage(file);
  await saveImage(id, blob);
  if (!orig) return;
  let size = orig;
  if (blob !== file) {
    const bmp = await createImageBitmap(blob);
    size = { w: bmp.width, h: bmp.height };
    bmp.close();
  }
  await set(META_PREFIX + id, { width: size.w, height: size.h, origWidth: orig.w, origHeight: orig.h } satisfies ImageMeta);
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
