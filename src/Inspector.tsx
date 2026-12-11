import { useEffect, useState } from 'react';
import { COLORS, driveStatusText, FIELD_LABELS, newField, uid, type BoardEdge, type BoardNode, type CardData, type Field, type FieldType } from './model';
import { loadImageMeta, storeImageFile, type ImageMeta } from './storage';
import { useImageUrl } from './useImageUrl';
import { folderTarget, kindLabel, openLink } from './google/drive';
import { useOpenFolder, useTrash } from './google/DriveContext';

type Props = {
  node?: BoardNode;
  edge?: BoardEdge;
  onNodeData: (id: string, data: CardData) => void;
  onEdgeLabel: (id: string, label: string) => void;
  onDelete: () => void;
  onClose: () => void;
  minimized: boolean;
  onToggleMinimized: () => void;
};

function TagsInput({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [text, setText] = useState(value.join(', '));
  return (
    <input
      value={text}
      placeholder="separadas por comas"
      onChange={(e) => {
        setText(e.target.value);
        onChange(
          e.target.value
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean),
        );
      }}
    />
  );
}

function ImageInput({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  const url = useImageUrl(value || undefined);
  const [meta, setMeta] = useState<ImageMeta>();
  const [natural, setNatural] = useState<{ w: number; h: number }>();
  useEffect(() => {
    let alive = true;
    setMeta(undefined);
    setNatural(undefined);
    if (value) loadImageMeta(value).then((m) => alive && setMeta(m));
    return () => {
      alive = false;
    };
  }, [value]);
  const w = meta?.width ?? natural?.w;
  const h = meta?.height ?? natural?.h;
  const reduced = meta && (meta.origWidth !== meta.width || meta.origHeight !== meta.height);
  return (
    <div className="img-input">
      {url && (
        <img src={url} alt="" onLoad={(e) => setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} />
      )}
      {w && h ? (
        <div className="img-res">
          {w} × {h} px
          {reduced && (
            <span>
              {' '}
              · original {meta.origWidth} × {meta.origHeight} px
            </span>
          )}
        </div>
      ) : null}
      <label className="btn small">
        {value ? 'Cambiar imagen' : 'Elegir imagen'}
        <input
          type="file"
          accept="image/*"
          hidden
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            const id = uid('i_');
            await storeImageFile(id, file);
            onChange(id);
          }}
        />
      </label>
    </div>
  );
}

function FieldEditor({ field, onChange }: { field: Field; onChange: (f: Field) => void }) {
  const set = (value: Field['value']) => onChange({ ...field, value });
  switch (field.type) {
    case 'text':
      return <input value={field.value as string} onChange={(e) => set(e.target.value)} />;
    case 'longtext':
      return <textarea rows={5} value={field.value as string} onChange={(e) => set(e.target.value)} />;
    case 'link':
      return <input type="url" placeholder="https://…" value={field.value as string} onChange={(e) => set(e.target.value)} />;
    case 'tags':
      return <TagsInput value={field.value as string[]} onChange={set} />;
    case 'image':
      return <ImageInput value={field.value as string} onChange={set} />;
  }
}

const kindTitle = (k: CardData['kind']) =>
  k === 'note' ? 'Nota' : k === 'image' ? 'Imagen' : k === 'drive' ? 'Archivo de Drive' : 'Tarjeta';

function DriveSection({ nodeId, data, onChange }: { nodeId: string; data: CardData; onChange: (patch: Partial<CardData>) => void }) {
  const info = data.drive!;
  const openFolder = useOpenFolder();
  const trash = useTrash();
  const setCover = (coverImageId?: string) => onChange({ drive: { ...info, coverImageId } });
  return (
    <div className="field">
      <span>Archivo</span>
      <div className="drive-insp">
        <strong>{info.name}</strong>
        <div className="img-res">
          {kindLabel(info.mimeType)}
          {driveStatusText(info.status) ? ` · ${driveStatusText(info.status)!.toLowerCase()}` : ''}
        </div>
        <div className="row">
          {folderTarget(info) && info.status !== 'trashed' && info.status !== 'missing' && (
            <button className="btn small primary" onClick={() => openFolder({ id: folderTarget(info)!, name: info.name })}>Abrir carpeta en el pizarrón</button>
          )}
          {info.status !== 'trashed' && info.status !== 'missing' && (
            <a className="btn small" href={openLink(info)} target="_blank" rel="noreferrer">
              Abrir en Drive ↗
            </a>
          )}
        </div>
        {info.status !== 'trashed' && info.status !== 'missing' && (
          <div className="row">
            <button className="btn small danger" onClick={() => trash(nodeId)}>Mandar a la papelera de Drive</button>
          </div>
        )}
      </div>
      <span>Ver en el pizarrón como</span>
      <div className="row">
        <button className={`btn small${data.display === 'icon' ? ' on' : ''}`} onClick={() => onChange({ display: 'icon' })}>Ícono</button>
        <button className={`btn small${data.display !== 'icon' ? ' on' : ''}`} onClick={() => onChange({ display: 'card' })}>Tarjeta con miniatura</button>
      </div>
      {data.display !== 'icon' && <span>Portada propia</span>}
      {data.display !== 'icon' && <div className="row">
        <label className="btn small">
          {info.coverImageId ? 'Cambiar portada' : 'Elegir imagen'}
          <input
            type="file"
            accept="image/*"
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              const id = uid('i_');
              await storeImageFile(id, file);
              setCover(id);
            }}
          />
        </label>
        {info.coverImageId && (
          <button className="btn small" onClick={() => setCover(undefined)}>
            Usar la miniatura de Drive
          </button>
        )}
      </div>}
    </div>
  );
}

