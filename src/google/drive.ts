import { accessToken, expireToken } from './auth';

const API = 'https://www.googleapis.com/drive/v3';
export const FOLDER_MIME = 'application/vnd.google-apps.folder';

export type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  thumbnailLink?: string;
  iconLink?: string;
  webViewLink?: string;
  modifiedTime?: string;
  trashed?: boolean;
  parents?: string[];
  /** Si es un acceso directo: a qué apunta. */
  shortcutDetails?: { targetId?: string; targetMimeType?: string };
};

const FILE_FIELDS = 'id,name,mimeType,thumbnailLink,iconLink,webViewLink,modifiedTime,trashed,parents,shortcutDetails';

export class AuthError extends Error {}
export class NotFoundError extends Error {}

async function api<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const token = accessToken();
  if (!token) throw new AuthError('Sin sesión');
  const res = await fetch(`${API}${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (res.status === 401) {
    expireToken();
    throw new AuthError('Sesión vencida');
  }
  if (res.status === 404) throw new NotFoundError('No existe');
  if (!res.ok) throw new Error(`Drive respondió ${res.status}`);
  return res.json() as Promise<T>;
}

const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

export async function aboutMe(): Promise<{ emailAddress?: string; displayName?: string }> {
  const r = await api<{ user: { emailAddress?: string; displayName?: string } }>('/about', { fields: 'user(emailAddress,displayName)' });
  return r.user;
}

/** Carpetas (no borradas) con ese nombre exacto. */
export async function findFolders(name: string): Promise<DriveFile[]> {
  const r = await api<{ files: DriveFile[] }>('/files', {
    q: `name = ${quote(name)} and mimeType = '${FOLDER_MIME}' and trashed = false`,
    fields: `files(${FILE_FIELDS})`,
    pageSize: '20',
  });
  return r.files;
}

/** Contenido de una carpeta: primero subcarpetas, luego archivos, por nombre. */
export async function listChildren(folderId: string): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  let pageToken: string | undefined;
  do {
    const r = await api<{ files: DriveFile[]; nextPageToken?: string }>('/files', {
      q: `${quote(folderId)} in parents and trashed = false`,
      orderBy: 'folder,name_natural',
      fields: `nextPageToken,files(${FILE_FIELDS})`,
      pageSize: '200',
      ...(pageToken ? { pageToken } : {}),
    });
    out.push(...r.files);
    pageToken = r.nextPageToken;
  } while (pageToken && out.length < 1000);
  return out;
}

export async function getFile(id: string): Promise<DriveFile> {
  return api<DriveFile>(`/files/${encodeURIComponent(id)}`, { fields: FILE_FIELDS });
}

/**
 * Descarga una miniatura usando el permiso, por si el enlace directo
 * no carga en una etiqueta <img> (pasa a veces en Safari).
 */
export async function fetchThumbnail(link: string): Promise<Blob> {
  const token = accessToken();
  if (!token) throw new AuthError('Sin sesión');
  const res = await fetch(link, { headers: { Authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`Miniatura ${res.status}`);
  return res.blob();
}

export const SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';

/** Si es carpeta (o acceso directo a carpeta), el id de la carpeta a abrir. */
export function folderTarget(f: { id: string; mimeType: string; shortcutTargetId?: string; shortcutTargetMime?: string }): string | undefined {
  if (f.mimeType === FOLDER_MIME) return f.id;
  if (f.mimeType === SHORTCUT_MIME && f.shortcutTargetMime === FOLDER_MIME) return f.shortcutTargetId;
  return undefined;
}

/** Nombre amable del tipo de archivo. */
export function kindLabel(mime: string): string {
  if (mime === FOLDER_MIME) return 'Carpeta';
  const g: Record<string, string> = {
    'application/vnd.google-apps.document': 'Documento',
    'application/vnd.google-apps.spreadsheet': 'Hoja de cálculo',
    'application/vnd.google-apps.presentation': 'Presentación',
    'application/vnd.google-apps.form': 'Formulario',
    'application/vnd.google-apps.drawing': 'Dibujo',
    'application/vnd.google-apps.shortcut': 'Acceso directo',
    'application/pdf': 'PDF',
  };
  if (g[mime]) return g[mime];
  if (mime.startsWith('image/')) return 'Imagen';
  if (mime.startsWith('video/')) return 'Video';
  if (mime.startsWith('audio/')) return 'Audio';
  return 'Archivo';
}

/** Enlace para abrir el archivo en Drive (o en la app de Google en iPad/teléfono). */
export function openLink(file: { id: string; mimeType: string; webViewLink?: string }): string {
  if (file.webViewLink) return file.webViewLink;
  return file.mimeType === FOLDER_MIME
    ? `https://drive.google.com/drive/folders/${file.id}`
    : `https://drive.google.com/file/d/${file.id}/view`;
}
