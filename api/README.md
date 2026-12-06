# API MiniPeques para Muse

Servicio Node (sin dependencias, Node 18+) con el que Muse le pide ayuda a Claude.
Claude consulta el catálogo real (`catalogo.json`) antes de responder.
GitHub Pages solo sirve archivos estáticos, así que este servicio se despliega aparte
(Render, Railway, Fly, un VPS, etc.).

## Arrancar

```bash
export ANTHROPIC_API_KEY=sk-ant-...   # clave de Anthropic
export MUSE_API_KEY=$(openssl rand -hex 24)   # clave que usará Muse
node api/server.js
```

## Endpoints (todos con `Authorization: Bearer $MUSE_API_KEY`, salvo /health y /openapi.json)

| Método | Ruta | Para qué |
|---|---|---|
| POST | `/v1/ayuda` | `{"mensaje": "...", "historial": [...]}` → `{"respuesta": "..."}` |
| GET | `/v1/piezas?q=&edad=&genero=&precio_max=` | Buscar prendas |
| GET | `/v1/piezas/{id}` | Ver una prenda |
| GET | `/openapi.json` | Esquema OpenAPI para configurar Muse |

```bash
curl -H "Authorization: Bearer $MUSE_API_KEY" -H 'content-type: application/json' \
  -d '{"mensaje":"¿Qué blusas de niña tienes por menos de $8?"}' http://localhost:8787/v1/ayuda
```

Sin `MUSE_API_KEY` configurada el servidor rechaza todo (401). Modelo por defecto: `claude-sonnet-5-5` (cámbialo con `MODEL`).
