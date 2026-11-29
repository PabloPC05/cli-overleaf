/**
 * Un Overleaf de juguete en 127.0.0.1, para las pruebas: lo mínimo que usa la librería.
 *
 * Por HTTP: la página de arranque (`GET /project`, con el token CSRF y el id de usuario), la lista de
 * proyectos (`POST /api/project`), el alta de un documento (`POST /project/<id>/doc`), la
 * compilación (`POST /project/<id>/compile`) con su salida
 * (`GET /project/<id>/build/<build>/output/<archivo>`) y los hilos de comentarios
 * (`GET /project/<id>/threads`).
 *
 * Por el socket del proyecto: el saludo de Socket.IO 0.9 (`GET /socket.io/1/`, que da sesión y
 * transporte), el WebSocket (`/socket.io/1/websocket/<sesión>`) y los tres eventos que usa la
 * librería: `joinDoc`, `leaveDoc` y `applyOtUpdate`, más el `joinProjectResponse` que Overleaf
 * empuja al conectar.
 *
 * Nada de esto habla con Overleaf: es un servidor de juguete para comprobar que la CLI y la
 * librería se entienden.
 */
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";

/** Un id con pinta de ObjectId, sin ser el de nadie. */
const ID_USUARIO = "5f0f0f0f0f0f0f0f0f0f0f01";
const ID_RAIZ = "5f0f0f0f0f0f0f0f0f0f0f02";
const ID_CAPITULOS = "5f0f0f0f0f0f0f0f0f0f0f03";
const ID_MAIN = "5f0f0f0f0f0f0f0f0f0f0f04";
const ID_INTRO = "5f0f0f0f0f0f0f0f0f0f0f05";
const ID_FIGURA = "5f0f0f0f0f0f0f0f0f0f0f06";
const ID_PROYECTO = "5f0f0f0f0f0f0f0f0f0f0f07";

/** Overleaf manda cada línea del documento como los bytes UTF-8 leídos en latin1. */
const aLatin1 = linea => Buffer.from(linea, "utf8").toString("latin1");

const MAIN = String.raw`\documentclass{article}
\begin{document}
\section{Introducción}
Hola.
\section{Conclusiones}
Fin.
\end{document}`;

/**
 * El Overleaf de juguete. `arrancar()` lo pone en marcha en un puerto libre y devuelve la dirección;
 * `cerrar()` lo para entero (servidor y sockets).
 */
export class Simulador {
  constructor({ sesion = "sesion-de-juguete", renovar = null, exigirSesion = true } = {}) {
    this.sesion = sesion;
    this.renovar = renovar;
    /** La sesión vale antes y después de renovarse: la librería guarda el valor nuevo en el jar. */
    this.sesionesValidas = new Set([sesion, renovar].filter(Boolean));
    this.exigirSesion = exigirSesion;
    this.peticiones = [];
    this.eventos = [];
    this.sesiones = new Set();
    this.documentos = new Map([
      [ID_MAIN, { lineas: MAIN.split("\n"), version: 3 }],
      [ID_INTRO, { lineas: ["Texto de introducción."], version: 1 }]
    ]);
    this.carpetas = new Map([[ID_RAIZ, { _id: ID_RAIZ, name: "rootFolder", docs: [{ _id: ID_MAIN, name: "main.tex" }], fileRefs: [{ _id: ID_FIGURA, name: "figura.pdf", hash: "d".repeat(40) }], folders: [{ _id: ID_CAPITULOS, name: "capitulos", docs: [{ _id: ID_INTRO, name: "intro.tex" }], fileRefs: [], folders: [] }] }]]);
    this.proyectos = [
      { _id: ID_PROYECTO, name: "Proyecto de juguete", accessLevel: "owner", lastUpdated: "2026-01-02T03:04:05.000Z", archived: false, trashed: false },
      { _id: "5f0f0f0f0f0f0f0f0f0f0f08", name: "Proyecto archivado", accessLevel: "owner", lastUpdated: "2025-12-01T00:00:00.000Z", archived: true, trashed: false }
    ];
    this.compilaciones = new Map();
    this.contadorBuild = 0;
    this.ultimoSetCookie = [];
  }

