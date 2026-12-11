import {
  addEdge,
  Background,
  ConnectionMode,
  Controls,
  MarkerType,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type DefaultEdgeOptions,
  type Viewport,
} from '@xyflow/react';
import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import BoardNodeView from './BoardNodeView';
import { DriveRefreshContext } from './google/DriveContext';
import DrivePanel, { DRIVE_DRAG_TYPE } from './google/DrivePanel';
import type { DriveFile } from './google/drive';
import { fetchLatest, infoFromFile } from './google/refresh';
import { useAuth } from './google/useAuth';
import Inspector from './Inspector';
import { DEFAULT_SIZE, driveWidth, ICON_WIDTH, newCardData, uid, type BoardEdge, type BoardFile, type BoardNode, type CardData, type CardKind } from './model';
import {
  blobToDataUrl,
  dataUrlToBlob,
  loadBoard,
  loadImage,
  pruneImages,
  requestPersistence,
  saveBoard,
  saveImage,
  storeImageFile,
} from './storage';

const nodeTypes = { board: BoardNodeView };
const defaultEdgeOptions: DefaultEdgeOptions = {
  markerEnd: { type: MarkerType.ArrowClosed, width: 18, height: 18 },
  interactionWidth: 28,
};

function welcomeBoard(): BoardFile {
  const note = newCardData('note');
  note.fields[0].value =
    '¡Hola! Esto es una nota.\n\nTócala para editarla en el panel. Arrastra desde los puntos del borde hasta otra tarjeta para crear una flecha.';
  const card = newCardData('card');
  card.fields[0].value = 'Tarjeta con campos';
  card.fields[1].value = 'Las tarjetas tienen campos: texto, imagen, enlace y etiquetas. Puedes agregar o quitar campos.';
  card.fields[2].value = ['ejemplo'];
  return {
    version: 1,
    nodes: [
      { id: 'n_welcome', type: 'board', position: { x: 0, y: 0 }, data: note, ...DEFAULT_SIZE.note, height: 220 },
      { id: 'n_card', type: 'board', position: { x: 320, y: 40 }, data: card, ...DEFAULT_SIZE.card },
    ],
    edges: [{ id: 'e_welcome', source: 'n_welcome', sourceHandle: 'Right', target: 'n_card', targetHandle: 'Left' }],
  };
}

/** Quita el estado de la sesión (selección, arrastre) antes de guardar. */
function clean(nodes: BoardNode[], edges: BoardEdge[], viewport?: Viewport): BoardFile {
  return {
    version: 1,
    nodes: nodes.map(({ id, type, position, data, width, height }) => ({ id, type, position, data, width, height })),
    edges: edges.map(({ id, source, target, sourceHandle, targetHandle, label }) => ({
      id,
      source,
      target,
      sourceHandle,
      targetHandle,
      ...(label ? { label } : {}),
    })),
    viewport,
  };
}

function imageIds(nodes: BoardNode[]): Set<string> {
  const ids = new Set<string>();
  for (const n of nodes) {
    for (const f of n.data.fields) if (f.type === 'image' && f.value) ids.add(f.value as string);
    if (n.data.drive?.coverImageId) ids.add(n.data.drive.coverImageId);
  }
  return ids;
}

