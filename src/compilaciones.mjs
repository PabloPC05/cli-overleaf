/**
 * La última compilación de cada proyecto, recordada entre órdenes.
 *
 * La librería guarda en memoria las compilaciones que hace su proceso, y con ellas resuelve
 * `get_compile_log` y `download_compile_output` cuando no se les pasa `buildRef`. Un proceso que
 * vive una sola orden no recuerda nada de la anterior, así que se apunta aquí lo que devuelve
 * `compile_project`: así `overleaf compile_project --projectId P` y después
 * `overleaf get_compile_log --projectId P`, cada uno en su proceso, siguen funcionando como antes.
 *
 * Es solo una comodidad: `--buildRef` manda siempre. El archivo va en la caché del usuario, con
 * 0600, y nunca contiene la sesión.
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

/** Cuántas compilaciones se recuerdan; las más viejas se van. */
const MAXIMO = 50;

/** Las acciones que, sin `buildRef`, usan la última compilación recordada. */
export const CON_BUILDREF = Object.freeze(["get_compile_log", "download_compile_output"]);

/** El archivo de compilaciones recordadas. */
export const rutaCompilaciones = (entorno = process.env) =>
  join(entorno.XDG_CACHE_HOME || join(homedir(), ".cache"), "cli-overleaf", "compilaciones.json");

function leer(ruta) {
  try {
    const datos = JSON.parse(readFileSync(ruta, "utf8"));
    return datos && typeof datos === "object" && !Array.isArray(datos) ? datos : {};
  } catch {
    // Sin caché (o con una caché rota) se empieza de cero: no es un error.
    return {};
  }
}

/** Apunta la compilación de un proyecto. Si no se puede escribir, la orden sigue: es una comodidad. */
export function recordar(projectId, buildRef, entorno = process.env) {
  if (typeof projectId !== "string" || typeof buildRef !== "string") return;
  const ruta = rutaCompilaciones(entorno);
  try {
    const datos = leer(ruta);
    // Borrar y volver a poner mueve la clave al final: así lo que se desaloja es lo que hace más
    // tiempo que no se compila, no lo último que se apuntó por orden de llegada.
    delete datos[projectId];
    datos[projectId] = buildRef;
    const entradas = Object.entries(datos).slice(-MAXIMO);
    mkdirSync(dirname(ruta), { recursive: true, mode: 0o700 });
    const temporal = `${ruta}.${process.pid}.tmp`;
    writeFileSync(temporal, `${JSON.stringify(Object.fromEntries(entradas), null, 2)}\n`, { mode: 0o600 });
    renameSync(temporal, ruta);
  } catch {
    // Sin sitio en la caché no pasa nada: la próxima orden pedirá el --buildRef.
  }
}

/** El `buildRef` de la última compilación de un proyecto, si se apuntó alguna. */
export function recordada(projectId, entorno = process.env) {
  if (typeof projectId !== "string") return undefined;
  const buildRef = leer(rutaCompilaciones(entorno))[projectId];
  return typeof buildRef === "string" ? buildRef : undefined;
}
