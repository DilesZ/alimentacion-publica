# Base de datos (P3)

Estado: **código listo, base todavía no creada**. La base Neon y el
cliente OAuth de Google son pasos manuales de David (panel de Vercel y
Google Cloud Console). Hasta que existan, la app funciona sin sesión
como antes y las rutas `/api/auth/*` y de datos responden `503`.

## Variables de entorno exactas

En Vercel (Production y Preview):

| Variable | Origen |
|---|---|
| `DATABASE_URL` | La inyecta Neon (conexión pooled). |
| `DATABASE_URL_UNPOOLED` | La inyecta Neon (conexión directa, para migraciones). |
| `BETTER_AUTH_SECRET` | Secreto aleatorio de 32+ caracteres, generado por David y pegado solo en Vercel. Nunca en el repo ni en el chat. |
| `BETTER_AUTH_URL` | Origen de producción, p. ej. `https://alimentacion-publica.vercel.app`. |
| `GOOGLE_CLIENT_ID` | Cliente OAuth de Google Cloud Console. |
| `GOOGLE_CLIENT_SECRET` | Secreto del cliente OAuth, solo en Vercel. Nunca en el repo ni en el chat. |
| `AUTH_EMAIL_PASSWORD_ENABLED` | Opcional. `false` en la v1 (solo Google). No activar hasta elegir proveedor de email y dominio. |

En Google Cloud Console, el URI de redirección autorizado debe ser:

```text
https://alimentacion-publica.vercel.app/api/auth/callback/google
```

## Crear las tablas (cuando exista Neon)

1. Tablas de Better Auth (`user`, `session`, `account`, `verification`),
   con las variables cargadas en el entorno local o desde un entorno
   con acceso a la base:

   ```bash
   npx auth@latest migrate --config ./api/_lib/auth.ts --yes
   ```

2. Tablas propias (`profiles`, `plans`, `plan_days`, `plan_meals`,
   `manual_overrides`, `eating_out_days`, `shopping_lists`,
   `shopping_items`, `sync_meta`):

   ```bash
   psql "$DATABASE_URL_UNPOOLED" -f db/migrations/001_app_tables.sql
   ```

La migración propia es idempotente. Todas las tablas cuelgan de
`"user"` con `ON DELETE CASCADE`, así que `DELETE /api/me` borra la
cuenta y todos sus datos (RGPD).

## Qué queda sin verificar hasta que exista la base

- Login real con Google (callback, cookies de sesión).
- Migración real desde localStorage y sincronización entre dispositivos.
- Que la CLI de Better Auth genera las tablas contra Neon sin ajustes.
- El SQL propio contra una base real (está revisado y es idempotente,
  pero no ejecutado).

Lo verificado en local: tests unitarios de rutas con sesión y
repositorio falsos (401 sin sesión, migración idempotente, perfil,
plan, borrado), validación de entrada, build y la app sin sesión.