function Board({ initial, startupMessage }: { initial: BoardFile; startupMessage?: string }) {
  const [nodes, setNodes, onNodesChange] = useNodesState<BoardNode>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<BoardEdge>(initial.edges);
  const viewport = useRef<Viewport | undefined>(initial.viewport);
  const [saveTick, setSaveTick] = useState(0);
  const [status, setStatus] = useState(startupMessage ?? '');
  const auth = useAuth();
  const [driveOpen, setDriveOpen] = useState(() => !!startupMessage || location.hash === '#drive');
  // El panel minimizado se queda así aunque selecciones otra cosa.
  const [panelMinimized, setPanelMinimized] = useState(false);
  const { screenToFlowPosition, deleteElements, setViewport, fitView } = useReactFlow<BoardNode, BoardEdge>();
  const imageInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);

  // Guardado automático (medio segundo después del último cambio).
  useEffect(() => {
    const t = setTimeout(() => {
      saveBoard(clean(nodes, edges, viewport.current)).catch(() => setStatus('No se pudo guardar'));
    }, 500);
    return () => clearTimeout(t);
  }, [nodes, edges, saveTick]);

  const selectedNodes = useMemo(() => nodes.filter((n) => n.selected), [nodes]);
  const selectedEdges = useMemo(() => edges.filter((e) => e.selected), [edges]);
  const hasSelection = selectedNodes.length + selectedEdges.length > 0;
  const inspectNode = selectedNodes.length === 1 && selectedEdges.length === 0 ? selectedNodes[0] : undefined;
  const inspectEdge = selectedEdges.length === 1 && selectedNodes.length === 0 ? selectedEdges[0] : undefined;

  // Soltar una imagen sobre una tarjeta la mete dentro como campo.
  const [drop, setDrop] = useState<{ source: string; target: string }>();
  const findDropTarget = (dragged: BoardNode): BoardNode | undefined => {
    if (dragged.data.kind !== 'image') return undefined;
    const w = dragged.measured?.width ?? dragged.width ?? 0;
    const h = dragged.measured?.height ?? dragged.height ?? 0;
    const cx = dragged.position.x + w / 2;
    const cy = dragged.position.y + h / 2;
    return nodes.findLast((n) => {
      if (n.id === dragged.id || n.data.kind !== 'card') return false;
      const nw = n.measured?.width ?? n.width ?? 0;
      const nh = n.measured?.height ?? n.height ?? 0;
      return cx >= n.position.x && cx <= n.position.x + nw && cy >= n.position.y && cy <= n.position.y + nh;
    });
  };
  const onNodeDrag = (_: unknown, node: BoardNode) => {
    const target = findDropTarget(node)?.id;
    setDrop((d) => (d?.target === target ? d : target ? { source: node.id, target } : undefined));
  };
  const onNodeDragStop = (_: unknown, node: BoardNode) => {
    setDrop(undefined);
    const target = findDropTarget(node);
    if (!target) return;
    const moved = node.data.fields.filter((f) => (Array.isArray(f.value) ? f.value.length > 0 : !!f.value));
    setNodes((ns) =>
      ns
        .filter((n) => n.id !== node.id)
        .map((n) =>
          n.id === target.id
            ? { ...n, height: undefined, selected: true, data: { ...n.data, fields: [...n.data.fields, ...moved] } }
            : { ...n, selected: false },
        ),
    );
    // Las flechas que llegaban a la imagen ahora llegan a la tarjeta.
    setEdges((es) =>
      es
        .map((e) => ({
          ...e,
          source: e.source === node.id ? target.id : e.source,
          target: e.target === node.id ? target.id : e.target,
        }))
        .filter((e) => e.source !== e.target),
    );
    setStatus('Imagen agregada a la tarjeta');
  };
  const shownNodes = useMemo(
    () =>
      drop
        ? nodes.map((n) =>
            n.id === drop.target ? { ...n, className: 'drop-target' } : n.id === drop.source ? { ...n, className: 'drop-source' } : n,
          )
        : nodes,
    [nodes, drop],
  );

  // --- Drive ---
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const lastRefresh = useRef(0);
  const hasDriveCards = nodes.some((n) => n.data.drive);

  const applyLatest = (latest: Map<string, DriveFile | 'missing'>) =>
    setNodes((ns) =>
      ns.map((n) => {
        const d = n.data.drive;
        const f = d && latest.get(d.id);
        if (!d || !f) return n;
        const drive = f === 'missing' ? { ...d, status: 'missing' as const, thumbnailLink: undefined } : infoFromFile(f, d);
        return { ...n, data: { ...n.data, drive } };
      }),
    );

  const refreshDrive = useCallback(async (only?: string[]) => {
    const ids = only ?? nodesRef.current.flatMap((n) => (n.data.drive ? [n.data.drive.id] : []));
    if (!ids.length) return;
    if (!only) lastRefresh.current = Date.now();
    try {
      applyLatest(await fetchLatest(ids));
    } catch {
      /* sesión vencida: el botón Drive lo indica */
    }
  }, []);
  const refreshOne = useCallback((id: string) => void refreshDrive([id]), [refreshDrive]);

  // Al abrir la app, al conectar y al volver a ella (si pasaron 2 minutos).
  useEffect(() => {
    if (auth !== 'signedIn') return;
    refreshDrive();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - lastRefresh.current > 120_000) refreshDrive();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [auth, refreshDrive]);

  const driveNode = (file: DriveFile, position: { x: number; y: number }): BoardNode => ({
    id: uid('n_'),
    type: 'board',
    position,
    data: { ...newCardData('drive'), drive: infoFromFile(file) },
    width: ICON_WIDTH,
  });

  const addDriveFile = (file: DriveFile, position?: { x: number; y: number }) => {
    const existing = nodesRef.current.find((n) => n.data.drive?.id === file.id);
    if (existing) {
      setNodes((ns) => ns.map((n) => ({ ...n, selected: n.id === existing.id })));
      setStatus('Ese archivo ya está en el tablero');
      return;
    }
    setNodes((ns) => [...ns, driveNode(file, position ?? centerPosition())]);
    if (!file.webViewLink) refreshDrive([file.id]);
    setStatus(`Agregado: ${file.name}`);
  };

  /** Pone varios archivos en cuadrícula (carpetas primero) y acerca la vista a ellos. */
  const addDriveFiles = (files: DriveFile[]) => {
    const onBoard = new Set(nodesRef.current.flatMap((n) => (n.data.drive ? [n.data.drive.id] : [])));
    const fresh = files.filter((f) => !onBoard.has(f.id));
    if (!fresh.length) {
      setStatus('Todo eso ya está en el tablero');
      return;
    }
    const cols = Math.min(8, Math.ceil(Math.sqrt(fresh.length * 1.5)));
    // Debajo de todo lo que ya hay, para no tapar nada.
    const placed = nodesRef.current;
    const bottom = placed.length ? Math.max(...placed.map((n) => n.position.y + (n.measured?.height ?? n.height ?? 150))) : 0;
    const start = placed.length ? { x: Math.min(...placed.map((n) => n.position.x)), y: bottom + 80 } : centerPosition();
    const added = fresh.map((f, i) =>
      driveNode(f, { x: start.x + (i % cols) * 140, y: start.y + Math.floor(i / cols) * 150 }),
    );
    setNodes((ns) => [...ns.map((n) => (n.selected ? { ...n, selected: false } : n)), ...added]);
    const skipped = files.length - fresh.length;
    setStatus(`Agregados ${fresh.length}${skipped ? ` (${skipped} ya estaban)` : ''}`);
    const left = driveOpen && window.innerWidth > 640 ? 340 : 0;
    setTimeout(() => fitView({ nodes: added.map((n) => ({ id: n.id })), padding: { left: left + 20, top: 80, right: 20, bottom: 20 }, maxZoom: 1, duration: 300 }), 80);
  };

  const onConnect = useCallback((c: Connection) => setEdges((es) => addEdge({ ...c, id: uid('e_') }, es)), [setEdges]);

  const centerPosition = () => {
    // Con el panel de Drive abierto (a la izquierda), centrar en el espacio que queda libre.
    const left = driveOpen && window.innerWidth > 640 ? 340 : 0;
    const p = screenToFlowPosition({ x: left + (window.innerWidth - left) / 2, y: window.innerHeight / 2 });
    const jitter = () => Math.round((Math.random() - 0.5) * 60);
    return { x: p.x - 110 + jitter(), y: p.y - 80 + jitter() };
  };

  const addNode = (kind: CardKind, imageId?: string, position = centerPosition()) => {
    const node: BoardNode = {
      id: uid('n_'),
      type: 'board',
      position,
      data: newCardData(kind, imageId),
      ...DEFAULT_SIZE[kind],
      selected: true,
    };
    setNodes((ns) => [...ns.map((n) => ({ ...n, selected: false })), node]);
    setEdges((es) => es.map((e) => ({ ...e, selected: false })));
  };

  const addImages = async (files: FileList | File[], position?: { x: number; y: number }) => {
    let i = 0;
    for (const file of Array.from(files)) {
      if (!file.type.startsWith('image/')) continue;
      const id = uid('i_');
      await storeImageFile(id, file);
      addNode('image', id, position ? { x: position.x + i * 30, y: position.y + i * 30 } : undefined);
      i++;
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    const dragged = e.dataTransfer.getData(DRIVE_DRAG_TYPE);
    if (dragged) {
      if ((e.target as HTMLElement).closest('.drive-panel')) return;
      const p = screenToFlowPosition({ x: e.clientX, y: e.clientY });
      addDriveFile(JSON.parse(dragged) as DriveFile, { x: p.x - 120, y: p.y - 40 });
      return;
    }
    if (e.dataTransfer.files.length) addImages(e.dataTransfer.files, screenToFlowPosition({ x: e.clientX, y: e.clientY }));
  };

  const setNodeData = (id: string, data: CardData) =>
    setNodes((ns) =>
      ns.map((n) => {
        if (n.id !== id) return n;
        // Al cambiar entre ícono y tarjeta, ajustar el tamaño.
        if (n.data.drive && n.data.display !== data.display) return { ...n, data, width: driveWidth(data), height: undefined };
        return { ...n, data };
      }),
    );
  const setEdgeLabel = (id: string, label: string) =>
    setEdges((es) => es.map((e) => (e.id === id ? { ...e, label } : e)));
  const deleteSelected = () => deleteElements({ nodes: selectedNodes, edges: selectedEdges });
  const clearSelection = () => {
    setNodes((ns) => ns.map((n) => (n.selected ? { ...n, selected: false } : n)));
    setEdges((es) => es.map((e) => (e.selected ? { ...e, selected: false } : e)));
  };

  const exportBoard = async () => {
    const board = clean(nodes, edges, viewport.current);
    const images: Record<string, string> = {};
    for (const id of imageIds(nodes)) {
      const blob = await loadImage(id);
      if (blob) images[id] = await blobToDataUrl(blob);
    }
    const blob = new Blob([JSON.stringify({ ...board, images })], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `tablero-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const importBoard = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as BoardFile & { images?: Record<string, string> };
      if (parsed.version !== 1 || !Array.isArray(parsed.nodes)) throw new Error();
      if (!confirm('Esto reemplaza el tablero actual por el del archivo. ¿Continuar?')) return;
      for (const [id, url] of Object.entries(parsed.images ?? {})) await saveImage(id, await dataUrlToBlob(url));
      setNodes(parsed.nodes);
      setEdges(parsed.edges ?? []);
      if (parsed.viewport) setViewport(parsed.viewport);
      else setTimeout(() => fitView(), 50);
      setStatus('Tablero importado');
    } catch {
      setStatus('Ese archivo no es un tablero válido');
    }
  };

  useEffect(() => {
    if (!status) return;
    const t = setTimeout(() => setStatus(''), 3000);
    return () => clearTimeout(t);
  }, [status]);

  return (
    <DriveRefreshContext.Provider value={refreshOne}>
    <div className="app" onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
      <ReactFlow<BoardNode, BoardEdge>
        nodes={shownNodes}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        edges={edges}
        nodeTypes={nodeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        connectionMode={ConnectionMode.Loose}
        defaultEdgeOptions={defaultEdgeOptions}
        defaultViewport={initial.viewport}
        fitView={!initial.viewport}
        fitViewOptions={{ maxZoom: 1, padding: 0.2 }}
        onMoveEnd={(_, vp) => {
          viewport.current = vp;
          setSaveTick((t) => t + 1);
        }}
        deleteKeyCode={['Backspace', 'Delete']}
        minZoom={0.1}
        maxZoom={3}
        connectionRadius={40}
      >
        <Background gap={24} />
        <Controls showInteractive={false} />
      </ReactFlow>

      <nav className="toolbar">
        <button className="btn" onClick={() => addNode('note')}>＋ Nota</button>
        <button className="btn" onClick={() => addNode('card')}>＋ Tarjeta</button>
        <button className="btn" onClick={() => imageInput.current?.click()}>＋ Imagen</button>
        <button className={`btn${driveOpen ? ' on' : ''}`} onClick={() => setDriveOpen((o) => !o)}>
          Drive{auth === 'expired' && hasDriveCards && <span className="dot" title="Hay que reconectar" />}
        </button>
        {hasSelection && (
          <button className="btn danger" onClick={deleteSelected}>Borrar</button>
        )}
        <span className="spacer" />
        <button className="btn ghost" onClick={exportBoard} title="Descargar una copia del tablero">Exportar</button>
        <button className="btn ghost" onClick={() => importInput.current?.click()} title="Cargar una copia del tablero">Importar</button>
        <input
          ref={imageInput}
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) addImages(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={importInput}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) importBoard(f);
            e.target.value = '';
          }}
        />
      </nav>

      {(inspectNode || inspectEdge) && (
        <Inspector
          node={inspectNode}
          edge={inspectEdge}
          onNodeData={setNodeData}
          onEdgeLabel={setEdgeLabel}
          onDelete={deleteSelected}
          onClose={clearSelection}
          minimized={panelMinimized}
          onToggleMinimized={() => setPanelMinimized((m) => !m)}
        />
      )}

      {driveOpen && <DrivePanel auth={auth} onAdd={(f) => addDriveFile(f)} onAddMany={addDriveFiles} onClose={() => setDriveOpen(false)} />}

      {status && <div className="toast">{status}</div>}
    </div>
    </DriveRefreshContext.Provider>
  );
}

export default function App({ startupMessage }: { startupMessage?: string }) {
  const [initial, setInitial] = useState<BoardFile>();

  useEffect(() => {
    requestPersistence();
    loadBoard()
      .then((b) => {
        const board = b ?? welcomeBoard();
        setInitial(board);
        pruneImages(imageIds(board.nodes)).catch(() => {});
      })
      .catch(() => setInitial(welcomeBoard()));
  }, []);

  if (!initial) return <div className="loading">Cargando…</div>;
  return (
    <ReactFlowProvider>
      <Board initial={initial} startupMessage={startupMessage} />
    </ReactFlowProvider>
  );
}