function Header({ title, minimized, onToggleMinimized, onClose }: { title: string } & Pick<Props, 'minimized' | 'onToggleMinimized' | 'onClose'>) {
  return (
    <header>
      <strong>{title}</strong>
      <span className="header-tools">
        <button className="icon-btn" onClick={onToggleMinimized} aria-label={minimized ? 'Abrir panel' : 'Minimizar panel'}>
          {minimized ? '▴' : '–'}
        </button>
        <button className="icon-btn" onClick={onClose} aria-label="Cerrar">✕</button>
      </span>
    </header>
  );
}

export default function Inspector({ node, edge, onNodeData, onEdgeLabel, onDelete, onClose, minimized, onToggleMinimized }: Props) {
  const headerProps = { minimized, onToggleMinimized, onClose };
  if (minimized && (edge || node)) {
    const t = edge ? 'Flecha' : kindTitle(node!.data.kind);
    return (
      <aside className="inspector minimized">
        <Header title={t} {...headerProps} />
      </aside>
    );
  }
  if (edge) {
    return (
      <aside className="inspector">
        <Header title="Flecha" {...headerProps} />
        <label className="field">
          <span>Texto de la flecha</span>
          <input value={(edge.label as string) ?? ''} onChange={(e) => onEdgeLabel(edge.id, e.target.value)} />
        </label>
        <button className="btn danger" onClick={onDelete}>Borrar flecha</button>
      </aside>
    );
  }
  if (!node) return null;
  const data = node.data;
  const update = (patch: Partial<CardData>) => onNodeData(node.id, { ...data, ...patch });
  const updateField = (f: Field) => update({ fields: data.fields.map((x) => (x.id === f.id ? f : x)) });
  const removeField = (id: string) => update({ fields: data.fields.filter((x) => x.id !== id) });
  const moveField = (i: number, d: -1 | 1) => {
    const fields = [...data.fields];
    const j = i + d;
    if (j < 0 || j >= fields.length) return;
    [fields[i], fields[j]] = [fields[j], fields[i]];
    update({ fields });
  };
  const title = kindTitle(data.kind);
  const editable = data.kind === 'card' || data.kind === 'drive';

  return (
    <aside className="inspector" key={node.id}>
      <Header title={title} {...headerProps} />

      {data.display !== 'icon' && <div className="colors">
        {COLORS.map((c) => (
          <button
            key={c}
            className={`swatch${c === data.color ? ' on' : ''}`}
            style={{ background: c }}
            onClick={() => update({ color: c })}
            aria-label={`Color ${c}`}
          />
        ))}
      </div>}

      {data.drive && <DriveSection nodeId={node.id} data={data} onChange={update} />}

      {data.fields.map((f, i) => (
        <div className="field" key={f.id}>
          <div className="field-head">
            {editable ? (
              <input
                className="field-label"
                value={f.label}
                onChange={(e) => updateField({ ...f, label: e.target.value })}
                aria-label="Nombre del campo"
              />
            ) : (
              <span>{f.label}</span>
            )}
            {editable && (
              <span className="field-tools">
                <button className="icon-btn" onClick={() => moveField(i, -1)} aria-label="Subir">↑</button>
                <button className="icon-btn" onClick={() => moveField(i, 1)} aria-label="Bajar">↓</button>
                <button className="icon-btn" onClick={() => removeField(f.id)} aria-label="Quitar campo">✕</button>
              </span>
            )}
          </div>
          <FieldEditor field={f} onChange={updateField} />
        </div>
      ))}

      {editable && (
        <div className="add-field">
          <span>Agregar campo:</span>
          {(Object.keys(FIELD_LABELS) as FieldType[]).map((t) => (
            <button key={t} className="btn small" onClick={() => update({ fields: [...data.fields, newField(t)] })}>
              {FIELD_LABELS[t]}
            </button>
          ))}
        </div>
      )}

      <button className="btn danger" onClick={onDelete}>{data.drive ? 'Quitar del pizarrón (sigue en Drive)' : 'Borrar'}</button>
    </aside>
  );
}
