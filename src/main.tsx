import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@xyflow/react/dist/style.css';
import './styles.css';
import App from './App';
import { consumeRedirect } from './google/auth';
import { registerSW } from 'virtual:pwa-register';

// Actualizar la app sola: al haber versión nueva se recarga (el tablero ya está guardado).
const updateSW = registerSW({ immediate: true });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') navigator.serviceWorker?.getRegistration().then((r) => r?.update());
});
void updateSW;

// Si venimos de la página de Google, guardar el permiso antes de mostrar nada.
const loginMessage = consumeRedirect();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App startupMessage={loginMessage} />
  </StrictMode>,
);
