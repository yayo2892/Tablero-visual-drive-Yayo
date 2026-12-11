import { createContext, useContext } from 'react';

/** Permite que una tarjeta pida a Drive datos frescos de su archivo. */
export const DriveRefreshContext = createContext<(fileId: string) => void>(() => {});
export const useDriveRefresh = () => useContext(DriveRefreshContext);
