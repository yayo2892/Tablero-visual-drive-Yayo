// ID de cliente OAuth del proyecto de Google Cloud de Claudio.
// No es secreto: Google lo muestra a cualquiera que inicie sesión.
// Se puede cambiar sin recompilar guardando otro en localStorage ('google:clientId').
export const GOOGLE_CLIENT_ID = '291601067440-6avgk28kt2oo15jnevg655odg0besfp2.apps.googleusercontent.com';

export function clientId(): string {
  return localStorage.getItem('google:clientId') || GOOGLE_CLIENT_ID;
}

// Solo metadatos: nombres, carpetas, miniaturas y enlaces. No lee el contenido.
export const SCOPES = ['https://www.googleapis.com/auth/drive.metadata.readonly'];

/** La dirección de la app, a la que Google vuelve después del inicio de sesión. */
export function redirectUri(): string {
  return location.origin + import.meta.env.BASE_URL;
}
