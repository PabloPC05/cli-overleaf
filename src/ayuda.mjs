/**
 * La ayuda: una línea por acción con su firma compacta, y la de una acción con sus argumentos.
 *
 * La forma es la de siempre (la que leen los agentes): la firma en una línea —`read_file(projectId:
 * string, filePath: string)`— dice nombres, tipos y cuáles son obligatorios en muy poco texto, y
 * `[--si]` marca lo que pide confirmación. Las frases van enteras, sin recortar: son lo que se lee
 * para elegir. Nada de esto necesita sesión ni red.
 */
import { rutaCookiesDeAyuda, version } from "./ajustes.mjs";
import { accion as buscarAccion, ACCIONES, cambiaOverleaf, esLectura } from "./catalogo.mjs";
import { falloDeUso } from "./fallos.mjs";

const MAX_ENUM = 8;
const MAX_PROPIEDADES = 6;
const MAX_PROFUNDIDAD = 2;
const COMANDO = "overleaf";

const citar = valor => (typeof valor === "string" ? `'${valor.replace(/\\/gu, "\\\\").replace(/'/gu, "\\'")}'` : JSON.stringify(valor));

/** Un tipo compacto estilo TypeScript a partir de un JSON Schema. */
export function tipoCompacto(definicion, profundidad = 0) {
  if (!definicion || typeof definicion !== "object") return "any";
  if (Array.isArray(definicion.enum) && definicion.enum.length > 0) {
    const valores = definicion.enum.slice(0, MAX_ENUM).map(citar);
    if (definicion.enum.length > MAX_ENUM) valores.push(`...(+${definicion.enum.length - MAX_ENUM})`);
    return valores.join(" | ");
  }
  if ("const" in definicion) return citar(definicion.const);
  const variantes = Array.isArray(definicion.anyOf) ? definicion.anyOf : Array.isArray(definicion.oneOf) ? definicion.oneOf : null;
  if (variantes && variantes.length > 0) return [...new Set(variantes.map(rama => tipoCompacto(rama, profundidad)))].join(" | ");
  if (Array.isArray(definicion.type)) return definicion.type.map(tipo => (tipo === "array" ? tipoCompacto({ ...definicion, type: "array" }, profundidad) : tipo)).join(" | ");
  if (definicion.type === "array") {
    const elemento = definicion.items ? tipoCompacto(definicion.items, profundidad + 1) : "any";
    return elemento.includes(" | ") ? `(${elemento})[]` : `${elemento}[]`;
  }
  if (definicion.type === "object" || (!definicion.type && definicion.properties)) {
    const propiedades = definicion.properties && typeof definicion.properties === "object" ? Object.entries(definicion.properties) : [];
    if (propiedades.length === 0 || profundidad >= MAX_PROFUNDIDAD) return "object";
    const obligatorios = new Set(Array.isArray(definicion.required) ? definicion.required : []);
    const trozos = propiedades
      .slice(0, MAX_PROPIEDADES)
      .map(([nombre, definicion2]) => `${nombre}${obligatorios.has(nombre) ? "" : "?"}: ${tipoCompacto(definicion2, profundidad + 1)}`);
    if (propiedades.length > MAX_PROPIEDADES) trozos.push(`...+${propiedades.length - MAX_PROPIEDADES}`);
    return `{ ${trozos.join("; ")} }`;
  }
  return typeof definicion.type === "string" && definicion.type ? definicion.type : "any";
}

/** La firma de una acción en una línea, con los obligatorios primero. */
export function firma(accion) {
  const propiedades = Object.entries(accion.propiedades);
  if (propiedades.length === 0) return `${accion.nombre}()`;
  const obligatorios = new Set(accion.obligatorios);
  const ordenadas = [...propiedades.filter(([nombre]) => obligatorios.has(nombre)), ...propiedades.filter(([nombre]) => !obligatorios.has(nombre))];
  const argumentos = ordenadas.map(([nombre, definicion]) => `${nombre}${obligatorios.has(nombre) ? "" : "?"}: ${tipoCompacto(definicion)}`);
  return `${accion.nombre}(${argumentos.join(", ")})`;
}

/**
 * La primera frase de una descripción, sin saltos de línea y sin recortar: la ayuda va a una línea
 * por acción y el texto es lo que lee quien elige; cortarlo esconde justo lo que distingue a dos
 * acciones parecidas.
 */
export function resumen(descripcion = "") {
  const limpio = String(descripcion ?? "").replace(/\s+/gu, " ").trim();
  if (!limpio) return "";
  const corte = limpio.search(/[.!?](\s|$)/u);
  return corte === -1 ? limpio : limpio.slice(0, corte + 1);
}

/** Una línea de la lista: la firma, la primera frase y `[--si]` si la acción cambia cosas. */
const linea = accion => `${firma(accion)}${resumen(accion.descripcion) ? ` — ${resumen(accion.descripcion)}` : ""}${esLectura(accion) ? "" : "  [--si]"}`;

