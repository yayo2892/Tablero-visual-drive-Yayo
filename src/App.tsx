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
import { DriveRefreshContext, OpenFolderContext, TrashContext } from './google/DriveContext';
import DrivePanel, { DRIVE_DRAG_TYPE, loadRoot } from './google/DrivePanel';
import { AuthError, createFolder, FOLDER_MIME, ForbiddenError, listChildren, trashFile, uploadFile, type DriveFile } from './google/drive';
import { fetchLatest, infoFromFile } from './google/refresh';
import { useAuth } from './google/useAuth';
import Inspector from './Inspector';
import { DEFAULT_SIZE, driveWidth, ICON_WIDTH, newCardData, uid, type BoardEdge, type BoardFile, type BoardNode, type CardData, type CardKind } from './model';
import {
  blobToDataUrl,
  dataUrlToBlob,
  folderBoardKey,
  loadAllBoards,
  loadBoard,
  MAIN_BOARD,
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

/** Un lugar del tablero: el pizarrón principal o el de una carpeta de Drive. */
type Place = { key: string; name: string; folderId?: string };
const HOME: Place = { key: MAIN_BOARD, name: 'Inicio' };
const PATH_KEY = 'board:path';

type BoardProps = {
  initial: BoardFile;
  place: Place;
  path: Place[];
  onNavigate: (index: number) => void;
  onOpenFolder: (folder: { id: string; name: string }) => void;
  startupMessage?: string;
};

function Board({ initial, place, path, onNavigate, onOpenFolder, startupMessage }: BoardProps) {
  const [nodes, setNodes, onNodesChange] = useNodesState<BoardNode>(initial.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<BoardEdge>(initial.edges);
  const viewport = useRef<Viewport | undefined>(initial.viewport);
  const nodesRef = useRef(nodes);
  nodesRef.current = nodes;
  const [saveTick, setSaveTick] = useState(0);
  const [status, setStatus] = useState(startupMessage ?? '');
  const auth = useAuth();
  const [driveOpen, setDriveOpen] = useState(() => !!startupMessage || location.hash === '#drive');
  // El panel minimizado se queda así aunque selecciones otra cosa.
  const [panelMinimized, setPanelMinimized] = useState(false);
  const { screenToFlowPosition, deleteElements, setViewport, fitView } = useReactFlow<BoardNode, BoardEdge>();
  const imageInput = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const uploadInput = useRef<HTMLInputElement>(null);

  // Guardado automático (medio segundo después del último cambio).
  useEffect(() => {
    const t = setTimeout(() => {
      saveBoard(place.key, clean(nodes, edges, viewport.current)).catch(() => setStatus('No se pudo guardar'));
    }, 500);
    return () => clearTimeout(t);
  }, [nodes, edges, saveTick]);
  // Al salir de este pizarrón (abrir otra carpeta), guardar enseguida.
  const edgesRef = useRef(edges);
  edgesRef.current = edges;
  useEffect(
    () => () => {
      saveBoard(place.key, clean(nodesRef.current, edgesRef.current, viewport.current)).catch(() => {});
    },
    [],
  );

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
  const lastRefresh = useRef(0);
  const hasDriveCards = nodes.some((n) => n.data.drive);

  const applyLatest = (latest: Map<string, DriveFile | 'missing'>) =>
    setNodes((ns) =>
      ns.map((n) => {
        const d = n.data.drive;
        const f = d && latest.get(d.id);
        if (!d || !f) return n;
        let drive = f === 'missing' ? { ...d, status: 'missing' as const, thumbnailLink: undefined } : infoFromFile(f, d);
        // En el pizarrón de una carpeta, avisar si el archivo ya no está en ella.
        if (place.folderId && n.data.syncedFrom === place.folderId && f !== 'missing' && drive.status === 'ok' && f.parents && !f.parents.includes(place.folderId))
          drive = { ...drive, status: 'moved' };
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

  // Pizarrón de carpeta: al entrar, sumar lo nuevo de la carpeta y marcar lo que salió.
  const synced = useRef(false);
  useEffect(() => {
    if (!place.folderId || auth !== 'signedIn' || synced.current) return;
    synced.current = true;
    const folderId = place.folderId;
    listChildren(folderId)
      .then((files) => {
        const inFolder = new Set(files.map((f) => f.id));
        setNodes((ns) =>
          ns.map((n) => {
            const d = n.data.drive;
            if (!d || d.status !== 'ok' || n.data.syncedFrom !== folderId || inFolder.has(d.id)) return n;
            return { ...n, data: { ...n.data, drive: { ...d, status: 'moved' as const } } };
          }),
        );
        const fresh = nodesRef.current.length === 0;
        addDriveFiles(files, { quiet: true, focus: fresh });
      })
      .catch(() => setStatus('No se pudo leer la carpeta en Drive'));
  }, [auth, place.folderId]);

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
  const addDriveFiles = (files: DriveFile[], opts: { quiet?: boolean; focus?: boolean } = {}) => {
    const onBoard = new Set(nodesRef.current.flatMap((n) => (n.data.drive ? [n.data.drive.id] : [])));
    const fresh = files.filter((f) => !onBoard.has(f.id));
    if (!fresh.length) {
      if (!opts.quiet) setStatus('Todo eso ya está en el tablero');
      return;
    }
    const cols = Math.min(8, Math.ceil(Math.sqrt(fresh.length * 1.5)));
    // Debajo de todo lo que ya hay, para no tapar nada.
    const placed = nodesRef.current;
    const bottom = placed.length ? Math.max(...placed.map((n) => n.position.y + (n.measured?.height ?? n.height ?? 150))) : 0;
    const start = placed.length ? { x: Math.min(...placed.map((n) => n.position.x)), y: bottom + 80 } : opts.quiet ? { x: 0, y: 0 } : centerPosition();
    const added = fresh.map((f, i) => {
      const n = driveNode(f, { x: start.x + (i % cols) * 140, y: start.y + Math.floor(i / cols) * 150 });
      if (opts.quiet && place.folderId) n.data.syncedFrom = place.folderId;
      return n;
    });
    setNodes((ns) => [...ns.map((n) => (n.selected ? { ...n, selected: false } : n)), ...added]);
    const skipped = files.length - fresh.length;
    if (opts.quiet) {
      if (!opts.focus) setStatus(fresh.length === 1 ? 'Hay 1 elemento nuevo en la carpeta' : `Hay ${fresh.length} elementos nuevos en la carpeta`);
      else setTimeout(() => fitView({ maxZoom: 1, padding: 0.2, duration: 200 }), 80);
      return;
    }
    setStatus(`Agregados ${fresh.length}${skipped ? ` (${skipped} ya estaban)` : ''}`);
    const left = driveOpen && window.innerWidth > 640 ? 340 : 0;
    setTimeout(() => fitView({ nodes: added.map((n) => ({ id: n.id })), padding: { left: left + 20, top: 80, right: 20, bottom: 20 }, maxZoom: 1, duration: 300 }), 80);
  };

  // --- Crear, subir y mandar a la papelera en Drive ---
  // Lo nuevo se guarda en la carpeta que estás viendo; en Inicio, en la carpeta raíz ("life").
  const targetFolder = place.folderId ? { id: place.folderId, name: place.name } : loadRoot();
  const [busy, setBusy] = useState(false);

  const driveError = (e: unknown, what: string) =>
    setStatus(
      e instanceof AuthError
        ? 'Hay que reconectar con Google (botón Drive)'
        : e instanceof ForbiddenError
          ? `Drive no dejó ${what}. Puede que no tengas permiso sobre ese archivo.`
          : `No se pudo ${what}. Revisa tu conexión.`,
    );

  /** Pone en el pizarrón algo recién creado en Drive y lo selecciona. */
  const placeNew = (files: DriveFile[]) => {
    // Buscar un hueco libre cerca del centro, para no tapar otros íconos.
    const taken = nodesRef.current.map((n) => ({ x: n.position.x, y: n.position.y, w: n.measured?.width ?? n.width ?? ICON_WIDTH, h: n.measured?.height ?? n.height ?? 120 }));
    const free = (x: number, y: number) => !taken.some((t) => x < t.x + t.w + 10 && x + ICON_WIDTH + 10 > t.x && y < t.y + t.h + 10 && y + 120 > t.y);
    const c = centerPosition();
    // Lugares alrededor del centro, del más cercano al más lejano.
    const spots = Array.from({ length: 121 }, (_, i) => ({ x: c.x + ((i % 11) - 5) * 140, y: c.y + (Math.floor(i / 11) - 5) * 150 })).sort(
      (a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y),
    );
    const spot = () => spots.find((p) => free(p.x, p.y)) ?? c;
    const added = files.map((f) => {
      const pos = spot();
      taken.push({ ...pos, w: ICON_WIDTH, h: 120 });
      const n = driveNode(f, pos);
      if (place.folderId) n.data.syncedFrom = place.folderId;
      return { ...n, selected: files.length === 1 };
    });
    setNodes((ns) => [...ns.map((n) => (n.selected ? { ...n, selected: false } : n)), ...added]);
  };

  const newFolder = async () => {
    if (!targetFolder) return;
    const name = prompt(`Nombre de la nueva carpeta (dentro de “${targetFolder.name}”):`)?.trim();
    if (!name) return;
    setBusy(true);
    try {
      placeNew([await createFolder(name, targetFolder.id)]);
      setStatus(`Carpeta creada en Drive: ${name}`);
    } catch (e) {
      driveError(e, 'crear la carpeta');
    } finally {
      setBusy(false);
    }
  };

  const upload = async (files: File[]) => {
    if (!targetFolder || !files.length) return;
    setBusy(true);
    const done: DriveFile[] = [];
    try {
      for (const [i, file] of files.entries()) {
        setStatus(files.length > 1 ? `Subiendo ${i + 1} de ${files.length}: ${file.name}…` : `Subiendo ${file.name}…`);
        done.push(await uploadFile(file, targetFolder.id));
      }
      setStatus(done.length === 1 ? `Subido a “${targetFolder.name}”` : `Subidos ${done.length} archivos a “${targetFolder.name}”`);
    } catch (e) {
      driveError(e, 'subir el archivo');
    } finally {
      if (done.length) placeNew(done);
      // Drive tarda unos segundos en hacer la miniatura: pedirla de nuevo después.
      if (done.length) setTimeout(() => refreshDrive(done.map((f) => f.id)), 8000);
      setBusy(false);
    }
  };

  const trashNode = useCallback(async (nodeId: string) => {
    const node = nodesRef.current.find((n) => n.id === nodeId);
    const d = node?.data.drive;
    if (!d) return;
    const folder = d.mimeType === FOLDER_MIME;
    const ok = confirm(
      `¿Mandar “${d.name}” a la papelera de Drive?` +
        (folder ? '\n\nSe va con todo lo que tiene adentro.' : '') +
        '\n\nPodrás recuperarlo desde la papelera de Drive durante 30 días.',
    );
    if (!ok) return;
    try {
      await trashFile(d.id);
      setNodes((ns) => ns.filter((n) => n.id !== nodeId));
      setEdges((es) => es.filter((e) => e.source !== nodeId && e.target !== nodeId));
      setStatus(`“${d.name}” está en la papelera de Drive`);
    } catch (e) {
      driveError(e, 'mandarlo a la papelera');
    }
  }, []);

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
    <OpenFolderContext.Provider value={onOpenFolder}>
    <TrashContext.Provider value={trashNode}>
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
        {auth === 'signedIn' && targetFolder && (
          <>
            <button className="btn" disabled={busy} onClick={newFolder} title={`Crear una carpeta en “${targetFolder.name}”`}>＋ Carpeta</button>
            <button className="btn" disabled={busy} onClick={() => uploadInput.current?.click()} title={`Subir archivos a “${targetFolder.name}”`}>⇪ Subir</button>
          </>
        )}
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
          ref={uploadInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) upload(Array.from(e.target.files));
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

      {path.length > 1 && (
        <nav className="crumbbar" aria-label="Ruta">
          {path.map((p, i) => (
            <span key={p.key}>
              {i > 0 && <span className="crumb-sep">›</span>}
              <button className="crumb" onClick={() => onNavigate(i)} disabled={i === path.length - 1}>
                {i === 0 ? '⌂ ' : ''}
                {p.name}
              </button>
            </span>
          ))}
        </nav>
      )}

      {driveOpen && <DrivePanel auth={auth} onAdd={(f) => addDriveFile(f)} onAddMany={addDriveFiles} onClose={() => setDriveOpen(false)} />}

      {status && <div className="toast">{status}</div>}
    </div>
    </TrashContext.Provider>
    </OpenFolderContext.Provider>
    </DriveRefreshContext.Provider>
  );
}

function loadPath(): Place[] {
  try {
    const p = JSON.parse(localStorage.getItem(PATH_KEY) ?? 'null') as Place[] | null;
    if (Array.isArray(p) && p.length && p[0].key === MAIN_BOARD) return p;
  } catch {
    /* ruta dañada: volver al inicio */
  }
  return [HOME];
}

export default function App({ startupMessage }: { startupMessage?: string }) {
  const [path, setPathRaw] = useState<Place[]>(loadPath);
  // El aviso de inicio de sesión solo se muestra en el primer pizarrón.
  const [message, setMessage] = useState(startupMessage);
  const setPath: typeof setPathRaw = (p) => {
    setMessage(undefined);
    setPathRaw(p);
  };
  const place = path[path.length - 1];
  const [loaded, setLoaded] = useState<{ key: string; board: BoardFile }>();

  useEffect(() => {
    requestPersistence();
    // Borrar imágenes que no usa ningún pizarrón.
    loadAllBoards()
      .then((bs) => pruneImages(new Set(bs.flatMap((b) => [...imageIds(b.nodes)]))))
      .catch(() => {});
  }, []);

  useEffect(() => {
    localStorage.setItem(PATH_KEY, JSON.stringify(path));
    let alive = true;
    const empty: BoardFile = { version: 1, nodes: [], edges: [] };
    loadBoard(place.key)
      .then((b) => alive && setLoaded({ key: place.key, board: b ?? (place.folderId ? empty : welcomeBoard()) }))
      .catch(() => alive && setLoaded({ key: place.key, board: place.folderId ? empty : welcomeBoard() }));
    return () => {
      alive = false;
    };
  }, [place.key]);

  const openFolder = useCallback(
    (f: { id: string; name: string }) =>
      setPath((p) => {
        // Si la carpeta ya está en la ruta, volver hasta ella en vez de repetirla.
        const i = p.findIndex((x) => x.folderId === f.id);
        return i >= 0 ? p.slice(0, i + 1) : [...p, { key: folderBoardKey(f.id), name: f.name, folderId: f.id }];
      }),
    [],
  );

  if (!loaded || loaded.key !== place.key) return <div className="loading">Cargando…</div>;
  return (
    <ReactFlowProvider key={place.key}>
      <Board
        key={place.key}
        initial={loaded.board}
        place={place}
        path={path}
        onNavigate={(i) => setPath((p) => p.slice(0, i + 1))}
        onOpenFolder={openFolder}
        startupMessage={message}
      />
    </ReactFlowProvider>
  );
}
