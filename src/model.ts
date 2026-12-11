import type { Edge, Node, Viewport } from '@xyflow/react';

/**
 * Modelo de datos del tablero.
 *
 * Toda tarjeta (nota, tarjeta o imagen) es una lista de "campos".
 * Así, en la etapa 4 una plantilla solo tendrá que definir qué campos
 * lleva una tarjeta y cómo se ven, sin cambiar el formato guardado.
 */
export type FieldType = 'text' | 'longtext' | 'image' | 'tags' | 'link';

export type Field = {
  id: string;
  type: FieldType;
  label: string;
  /** text/longtext/link: texto. image: id de la imagen guardada. tags: lista. */
  value: string | string[];
};

export type CardKind = 'note' | 'card' | 'image' | 'drive';

/** Lo que el tablero recuerda de un archivo o carpeta de Drive. Drive es la fuente real. */
export type DriveInfo = {
  id: string;
  name: string;
  mimeType: string;
  iconLink?: string;
  webViewLink?: string;
  modifiedTime?: string;
  /** Accesos directos: a qué apuntan. */
  shortcutTargetId?: string;
  shortcutTargetMime?: string;
  /** Caduca: se vuelve a pedir al abrir la app o si no carga. */
  thumbnailLink?: string;
  /** ok, en la papelera, ya no existe (o no hay acceso), o salió de la carpeta que se está viendo. */
  status: 'ok' | 'trashed' | 'missing' | 'moved';
  /** Portada propia (id de imagen guardada en el dispositivo). */
  coverImageId?: string;
};

export type CardData = {
  kind: CardKind;
  color: string;
  fields: Field[];
  /** Solo en tarjetas de Drive. */
  drive?: DriveInfo;
  /** Carpeta de Drive de la que se trajo sola al abrir su pizarrón. */
  syncedFrom?: string;
  /** Cómo se ve en el pizarrón: ícono con nombre (como un escritorio) o tarjeta grande. */
  display?: 'icon' | 'card';
  /** Ícono propio. Reservado para la etapa 5 (biblioteca de íconos o imagen convertida). */
  icon?: { imageId?: string; name?: string; color?: string };
  /** Reservado para la etapa 4 (plantillas). */
  templateId?: string;
};

export type BoardNode = Node<CardData, 'board'>;
export type BoardEdge = Edge;

export type BoardFile = {
  version: 1;
  nodes: BoardNode[];
  edges: BoardEdge[];
  viewport?: Viewport;
};

export const COLORS = ['#fef08a', '#fbcfe8', '#bfdbfe', '#bbf7d0', '#ddd6fe', '#fed7aa', '#ffffff'];

export const FIELD_LABELS: Record<FieldType, string> = {
  text: 'Texto corto',
  longtext: 'Texto largo',
  image: 'Imagen',
  tags: 'Etiquetas',
  link: 'Enlace',
};

export const uid = (prefix = '') =>
  prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

export function newField(type: FieldType, label = FIELD_LABELS[type], value?: Field['value']): Field {
  return { id: uid('f_'), type, label, value: value ?? (type === 'tags' ? [] : '') };
}

export function newCardData(kind: CardKind, imageId?: string): CardData {
  switch (kind) {
    case 'drive':
      return { kind, color: '#ffffff', fields: [], display: 'icon' };
    case 'note':
      return { kind, color: COLORS[0], fields: [newField('longtext', 'Nota')] };
    case 'image':
      return { kind, color: '#ffffff', fields: [newField('image', 'Imagen', imageId ?? ''), newField('text', 'Pie de foto')] };
    case 'card':
      return {
        kind,
        color: '#ffffff',
        fields: [newField('text', 'Título'), newField('longtext', 'Descripción'), newField('tags', 'Etiquetas')],
      };
  }
}

export const DEFAULT_SIZE: Record<CardKind, { width: number; height?: number }> = {
  note: { width: 200, height: 160 },
  card: { width: 240 },
  image: { width: 260 },
  drive: { width: 240 },
};

/** Ancho del elemento de Drive según cómo se muestra. */
export const ICON_WIDTH = 120;
export const driveWidth = (d: CardData) => (d.display === 'icon' ? ICON_WIDTH : DEFAULT_SIZE.drive.width);

/** Texto del estado de un archivo de Drive, o nada si está bien. */
export function driveStatusText(status: DriveInfo['status'], short = false): string | undefined {
  switch (status) {
    case 'trashed':
      return short ? 'En la papelera' : 'En la papelera de Drive';
    case 'missing':
      return short ? 'Ya no está' : 'Ya no está en Drive (borrado o sin acceso)';
    case 'moved':
      return short ? 'Se movió' : 'Ya no está en esta carpeta';
  }
  return undefined;
}
