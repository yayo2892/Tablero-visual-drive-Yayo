import type { DriveInfo } from '../model';
import { AuthError, getFile, NotFoundError, type DriveFile } from './drive';

export function infoFromFile(f: DriveFile, prev?: DriveInfo): DriveInfo {
  return {
    id: f.id,
    name: f.name,
    mimeType: f.mimeType,
    iconLink: f.iconLink,
    webViewLink: f.webViewLink,
    modifiedTime: f.modifiedTime,
    thumbnailLink: f.thumbnailLink,
    shortcutTargetId: f.shortcutDetails?.targetId,
    shortcutTargetMime: f.shortcutDetails?.targetMimeType,
    status: f.trashed ? 'trashed' : 'ok',
    coverImageId: prev?.coverImageId,
  };
}

/**
 * Pide a Drive los datos actuales de cada archivo (de a 4 a la vez).
 * Devuelve id → datos nuevos, o 'missing' si ya no existe.
 * Si la sesión venció, se detiene y lanza AuthError.
 */
export async function fetchLatest(ids: string[]): Promise<Map<string, DriveFile | 'missing'>> {
  const out = new Map<string, DriveFile | 'missing'>();
  const queue = [...new Set(ids)];
  let authFailed = false;
  const worker = async () => {
    while (queue.length && !authFailed) {
      const id = queue.shift()!;
      try {
        out.set(id, await getFile(id));
      } catch (e) {
        if (e instanceof NotFoundError) out.set(id, 'missing');
        else if (e instanceof AuthError) authFailed = true;
        // Otros errores (sin red): se deja la tarjeta como estaba.
      }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  if (authFailed) throw new AuthError('Sesión vencida');
  return out;
}
