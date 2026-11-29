/**
 * Las pruebas del catálogo: que las 31 acciones son las de la librería, que la lista de solo lectura
 * es exactamente la de antes (la que una instalación ofrece a un agente en modo consulta) y que los
 * nombres se aceptan con guiones.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { accion, ACCIONES, cambiaOverleaf, definiciones, esLectura, metodoDe, simulacion } from "../src/catalogo.mjs";

/** Las diez que Overleaf anota como de solo lectura (las de `consultar`). */
const SOLO_LECTURA = [
  "auth_status",
  "list_projects",
  "get_project_tree",
  "read_file",
  "plan_sync",
  "get_sections",
  "get_section_content",
  "get_compile_log",
  "list_comments",
  "monitor_project_history"
];

/**
 * Las ocho que no lo son pero Overleaf anota como nada destructivas: no pedían `--si` en la CLI de
 * antes y tampoco lo piden aquí. Están fijadas a mano a propósito: si una versión de la librería
 * cambia sus anotaciones, hay que enterarse y decidirlo, no descubrirlo en una llamada guardada.
 */
const NO_DESTRUCTIVAS = [
  "create_project",
  "clone_project",
  "import_project_zip",
  "update_project_settings",
  "create_file",
  "compile_project",
  "add_comment",
  "reply_to_comment"
];

/** Las trece que piden `--si`: las que pueden perder algo que no se recupera. */
const PIDEN_SI = [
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
];

test("son las 31 acciones de la librería, con sus esquemas y sus anotaciones", () => {
  assert.equal(ACCIONES.length, 31);
  assert.deepEqual(
    ACCIONES.map(una => una.nombre),
    [
      "auth_status",
      "list_projects",
      "create_project",
      "clone_project",
      "import_project_zip",
      "manage_project",
      "update_project_settings",
      "get_project_tree",
      "read_file",
      "write_file",
      "create_file",
      "manage_entity",
      "upload_file",
      "batch_upload",
      "download_file",
      "download_project_zip",
      "plan_sync",
      "sync_directory",
      "delete_entities",
      "get_sections",
      "get_section_content",
      "write_section",
      "compile_project",
      "stop_compile",
      "get_compile_log",
      "download_compile_output",
      "list_comments",
      "reply_to_comment",
      "add_comment",
      "set_comment_status",
      "monitor_project_history"
    ]
  );
  for (const una of ACCIONES) {
    assert.ok(una.descripcion.length > 20, `${una.nombre} sin descripción`);
    assert.ok(Array.isArray(una.efectos) && una.efectos.length > 0, `${una.nombre} sin efectos`);
    for (const obligatorio of una.obligatorios) {
      assert.ok(una.propiedades[obligatorio], `${una.nombre}: el obligatorio ${obligatorio} no está en el esquema`);
    }
  }
});

test("las que no piden --si son las mismas que hoy: las diez de lectura y las ocho nada destructivas", () => {
  const todas = ACCIONES.map(una => una.nombre);
  const sinSi = ACCIONES.filter(esLectura).map(una => una.nombre);
  assert.deepEqual(sinSi, todas.filter(nombre => SOLO_LECTURA.includes(nombre) || NO_DESTRUCTIVAS.includes(nombre)));
  assert.equal(sinSi.length, 18);

  const pidenSi = ACCIONES.filter(una => !esLectura(una)).map(una => una.nombre);
  assert.deepEqual(pidenSi, PIDEN_SI);
  assert.equal(pidenSi.length, 13);

  // Las diez de `consultar` siguen siendo las de siempre (es lo que una instalación deja en consulta).
  assert.deepEqual(ACCIONES.filter(una => una.anotaciones.readOnlyHint === true).map(una => una.nombre), SOLO_LECTURA);
});

test("el aviso de --si dice si cambia Overleaf o solo escribe en este ordenador", () => {
  assert.equal(cambiaOverleaf(accion("write_file")), true);
  assert.equal(cambiaOverleaf(accion("compile_project")), true);
  assert.equal(cambiaOverleaf(accion("delete_entities")), true);
  assert.equal(cambiaOverleaf(accion("download_file")), false);
  assert.equal(cambiaOverleaf(accion("download_compile_output")), false);
});

test("las acciones se aceptan con guiones y los métodos son los de la librería", () => {
  assert.equal(accion("read-file"), accion("read_file"));
  assert.equal(accion("no_existe"), undefined);
  assert.equal(metodoDe("read_file"), "readFile");
  assert.equal(metodoDe("get_project_tree"), "getProjectTree");
  assert.equal(accion("batch_upload").metodo, "batchUpload");
  // Los 31 métodos son distintos y tienen pinta de identificador: no hay dos acciones que choquen.
  const metodos = new Set(ACCIONES.map(una => una.metodo));
  assert.equal(metodos.size, 31);
  for (const metodo of metodos) assert.match(metodo, /^[a-z][A-Za-z]+$/u);
});

test("--esquemas da las definiciones crudas, y --simular enseña herramienta y argumentos", () => {
  const crudas = definiciones();
  assert.equal(crudas.length, 31);
  const leer = crudas.find(definicion => definicion.name === "read_file");
  assert.deepEqual(Object.keys(leer).sort(), ["annotations", "description", "effects", "inputSchema", "name"]);
  assert.equal(leer.inputSchema.type, "object");
  assert.deepEqual(leer.inputSchema.required, ["projectId", "filePath"]);
  assert.deepEqual(simulacion("write_file", { projectId: "p" }), { herramienta: "write_file", argumentos: { projectId: "p" } });
  // Una acción sin argumentos lleva el esquema vacío como lo escribe el MCP, no `{}`.
  assert.deepEqual(crudas.find(definicion => definicion.name === "auth_status").inputSchema, { type: "object", properties: {} });
});
