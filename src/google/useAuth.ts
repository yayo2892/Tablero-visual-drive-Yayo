import { useEffect, useState } from 'react';
import { authState, onAuthChange, rememberEmail, signedInEmail, type AuthState } from './auth';
import { aboutMe } from './drive';

/** Estado de la sesión de Google; se revisa cada minuto y al volver a la app. */
export function useAuth(): AuthState {
  const [state, setState] = useState<AuthState>(authState);
  useEffect(() => {
    const check = () => setState(authState());
    const off = onAuthChange(check);
    const t = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      off();
      clearInterval(t);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  useEffect(() => {
    if (state === 'signedIn' && !signedInEmail())
      aboutMe()
        .then((u) => u.emailAddress && rememberEmail(u.emailAddress))
        .catch(() => {});
  }, [state]);
  return state;
}
