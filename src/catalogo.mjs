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

/** JSON Schema de la entrada de una acción; la de ninguna, escrita como la escribe el MCP. */
function esquemaDe(nombre) {
  const contrato = OPERATIONS[nombre];
  if (contrato.inputSchema === undefined) return { type: "object", properties: {} };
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
 * ¿La acción no pide `--si`? La regla es la misma que la de la CLI de la que sale esta, para que un
 * agente no se encuentre con una confirmación que antes no pedía: no piden `--si` las que Overleaf
 * anota como de solo lectura (`readOnlyHint: true`) **y también** las que anota como nada
 * destructivas (`destructiveHint: false`): crear un proyecto, compilar, crear un archivo, actualizar
 * los ajustes del proyecto o comentar.
 *
 * Se llama «lectura» aunque ocho no lo sean, porque es el nombre que le da la regla compartida: lo
 * que distingue no es si escribe, sino si puede perder algo que no se recupera.
 */
export const esLectura = accion =>
  accion.anotaciones.readOnlyHint === true || accion.anotaciones.destructiveHint === false;

/**
 * Los efectos de una acción que cambian Overleaf, frente a los que solo tocan este ordenador: lo
 * primero para decir qué es lo que `--si` confirma.
 */
const EFECTOS_EN_OVERLEAF = ["overleaf-write", "overleaf-delete", "project-lifecycle", "compile", "unchecked-replace"];
export const cambiaOverleaf = accion => accion.efectos.some(efecto => EFECTOS_EN_OVERLEAF.includes(efecto));

/**
 * Lo que pide `--simular`: el nombre de la acción y los argumentos ya convertidos. `herramienta` es
 * el nombre de la operación (`read_file`), el mismo que usa la librería.
 */
export const simulacion = (nombre, argumentos) => ({ herramienta: nombre, argumentos });

/**
 * Las definiciones crudas de las 31 acciones, para `--esquemas`. No es lo que publicaba el MCP: aquí
 * el `name` es el de la operación y no lleva prefijo de destino (`read_file`, no `overleaf_read_file`),
 * el orden es el del contrato y cada definición lleva sus `effects`. Lo que se lee de ellas (esquemas,
 * anotaciones) es lo mismo.
 */
export const definiciones = () =>
  ACCIONES.map(({ nombre, descripcion, esquema, anotaciones, efectos }) => ({
    name: nombre,
    description: descripcion,
    inputSchema: esquema,
    annotations: anotaciones,
    effects: efectos
  }));
