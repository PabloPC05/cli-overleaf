/**
 * Las pruebas de punta a punta: se llama a la CLI de verdad (`node src/overleaf.mjs …`), con el
 * Overleaf de juguete de 127.0.0.1 y un HOME de usar y tirar. Cada orden es un proceso, como en la
 * vida real, que es justo lo que hay que probar (la sesión, el registro de compilaciones, los
 * códigos de salida).
 *
 * El hijo se lanza sin bloquear: el simulador vive en este mismo proceso y tiene que poder
 * contestarle mientras corre.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { IDS, Simulador } from "./simulador.mjs";

const RAIZ = dirname(dirname(fileURLToPath(import.meta.url)));
const ENTRADA = join(RAIZ, "src", "overleaf.mjs");

/** Un HOME de juguete, con la sesión donde la CLI la busca por defecto. */
function casa({ cookies = true, permisos = 0o600, sesion = "sesion-de-juguete", url } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "cli-overleaf-"));
  const config = join(dir, "config");
  const ruta = join(config, "cli-overleaf", "cookies.txt");
  if (cookies) {
    mkdirSync(dirname(ruta), { recursive: true, mode: 0o700 });
    writeFileSync(ruta, `# Netscape HTTP Cookie File\n127.0.0.1\tFALSE\t/\tFALSE\t0\toverleaf_session2\t${sesion}\n`, { mode: permisos });
    chmodSync(ruta, permisos);
  }
  const entorno = {
    ...process.env,
    HOME: dir,
    XDG_CONFIG_HOME: config,
    XDG_CACHE_HOME: join(dir, "cache"),
    OVERLEAF_BASE_URL: url,
    // El proxy de la máquina no pinta nada contra 127.0.0.1: se quita para que no estorbe.
    http_proxy: "",
    https_proxy: "",
    HTTP_PROXY: "",
    HTTPS_PROXY: "",
    ALL_PROXY: "",
    all_proxy: "",
    NO_PROXY: "127.0.0.1",
    no_proxy: "127.0.0.1"
  };
  return { dir, config, ruta, entorno };
}

/** La CLI, tal cual: su salida, su error y su código, sin bloquear este proceso. */
function overleaf(args, { entorno, entrada } = {}) {
  return new Promise(resolver => {
    const hijo = spawn(process.execPath, [ENTRADA, ...args], { cwd: RAIZ, env: entorno });
    let salida = "";
    let error = "";
    hijo.stdout.setEncoding("utf8").on("data", trozo => (salida += trozo));
    hijo.stderr.setEncoding("utf8").on("data", trozo => (error += trozo));
    hijo.on("close", codigo => resolver({ codigo, salida, error }));
    hijo.stdin.end(entrada ?? "");
  });
}

/** El JSON que imprime una orden que fue bien. */
const json = salida => JSON.parse(salida);

let sim;
let url;
const casas = [];

before(async () => {
  sim = new Simulador();
  url = await sim.arrancar();
});

after(async () => {
  await sim?.cerrar();
  for (const dir of casas) rmSync(dir, { recursive: true, force: true });
});

/** Una casa nueva, apuntada para borrarla al final. */
function nuevaCasa(opciones = {}) {
  const creada = casa({ url, ...opciones });
  casas.push(creada.dir);
  return creada;
}

