import { Handle, NodeResizer, Position, type NodeProps } from '@xyflow/react';
import { memo } from 'react';
import type { BoardNode, Field } from './model';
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

function BoardNodeView({ data, selected }: NodeProps<BoardNode>) {
  const empty = data.fields.every((f) => (Array.isArray(f.value) ? f.value.length === 0 : !f.value));
  const firstText = data.fields.find((f) => f.type === 'text');
  return (
    <div className={`card card-${data.kind}${selected ? ' is-selected' : ''}`} style={{ background: data.color }}>
      <NodeResizer isVisible={selected} minWidth={120} minHeight={60} lineClassName="rz-line" handleClassName="rz-handle" />
      {(['Top', 'Right', 'Bottom', 'Left'] as const).map((p) => (
        <Handle key={p} id={p} type="source" position={Position[p]} className="h" />
      ))}
      <div className="card-body">
        {empty && data.kind !== 'image' ? (
          <div className="card-placeholder">{data.kind === 'note' ? 'Nota vacía' : 'Tarjeta vacía'}</div>
        ) : (
          data.fields.map((f) => <FieldView key={f.id} field={f} first={f === firstText} />)
        )}
      </div>
    </div>
  );
}

export default memo(BoardNodeView);
