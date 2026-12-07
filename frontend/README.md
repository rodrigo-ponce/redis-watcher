# Frontend

React + [Vite](https://vite.dev). Requiere Node 20.19+ (o 22.12+).

## Scripts

- `npm start` / `npm run dev`: servidor de desarrollo en http://localhost:3000. Las peticiones a `/api` se redirigen al backend en http://localhost:5000 (ver `vite.config.js`).
- `npm run build`: genera la versión de producción en `build/`, que el backend sirve como estáticos.
- `npm run preview`: sirve localmente el contenido de `build/`.
- `npm test`: ejecuta los tests con Vitest.
