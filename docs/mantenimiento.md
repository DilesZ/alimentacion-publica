# Plan de mantenimiento

## Objetivo

Mantener actualizados precios, disponibilidad y surtido de productos para Mercadona y Consum de Paiporta.

## Frecuencia recomendada

- Precios: revision semanal.
- Disponibilidad: revision bisemanal o ante cambios estacionales.
- Nutrientes: revision trimestral.
- Recetas y objetivos: revision semestral con supervision nutricional.

## Precios reales de Mercadona [P5]

Desde la P5, el coste de la compra sale del catálogo curado
`src/data/mercadonaPrices.ts`: para cada alimento que puede acabar en
la lista, el producto real de Mercadona con formato, precio por
envase, precio por kg/l, fecha del precio y URL de la fuente. Los
precios de `src/data/catalog.ts` quedan solo como estimación interna
para puntuar recetas en el generador y como respaldo marcado de los
alimentos sin precio verificado (hoy: levadura nutricional y patata).

### De dónde salen los precios

- Las fichas públicas de `tienda.mercadona.es` exigen código postal y
  no muestran el precio en la lectura pública sin sesión, y su
  `robots.txt` desautoriza `/api`: **no se usa la API interna** ni
  scraping masivo.
- Los precios se leen en las fichas públicas de QuéFalta
  (quefalta.es), que publica los precios de la tienda online de
  Mercadona con fecha y precio por kilo/litro. Es su precio de
  referencia de la Comunidad de Madrid: puede variar según la zona y
  la tienda, y la app lo dice («Precios de Mercadona a [fecha]; total
  estimado», sin afiliación).
- Cada precio lleva fuente y fecha, o no va: si un producto no se
  localiza, se deja sin verificar y la UI lo marca como «Precio
  estimado sin verificar». Nada de inventar precios.

### Refresco semanal (manual, ~15 minutos)

1. Abrir `src/data/mercadonaPrices.ts` y recorrer las entradas: cada
   una enlaza su ficha de QuéFalta (`sourceUrl`) y, cuando se conoce,
   la ficha oficial de Mercadona (`mercadonaUrl`). La lista de URLs a
   revisar es la del propio archivo; también sirven los listados
   https://quefalta.es/supermercados/mercadona/marca-blanca/ y
   https://quefalta.es/supermercados/mercadona/fruta-y-verdura/
2. En cada ficha, comprobar **precio y formato** (el envase puede
   cambiar de gramos sin cambiar de nombre: p. ej. el chocolate
   Classic pasó a tableta extrafina de 125 g). Si el formato cambia,
   actualizar `formatLabel` y `packSizeGrams` además del precio; en
   legumbres cocidas, `packSizeGrams` es el peso escurrido.
3. Si un producto desaparece o se renombra, buscar el equivalente en
   QuéFalta; si no hay equivalente claro, mover el alimento a
   `UNVERIFIED_PRICE_FOOD_IDS` en vez de dejar un precio viejo como
   si fuera actual. Y al revés: si la levadura nutricional o la
   patata aparecen, añadir su entrada y sacarlos de la lista.
4. Actualizar `MERCADONA_PRICE_DATE`, `MERCADONA_PRICE_DATE_LABEL` y
   `MERCADONA_PRICES_CHECKED_AT` con la fecha que indiquen las fichas
   y la de la consulta.
5. Medir y probar antes de subir:

```bash
node_modules/.bin/esbuild scripts/measure-prices.ts --bundle --platform=node --format=esm --outfile=/tmp/measure-prices.mjs
node /tmp/measure-prices.mjs   # coste por modo/variante y cobertura
npm test
npm run build
```

6. Subir el cambio a `main` en un solo envío agrupado, como el resto
   de piezas. Sin cron ni servicios externos: el refresco es manual
   y el coste sigue siendo cero.

## Procedimiento operativo (resto del catálogo)

1. Revisar ticket de compra, web oficial o visita en tienda.
2. Actualizar `src/data/catalog.ts`:
   - precio;
   - tamano de envase;
   - seccion;
   - disponibilidad;
   - alternativas.
3. Ejecutar:

```bash
npm run build
```

4. Validar que la interfaz sigue mostrando costes y agrupaciones correctamente.
5. Desplegar nueva version.

## Indicadores a revisar

- Desviacion entre precio real y precio modelado.
- Ingredientes sin alternativa.
- Nutrientes que dependen de un solo alimento fortificado.
- Incrementos de coste por encima del presupuesto habitual de usuario.

## Advertencia sobre los precios

Los precios de `src/data/mercadonaPrices.ts` llevan fecha y fuente por
producto; los de `src/data/catalog.ts` no: solo figuran el importe, el
tamano de envase, la seccion y la cadena. Esos últimos son estimación
interna del generador y respaldo de los alimentos sin precio
verificado, nunca se presentan como precio real.

## Proxima evolucion recomendada

- Conectar un backend con historial de precios.
- Crear tareas programadas para sincronizacion semiautomatica.
- Mantener fuentes por tienda concreta y fecha de captura.
