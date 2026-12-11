import { createContext, useContext } from 'react';
import type { DriveInfo } from '../model';

/** Permite que una tarjeta pida a Drive datos frescos de su archivo. */
export const DriveRefreshContext = createContext<(fileId: string) => void>(() => {});
export const useDriveRefresh = () => useContext(DriveRefreshContext);

/** Abre una carpeta de Drive como pizarrón propio. */
export const OpenFolderContext = createContext<(folder: Pick<DriveInfo, 'id' | 'name'>) => void>(() => {});
export const useOpenFolder = () => useContext(OpenFolderContext);

/** Manda a la papelera de Drive el archivo de una tarjeta (pide confirmación). */
export const TrashContext = createContext<(nodeId: string) => void>(() => {});
export const useTrash = () => useContext(TrashContext);
