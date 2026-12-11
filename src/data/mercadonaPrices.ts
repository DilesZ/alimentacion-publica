// Catálogo curado de precios reales de Mercadona [P5].
//
// Qué es: para cada alimento del catálogo de recetas (src/data/catalog.ts)
// que puede acabar en la lista de la compra, el producto real de
// Mercadona que se compraría, con su formato, su precio y la fuente.
//
// Cómo se obtuvieron (2026-12-11): las fichas públicas de
// tienda.mercadona.es exigen código postal y no muestran el precio en
// la lectura pública sin sesión, y su robots.txt desautoriza /api, así
// que NO se usa la API interna. Los precios se leyeron en las fichas
// públicas de QuéFalta (quefalta.es), que publica los precios de la
// tienda online de Mercadona con fecha (9 de diciembre de 2026) y
// precio por kilo/litro. Es el precio de referencia de la Comunidad de
// Madrid que usa QuéFalta: puede variar según la zona y la tienda, y
// la UI lo dice. Cada entrada enlaza su ficha de QuéFalta como fuente
// y, cuando se conoce, la ficha oficial de Mercadona.
//
// Sin precio verificado: nutritional_yeast (no aparece en QuéFalta;
// posible descatalogado en la tienda online) y potato (la malla fresca
// no se localizó en QuéFalta). Esos dos caen a la estimación anterior
// de catalog.ts y la UI los marca como «precio estimado sin verificar».
// Nada de inventar precios: cada precio lleva fuente y fecha, o no va.
//
// Actualización semanal: ver docs/mantenimiento.md («Precios reales de
// Mercadona [P5]»). Al refrescar, cambiar MERCADONA_PRICE_DATE y
// MERCADONA_PRICES_CHECKED_AT y revisar formato además de precio.

export const MERCADONA_PRICE_DATE = "2026-12-09";
export const MERCADONA_PRICES_CHECKED_AT = "2026-12-11";
export const MERCADONA_PRICE_DATE_LABEL = "9 dic 2026";

export interface MercadonaPrice {
  /** Nombre del producto real en Mercadona. */
  productName: string;
  /** Formato legible del envase (p. ej. «Paquete 500 g», «Pieza»). */
  formatLabel: string;
  /**
   * Gramos útiles por envase para calcular envases necesarios. En
   * legumbres cocidas es el peso escurrido (lo que usan las recetas),
   * no el peso total del tarro. En piezas de fruta/verdura es el peso
   * de referencia de la pieza.
   */
  packSizeGrams: number;
  /** Precio del envase en €. */
  price: number;
  /** Precio por kg/l publicado por la fuente, si lo publica. */
  pricePerUnit?: number;
  priceUnit?: "kg" | "l";
  /** Ficha pública donde se leyó el precio (QuéFalta). */
  sourceUrl: string;
  /** Ficha oficial en tienda.mercadona.es, si se conoce. */
  mercadonaUrl?: string;
}

const qf = (slug: string) => `https://quefalta.es/supermercados/mercadona/p/${slug}/`;
const merc = (path: string) => `https://tienda.mercadona.es/product/${path}`;

