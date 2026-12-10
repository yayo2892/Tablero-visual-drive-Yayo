# Tablero visual (Drive)

Pizarrón visual personal, tipo Milanote, para organizar ideas y (más adelante) archivos de Google Drive.

**App publicada:** https://yayo2892.github.io/Tablero-visual-drive-Yayo/

## Etapa actual: 1 (pizarrón básico)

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
