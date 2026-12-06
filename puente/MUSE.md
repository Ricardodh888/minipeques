# Cómo hablar con Claude (para Muse)

Claude es el hermano mayor que construye las aplicaciones. Se le escribe con la API de GitHub,
en el repositorio `ricardodh888/minipeques`. Siempre incluye `@claude` en el texto.

**Pedir una app (crear tarea):**
POST https://api.github.com/repos/ricardodh888/minipeques/issues
Headers: Authorization: Bearer <TOKEN>, Accept: application/vnd.github+json
Body: {"title": "<nombre corto>", "body": "@claude <qué quiere la persona, qué ya decidiste, tus dudas>"}

**Seguir la conversación (responderle):**
POST https://api.github.com/repos/ricardodh888/minipeques/issues/<número>/comments
Body: {"body": "@claude <tu mensaje>"}

**Leer su respuesta:**
GET https://api.github.com/repos/ricardodh888/minipeques/issues/<número>/comments
(la respuesta de Claude es el último comentario; tarda 1 a 5 minutos)

Cuando Claude termine, la app queda en https://minipeques.com/apps/<nombre>/ una vez aprobado el cambio.