/** La ayuda de la CLI: las 31 acciones y cómo se usan. */
export function ayudaGeneral() {
  const lineas = [
    `${COMANDO}: los proyectos de LaTeX de Overleaf desde la terminal, con la sesión del navegador (versión ${version()}).`,
    "",
    ...ACCIONES.map(accion => `  ${linea(accion)}`),
    "",
    `Uso: ${COMANDO} <acción> [--<argumento> valor …] [--json '<objeto>' | -] [--json] [--si] [--simular]`,
    `Cada acción, con sus argumentos: ${COMANDO} <acción> --help`,
    `Las definiciones crudas de las acciones, en JSON: ${COMANDO} --esquemas`,
    "",
    "Las acciones que cambian cosas en Overleaf piden --si: sin él, la CLI lo dice y no llama.",
    "--simular enseña la acción y los argumentos, sin llamar. --json sin valor saca el resultado en",
    "JSON (que es también el formato de siempre); --json '<objeto>' (o - para leerlo de stdin) pasa los",
    "argumentos enteros. Una lista se da repitiendo su --argumento.",
    "",
    "Configuración (variables de entorno):",
    "  OVERLEAF_BASE_URL        la dirección de Overleaf; por defecto https://www.overleaf.com",
    "  OVERLEAF_COOKIE_JAR_FILE el archivo de cookies de la sesión, con permisos 0600: el que diga",
    `                           esta variable o, si no está, ${rutaCookiesDeAyuda()}`,
    "",
    "  Y las que lee la librería para acotar lo que se puede tocar: OVERLEAF_ALLOWED_PROJECTS,",
    "  OVERLEAF_ALLOWED_EFFECTS, OVERLEAF_LOCAL_READ_ROOTS y OVERLEAF_LOCAL_WRITE_ROOTS. El proxy, por",
    "  https_proxy. Ver el README.",
    "",
    `Opciones: --verbose (avisos de progreso a stderr), --version, --help.`,
    "Códigos de salida: 0 bien, 1 la acción falló, 2 uso o configuración, 3 no se llegó a Overleaf."
  ];
  return `${lineas.join("\n")}\n`;
}

/** La ayuda de una acción: la descripción entera, cada argumento y un ejemplo. */
export function ayudaAccion(accion) {
  const lineas = [`${COMANDO} ${accion.nombre}`, ""];
  if (accion.descripcion) lineas.push(String(accion.descripcion).trim(), "");
  const nombres = Object.keys(accion.propiedades);
  if (nombres.length === 0) {
    lineas.push("Sin argumentos.");
  } else {
    lineas.push("Argumentos:");
    for (const nombre of nombres) {
      const definicion = accion.propiedades[nombre];
      const partes = [tipoCompacto(definicion), accion.obligatorios.includes(nombre) ? "obligatorio" : "opcional"];
      if (definicion.default !== undefined) partes.push(`por defecto ${JSON.stringify(definicion.default)}`);
      const descripcion = String(definicion.description ?? "").replace(/\s+/gu, " ").trim();
      lineas.push(`  --${nombre}  (${partes.join(", ")})${descripcion ? `  ${descripcion}` : ""}`);
    }
  }
  lineas.push("", "Ejemplo:", `  ${ejemplo(accion)}`, "");
  if (!esLectura(accion)) {
    lineas.push(`${cambiaOverleaf(accion) ? "Cambia cosas en Overleaf" : "Escribe archivos en este ordenador"}: hay que repetirlo con --si.`);
  }
  lineas.push("--json '<objeto>' (o - para leerlo de stdin) pasa los argumentos enteros; --json sin valor saca la salida en JSON.");
  lineas.push("--simular enseña la acción y los argumentos, sin llamar.");
  return `${lineas.join("\n")}\n`;
}

/** Un valor para el ejemplo, del tipo y los valores del esquema. */
function valorDeEjemplo(definicion = {}) {
  if (Array.isArray(definicion.enum) && definicion.enum.length > 0) return String(definicion.enum[0]);
  switch (definicion.type) {
    case "integer":
    case "number":
      return "1";
    case "boolean":
      return "true";
    case "array":
      return "'[]'";
    case "object":
      return "'{}'";
    default:
      return "<texto>";
  }
}

/** Un ejemplo de llamada con los argumentos obligatorios. */
export function ejemplo(accion) {
  const partes = [COMANDO, accion.nombre];
  for (const nombre of accion.obligatorios) partes.push(`--${nombre} ${valorDeEjemplo(accion.propiedades[nombre])}`);
  return partes.join(" ");
}

/** La distancia de edición entre dos palabras, para sugerir la acción más parecida. */
function distancia(a, b) {
  const filas = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) filas[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      filas[i][j] = Math.min(filas[i - 1][j] + 1, filas[i][j - 1] + 1, filas[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
  }
  return filas[a.length][b.length];
}

/**
 * La acción que pide una orden, o un fallo de uso con la más parecida y la lista: es el primer error
 * con el que tropieza quien escribe a mano, y ver las 31 de golpe resuelve la duda sin otra orden.
 */
export function accionPedida(nombre) {
  const encontrada = buscarAccion(nombre);
  if (encontrada) return encontrada;
  const dada = String(nombre ?? "");
  const clave = dada.toLowerCase().replace(/-/gu, "_");
  const cercana = ACCIONES.map(accion => accion.nombre)
    .find(candidata => clave.length >= 3 && (candidata.startsWith(clave) || clave.startsWith(candidata) || distancia(clave, candidata) <= 2));
  const lista = ACCIONES.map(accion => accion.nombre);
  const resumenLista = lista.length > 16 ? `${lista.slice(0, 16).join(", ")}, …` : lista.join(", ");
  const pista = cercana ? `; ¿querías \`${COMANDO} ${cercana}\`?` : ".";
  throw falloDeUso(`no existe «${dada}»${pista} Acciones: ${resumenLista} (${COMANDO} --help).`);
}
