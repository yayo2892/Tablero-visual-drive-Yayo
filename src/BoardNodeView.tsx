import { Handle, NodeResizer, Position, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import DriveThumb, { DriveIcon } from './google/DriveThumb';
import { useDriveRefresh, useOpenFolder } from './google/DriveContext';
import { folderTarget, kindLabel, openLink } from './google/drive';
import { driveStatusText, type BoardNode, type CardData, type DriveInfo, type Field } from './model';
import { useImageUrl } from './useImageUrl';

function ImageField({ id }: { id: string }) {
  const url = useImageUrl(id || undefined);
  if (!id) return <div className="img-empty">Sin imagen</div>;
  if (!url) return <div className="img-empty">Cargando…</div>;
  return <img className="card-img" src={url} alt="" draggable={false} />;
}

function FieldView({ field, first }: { field: Field; first: boolean }) {
  const v = field.value;
  switch (field.type) {
    case 'text':
      if (!v) return null;
      return first ? <div className="card-title">{v as string}</div> : <div className="card-text">{v as string}</div>;
    case 'longtext':
      return v ? <div className="card-long">{v as string}</div> : null;
    case 'image':
      return <ImageField id={v as string} />;
    case 'tags': {
      const tags = v as string[];
      return tags.length ? (
        <div className="card-tags">
          {tags.map((t) => (
            <span key={t} className="tag">
              {t}
            </span>
          ))}
        </div>
      ) : null;
    }
    case 'link':
      return v ? (
        <a className="card-link nodrag" href={v as string} target="_blank" rel="noreferrer">
          {field.label || (v as string)} ↗
        </a>
      ) : null;
  }
}

const dateFmt = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', year: 'numeric' });

/** Doble toque: una carpeta se abre en el pizarrón; un archivo, en Drive. */
function useOpenItem(info: DriveInfo) {
  const openFolder = useOpenFolder();
  const gone = info.status === 'trashed' || info.status === 'missing';
  const target = folderTarget(info);
  const open = () => {
    if (gone) return;
    if (target) openFolder({ id: target, name: info.name });
    else window.open(openLink(info), '_blank', 'noopener');
  };
  return { gone, isFolder: !!target, open };
}

function DriveCard({ info }: { info: DriveInfo }) {
  const refresh = useDriveRefresh();
  const { gone, isFolder, open } = useOpenItem(info);
  return (
    <div className={`drive-card${gone ? ' is-gone' : ''}`} onDoubleClick={open}>
      <div className="drive-cover">
        {info.coverImageId ? (
          <ImageField id={info.coverImageId} />
        ) : (
          <DriveThumb fileId={info.id} link={info.thumbnailLink} mimeType={info.mimeType} iconLink={info.iconLink} onStale={refresh} />
        )}
      </div>
      <div className="drive-name">
        <DriveIcon mimeType={info.mimeType} iconLink={info.iconLink} />
        <span>{info.name}</span>
      </div>
      <div className="drive-meta">
        {kindLabel(info.mimeType)}
        {info.modifiedTime ? ` · ${dateFmt.format(new Date(info.modifiedTime))}` : ''}
      </div>
      {driveStatusText(info.status) && <div className="drive-warn">{driveStatusText(info.status)}</div>}
      {isFolder && !gone && (
        <button className="btn small primary nodrag" onClick={open}>Abrir carpeta ›</button>
      )}
      {!gone && (
        <a className="card-link nodrag" href={openLink(info)} target="_blank" rel="noreferrer">
          Abrir en Drive ↗
        </a>
      )}
    </div>
  );
}

/** Vista tipo escritorio: ícono grande según el tipo y el nombre debajo. */
function DriveIconItem({ data, selected }: { data: CardData; selected: boolean }) {
  const info = data.drive!;
  const { gone, isFolder, open } = useOpenItem(info);
  return (
    <div
      className={`drive-desk${selected ? ' is-selected' : ''}${info.status !== 'ok' ? ' is-gone' : ''}`}
      onDoubleClick={open}
      title={driveStatusText(info.status) ?? (isFolder ? 'Doble toque para abrir la carpeta' : 'Doble toque para abrir en Drive')}
    >
      {(['Top', 'Right', 'Bottom', 'Left'] as const).map((p) => (
        <Handle key={p} id={p} type="source" position={Position[p]} className="h" />
      ))}
      {data.icon?.imageId ? (
        <span className="drive-icon huge"><ImageField id={data.icon.imageId} /></span>
      ) : (
        <DriveIcon mimeType={info.mimeType} iconLink={info.iconLink} huge />
      )}
      <span className="drive-desk-name">{info.name}</span>
      {driveStatusText(info.status, true) && <span className="drive-desk-badge">{driveStatusText(info.status, true)}</span>}
      {selected && !gone && (
        <button className="btn small primary nodrag desk-open" onClick={open}>
          {isFolder ? 'Abrir ›' : 'Abrir en Drive ↗'}
        </button>
      )}
    </div>
  );
}

function BoardNodeView({ data, selected }: NodeProps<BoardNode>) {
  const empty = data.fields.every((f) => (Array.isArray(f.value) ? f.value.length === 0 : !f.value));
  const firstText = data.fields.find((f) => f.type === 'text');
  if (data.drive && data.display === 'icon') return <DriveIconItem data={data} selected={!!selected} />;
  return (
    <div className={`card card-${data.kind}${selected ? ' is-selected' : ''}`} style={{ background: data.color }}>
      <NodeResizer isVisible={selected} minWidth={120} minHeight={60} lineClassName="rz-line" handleClassName="rz-handle" />
      {(['Top', 'Right', 'Bottom', 'Left'] as const).map((p) => (
        <Handle key={p} id={p} type="source" position={Position[p]} className="h" />
      ))}
      <div className="card-body">
        {data.drive && <DriveCard info={data.drive} />}
        {data.kind === 'drive' ? (
          data.fields.map((f) => <FieldView key={f.id} field={f} first={false} />)
        ) : empty && data.kind !== 'image' ? (
          <div className="card-placeholder">{data.kind === 'note' ? 'Nota vacía' : 'Tarjeta vacía'}</div>
        ) : (
          data.fields.map((f) => <FieldView key={f.id} field={f} first={f === firstText} />)
        )}
      </div>
    </div>
  );
}

export default memo(BoardNodeView);
