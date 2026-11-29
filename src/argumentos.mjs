/**
 * Los argumentos de una acción: `--nombre valor` según su esquema, `--json '<objeto>'` (o `-` para
 * leerlo de stdin) como base, y `--json` sin valor para la salida en JSON. `--si` y `--simular` son
 * de la CLI, salvo que la acción tenga un argumento con ese nombre.
 *
 * Todo se comprueba antes de abrir la sesión: un argumento que falta, que no existe o que no es del
 * tipo que pide el esquema no gasta ni una petición.
 */
import { readFileSync } from "node:fs";
import { falloDeUso } from "./fallos.mjs";

const esObjeto = valor => valor !== null && typeof valor === "object" && !Array.isArray(valor);

const leerJson = texto => {
  try {
    return JSON.parse(texto);
  } catch {
    return undefined;
  }
};

/** El tipo principal de una definición (arrays y objetos incluidos). */
function tipoDe(definicion) {
  if (!definicion || typeof definicion !== "object") return "string";
  if (Array.isArray(definicion.type)) return definicion.type.find(tipo => tipo !== "null") ?? "string";
  if (typeof definicion.type === "string") return definicion.type;
  if (definicion.properties) return "object";
  if (definicion.items) return "array";
  if (definicion.enum) return "string";
  return "string";
}

function convertirValor(definicion, crudo, nombre) {
  const tipo = tipoDe(definicion);
  switch (tipo) {
    case "integer":
    case "number": {
      const numero = crudo.trim() === "" ? NaN : Number(crudo);
      if (!Number.isFinite(numero) || (tipo === "integer" && !Number.isInteger(numero))) {
        throw falloDeUso(`--${nombre} tiene que ser ${tipo === "integer" ? "un entero" : "un número"}, y «${crudo}» no lo es`);
      }
      return numero;
    }
    case "boolean":
      if (crudo === "true" || crudo === "false") return crudo === "true";
      throw falloDeUso(`--${nombre} tiene que ser true o false`);
    case "object":
    case "array": {
      const valor = leerJson(crudo);
      if (valor === undefined) throw falloDeUso(`--${nombre} tiene que ser JSON (${tipo})`);
      return valor;
    }
    default:
      if (Array.isArray(definicion.enum) && !definicion.enum.includes(crudo)) {
        throw falloDeUso(`--${nombre} tiene que ser uno de: ${definicion.enum.join(", ")}`);
      }
      return crudo;
  }
}

/** Un valor repetido en una lista se convierte uno a uno con el esquema de sus elementos. */
function convertir(definicion, crudos, nombre) {
  if (tipoDe(definicion) === "array") return crudos.map(crudo => convertirValor(definicion.items ?? {}, crudo, nombre));
  if (crudos.length > 1) throw falloDeUso(`--${nombre} se da una sola vez`);
  return convertirValor(definicion, crudos[0], nombre);
}

const COMPROBACIONES = {
  string: valor => typeof valor === "string",
  integer: valor => Number.isInteger(valor),
  number: valor => typeof valor === "number" && Number.isFinite(valor),
  boolean: valor => typeof valor === "boolean",
  array: valor => Array.isArray(valor),
  object: esObjeto
};

/** Las comprobaciones que se pueden hacer sin abrir sesión, para no gastar una petición en balde. */
function comprobar(definicion, valor, nombre) {
  if (valor === null) return;
  const tipo = tipoDe(definicion);
  const comprobarTipo = COMPROBACIONES[tipo];
  if (comprobarTipo && !comprobarTipo(valor)) throw falloDeUso(`--${nombre} tiene que ser ${tipo}`);
  if (typeof valor === "string") {
    if (typeof definicion.minLength === "number" && valor.length < definicion.minLength) {
      const minimo = definicion.minLength;
      throw falloDeUso(minimo <= 1 ? `--${nombre} no puede estar vacío` : `--${nombre} necesita al menos ${minimo} caracteres`);
    }
    if (typeof definicion.maxLength === "number" && valor.length > definicion.maxLength) {
      throw falloDeUso(`--${nombre} no puede pasar de ${definicion.maxLength} caracteres`);
    }
  }
  if (typeof valor === "number") {
    if (typeof definicion.minimum === "number" && valor < definicion.minimum) {
      throw falloDeUso(`--${nombre} no puede ser menor que ${definicion.minimum}`);
    }
    if (typeof definicion.maximum === "number" && valor > definicion.maximum) {
      throw falloDeUso(`--${nombre} no puede ser mayor que ${definicion.maximum}`);
    }
  }
  if (Array.isArray(valor)) {
    if (typeof definicion.minItems === "number" && valor.length < definicion.minItems) {
      throw falloDeUso(`--${nombre} necesita al menos ${definicion.minItems} elemento(s)`);
    }
    if (typeof definicion.maxItems === "number" && valor.length > definicion.maxItems) {
      throw falloDeUso(`--${nombre} admite como mucho ${definicion.maxItems} elemento(s)`);
    }
  }
}

