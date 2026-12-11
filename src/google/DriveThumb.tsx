import { useEffect, useState } from 'react';
import { FOLDER_MIME, fetchThumbnail } from './drive';

/**
 * Miniatura de Drive con plan B:
 * 1) el enlace directo en <img>;
 * 2) si falla, descargarla con el permiso;
 * 3) si también falla, pedir a Drive un enlace nuevo (caducan) una vez;
 * 4) si no hay nada, mostrar un ícono.
 */
const blobCache = new Map<string, string>();
const askedFresh = new Set<string>();

type Props = {
  fileId: string;
  link?: string;
  mimeType: string;
  iconLink?: string;
  onStale?: (fileId: string) => void;
};

export default function DriveThumb({ fileId, link, mimeType, iconLink, onStale }: Props) {
  const [stage, setStage] = useState<'direct' | 'blob' | 'icon'>(link ? 'direct' : 'icon');
  const [blobUrl, setBlobUrl] = useState<string>();

  useEffect(() => {
    setStage(link ? (link && blobCache.has(link) ? 'blob' : 'direct') : 'icon');
    setBlobUrl(link ? blobCache.get(link) : undefined);
  }, [link]);

  const fail = async () => {
    if (stage === 'direct' && link) {
      try {
        const url = URL.createObjectURL(await fetchThumbnail(link));
        blobCache.set(link, url);
        setBlobUrl(url);
        setStage('blob');
        return;
      } catch {
        /* sigue al paso 3 */
      }
    }
    if (!askedFresh.has(fileId) && onStale) {
      askedFresh.add(fileId);
      onStale(fileId);
    }
    setStage('icon');
  };

  if (stage === 'direct' && link)
    return <img className="drive-thumb" src={link} alt="" referrerPolicy="no-referrer" draggable={false} onError={fail} />;
  if (stage === 'blob' && blobUrl) return <img className="drive-thumb" src={blobUrl} alt="" draggable={false} onError={fail} />;
  return <DriveIcon mimeType={mimeType} iconLink={iconLink} big />;
}

export function DriveIcon({ mimeType, iconLink, big, huge }: { mimeType: string; iconLink?: string; big?: boolean; huge?: boolean }) {
  // Drive entrega un ícono de 16 px; se pide uno más grande cambiando el tamaño en el enlace.
  const src = iconLink?.replace('/16/', huge ? '/128/' : big ? '/64/' : '/32/');
  const cls = huge ? 'drive-icon huge' : big ? 'drive-icon big' : 'drive-icon';
  if (!src) return <span className={cls}>{mimeType === FOLDER_MIME ? '📁' : '📄'}</span>;
  return (
    <span className={cls}>
      <img src={src} alt="" referrerPolicy="no-referrer" draggable={false} />
    </span>
  );
}
