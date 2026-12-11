import { useEffect, useState } from 'react';
import { signedInEmail, signIn, signOut, type AuthState } from './auth';
import { AuthError, FOLDER_MIME, folderTarget, findFolders, kindLabel, listChildren, type DriveFile } from './drive';
import { DriveIcon } from './DriveThumb';

/** Nombre de la carpeta raíz del tablero. Solo se muestra lo que está dentro de ella. */
export const ROOT_FOLDER_NAME = 'life';
const ROOT_KEY = 'drive:root';
/** Tipo de dato al arrastrar un archivo del panel al pizarrón. */
export const DRIVE_DRAG_TYPE = 'application/x-tablero-drive';

type Crumb = { id: string; name: string };

/** La carpeta raíz elegida ("life"), si ya se encontró. */
export function loadRoot(): Crumb | undefined {
  try {
    return JSON.parse(localStorage.getItem(ROOT_KEY) ?? 'null') ?? undefined;
  } catch {
    return undefined;
  }
}

type Props = {
  auth: AuthState;
  onAdd: (file: DriveFile) => void;
  onAddMany: (files: DriveFile[]) => void;
  onClose: () => void;
};

export default function DrivePanel({ auth, onAdd, onAddMany, onClose }: Props) {
  const [root, setRoot] = useState<Crumb | undefined>(loadRoot);
  const [path, setPath] = useState<Crumb[]>(() => (root ? [root] : []));
  const [items, setItems] = useState<DriveFile[]>();
  const [candidates, setCandidates] = useState<DriveFile[]>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const current = path[path.length - 1];

  const handle = (e: unknown) => {
    setError(e instanceof AuthError ? '' : 'No se pudo hablar con Drive. Revisa tu conexión e intenta de nuevo.');
  };

  // Buscar la carpeta raíz la primera vez.
  useEffect(() => {
    if (auth !== 'signedIn' || root) return;
    setLoading(true);
    findFolders(ROOT_FOLDER_NAME)
      .then((fs) => {
        if (fs.length === 1) chooseRoot(fs[0]);
        else setCandidates(fs);
      })
      .catch(handle)
      .finally(() => setLoading(false));
  }, [auth, root]);

  // Cargar el contenido de la carpeta actual.
  useEffect(() => {
    if (auth !== 'signedIn' || !current) return;
    let alive = true;
    setLoading(true);
    setError('');
    setItems(undefined);
    listChildren(current.id)
      .then((fs) => alive && setItems(fs))
      .catch((e) => alive && handle(e))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [auth, current?.id]);

  function chooseRoot(f: DriveFile) {
    const c = { id: f.id, name: f.name };
    localStorage.setItem(ROOT_KEY, JSON.stringify(c));
    setRoot(c);
    setPath([c]);
    setCandidates(undefined);
  }

  const body = () => {
    if (auth === 'unconfigured')
      return <p className="muted">Falta el ID de cliente de Google. Cuando lo tengas, lo agrego a la app y este botón funcionará.</p>;
    if (auth === 'signedOut')
      return (
        <>
          <p className="muted">Conecta tu cuenta de Google para ver los archivos de tu carpeta “{ROOT_FOLDER_NAME}”. La app muestra nombres, carpetas y miniaturas, y puede crear carpetas, subir archivos y mandar a la papelera. No edita tus documentos.</p>
          <button className="btn primary" onClick={signIn}>Conectar con Google</button>
        </>
      );
    if (auth === 'expired')
      return (
        <>
          <p className="muted">El permiso de Google dura una hora y ya venció (o la app necesita un permiso nuevo). Reconecta para seguir.</p>
          <button className="btn primary" onClick={signIn}>Reconectar</button>
        </>
      );
    if (!root) {
      if (loading) return <p className="muted">Buscando la carpeta “{ROOT_FOLDER_NAME}”…</p>;
      if (error) return <p className="muted">{error}</p>;
      if (candidates?.length === 0) return <p className="muted">No encontré una carpeta llamada “{ROOT_FOLDER_NAME}” en tu Drive.</p>;
      return (
        <>
          <p className="muted">Hay varias carpetas “{ROOT_FOLDER_NAME}”. ¿Cuál es la tuya?</p>
          <ul className="drive-list">
            {candidates?.map((f) => (
              <li key={f.id}>
                <button className="drive-item" onClick={() => chooseRoot(f)}>
                  <DriveIcon mimeType={f.mimeType} iconLink={f.iconLink} />
                  <span className="drive-item-name">{f.name}</span>
                  <span className="drive-item-meta">{f.modifiedTime?.slice(0, 10)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      );
    }
    return (
      <>
        <div className="crumbs">
          {path.map((c, i) => (
            <span key={c.id}>
              {i > 0 && ' / '}
              <button className="crumb" onClick={() => setPath(path.slice(0, i + 1))} disabled={i === path.length - 1}>
                {c.name}
              </button>
            </span>
          ))}
        </div>
        <div className="row">
          {!!items?.length && (
            <button className="btn small primary" onClick={() => onAddMany(items)}>
              Poner todo en el pizarrón ({items.length})
            </button>
          )}
          {path.length > 1 && (
            <button className="btn small" onClick={() => onAdd({ id: current.id, name: current.name, mimeType: FOLDER_MIME })}>
              ＋ Solo esta carpeta
            </button>
          )}
        </div>
        {!!items?.length && <p className="muted small">Toca un archivo para agregarlo, o arrástralo al pizarrón.</p>}
        {loading && <p className="muted">Cargando…</p>}
        {error && <p className="muted">{error}</p>}
        {items?.length === 0 && <p className="muted">Carpeta vacía.</p>}
        <ul className="drive-list">
          {items?.map((f) => {
            const target = folderTarget({ ...f, shortcutTargetId: f.shortcutDetails?.targetId, shortcutTargetMime: f.shortcutDetails?.targetMimeType });
            const isFolder = !!target;
            return (
              <li key={f.id}>
                <button
                  className="drive-item"
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRIVE_DRAG_TYPE, JSON.stringify(f));
                    e.dataTransfer.effectAllowed = 'copy';
                  }}
                  onClick={() => (target ? setPath([...path, { id: target, name: f.name }]) : onAdd(f))}
                  title={isFolder ? 'Abrir carpeta' : 'Agregar al tablero'}
                >
                  <DriveIcon mimeType={f.mimeType} iconLink={f.iconLink} />
                  <span className="drive-item-name">{f.name}</span>
                  <span className="drive-item-meta">{isFolder ? '›' : kindLabel(f.mimeType)}</span>
                </button>
                {isFolder && (
                  <button className="icon-btn" onClick={() => onAdd(f)} aria-label={`Agregar la carpeta ${f.name}`} title="Agregar carpeta al tablero">
                    ＋
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </>
    );
  };

  const email = signedInEmail();
  return (
    <aside className="drive-panel">
      <header>
        <strong>Drive</strong>
        <button className="icon-btn" onClick={onClose} aria-label="Cerrar">✕</button>
      </header>
      <div className="drive-body">{body()}</div>
      {auth !== 'unconfigured' && auth !== 'signedOut' && (
        <footer className="drive-foot">
          <span className="muted">{email ?? ''} · versión {__BUILD__}</span>
          <button
            className="btn small"
            onClick={() => {
              if (confirm('¿Desconectar tu cuenta de Google de esta app en este dispositivo?')) {
                localStorage.removeItem(ROOT_KEY);
                signOut();
              }
            }}
          >
            Desconectar
          </button>
        </footer>
      )}
    </aside>
  );
}