describe("sin sesión y sin red", () => {
  test("--help enseña las 31 acciones, con [--si] solo en las que cambian cosas", async () => {
    const { codigo, salida } = await overleaf(["--help"], { entorno: nuevaCasa({ cookies: false }).entorno });
    assert.equal(codigo, 0);
    const lineas = salida.split("\n").filter(linea => /^ {2}[a-z_]+\(/u.test(linea));
    assert.equal(lineas.length, 31);
    assert.match(salida, /^ {2}read_file\(projectId: string, filePath: string\) — /mu);
    assert.match(salida, /^ {2}write_file\(.*\) — .*\[--si\]$/mu);
    assert.doesNotMatch(salida.split("\n").find(linea => linea.startsWith("  read_file(")), /\[--si\]/u);
    assert.match(salida, /OVERLEAF_COOKIE_JAR_FILE/u);
    assert.match(salida, /Códigos de salida: 0 bien, 1 la acción falló, 2 uso o configuración, 3 no se llegó a Overleaf\./u);
  });

  test("la ayuda general no recorta ninguna descripción y marca --si como hoy", async () => {
    const { salida } = await overleaf(["--help"], { entorno: nuevaCasa({ cookies: false }).entorno });
    // Cuatro frases que antes se cortaban por la mitad.
    for (const final of ["Overleaf uses.", "follows the change.", "on the server's own disk.", "on the server's own disk, in one call."]) {
      assert.ok(salida.includes(final), `falta el final «${final}» en la ayuda`);
    }
    assert.doesNotMatch(salida, /…\n/u);
    // Ni una línea acaba en puntos suspensivos.
    assert.ok(salida.split("\n").every(linea => !linea.endsWith("…")));

    // Las ocho que hoy no piden --si siguen sin pedirlo; las trece que sí, con su marca.
    const conMarca = salida.split("\n").filter(linea => linea.endsWith("[--si]")).map(linea => /^ {2}([a-z_]+)\(/u.exec(linea)?.[1]);
    assert.deepEqual(conMarca, [
      "manage_project",
      "write_file",
      "manage_entity",
      "upload_file",
      "batch_upload",
      "download_file",
      "download_project_zip",
      "sync_directory",
      "delete_entities",
      "write_section",
      "stop_compile",
      "download_compile_output",
      "set_comment_status"
    ]);
  });

  test("la ayuda de una acción trae sus argumentos, el ejemplo y si pide --si", async () => {
    const entorno = nuevaCasa({ cookies: false }).entorno;
    const lectura = await overleaf(["read_file", "--help"], { entorno });
    assert.equal(lectura.codigo, 0);
    assert.match(lectura.salida, /--projectId {2}\(string, obligatorio\)/u);
    assert.match(lectura.salida, /--filePath {2}\(string, obligatorio\)/u);
    assert.match(lectura.salida, /^overleaf read_file\n\n/u, "la cabecera no repite el nombre");
    assert.match(lectura.salida, /Ejemplo:\n {2}overleaf read_file --projectId <texto> --filePath <texto>/u);
    assert.doesNotMatch(lectura.salida, /Cambia cosas en Overleaf/u);

    const escritura = await overleaf(["write_file", "--help"], { entorno });
    assert.equal(escritura.codigo, 0);
    assert.match(escritura.salida, /Cambia cosas en Overleaf: hay que repetirlo con --si\./u);
    assert.match(escritura.salida, /--writeMode {2}\('untracked' \| 'tracked', opcional, por defecto "untracked"\)/u);
  });

  test("--version y --esquemas no necesitan sesión", async () => {
    const entorno = nuevaCasa({ cookies: false }).entorno;
    const version = await overleaf(["--version"], { entorno });
    assert.equal(version.codigo, 0);
    assert.match(version.salida, /^\d+\.\d+\.\d+\n$/u);

    const esquemas = await overleaf(["--esquemas"], { entorno });
    assert.equal(esquemas.codigo, 0);
    const definiciones = json(esquemas.salida);
    assert.equal(definiciones.length, 31);
    const leer = definiciones.find(definicion => definicion.name === "read_file");
    assert.equal(leer.inputSchema.required.length, 2);
    assert.equal(leer.annotations.readOnlyHint, true);
    assert.equal(definiciones.find(definicion => definicion.name === "write_file").annotations.readOnlyHint, undefined);
  });

  test("--simular enseña la llamada, no la hace y no pide sesión", async () => {
    const antes = sim.peticiones.length;
    const { codigo, salida } = await overleaf(
      ["write_file", "--projectId", IDS.proyecto, "--filePath", "main.tex", "--revision", "rev", "--content", "hola", "--simular"],
      { entorno: nuevaCasa({ cookies: false }).entorno }
    );
    assert.equal(codigo, 0);
    assert.deepEqual(json(salida), {
      herramienta: "write_file",
      argumentos: { projectId: IDS.proyecto, filePath: "main.tex", revision: "rev", content: "hola" }
    });
    assert.equal(sim.peticiones.length, antes);
  });

  test("el --verbose de plan_sync es suyo, y el de la CLI no se lo come", async () => {
    const entorno = nuevaCasa({ cookies: false }).entorno;
    const { codigo, salida } = await overleaf(
      ["plan_sync", "--projectId", IDS.proyecto, "--localFolderPath", "/tmp", "--verbose", "--simular"],
      { entorno }
    );
    assert.equal(codigo, 0);
    assert.deepEqual(json(salida).argumentos, { projectId: IDS.proyecto, localFolderPath: "/tmp", verbose: true });

    const conElDeLaCli = await overleaf(["--verbose", "read_file", "--projectId", IDS.proyecto, "--filePath", "main.tex", "--simular"], { entorno });
    assert.equal(conElDeLaCli.codigo, 0);
    assert.deepEqual(json(conElDeLaCli.salida).argumentos, { projectId: IDS.proyecto, filePath: "main.tex" });
  });

  test("una acción que no existe y una opción que no existe salen con 2", async () => {
    const entorno = nuevaCasa({ cookies: false }).entorno;
    const inexistente = await overleaf(["borrar_todo"], { entorno });
    assert.equal(inexistente.codigo, 2);
    assert.match(inexistente.error, /no existe «borrar_todo»\. Acciones: auth_status, list_projects, /u);

    // Una errata de una letra: la sugiere y da la lista, como la CLI de antes.
    const errata = await overleaf(["read_flie", "--projectId", IDS.proyecto], { entorno });
    assert.equal(errata.codigo, 2);
    assert.match(errata.error, /no existe «read_flie»; ¿querías `overleaf read_file`\? Acciones: auth_status, /u);
    assert.match(errata.error, /… \(overleaf --help\)\./u);

    const opcion = await overleaf(["read_file", "--projectId", IDS.proyecto, "--inventada", "1"], { entorno });
    assert.equal(opcion.codigo, 2);
    assert.match(opcion.error, /read_file no tiene --inventada\. Argumentos: --projectId, --filePath/u);
  });

  test("sin sesión la CLI lo dice, dice dónde va y no llama a Overleaf", async () => {
    const creada = nuevaCasa({ cookies: false });
    const antes = sim.peticiones.length;
    const { codigo, error } = await overleaf(["read_file", "--projectId", IDS.proyecto, "--filePath", "main.tex"], { entorno: creada.entorno });
    assert.equal(codigo, 2);
    assert.match(error, new RegExp(`no hay sesión de Overleaf en ${creada.ruta.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}`, "u"));
    assert.match(error, /install -m 0600/u);
    assert.match(error, /overleaf auth_status/u);
    assert.equal(sim.peticiones.length, antes);
  });

  test("una sesión con permisos abiertos se rechaza con 2 antes de leerla", async () => {
    const creada = nuevaCasa({ permisos: 0o644 });
    const antes = sim.peticiones.length;
    const { codigo, error } = await overleaf(["read_file", "--projectId", IDS.proyecto, "--filePath", "main.tex"], { entorno: creada.entorno });
    assert.equal(codigo, 2);
    assert.match(error, /permisos 644/u);
    assert.match(error, /chmod 0600/u);
    assert.equal(sim.peticiones.length, antes);
  });
});

describe("contra el Overleaf de juguete", () => {
  test("auth_status dice que la sesión vale y cuántos proyectos hay", async () => {
    const { codigo, salida } = await overleaf(["auth_status"], { entorno: nuevaCasa().entorno });
    assert.equal(codigo, 0);
    const estado = json(salida);
    assert.equal(estado.authenticated, true);
    assert.equal(estado.projectCount, 2);
    assert.equal(estado.userId, IDS.usuario);
    assert.equal(estado.baseUrl, url);
  });

  test("list_projects filtra, ordena y cuenta como antes", async () => {
    const entorno = nuevaCasa().entorno;
    const simple = await overleaf(["list_projects"], { entorno });
    assert.equal(simple.codigo, 0);
    const lista = json(simple.salida);
    assert.equal(lista.projects.length, 1, "el archivado no sale si no se pide");
    assert.equal(lista.projects[0].name, "Proyecto de juguete");
    assert.equal(lista.totalMatched, 1);
    assert.equal(lista.totalProjects, 2);

    const conJson = await overleaf(["list_projects", "--json"], { entorno });
    assert.equal(conJson.codigo, 0);
    assert.equal(conJson.salida, simple.salida, "--json saca lo mismo: es el formato de siempre");

    const todos = json((await overleaf(["list_projects", "--includeArchived"], { entorno })).salida);
    assert.equal(todos.projects.length, 2);

    const ninguno = json((await overleaf(["list_projects", "--query", "no-existe"], { entorno })).salida);
    assert.equal(ninguno.projects.length, 0);
    assert.equal(ninguno.totalMatched, 0);
  });

  test("get_project_tree y read_file traen el árbol y el texto con su revisión", async () => {
    const entorno = nuevaCasa().entorno;
    const arbol = await overleaf(["get_project_tree", "--projectId", IDS.proyecto], { entorno });
    assert.equal(arbol.codigo, 0);
    const { entities, rootDocPath } = json(arbol.salida);
    assert.equal(rootDocPath, "main.tex");
    assert.ok(entities.some(entidad => entidad.path === "main.tex" && entidad.type === "doc"));
    assert.ok(entities.some(entidad => entidad.path === "capitulos/intro.tex"));
    assert.ok(entities.some(entidad => entidad.path === "figura.pdf" && entidad.type === "file"));

    const fichero = await overleaf(["read_file", "--projectId", IDS.proyecto, "--filePath", "main.tex"], { entorno });
    assert.equal(fichero.codigo, 0);
    const documento = json(fichero.salida);
    assert.match(documento.content, /^\\documentclass\{article\}/u);
    assert.equal(documento.protocol, "sharejs");
    assert.equal(documento.newline, "LF");
    assert.ok(documento.revision.length > 40);
  });

  test("--json '<objeto>' y --json - pasan los argumentos enteros", async () => {
    const entorno = nuevaCasa().entorno;
    const objeto = await overleaf(["read_file", "--json", JSON.stringify({ projectId: IDS.proyecto, filePath: "capitulos/intro.tex" })], { entorno });
    assert.equal(objeto.codigo, 0);
    assert.equal(json(objeto.salida).content, "Texto de introducción.");

    const desdeStdin = await overleaf(["read_file", "--json", "-"], { entorno, entrada: JSON.stringify({ projectId: IDS.proyecto, filePath: "main.tex" }) });
    assert.equal(desdeStdin.codigo, 0);
    assert.match(json(desdeStdin.salida).content, /\\documentclass/u);
  });

  test("escribir sin --si no llama, y con --si cambia el documento", async () => {
    const entorno = nuevaCasa().entorno;
    const leido = json((await overleaf(["read_file", "--projectId", IDS.proyecto, "--filePath", "capitulos/intro.tex"], { entorno })).salida);

    const antes = sim.peticiones.length;
    const sinSi = await overleaf(
      ["write_file", "--projectId", IDS.proyecto, "--filePath", "capitulos/intro.tex", "--revision", leido.revision, "--content", "Otra cosa"],
      { entorno }
    );
    assert.equal(sinSi.codigo, 2);
    assert.match(sinSi.error, /write_file cambia cosas en Overleaf: repítelo con --si\./u);
    assert.equal(sim.peticiones.length, antes, "sin --si no se gasta ni una petición");

    const conSi = await overleaf(
      ["write_file", "--projectId", IDS.proyecto, "--filePath", "capitulos/intro.tex", "--revision", leido.revision, "--content", "Otra cosa", "--si"],
      { entorno }
    );
    assert.equal(conSi.codigo, 0);
    const escrito = json(conSi.salida);
    assert.equal(escrito.writeMode, "untracked");
    assert.equal(escrito.protocol, "sharejs");
    assert.notEqual(escrito.revision, leido.revision);
    assert.equal(sim.textoDe(IDS.intro), "Otra cosa");

    const vieja = await overleaf(
      ["write_file", "--projectId", IDS.proyecto, "--filePath", "capitulos/intro.tex", "--revision", leido.revision, "--content", "Tercera", "--si"],
      { entorno }
    );
    assert.equal(vieja.codigo, 1);
    assert.equal(json(vieja.error).code, "REVISION_CONFLICT");
    assert.equal(sim.textoDe(IDS.intro), "Otra cosa", "la escritura con revisión vieja no toca el documento");
  });

  test("create_file deja el documento nuevo y se puede leer, sin pedir --si", async () => {
    const entorno = nuevaCasa().entorno;
    const creado = await overleaf(["create_file", "--projectId", IDS.proyecto, "--filePath", "nuevo.tex", "--content", "Hola."], { entorno });
    assert.equal(creado.codigo, 0);
    assert.ok(json(creado.salida).revision.length > 40);

    const leido = await overleaf(["read_file", "--projectId", IDS.proyecto, "--filePath", "nuevo.tex"], { entorno });
    assert.equal(leido.codigo, 0);
    assert.equal(json(leido.salida).content, "Hola.");
  });

  test("get_sections y get_section_content leen los apartados de un archivo", async () => {
    const entorno = nuevaCasa().entorno;
    const secciones = await overleaf(["get_sections", "--projectId", IDS.proyecto, "--filePath", "main.tex"], { entorno });
    assert.equal(secciones.codigo, 0);
    const { sections, singleFileOnly } = json(secciones.salida);
    assert.equal(singleFileOnly, true);
    assert.deepEqual(sections.map(seccion => seccion.title), ["Introducción", "Conclusiones"]);

    const contenido = await overleaf(
      ["get_section_content", "--projectId", IDS.proyecto, "--filePath", "main.tex", "--sectionId", sections[0].id],
      { entorno }
    );
    assert.equal(contenido.codigo, 0);
    assert.match(json(contenido.salida).content, /Hola\./u);
  });

  test("compile_project compila y get_compile_log lee el registro en la orden siguiente", async () => {
    const entorno = nuevaCasa().entorno;
    // Compilar no pedía --si en la CLI de antes y no lo pide aquí.
    const compilado = await overleaf(["compile_project", "--projectId", IDS.proyecto], { entorno });
    assert.equal(compilado.codigo, 0);
    const resultado = json(compilado.salida);
    assert.equal(resultado.status, "success");
    assert.equal(resultado.rootFilePath, "main.tex");
    assert.ok(typeof resultado.buildRef === "string" && resultado.buildRef.length > 20);

    // Otro proceso, sin --buildRef: lo recuerda el registro de compilaciones.
    const registro = await overleaf(["get_compile_log", "--projectId", IDS.proyecto], { entorno });
    assert.equal(registro.codigo, 0);
    const partes = json(registro.salida);
    assert.equal(partes.file, "output.log");
    assert.match(partes.log, /Undefined control sequence/u);
    assert.ok(partes.errorLines.some(linea => linea.text === "! Undefined control sequence."));
  });

  test("descargar a disco pide --si y lo llama por su nombre, no «cambia cosas en Overleaf»", async () => {
    const entorno = nuevaCasa().entorno;
    const destino = join(entorno.HOME, "salida.pdf");
    const sinSi = await overleaf(["download_compile_output", "--projectId", IDS.proyecto, "--localPath", destino], { entorno });
    assert.equal(sinSi.codigo, 2);
    assert.match(sinSi.error, /download_compile_output escribe archivos en este ordenador: repítelo con --si\./u);

    const escribir = await overleaf(["write_file", "--help"], { entorno });
    assert.match(escribir.salida, /Cambia cosas en Overleaf: hay que repetirlo con --si\./u);

    const borrar = await overleaf(["delete_entities", "--help"], { entorno });
    assert.match(borrar.salida, /Cambia cosas en Overleaf: hay que repetirlo con --si\./u);

    const descargar = await overleaf(["download_project_zip", "--help"], { entorno });
    assert.match(descargar.salida, /Escribe archivos en este ordenador: hay que repetirlo con --si\./u);
  });

  test("list_comments no revienta cuando Overleaf no da posiciones", async () => {
    const { codigo, salida } = await overleaf(["list_comments", "--projectId", IDS.proyecto], { entorno: nuevaCasa().entorno });
    assert.equal(codigo, 0);
    assert.deepEqual(json(salida), { positionsUnavailable: true, threads: [] });
  });

  test("auth_status sin sesión contesta el JSON de la librería con 1: es la orden para diagnosticarla", async () => {
    const creada = nuevaCasa({ cookies: false });
    const { codigo, error } = await overleaf(["auth_status"], { entorno: creada.entorno });
    assert.equal(codigo, 1);
    assert.equal(json(error).code, "AUTH_EXPIRED");

    const abierta = nuevaCasa({ permisos: 0o644 });
    const conPermisos = await overleaf(["auth_status"], { entorno: abierta.entorno });
    assert.equal(conPermisos.codigo, 1);
    assert.equal(json(conPermisos.error).code, "PERMISSION_DENIED");

    // Las demás siguen diciéndolo en español y con 2, que no llega a Overleaf.
    const otra = await overleaf(["read_file", "--projectId", IDS.proyecto, "--filePath", "main.tex"], { entorno: creada.entorno });
    assert.equal(otra.codigo, 2);
    assert.match(otra.error, /no hay sesión de Overleaf en/u);
  });

  test("no llegar a Overleaf es un 3", async () => {
    const cerrada = nuevaCasa();
    // Un puerto que no escucha: la librería no puede ni abrir la sesión.
    cerrada.entorno.OVERLEAF_BASE_URL = "http://127.0.0.1:1";
    const { codigo, error } = await overleaf(["list_projects"], { entorno: cerrada.entorno });
    assert.equal(codigo, 3, error);
    assert.equal(json(error).code, "REMOTE_ERROR");
  });

  test("una cookie que no vale sale con 1 y el error de la librería en JSON", async () => {
    const { codigo, error } = await overleaf(["auth_status"], { entorno: nuevaCasa({ sesion: "sesion-caducada" }).entorno });
    assert.equal(codigo, 1);
    const fallo = json(error);
    assert.equal(fallo.code, "AUTH_EXPIRED");
    assert.equal(typeof fallo.message, "string");
  });

  test("la sesión renovada se guarda en el archivo de cookies, con 0600", async () => {
    const renovado = new Simulador({ renovar: "sesion-renovada" });
    const direccion = await renovado.arrancar();
    try {
      const creada = nuevaCasa();
      creada.entorno.OVERLEAF_BASE_URL = direccion;
      const { codigo } = await overleaf(["list_projects"], { entorno: creada.entorno });
      assert.equal(codigo, 0);
      const jar = readFileSync(creada.ruta, "utf8");
      assert.match(jar, /overleaf_session2\tsesion-renovada/u);
      assert.equal(statSync(creada.ruta).mode & 0o777, 0o600);
    } finally {
      await renovado.cerrar();
    }
  });

  test("OVERLEAF_COOKIE_JAR_FILE manda sobre la ruta por defecto", async () => {
    const creada = nuevaCasa({ cookies: false });
    const aparte = join(creada.dir, "otra", "cookies.txt");
    mkdirSync(dirname(aparte), { recursive: true, mode: 0o700 });
    writeFileSync(aparte, "# Netscape HTTP Cookie File\n127.0.0.1\tFALSE\t/\tFALSE\t0\toverleaf_session2\tsesion-de-juguete\n", { mode: 0o600 });
    chmodSync(aparte, 0o600);
    assert.equal(existsSync(creada.ruta), false);

    const estado = await overleaf(["auth_status"], { entorno: { ...creada.entorno, OVERLEAF_COOKIE_JAR_FILE: aparte } });
    assert.equal(estado.codigo, 0, estado.error);
    assert.equal(json(estado.salida).authenticated, true);

    const ayuda = await overleaf(["--help"], { entorno: { ...creada.entorno, OVERLEAF_COOKIE_JAR_FILE: aparte } });
    assert.match(ayuda.salida, /\$OVERLEAF_COOKIE_JAR_FILE/u);
  });
});
