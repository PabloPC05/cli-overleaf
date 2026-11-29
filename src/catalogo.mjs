/**
 * Las 31 acciones de la CLI, sacadas del contrato de la librería.
 *
 * `overleaf-web-mcp/core` declara cada operación una sola vez (nombre, descripción, esquema zod de
 * la entrada, anotaciones y efectos) y de ahí beben su servidor MCP, su CLI y la librería. Esta CLI
 * hace lo mismo: no hay ni una lista de acciones escrita a mano, así que una versión nueva de la
 * librería trae sus acciones, sus argumentos y su `--si` sin tocar código de aquí.
 *
 * Los esquemas se pasan a JSON Schema (draft 2020-12) con `toJSONSchema`, que es lo que necesitan
 * la ayuda y la validación de argumentos.
 */
import { OPERATIONS, OPERATION_NAMES } from "overleaf-web-mcp/core";
import { toJSONSchema } from "zod";

/** El nombre de la acción tal como la llama la librería: `read_file` → `readFile`. */
export const metodoDe = nombre => nombre.replace(/_([a-z])/gu, (_todo, letra) => letra.toUpperCase());

/** JSON Schema de la entrada de una acción; `{}` para una acción sin argumentos. */
function esquemaDe(nombre) {
  const contrato = OPERATIONS[nombre];
  if (contrato.inputSchema === undefined) return {};
  return toJSONSchema(contrato.inputSchema, { io: "input" });
}

/** Una acción con todo lo que necesita la CLI para atenderla. */
function accionDe(nombre) {
  const contrato = OPERATIONS[nombre];
  const esquema = esquemaDe(nombre);
  return Object.freeze({
    nombre,
    metodo: metodoDe(nombre),
    descripcion: contrato.description ?? "",
    esquema,
    propiedades: esquema.properties ?? {},
    obligatorios: Array.isArray(esquema.required) ? esquema.required : [],
    anotaciones: contrato.annotations ?? {},
    efectos: contrato.effects ?? []
  });
}

/** Las acciones por su nombre, en el orden del contrato. */
export const ACCIONES = Object.freeze(OPERATION_NAMES.map(accionDe));
const POR_NOMBRE = new Map(ACCIONES.map(accion => [accion.nombre, accion]));

/**
 * Una acción por nombre, aceptando guiones como guiones bajos (`read-file` = `read_file`), que es
 * como se escriben las órdenes en una terminal.
 */
export function accion(nombre) {
  return POR_NOMBRE.get(nombre) ?? POR_NOMBRE.get(String(nombre).replace(/-/gu, "_"));
}

/**
 * Solo lectura: no cambia nada en Overleaf ni en el disco local. Son las que no piden `--si` y las
 * únicas que una instalación puede ofrecer a un agente en modo consulta.
 */
export const esLectura = accion => accion.anotaciones.readOnlyHint === true;

/**
 * Lo que pide `--simular`: el nombre de la acción y los argumentos ya convertidos. `herramienta` es
 * el nombre de la operación (`read_file`), el mismo que usa la librería.
 */
export const simulacion = (nombre, argumentos) => ({ herramienta: nombre, argumentos });

/** Las definiciones crudas de las 31 acciones, para `--esquemas`. */
export const definiciones = () =>
  ACCIONES.map(({ nombre, descripcion, esquema, anotaciones, efectos }) => ({
    name: nombre,
    description: descripcion,
    inputSchema: esquema,
    annotations: anotaciones,
    effects: efectos
  }));
