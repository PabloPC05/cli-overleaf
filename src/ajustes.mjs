/**
 * La configuración de la CLI: dónde vive la sesión, cómo se comprueba y con qué ajustes se abre la
 * librería.
 *
 * La credencial es el archivo de cookies del navegador (formato Netscape), el mismo que usa la
 * librería: `OVERLEAF_COOKIE_JAR_FILE` si está puesta y, si no, `~/.config/cli-overleaf/cookies.txt`
 * (o `$XDG_CONFIG_HOME/cli-overleaf/cookies.txt`). Se exige 0600 antes de leerlo: con permisos más
 * abiertos, cualquiera de la máquina podría usar la sesión, así que la CLI se niega y lo dice.
 */
import { readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { readConfig } from "overleaf-web-mcp/core";
import { falloDeUso } from "./fallos.mjs";

/** El directorio de ajustes de la CLI (respeta XDG_CONFIG_HOME). */
export const dirAjustes = (entorno = process.env) => join(entorno.XDG_CONFIG_HOME || join(homedir(), ".config"), "cli-overleaf");

/** El archivo de cookies: `OVERLEAF_COOKIE_JAR_FILE`, que es el nombre que usa la librería. */
export const rutaCookies = (entorno = process.env) => entorno.OVERLEAF_COOKIE_JAR_FILE || join(dirAjustes(entorno), "cookies.txt");

/** La misma ruta, en corto, para la ayuda y los mensajes. */
export function rutaCookiesDeAyuda(entorno = process.env) {
  if (entorno.OVERLEAF_COOKIE_JAR_FILE) return "$OVERLEAF_COOKIE_JAR_FILE";
  return entorno.XDG_CONFIG_HOME ? "$XDG_CONFIG_HOME/cli-overleaf/cookies.txt" : "~/.config/cli-overleaf/cookies.txt";
}

/** La versión, del package.json del repo: una sola fuente para la ayuda y `--version`. */
export const version = () => JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const comoConseguirLaSesion = ruta =>
  [
    `exporta las cookies de Overleaf desde tu navegador (con una extensión que las guarde en formato`,
    `Netscape, por ejemplo «Get cookies.txt LOCALLY») y guárdalas en ${ruta}:`,
    "",
    `  install -m 0600 ~/Descargas/cookies.txt ${ruta}`,
    "",
    "Tiene que haber una cookie de sesión de Overleaf. Después, comprueba que vale con `overleaf auth_status`."
  ].join("\n");

/**
 * Comprueba que la sesión está en su sitio y que nadie más puede leerla. Se hace antes de abrir
 * nada: un fallo aquí es de configuración (2), no de la acción.
 *
 * `auth_status` se salta esta comprobación a propósito: es la orden con la que se diagnostica la
 * sesión, así que tiene que poder contestar con el error de la librería (`AUTH_EXPIRED` o
 * `PERMISSION_DENIED`, en JSON y con código 1) en vez de con un mensaje de la CLI.
 */
export function revisarSesion(ruta = rutaCookies()) {
  let datos;
  try {
    datos = statSync(ruta);
  } catch {
    throw falloDeUso(`no hay sesión de Overleaf en ${ruta}.\n\n${comoConseguirLaSesion(ruta)}`);
  }
  if (!datos.isFile()) throw falloDeUso(`${ruta} no es un archivo: apunta OVERLEAF_COOKIE_JAR_FILE a las cookies de Overleaf.`);
  if ((datos.mode & 0o077) !== 0) {
    const permisos = (datos.mode & 0o777).toString(8).padStart(3, "0");
    throw falloDeUso(`${ruta} tiene permisos ${permisos} y la sesión de Overleaf se lee solo con 0600: chmod 0600 ${ruta}`);
  }
  return ruta;
}

/**
 * La configuración para la librería: la suya entera (`readConfig`, con sus variables de siempre) y
 * el archivo de cookies de esta CLI.
 */
export function configuracion(entorno = process.env) {
  let base;
  try {
    base = readConfig(entorno);
  } catch (error) {
    // `readConfig` solo falla por una variable mal puesta (URL, proxies, listas de proyectos…).
    throw falloDeUso(`configuración no válida: ${mensajeDeError(error)}`);
  }
  return { ...base, cookieJarFile: rutaCookies(entorno) };
}

/** El mensaje de un error, sea de la librería o de la CLI. */
export function mensajeDeError(error) {
  return String(error?.message ?? error);
}
