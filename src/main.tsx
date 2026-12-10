import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@xyflow/react/dist/style.css';
import './styles.css';
import App from './App';
import { consumeRedirect } from './google/auth';

// Si venimos de la página de Google, guardar el permiso antes de mostrar nada.
const loginMessage = consumeRedirect();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App startupMessage={loginMessage} />
  </StrictMode>,
);