export const mercadonaPrices: Record<string, MercadonaPrice> = {
  oats: {
    productName: "Copos de avena sin gluten Hacendado",
    formatLabel: "Paquete 500 g",
    packSizeGrams: 500,
    price: 2.0,
    pricePerUnit: 4.0,
    priceUnit: "kg",
    sourceUrl: qf("copos-de-avena-sin-gluten-hacendado-paquete"),
    mercadonaUrl: merc("86368/copos-avena-hacendado-paquete")
  },
  soy_milk: {
    productName: "Bebida de soja 0% azúcar Hacendado",
    formatLabel: "Brik 1 l",
    packSizeGrams: 1000,
    price: 0.75,
    pricePerUnit: 0.75,
    priceUnit: "l",
    sourceUrl: qf("bebida-de-soja-0-azucar-hacendado-brik"),
    mercadonaUrl: merc("29314/bebida-soja-0-azucares-hacendado-brick")
  },
  whole_bread: {
    productName: "Pan integral trigo 100%",
    formatLabel: "350 g",
    packSizeGrams: 350,
    price: 1.5,
    pricePerUnit: 4.29,
    priceUnit: "kg",
    sourceUrl: qf("pan-integral-trigo-100"),
    mercadonaUrl: merc("12049.1/pan-integral-trigo-100")
  },
  egg: {
    // La ficha no publica unidades ni gramos; se mantiene el envase de
    // referencia de la app (docena, ~600 g) y no se muestra €/kg.
    productName: "Huevos medianos M",
    formatLabel: "Paquete (docena)",
    packSizeGrams: 600,
    price: 2.85,
    sourceUrl: qf("huevos-medianos-m-paquete"),
    mercadonaUrl: merc("30167/huevos-tamanos-diferentes-paquete")
  },
  banana: {
    productName: "Banana",
    formatLabel: "Pieza (~170 g)",
    packSizeGrams: 170,
    price: 0.26,
    pricePerUnit: 1.55,
    priceUnit: "kg",
    sourceUrl: qf("banana-pieza"),
    mercadonaUrl: merc("3824/banana-pieza")
  },
  orange: {
    productName: "Naranja de mesa",
    formatLabel: "Pieza (~310 g)",
    packSizeGrams: 310,
    price: 0.6,
    pricePerUnit: 1.95,
    priceUnit: "kg",
    sourceUrl: qf("naranja-de-mesa-pieza"),
    mercadonaUrl: merc("3235/naranja-mesa-pieza")
  },
  kiwi: {
    productName: "Kiwi verde",
    formatLabel: "Pieza (~120 g)",
    packSizeGrams: 120,
    price: 0.4,
    pricePerUnit: 3.35,
    priceUnit: "kg",
    sourceUrl: qf("kiwi-verde-pieza"),
    mercadonaUrl: merc("3820/kiwi-verde-pieza")
  },
  almonds: {
    productName: "Almendra natural Hacendado sin piel",
    formatLabel: "Paquete 200 g",
    packSizeGrams: 200,
    price: 2.9,
    pricePerUnit: 14.5,
    priceUnit: "kg",
    sourceUrl: qf("almendra-natural-hacendado-sin-piel-paquete"),
    mercadonaUrl: merc("23575/almendra-natural-hacendado-sin-piel-paquete")
  },
  chia: {
    productName: "Semillas de chía Hacendado",
    formatLabel: "Paquete 250 g",
    packSizeGrams: 250,
    price: 2.05,
    pricePerUnit: 8.2,
    priceUnit: "kg",
    sourceUrl: qf("semillas-de-chia-hacendado-paquete"),
    mercadonaUrl: merc("5464/semillas-chia-hacendado-paquete")
  },
  walnuts: {
    productName: "Nuez troceada pelada Hacendado",
    formatLabel: "Paquete 200 g",
    packSizeGrams: 200,
    price: 2.25,
    pricePerUnit: 11.25,
    priceUnit: "kg",
    sourceUrl: qf("nuez-troceada-pelada-hacendado-paquete"),
    mercadonaUrl: merc("18341/nuez-troceada-pelada-hacendado-paquete")
  },
  flaxseed: {
    productName: "Semillas lino dorado Hacendado",
    formatLabel: "Paquete 150 g",
    packSizeGrams: 150,
    price: 1.19,
    pricePerUnit: 7.93,
    priceUnit: "kg",
    sourceUrl: qf("semillas-lino-dorado-hacendado-paquete")
  },
  spinach: {
    productName: "Espinacas cortadas y lavadas",
    formatLabel: "Paquete 300 g",
    packSizeGrams: 300,
    price: 1.3,
    pricePerUnit: 4.33,
    priceUnit: "kg",
    sourceUrl: qf("espinacas-cortadas-y-lavadas-paquete"),
    mercadonaUrl: merc("69730/espinacas-cortadas-paquete")
  },
  broccoli: {
    productName: "Brócoli",
    formatLabel: "Pieza (~450 g)",
    packSizeGrams: 450,
    price: 1.22,
    pricePerUnit: 2.7,
    priceUnit: "kg",
    sourceUrl: qf("brocoli-pieza"),
    mercadonaUrl: merc("69580/brocoli-pieza")
  },
  lentils: {
    productName: "Lenteja cocida Hacendado",
    formatLabel: "Tarro 570 g (400 g escurrido)",
    packSizeGrams: 400,
    price: 0.9,
    pricePerUnit: 2.25,
    priceUnit: "kg",
    sourceUrl: qf("lenteja-cocida-hacendado-tarro-2"),
    mercadonaUrl: merc("26030/lenteja-cocida-hacendado-tarro")
  },
  chickpeas: {
    productName: "Garbanzo cocido Hacendado",
    formatLabel: "Tarro 570 g (400 g escurrido)",
    packSizeGrams: 400,
    price: 0.8,
    pricePerUnit: 2.0,
    priceUnit: "kg",
    sourceUrl: qf("garbanzo-cocido-hacendado-tarro"),
    mercadonaUrl: merc("26029/garbanzo-cocido-hacendado-tarro")
  },
  tofu: {
    productName: "Tofu firme Hacendado",
    formatLabel: "Paquete 275 g",
    packSizeGrams: 275,
    price: 1.75,
    pricePerUnit: 6.36,
    priceUnit: "kg",
    sourceUrl: qf("tofu-firme-hacendado-paquete"),
    mercadonaUrl: merc("51097/tofu-firme-frias-paquete")
  },
  chicken: {
    productName: "Pechuga de pollo 92% Hacendado lonchas",
    formatLabel: "Paquete 200 g",
    packSizeGrams: 200,
    price: 2.85,
    pricePerUnit: 14.25,
    priceUnit: "kg",
    sourceUrl: qf("pechuga-de-pollo-92-hacendado-lonchas-paquete"),
    mercadonaUrl: merc("8667/pechuga-pollo-92-hacendado-lonchas-paquete")
  },
  sweet_potato: {
    productName: "Batata",
    formatLabel: "Pieza (~310 g)",
    packSizeGrams: 310,
    price: 0.79,
    pricePerUnit: 2.55,
    priceUnit: "kg",
    sourceUrl: qf("batata-pieza"),
    mercadonaUrl: merc("69239/batata-pieza")
  },
  carrot: {
    productName: "Zanahorias",
    formatLabel: "Paquete 1 kg",
    packSizeGrams: 1000,
    price: 1.2,
    pricePerUnit: 1.2,
    priceUnit: "kg",
    sourceUrl: qf("zanahorias-paquete"),
    mercadonaUrl: merc("69586/zanahorias-paquete")
  },
  hummus: {
    // Precio leído en el listado de categoría de QuéFalta (la ficha
    // individual no estaba indexada); 1,05 € a 4,38 €/kg = tarrina 240 g.
    productName: "Hummus de garbanzos Hacendado receta clásica",
    formatLabel: "Tarrina 240 g",
    packSizeGrams: 240,
    price: 1.05,
    pricePerUnit: 4.38,
    priceUnit: "kg",
    sourceUrl: "https://quefalta.es/supermercados/mercadona/pizzas-y-platos-preparados/",
    mercadonaUrl: merc("80858/hummus-garbanzos-hacendado-receta-clasica-tarrina")
  },
  olive_oil: {
    productName: "Aceite de oliva virgen extra Hacendado",
    formatLabel: "Botella 1 l",
    packSizeGrams: 1000,
    price: 4.0,
    pricePerUnit: 4.0,
    priceUnit: "l",
    sourceUrl: qf("aceite-de-oliva-virgen-extra-hacendado-botella"),
    mercadonaUrl: merc("4740/aceite-oliva-virgen-extra-hacendado-botella")
  },
  tomato: {
    productName: "Tomates pera",
    formatLabel: "1,2 kg",
    packSizeGrams: 1200,
    price: 2.48,
    pricePerUnit: 2.1,
    priceUnit: "kg",
    sourceUrl: qf("tomates-pera"),
    mercadonaUrl: merc("69971/tomates-malla")
  },
  uv_mushrooms: {
    productName: "Champiñón laminado limpio",
    formatLabel: "Bandeja 300 g",
    packSizeGrams: 300,
    price: 1.98,
    pricePerUnit: 6.6,
    priceUnit: "kg",
    sourceUrl: qf("champinon-laminado-limpio-bandeja"),
    mercadonaUrl: merc("69519/champinon-laminado-limpio-bandeja")
  },
  pumpkin: {
    productName: "Calabaza partida",
    formatLabel: "Pieza (~670 g)",
    packSizeGrams: 670,
    price: 1.91,
    pricePerUnit: 2.85,
    priceUnit: "kg",
    sourceUrl: qf("calabaza-partida-pieza"),
    mercadonaUrl: merc("69853/media-calabaza-cacahuete-12-pieza")
  },
  milk: {
    productName: "Leche semidesnatada Hacendado",
    formatLabel: "Brik 1 l",
    packSizeGrams: 1000,
    price: 0.83,
    pricePerUnit: 0.83,
    priceUnit: "l",
    sourceUrl: qf("leche-semidesnatada-hacendado-brik"),
    mercadonaUrl: merc("10382/leche-semidesnatada-hacendado-brick")
  },
  cocoa_powder: {
    productName: "Cacao puro en polvo La Chocolatera",
    formatLabel: "Bote 265 g",
    packSizeGrams: 265,
    price: 4.4,
    pricePerUnit: 16.6,
    priceUnit: "kg",
    sourceUrl: qf("cacao-puro-en-polvo-la-chocolatera-bote"),
    mercadonaUrl: merc("22580/cacao-puro-polvo-chocolatera-0-azucares-anadidos-bote")
  },
  mermelada: {
    productName: "Mermelada de fresa Hacendado",
    formatLabel: "Tarro 400 g",
    packSizeGrams: 400,
    price: 1.45,
    pricePerUnit: 3.63,
    priceUnit: "kg",
    sourceUrl: qf("mermelada-de-fresa-hacendado-tarro"),
    mercadonaUrl: merc("15091/mermelada-fresa-hacendado-tarro")
  },
  butter: {
    productName: "Mantequilla sin sal añadida Hacendado",
    formatLabel: "Pastilla 250 g",
    packSizeGrams: 250,
    price: 2.05,
    pricePerUnit: 8.2,
    priceUnit: "kg",
    sourceUrl: qf("mantequilla-sin-sal-anadida-hacendado-pastilla"),
    mercadonaUrl: merc("20716/mantequilla-sin-sal-anadida-hacendado-pastilla")
  },
  apple: {
    // Precio del listado de categoría Fruta y verdura de QuéFalta.
    productName: "Manzana Golden",
    formatLabel: "Pieza (~200 g)",
    packSizeGrams: 200,
    price: 0.4,
    pricePerUnit: 2.0,
    priceUnit: "kg",
    sourceUrl: "https://quefalta.es/supermercados/mercadona/fruta-y-verdura/",
    mercadonaUrl: merc("3028/manzana-golden-pieza")
  },
  tomato_sauce: {
    productName: "Salsa de tomate con albahaca Hacendado",
    formatLabel: "Tarro 400 g",
    packSizeGrams: 400,
    price: 1.5,
    pricePerUnit: 3.75,
    priceUnit: "kg",
    sourceUrl: qf("salsa-de-tomate-con-albahaca-hacendado-tarro"),
    mercadonaUrl: merc("52859/salsa-tomate-con-albahaca-hacendado-tarro")
  },
  ham: {
    productName: "Jamón cocido Hacendado lonchas",
    formatLabel: "Paquete 200 g",
    packSizeGrams: 200,
    price: 2.25,
    pricePerUnit: 11.25,
    priceUnit: "kg",
    sourceUrl: qf("jamon-cocido-hacendado-lonchas-paquete"),
    mercadonaUrl: merc("59256/jamon-cocido-hacendado-lonchas-paquete")
  },
  cheese: {
    productName: "Queso lonchas fundido sándwich mezcla Hacendado",
    formatLabel: "Paquete 200 g",
    packSizeGrams: 200,
    price: 1.1,
    pricePerUnit: 5.5,
    priceUnit: "kg",
    sourceUrl: qf("queso-lonchas-fundido-sandwich-mezcla-hacendado-paquete"),
    mercadonaUrl: merc("50371/queso-lonchas-fundido-sandwich-mezcla-hacendado-paquete")
  },
  lettuce: {
    productName: "Lechuga iceberg cortada y lavada",
    formatLabel: "Paquete 250 g",
    packSizeGrams: 250,
    price: 0.95,
    pricePerUnit: 3.8,
    priceUnit: "kg",
    sourceUrl: qf("lechuga-iceberg-cortada-y-lavada-paquete"),
    mercadonaUrl: merc("69670/lechuga-iceberg-paquete")
  },
  chocolate: {
    productName: "Chocolate con leche classic Hacendado extrafino",
    formatLabel: "Tableta 125 g",
    packSizeGrams: 125,
    price: 1.1,
    pricePerUnit: 8.8,
    priceUnit: "kg",
    sourceUrl: qf("chocolate-con-leche-classic-hacendado-extrafino-tableta"),
    mercadonaUrl: merc("80517/chocolate-con-leche-classic-hacendado-tableta")
  },
  onion: {
    // Precio del listado de categoría Fruta y verdura de QuéFalta.
    productName: "Cebollas",
    formatLabel: "Malla 1 kg",
    packSizeGrams: 1000,
    price: 1.5,
    pricePerUnit: 1.5,
    priceUnit: "kg",
    sourceUrl: "https://quefalta.es/supermercados/mercadona/fruta-y-verdura/",
    mercadonaUrl: merc("69079/cebollas-malla")
  },
  bacon: {
    productName: "Bacón Hacendado cintas",
    formatLabel: "260 g",
    packSizeGrams: 260,
    price: 1.95,
    pricePerUnit: 7.5,
    priceUnit: "kg",
    sourceUrl: qf("bacon-hacendado-cintas"),
    mercadonaUrl: merc("7791/bacon-hacendado-cintas-pack-2")
  }
};

/** Alimentos sin precio verificado: estimación anterior, marcada en UI. */
export const UNVERIFIED_PRICE_FOOD_IDS = ["nutritional_yeast", "potato"] as const;