/** Lee `--json` y el `-` de stdin: un objeto JSON. */
function leerObjeto(texto) {
  const crudo = texto === "-" ? readFileSync(0, "utf8") : texto;
  const objeto = leerJson(crudo);
  if (!esObjeto(objeto)) throw falloDeUso("--json tiene que ser un objeto JSON");
  return objeto;
}

/**
 * Los argumentos de una acción, ya convertidos a lo que pide su esquema.
 *
 * Devuelve `argumentos` (lo que se pasa a la librería), `json` (la salida en JSON), `si` (la
 * confirmación de lo que cambia cosas) y `simular` (enseñar la llamada sin hacerla).
 */
export function armarArgumentos(tokens, accion) {
  const propiedades = accion.propiedades;
  const crudos = new Map();
  let objeto = {};
  let entrada = null;
  let json = false;
  let si = false;
  let simular = false;

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token === "-") {
      entrada = "-";
      continue;
    }
    if (token === "--json" || token.startsWith("--json=")) {
      const siguiente = tokens[i + 1];
      if (token.startsWith("--json=")) entrada = token.slice(7);
      else if (siguiente !== undefined && !siguiente.startsWith("--")) {
        entrada = siguiente;
        i++;
      } else json = true;
      continue;
    }
    if (token === "--si" && propiedades.si === undefined) {
      si = true;
      continue;
    }
    if (token === "--simular" && propiedades.simular === undefined) {
      simular = true;
      continue;
    }
    if (!token.startsWith("--")) {
      throw falloDeUso(`sobra «${token}»: los argumentos van como --nombre valor`);
    }
    const igual = token.indexOf("=");
    const nombreDado = igual === -1 ? token.slice(2) : token.slice(2, igual);
    const nombre = [nombreDado, nombreDado.replace(/-/gu, "_")].find(candidato => propiedades[candidato] !== undefined);
    if (!nombre) {
      const disponibles = Object.keys(propiedades).map(propio => `--${propio}`).join(", ") || "ninguno";
      throw falloDeUso(`${accion.nombre} no tiene --${nombreDado}. Argumentos: ${disponibles}`);
    }
    let valor = igual === -1 ? undefined : token.slice(igual + 1);
    if (tipoDe(propiedades[nombre]) === "boolean" && valor === undefined) {
      const siguiente = tokens[i + 1];
      if (siguiente === "true" || siguiente === "false") {
        valor = siguiente;
        i++;
      } else {
        valor = "true";
      }
    }
    if (valor === undefined) {
      const siguiente = tokens[i + 1];
      if (siguiente === undefined || siguiente.startsWith("--")) {
        throw falloDeUso(`--${nombre} necesita un valor`);
      }
      valor = siguiente;
      i++;
    }
    if (!crudos.has(nombre)) crudos.set(nombre, []);
    crudos.get(nombre).push(valor);
  }

  if (entrada !== null) objeto = leerObjeto(entrada);
  for (const [nombre, valores] of crudos.entries()) objeto[nombre] = convertir(propiedades[nombre], valores, nombre);
  for (const nombre of accion.obligatorios) {
    if (objeto[nombre] === undefined) {
      const descripcion = propiedades[nombre]?.description;
      throw falloDeUso(`falta --${nombre} (obligatorio)${descripcion ? `: ${descripcion}` : ""}`);
    }
  }
  for (const [nombre, valor] of Object.entries(objeto)) {
    if (propiedades[nombre]) comprobar(propiedades[nombre], valor, nombre);
  }
  return { argumentos: objeto, json, si, simular };
}
