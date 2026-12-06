// API de MiniPeques para que Muse (u otro cliente) le pida ayuda a Claude.
// Sin dependencias. Requiere Node 18+.
//
// Variables de entorno:
//   ANTHROPIC_API_KEY  clave de Anthropic (obligatoria para /v1/ayuda)
//   MUSE_API_KEY       clave que Muse debe mandar como "Authorization: Bearer ..."
//   MODEL              modelo de Claude (por defecto claude-sonnet-5-5)
//   PORT               puerto (por defecto 8787)
//   ANTHROPIC_BASE_URL solo para pruebas

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = Number(process.env.PORT) || 8787;
const MODEL = process.env.MODEL || 'claude-sonnet-5-5';
const BASE = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
const CATALOGO = path.join(__dirname, '..', 'catalogo.json');
const MAX_BODY = 64 * 1024;
const MAX_VUELTAS = 6;

const cargar = () => JSON.parse(fs.readFileSync(CATALOGO, 'utf8'));
const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

function buscar({ q, edad, genero, precio_max } = {}) {
  const cat = cargar();
  return cat.piezas.filter((p) =>
    (!q || norm(p.nombre).includes(norm(q))) &&
    (!edad || norm(p.edad) === norm(edad)) &&
    (!genero || norm(p.genero) === norm(genero)) &&
    (precio_max == null || p.precio <= precio_max)
  ).map(({ origen, ...p }) => p);
}

// ---- Herramientas que Claude puede usar para ayudar a Muse ----
const TOOLS = [
  {
    name: 'buscar_piezas',
    description: 'Busca prendas en el catálogo de MiniPeques. Todos los filtros son opcionales.',
    input_schema: {
      type: 'object',
      properties: {
        q: { type: 'string', description: 'Texto a buscar en el nombre (marca o tipo de prenda)' },
        edad: { type: 'string', description: 'Talla/edad, ej. "2T", "4-5T"' },
        genero: { type: 'string', description: '"Niña" o "Niño"' },
        precio_max: { type: 'number', description: 'Precio máximo en USD' },
      },
    },
    run: (i) => buscar(i),
  },
  {
    name: 'info_tienda',
    description: 'Datos generales de la tienda y fecha de última actualización del catálogo.',
    input_schema: { type: 'object', properties: {} },
    run: () => { const c = cargar(); const { pedidos_url, ...tienda } = c.tienda; return { tienda, actualizado: c.actualizado, total_piezas: c.piezas.length }; },
  },
];

const SYSTEM = 'Eres el asistente de MiniPeques, una tienda de ropa infantil. Muse (otra aplicación) te hace peticiones por API. ' +
  'Responde en español, claro y breve. Usa las herramientas para consultar el catálogo real; no inventes prendas ni precios.';

async function llamarClaude(messages) {
  const r = await fetch(BASE + '/v1/messages', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: MODEL, max_tokens: 1024, system: SYSTEM, messages,
      tools: TOOLS.map(({ run, ...t }) => t),
    }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error((data.error && data.error.message) || 'Error de Anthropic'); e.status = 502; throw e; }
  return data;
}

async function ayuda(mensaje, historial = []) {
  const messages = [...historial, { role: 'user', content: mensaje }];
  for (let i = 0; i < MAX_VUELTAS; i++) {
    const res = await llamarClaude(messages);
    if (res.stop_reason !== 'tool_use') {
      return res.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
    }
    messages.push({ role: 'assistant', content: res.content });
    const resultados = res.content.filter((b) => b.type === 'tool_use').map((b) => {
      const t = TOOLS.find((x) => x.name === b.name);
      let content, is_error = false;
      try { content = JSON.stringify(t ? t.run(b.input || {}) : { error: 'herramienta desconocida' }); }
      catch (e) { content = String(e.message); is_error = true; }
      return { type: 'tool_result', tool_use_id: b.id, content, is_error };
    });
    messages.push({ role: 'user', content: resultados });
  }
  const e = new Error('Claude no terminó de responder a tiempo'); e.status = 504; throw e;
}

// ---- HTTP ----
const json = (res, code, obj) => { const b = JSON.stringify(obj); res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(b); };

function autorizado(req) {
  const key = process.env.MUSE_API_KEY;
  if (!key) return false; // sin clave configurada, nadie entra
  const m = /^Bearer (.+)$/.exec(req.headers.authorization || '');
  if (!m) return false;
  const a = Buffer.from(m[1]), b = Buffer.from(key);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function leerBody(req) {
  return new Promise((resolve, reject) => {
    let n = 0; const parts = [];
    req.on('data', (c) => { n += c.length; if (n > MAX_BODY) { reject(Object.assign(new Error('Cuerpo demasiado grande'), { status: 413 })); req.destroy(); } else parts.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(parts).toString() || '{}')); } catch { reject(Object.assign(new Error('JSON inválido'), { status: 400 })); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname.replace(/\/+$/, '') || '/';

    if (req.method === 'GET' && p === '/health') return json(res, 200, { ok: true });
    if (req.method === 'GET' && p === '/openapi.json') return json(res, 200, require('./openapi.json'));

    if (!autorizado(req)) return json(res, 401, { error: 'No autorizado' });

    if (req.method === 'GET' && p === '/v1/piezas') {
      const q = url.searchParams;
      return json(res, 200, buscar({ q: q.get('q'), edad: q.get('edad'), genero: q.get('genero'), precio_max: q.has('precio_max') ? Number(q.get('precio_max')) : undefined }));
    }
    const m = /^\/v1\/piezas\/([\w-]+)$/.exec(p);
    if (req.method === 'GET' && m) {
      const pieza = buscar().find((x) => x.id === m[1]);
      return pieza ? json(res, 200, pieza) : json(res, 404, { error: 'Pieza no encontrada' });
    }
    if (req.method === 'POST' && p === '/v1/ayuda') {
      if (!process.env.ANTHROPIC_API_KEY) return json(res, 500, { error: 'Falta ANTHROPIC_API_KEY en el servidor' });
      const body = await leerBody(req);
      if (typeof body.mensaje !== 'string' || !body.mensaje.trim()) return json(res, 400, { error: 'Falta "mensaje"' });
      const historial = Array.isArray(body.historial) ? body.historial.filter((h) => h && (h.role === 'user' || h.role === 'assistant') && typeof h.content === 'string') : [];
      return json(res, 200, { respuesta: await ayuda(body.mensaje.trim(), historial) });
    }
    json(res, 404, { error: 'Ruta no encontrada' });
  } catch (e) {
    json(res, e.status || 500, { error: e.status ? e.message : 'Error interno' });
  }
});

if (require.main === module) server.listen(PORT, () => console.log(`API MiniPeques en :${PORT}`));
module.exports = server;
