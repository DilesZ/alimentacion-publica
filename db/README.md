# Base de datos (P3/P4)

Estado: **base Neon creada y conectada** (2026-12-11, plan Free,
Frankfurt, en los tres entornos de Vercel). [P4] El login de la v1 es
sencillo con email y contraseña, **sin Google** (decisión de David,
2026-12-11, 11:28 CET): no hay cliente OAuth ni variables de Google,
y no hacen falta. Sin verificación de email ni recuperación de
contraseña por correo hasta que haya nombre y dominio definitivos.
Falta crear las tablas y activar la bandera en Vercel al subir la P4.

## Variables de entorno exactas

En Vercel (Production, Preview y Development):

| Variable | Origen |
|---|---|
| `DATABASE_URL` | La inyecta Neon (conexión pooled). Ya existe. |
| `DATABASE_URL_UNPOOLED` | La inyecta Neon (conexión directa, para migraciones). Ya existe. |
| `BETTER_AUTH_SECRET` | Secreto aleatorio de 32+ caracteres, solo en Vercel. Nunca en el repo ni en el chat. Ya existe. |
| `BETTER_AUTH_URL` | Origen de producción: `https://alimentacion-publica.vercel.app`. Ya existe. |
| `AUTH_EMAIL_PASSWORD_ENABLED` | `true` para activar el registro y acceso con email y contraseña (método de la v1). |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Opcionales, no usadas en la v1. El proveedor Google solo se activa si existen las dos; sin ellas el login funciona igual. |

## Crear las tablas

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
cuenta y todos sus datos (RGPD). El esquema no cambia en la P4:
email+contraseña usa las mismas tablas de Better Auth (`account`
guarda el hash de la contraseña).

## Qué queda sin verificar hasta crear las tablas

- Registro y acceso reales contra Neon (cookies de sesión).
- Migración real desde localStorage y sincronización entre dispositivos.
- Que la CLI de Better Auth genera las tablas contra Neon sin ajustes.
- El SQL propio contra la base real (está revisado y es idempotente,
  pero no ejecutado).

Lo verificado en local: handler real de Better Auth con adaptador en
memoria (registro, sesión, email duplicado, contraseña incorrecta
con error genérico, contraseña corta), rutas de datos con sesión y
repositorio falsos (401 sin sesión, migración idempotente, perfil,
plan, borrado), validación de entrada, build y la app sin sesión.
