# SERPTracker Pro

Aplicación web SEO full-stack (estilo Pro Rank Tracker) para monitorizar posiciones en Google **sin gastar dinero en proxies**, combinando rotación inteligente de APIs SERP con capa gratuita y sincronización oficial con **Google Search Console**.

## Stack tecnológico

- **Frontend**: React 19 + Vite + TypeScript + Tailwind CSS + Lucide Icons + Recharts (modo oscuro/claro).
- **Backend**: Node.js + Express + SQLite (`better-sqlite3`) en el puerto `3001` con CORS y Server-Sent Events (SSE).
- **Google Search Console**: Integración oficial OAuth 2.0 mediante `googleapis`.

## Funcionalidades principales

- **Motor SERP sin proxies (`server/services/rankChecker.js`)**:
  - Adaptadores modulares para **Cloro**, **SerpStack**, **ScraperAPI**, **Scrapingdog** y un **Simulador Local JSON** para pruebas sin consumo de créditos.
  - Auto-reset mensual de cuotas según `reset_day` y failover automático ante errores HTTP `429`/`403`.
  - Progreso en tiempo real vía SSE (`POST /api/keywords/:id/check`, `/check-all`, `/check-due`).
- **Google Search Console (`server/services/gscSync.js`)**:
  - Flujo OAuth 2.0 completo (`/api/gsc/credentials`, `/api/gsc/auth-url`, `/api/gsc/callback`, `/api/gsc/sites`).
  - Sincronización de los últimos 7 días (`/api/projects/:id/sync-gsc`) con opción `discoverNew: true` para importar las top 30 consultas con más impresiones sin consumir créditos SERP.
- **Dashboard Pro Rank Tracker & Evolución Histórica**:
  - KPIs globales y por proyecto, alta de keywords en bloque, filtros avanzados, edición inline de prioridad/frecuencia y panel lateral histórico con gráfica de eje Y invertido diferenciando datos `SERP` y `GSC`.
- **Exportación, Informes PDF y Backup/Restauración**:
  - Exportación CSV con BOM UTF-8 compatible con Excel.
  - Vista previa de informe tipo agencia optimizado para `window.print()` / PDF (`@media print`).
  - Backup completo y restauración atómica en JSON (`projects`, `keywords`, `rankings`, `api_providers`) + descarga `.db` de SQLite.

## Instalación y puesta en marcha

Requiere **Node.js 20+**.

```bash
git clone https://github.com/Legnatore/serptracker.git
cd serptracker

npm install
npm rebuild better-sqlite3

# Inicia Express (:3001) y Vite (:5173) de forma concurrente
npm run dev
```

### Scripts disponibles

- `npm run dev`: Arranca backend (`http://localhost:3001`) y frontend (`http://localhost:5173`) a la vez.
- `npm run dev:server`: Arranca únicamente el servidor API con recarga automática.
- `npm run dev:client`: Arranca únicamente Vite.
- `npm test`: Ejecuta la batería de tests del motor SERP y Google Search Console.
- `npm run lint`: Ejecuta `oxlint`.
- `npm run build`: Compila TypeScript y genera el bundle de producción.