  /** El proyecto que la librería pide al conectar. */
  get proyecto() {
    return {
      _id: ID_PROYECTO,
      rootFolder: [this.carpetas.get(ID_RAIZ)],
      rootDoc_id: ID_MAIN,
      compiler: "pdflatex",
      imageName: "texlive-full",
      spellCheckLanguage: "es",
      trackChangesState: {}
    };
  }

  /** El texto visible de un documento, para comprobarlo en las pruebas. */
  textoDe(docId) {
    return (this.documentos.get(docId)?.lineas ?? []).join("\n");
  }

  /** Crea un servidor nuevo (otra petición más a la cuenta). */
  añadirProyecto(datos) {
    this.proyectos.unshift({ _id: `5f0f0f0f0f0f0f0f0f0f0f1${this.proyectos.length}`, accessLevel: "owner", archived: false, trashed: false, ...datos });
    return this.proyectos[0];
  }

  async arrancar() {
    this.servidor = createServer((peticion, respuesta) => this.#atenderHttp(peticion, respuesta));
    this.wss = new WebSocketServer({ noServer: true });
    this.wss.on("connection", socket => this.#alConectar(socket));
    this.servidor.on("upgrade", (peticion, socket, cabeza) => this.#alSubir(peticion, socket, cabeza));
    await new Promise(resolver => this.servidor.listen(0, "127.0.0.1", resolver));
    this.puerto = this.servidor.address().port;
    return this.url;
  }

  get url() {
    return `http://127.0.0.1:${this.puerto}`;
  }

  async cerrar() {
    for (const socket of this.wss?.clients ?? []) socket.terminate();
    await new Promise(resolver => (this.wss ? this.wss.close(resolver) : resolver()));
    await new Promise(resolver => (this.servidor ? this.servidor.close(resolver) : resolver()));
  }

  /** Las peticiones HTTP recibidas, para comprobar que una orden no llamó o sí. */
  rutas() {
    return this.peticiones.map(peticion => `${peticion.metodo} ${peticion.ruta}`);
  }

  // --- HTTP -----------------------------------------------------------------

  #apuntar(peticion) {
    this.peticiones.push({ metodo: peticion.method, ruta: peticion.url });
  }

  #tieneSesion(peticion) {
    if (!this.exigirSesion) return true;
    const galletas = String(peticion.headers.cookie ?? "");
    const valor = /(?:^|;\s*)overleaf_session2=([^;]+)/u.exec(galletas)?.[1];
    return valor !== undefined && this.sesionesValidas.has(valor);
  }

  #responderJson(respuesta, estado, cuerpo, cabeceras = {}) {
    const texto = JSON.stringify(cuerpo);
    respuesta.writeHead(estado, { "content-type": "application/json", "content-length": Buffer.byteLength(texto), ...cabeceras });
    respuesta.end(texto);
  }

  #atenderHttp(peticion, respuesta) {
    this.#apuntar(peticion);
    const url = new URL(peticion.url, this.url);
    const ruta = url.pathname;

