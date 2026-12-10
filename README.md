# Tablero visual (Drive)

Pizarrón visual personal, tipo Milanote, para organizar ideas y (más adelante) archivos de Google Drive.

**App publicada:** https://yayo2892.github.io/Tablero-visual-drive-Yayo/

## Etapa actual: 2 (conexión con Drive)

- Botón **Drive**: inicia sesión con Google y muestra tu carpeta `life` y sus subcarpetas (nada de fuera de ella).
- Toca un archivo para agregarlo como tarjeta; con ＋ agregas una carpeta. La tarjeta muestra la miniatura de Drive (o un ícono), el nombre, el tipo y la fecha, y abre el archivo en Drive.
- Al abrir la app (y al volver a ella) se piden a Drive los datos actuales: nombre, miniatura, fecha y si se borró.
- Permiso pedido: solo `drive.metadata.readonly` (ve nombres y miniaturas, no el contenido).
- El inicio de sesión es por redirección (no ventana emergente) porque es lo que funciona en la app instalada en iPad/iPhone. El permiso dura una hora; después se toca "Reconectar".
- El ID de cliente OAuth está en `src/google/config.ts`.

## Etapa 1 (pizarrón básico)

- Notas, tarjetas con campos (texto, texto largo, imagen, etiquetas, enlace) e imágenes.
- Flechas entre tarjetas (arrastrando desde los puntos del borde), con texto opcional.
- Todo se guarda solo en el navegador del dispositivo (IndexedDB). Exportar/Importar sirve de respaldo o para pasar el tablero a otro dispositivo.
- PWA: se puede instalar en la pantalla de inicio.

## Desarrollo

```bash
npm install
npm run dev     # servidor local
npm run build   # compila en dist/
```

Cada cambio en `main` se publica solo en GitHub Pages (ver `.github/workflows/deploy.yml`).

## Decisiones

- **Librería del pizarrón: React Flow** (`@xyflow/react`, licencia MIT, gratis sin condiciones). Está pensada para "cajas conectadas con flechas", que es justo este tablero, y funciona con toque en iPad. tldraw es más de dibujo libre y su licencia pide una clave para usarse en un sitio publicado; Konva es de más bajo nivel y habría que programar a mano las flechas, la selección y el zoom.
- **Modelo de tarjeta:** cada tarjeta es una lista de campos (`src/model.ts`), para que las plantillas de la etapa 4 solo definan qué campos lleva y cómo se ve.
