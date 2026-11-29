#!/usr/bin/env node
/**
 * overleaf: los proyectos de LaTeX de Overleaf desde la terminal, con la sesión del navegador y sus
 * propias credenciales, sin ningún servidor intermedio.
 *
 * Las 31 acciones son las de la librería `overleaf-web-mcp` (importada como dependencia), que corre
 * dentro de este proceso: la CLI no habla MCP con nadie. La sesión es un archivo de cookies en
 * formato Netscape, que la librería reescribe cuando Overleaf la renueva.
 *
 * La salida de una acción es la de siempre: el resultado en JSON, con `--json` exactamente igual.
 * Lo que falla sale por stderr como `{ code, message, retryable, details? }` y con código 1 (3 si ni
 * siquiera se pudo hablar con Overleaf); lo que no llega a intentarlo, porque la orden o la
 * configuración no valen, sale con 2.
 *
 * Uso: overleaf --help. Ver README.md y AGENTS.md.
 */
import { createOverleafClient } from "overleaf-web-mcp/core";
import { configuracion, mensajeDeError, revisarSesion, rutaCookies, version } from "./ajustes.mjs";
import { armarArgumentos } from "./argumentos.mjs";
import { CON_BUILDREF, recordada, recordar } from "./compilaciones.mjs";
import { accionPedida, ayudaAccion, ayudaGeneral } from "./ayuda.mjs";
import { accion as buscarAccion, cambiaOverleaf, definiciones, esLectura, simulacion } from "./catalogo.mjs";
import { CODIGOS, Fallo } from "./fallos.mjs";

/** Los códigos con los que la librería dice que la conversación con Overleaf no llegó a nada. */
const CODIGOS_EN_RED = new Set(["REMOTE_ERROR", "TIMEOUT"]);

const escribir = texto => process.stdout.write(texto);
const avisar = texto => process.stderr.write(texto);
const enJson = valor => `${JSON.stringify(valor, null, 2)}\n`;

/** `--verbose`: el progreso y los diagnósticos de la librería, a stderr, sin tocar la salida. */
let VERBOSE = false;
const progreso = (avance, total, mensaje) =>
  avisar(`[progreso] ${avance}${total === undefined ? "" : `/${total}`}${mensaje ? ` ${mensaje}` : ""}\n`);
const diagnostico = ({ tool, code }) => avisar(`[diagnóstico] ${tool}: ${code}\n`);

/**
 * Abre la sesión: comprueba el archivo de cookies (salvo para `auth_status`, que es la orden con la
 * que se diagnostica) y crea el cliente de la librería.
 */
async function abrirCliente(accion) {
  if (accion.nombre !== "auth_status") revisarSesion(rutaCookies());
  return await createOverleafClient({ config: configuracion() });
}

/** Llama a una acción y cierra la sesión siempre: los sockets de proyecto no sobreviven al proceso. */
async function llamar(accion, argumentos) {
  const cliente = await abrirCliente(accion);
  try {
    const metodo = cliente[accion.metodo];
    if (typeof metodo !== "function") {
      throw new Fallo(`esta versión de la librería no tiene la acción ${accion.nombre}: actualiza overleaf-web-mcp`, CODIGOS.uso);
    }
    return await metodo.call(cliente, argumentos, VERBOSE ? { onProgress: progreso, onDiagnostic: diagnostico } : {});
  } finally {
    await cliente.close().catch(() => {});
  }
}

/** Lo que hace falta para que el registro de compilaciones cruce de una orden a la siguiente. */
function conUltimaCompilacion(accion, argumentos) {
  if (!CON_BUILDREF.includes(accion.nombre) || argumentos.buildRef !== undefined) return;
  const recordadaParaEste = recordada(argumentos.projectId);
  if (recordadaParaEste !== undefined) argumentos.buildRef = recordadaParaEste;
}

function apuntarCompilacion(accion, argumentos, resultado) {
  if (accion.nombre !== "compile_project" || typeof resultado?.buildRef !== "string") return;
  recordar(argumentos.projectId, resultado.buildRef);
}

/** Lo que el `--si` confirma, según lo que la acción toque de verdad. */
const queCambia = accion =>
  cambiaOverleaf(accion) ? "cambia cosas en Overleaf" : "escribe archivos en este ordenador";

/** Una acción, ya validada: `--simular` no llama, `--si` guarda lo que cambia cosas. */
async function ejecutar(accion, tokens) {
  const { argumentos, simular, si } = armarArgumentos(tokens, accion);
  if (simular) {
    escribir(enJson(simulacion(accion.nombre, argumentos)));
    return CODIGOS.bien;
  }
  if (!esLectura(accion) && !si) {
    throw new Fallo(`${accion.nombre} ${queCambia(accion)}: repítelo con --si.`, CODIGOS.uso);
  }
  conUltimaCompilacion(accion, argumentos);
  const resultado = await llamar(accion, argumentos);
  apuntarCompilacion(accion, argumentos, resultado);
  escribir(enJson(resultado));
  return CODIGOS.bien;
}

/**
 * `--verbose` es de la CLI en cualquier sitio, salvo que la acción tenga su propio `--verbose`
 * (`plan_sync` lo tiene, para contar lo que miró): entonces el suyo se queda como suyo, y el de la
 * CLI sigue valiendo si va delante de la acción.
 */
function separarVerbose(argv) {
  const propia = argv[0] !== undefined && !argv[0].startsWith("-") ? buscarAccion(argv[0]) : undefined;
  const tieneElSuyo = propia?.propiedades.verbose !== undefined;
  return argv.filter((token, posicion) => {
    if (token !== "--verbose" || (tieneElSuyo && posicion > 0)) return true;
    VERBOSE = true;
    return false;
  });
}

/** El reparto de la orden: ayuda, versión, esquemas o una acción. */
async function principal(argv) {
  const [orden, ...resto] = separarVerbose(argv);

  if (orden === undefined || orden === "--help" || orden === "-h") {
    escribir(ayudaGeneral());
    return CODIGOS.bien;
  }
  if (orden === "--version") {
    escribir(`${version()}\n`);
    return CODIGOS.bien;
  }
  if (orden === "--esquemas") {
    escribir(enJson(definiciones()));
    return CODIGOS.bien;
  }
  const accion = accionPedida(orden);
  if (resto.includes("--help") || resto.includes("-h")) {
    escribir(ayudaAccion(accion));
    return CODIGOS.bien;
  }
  return await ejecutar(accion, resto);
}

try {
  process.exitCode = await principal(process.argv.slice(2));
} catch (error) {
  if (error instanceof Fallo) {
    avisar(`overleaf: ${error.message}\n`);
    process.exitCode = error.codigo;
  } else {
    // Un error de la librería: su JSON completo, para que quien lea la salida no tenga que adivinar.
    const cuerpo = typeof error?.toJSON === "function"
      ? error.toJSON()
      : { code: "REMOTE_ERROR", message: mensajeDeError(error), retryable: false };
    avisar(enJson(cuerpo));
    // 3 es «no se llegó a Overleaf» o «se cortó», que es lo que anunciaba la CLI de antes; lo demás,
    // por malo que sea, es la acción fallando.
    process.exitCode = CODIGOS_EN_RED.has(cuerpo.code) ? CODIGOS.red : CODIGOS.error;
  }
}