    if (ruta === "/login") {
      respuesta.writeHead(200, { "content-type": "text/html" });
      respuesta.end("<html><body>Inicia sesión</body></html>");
      return;
    }
    if (!this.#tieneSesion(peticion)) {
      // Sin sesión, Overleaf manda a /login (las lecturas lo siguen; las escrituras no).
      respuesta.writeHead(302, { location: "/login" });
      respuesta.end();
      return;
    }
    if (ruta === "/project" && peticion.method === "GET") {
      const html = [
        "<!doctype html><html><head>",
        `<meta name="ol-csrfToken" content="csrf-de-juguete">`,
        `<meta name="ol-user_id" content="${ID_USUARIO}">`,
        `<meta name="ol-maxDocLength" content="2097152">`,
        "</head><body>Overleaf de juguete</body></html>"
      ].join("");
      respuesta.writeHead(200, { "content-type": "text/html" });
      respuesta.end(html);
      return;
    }
    if (ruta === "/api/project" && peticion.method === "POST") {
      const cabeceras = {};
      if (this.renovar) {
        this.ultimoSetCookie = [`overleaf_session2=${this.renovar}; Path=/; Max-Age=432000; HttpOnly`];
        cabeceras["set-cookie"] = this.ultimoSetCookie;
      }
      this.#responderJson(respuesta, 200, { totalSize: this.proyectos.length, projects: this.proyectos }, cabeceras);
      return;
    }
    const alta = /^\/project\/([^/]+)\/doc$/u.exec(ruta);
    if (alta && peticion.method === "POST") {
      this.#leerCuerpo(peticion, cuerpo => {
        const nombre = String(cuerpo.name ?? "");
        const carpeta = this.carpetas.get(String(cuerpo.parent_folder_id ?? ""));
        if (!carpeta) return this.#responderJson(respuesta, 400, { error: "folder_not_found" });
        if ([...this.carpetas.values()].some(f => (f.docs ?? []).some(doc => doc.name === nombre))) {
          return this.#responderJson(respuesta, 400, { error: "duplicate_file_name" });
        }
        const id = `5f0f0f0f0f0f0f0f0f0f0f${String(9 + this.documentos.size).padStart(2, "0")}`;
        carpeta.docs ??= [];
        carpeta.docs.push({ _id: id, name: nombre });
        this.documentos.set(id, { lineas: [""], version: 1 });
        this.#responderJson(respuesta, 200, { _id: id });
      });
      return;
    }
    const compilar = /^\/project\/([^/]+)\/compile$/u.exec(ruta);
    if (compilar && peticion.method === "POST") {
      this.#leerCuerpo(peticion, () => {
        this.contadorBuild += 1;
        const build = `0001-${this.contadorBuild.toString(16).padStart(4, "0")}`;
        this.compilaciones.set(build, { log: LOG, pdf: "%PDF-1.4 de juguete\n" });
        this.#responderJson(respuesta, 200, {
          status: "success",
          outputFiles: [
            { path: "output.pdf", type: "pdf", build },
            { path: "output.log", type: "log", build }
          ],
          stats: { latexmk: 1200 },
          clsiServerId: "clsi-de-juguete"
        });
      });
      return;
    }
    const salida = /^\/project\/([^/]+)\/build\/([^/]+)\/output\/(.+)$/u.exec(ruta);
    if (salida && peticion.method === "GET") {
      const compilacion = this.compilaciones.get(decodeURIComponent(salida[2]));
      const archivo = decodeURIComponent(salida[3]);
      if (!compilacion) return this.#responderJson(respuesta, 404, { error: "build_not_found" });
      const cuerpo = archivo === "output.log" ? compilacion.log : archivo === "output.pdf" ? compilacion.pdf : "";
      if (!cuerpo) return this.#responderJson(respuesta, 404, { error: "file_not_found" });
      respuesta.writeHead(200, { "content-type": "text/plain" });
      respuesta.end(cuerpo);
      return;
    }
    if (ruta === "/socket.io/1/" && peticion.method === "GET") {
      // El saludo de Socket.IO 0.9: sesión, latido, tiempo máximo y transportes.
      const id = randomUUID();
      this.sesiones.add(id);
      respuesta.writeHead(200, { "content-type": "text/plain" });
      respuesta.end(`${id}:60:60:websocket`);
      return;
    }
    if (/^\/project\/[^/]+\/threads$/u.test(ruta) && peticion.method === "GET") {
      this.#responderJson(respuesta, 200, {});
      return;
    }
    this.#responderJson(respuesta, 404, { error: "not_found" });
  }

  #leerCuerpo(peticion, alTerminar) {
    const trozos = [];
    peticion.on("data", trozo => trozos.push(trozo));
    peticion.on("end", () => {
      let cuerpo = {};
      try {
        cuerpo = JSON.parse(Buffer.concat(trozos).toString("utf8") || "{}");
      } catch {
        cuerpo = {};
      }
      alTerminar(cuerpo);
    });
  }

  // --- socket del proyecto --------------------------------------------------

  #alSubir(peticion, socket, cabeza) {
    this.#apuntar(peticion);
    const url = new URL(peticion.url, this.url);
    const coincidencia = /^\/socket\.io\/1\/websocket\/([^/]+)$/u.exec(url.pathname);
    if (!coincidencia || !this.sesiones.has(coincidencia[1]) || !this.#tieneSesion(peticion)) {
      socket.destroy();
      return;
    }
    this.wss.handleUpgrade(peticion, socket, cabeza, ws => this.wss.emit("connection", ws, peticion));
  }

  #alConectar(socket) {
    this.eventos.push({ evento: "conectar" });
    // Overleaf empuja el proyecto al conectar: una sola carga con todo lo que pide la librería.
    this.#enviar(socket, {
      name: "joinProjectResponse",
      args: [{ project: this.proyecto, permissionsLevel: "owner", protocolVersion: 2, publicId: "publico-de-juguete" }]
    });
    socket.on("message", bruto => this.#alRecibir(socket, bruto.toString("utf8")));
  }

  #enviar(socket, evento) {
    socket.send(`5:::${JSON.stringify(evento)}`);
  }

  /** El acuse de Socket.IO 0.9: el identificador va en los datos, `6:::<id>+<args>`. */
  #confirmar(socket, idPeticion, argumentos) {
    socket.send(`6:::${idPeticion}+${JSON.stringify(argumentos)}`);
  }

  #alRecibir(socket, paquete) {
    if (paquete === "2::") {
      socket.send("2::");
      return;
    }
    const evento = /^5:([^:]*):[^:]*:(.*)$/su.exec(paquete);
    if (!evento) {
      this.eventos.push({ evento: `paquete raro: ${paquete.slice(0, 60)}` });
      return;
    }
    const idPeticion = evento[1].replace(/\+$/u, "");
    let carga;
    try {
      carga = JSON.parse(evento[2]);
    } catch {
      this.eventos.push({ evento: "evento ilegible" });
      return;
    }
    const nombre = carga.name;
    const args = carga.args ?? [];
    this.eventos.push({ evento: nombre, args });
    if (nombre === "joinDoc") return this.#joinDoc(socket, idPeticion, args);
    if (nombre === "leaveDoc") return this.#leaveDoc(socket, idPeticion, args);
    if (nombre === "applyOtUpdate") return this.#applyOtUpdate(socket, idPeticion, args);
    if (nombre === "joinProject") return this.#confirmar(socket, idPeticion, []);
    this.#confirmar(socket, idPeticion, [{ message: `evento ${nombre} no simulado` }]);
  }

  #joinDoc(socket, idPeticion, args) {
    const [docId] = args;
    const documento = this.documentos.get(docId);
    if (!documento) return this.#confirmar(socket, idPeticion, [{ message: "documento desconocido" }]);
    // [error, líneas, versión, hash, rangos, protocolo]
    this.#confirmar(socket, idPeticion, [null, documento.lineas.map(aLatin1), documento.version, null, [], "sharejs-text-ot"]);
  }

  #leaveDoc(socket, idPeticion) {
    this.#confirmar(socket, idPeticion, [null]);
  }

  #applyOtUpdate(socket, idPeticion, args) {
    const [docId, actualizacion] = args;
    const documento = this.documentos.get(docId);
    if (!documento) return this.#confirmar(socket, idPeticion, [{ message: "documento desconocido" }]);
    if (actualizacion?.v !== documento.version) {
      return this.#confirmar(socket, idPeticion, [{ message: "versión antigua" }]);
    }
    let texto = documento.lineas.join("\n");
    for (const componente of actualizacion.op ?? []) {
      if (typeof componente.i === "string") texto = `${texto.slice(0, componente.p)}${componente.i}${texto.slice(componente.p)}`;
      if (componente.d !== undefined) {
        const cuantos = typeof componente.d === "number" ? componente.d : String(componente.d).length;
        texto = `${texto.slice(0, componente.p)}${texto.slice(componente.p + cuantos)}`;
      }
    }
    documento.lineas = texto.split("\n");
    documento.version += 1;
    this.#confirmar(socket, idPeticion, []);
    // Overleaf confirma la versión que se aplicó (la que traía la actualización), no la siguiente.
    this.#enviar(socket, { name: "otUpdateApplied", args: [{ doc: docId, v: actualizacion.v }] });
  }
}

/** Un registro de LaTeX con un error y un aviso, para `get_compile_log`. */
export const LOG = [
  "This is pdfTeX, Version 3.141592653",
  "LaTeX2e <2026-06-01>",
  "(./main.tex",
  "! Undefined control sequence.",
  "l.7 \\holaMundo",
  "LaTeX Warning: Reference `fig:uno' on page 1 undefined on input line 9.",
  ")",
  "Output written on output.pdf (1 page)."
].join("\n");

export const IDS = Object.freeze({ usuario: ID_USUARIO, proyecto: ID_PROYECTO, raiz: ID_RAIZ, capitulos: ID_CAPITULOS, main: ID_MAIN, intro: ID_INTRO, figura: ID_FIGURA });
