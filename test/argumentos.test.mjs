/**
 * Las pruebas de `armarArgumentos`: los tipos, los obligatorios, las listas, `--json` y los dos
 * conmutadores de la CLI (`--si`, `--simular`). Sin red y sin sesión.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { armarArgumentos } from "../src/argumentos.mjs";
import { Fallo } from "../src/fallos.mjs";

/** Una acción de mentira con el esquema que interese. */
function accion(propiedades, obligatorios = Object.keys(propiedades)) {
  return { nombre: "probar", propiedades, obligatorios };
}

const texto = { description: "un texto", type: "string", minLength: 1 };

test("los textos se pasan tal cual y los obligatorios se exigen", () => {
  const { argumentos } = armarArgumentos(["--uno", "a", "--dos", "b"], accion({ uno: texto, dos: texto }));
  assert.deepEqual(argumentos, { uno: "a", dos: "b" });

  assert.throws(() => armarArgumentos(["--uno", "a"], accion({ uno: texto, dos: texto })), error => {
    assert.ok(error instanceof Fallo);
    assert.equal(error.codigo, 2);
    assert.match(error.message, /falta --dos \(obligatorio\): un texto/u);
    return true;
  });
});

test("un entero se convierte, y lo que no lo es se rechaza sin llamar", () => {
  const { argumentos } = armarArgumentos(["--n", "7"], accion({ n: { type: "integer", minimum: 1, maximum: 10 } }));
  assert.deepEqual(argumentos, { n: 7 });

  assert.throws(() => armarArgumentos(["--n", "7.5"], accion({ n: { type: "integer" } })), /tiene que ser un entero/u);
  assert.throws(() => armarArgumentos(["--n", "11"], accion({ n: { type: "integer", minimum: 1, maximum: 10 } })), /no puede ser mayor que 10/u);
});

test("un booleano es true sin valor, y admite true o false", () => {
  const esquema = accion({ plano: { type: "boolean" } }, []);
  assert.deepEqual(armarArgumentos(["--plano"], esquema).argumentos, { plano: true });
  assert.deepEqual(armarArgumentos(["--plano", "false"], esquema).argumentos, { plano: false });
  assert.deepEqual(armarArgumentos(["--plano=true"], esquema).argumentos, { plano: true });
  // Con `=`, el valor se toma tal cual y se comprueba; suelto, un booleano no se come el siguiente.
  assert.throws(() => armarArgumentos(["--plano=sí"], esquema), /tiene que ser true o false/u);
  assert.throws(() => armarArgumentos(["--plano", "sí"], esquema), /sobra «sí»/u);
});

test("una lista se da repitiendo la opción, y sus elementos se convierten", () => {
  const textos = accion({ rutas: { type: "array", items: { type: "string" }, minItems: 1 } }, ["rutas"]);
  assert.deepEqual(armarArgumentos(["--rutas", "a", "--rutas", "b"], textos).argumentos, { rutas: ["a", "b"] });

  const numeros = accion({ numeros: { type: "array", items: { type: "integer" } } }, ["numeros"]);
  assert.deepEqual(armarArgumentos(["--numeros", "1", "--numeros", "2"], numeros).argumentos, { numeros: [1, 2] });

  assert.throws(() => armarArgumentos(["--numeros", "1", "--numeros", "dos"], numeros), /--numeros tiene que ser un entero/u);
});

test("un valor de una lista cerrada tiene que estar en la lista", () => {
  const esquema = accion({ modo: { type: "string", enum: ["untracked", "tracked"] } }, ["modo"]);
  assert.deepEqual(armarArgumentos(["--modo", "tracked"], esquema).argumentos, { modo: "tracked" });
  assert.throws(() => armarArgumentos(["--modo", "otro"], esquema), /tiene que ser uno de: untracked, tracked/u);
});

test("un objeto se pasa en JSON, y --nombre=valor vale igual que --nombre valor", () => {
  const esquema = accion({ filtro: { type: "object" }, uno: texto }, ["filtro", "uno"]);
  assert.deepEqual(armarArgumentos(["--filtro", '{"a":1}', "--uno=b"], esquema).argumentos, { filtro: { a: 1 }, uno: "b" });
  assert.throws(() => armarArgumentos(["--filtro", "{malo"], esquema), /tiene que ser JSON \(object\)/u);
});

test("una opción que la acción no tiene se explica con las que sí", () => {
  const esquema = accion({ projectId: texto, filePath: texto }, ["projectId", "filePath"]);
  assert.throws(() => armarArgumentos(["--projectId", "a", "--otra", "b"], esquema), /probar no tiene --otra\. Argumentos: --projectId, --filePath/u);
  assert.throws(() => armarArgumentos(["--projectId"], esquema), /--projectId necesita un valor/u);
  assert.throws(() => armarArgumentos(["suelto", "--projectId", "a"], esquema), /sobra «suelto»/u);
});

test("--si y --simular son de la CLI, salvo que el esquema tenga uno con ese nombre", () => {
  const simple = armarArgumentos(["--projectId", "a", "--si", "--simular"], accion({ projectId: texto }, ["projectId"]));
  assert.equal(simple.si, true);
  assert.equal(simple.simular, true);
  assert.deepEqual(simple.argumentos, { projectId: "a" });

  const conSiDeVerdad = armarArgumentos(["--si"], accion({ si: { type: "boolean" } }, []));
  assert.equal(conSiDeVerdad.si, false);
  assert.deepEqual(conSiDeVerdad.argumentos, { si: true });
});

test("--json con objeto pasa los argumentos, y --json solo pide la salida en JSON", () => {
  const esquema = accion({ projectId: texto, filePath: texto }, ["projectId", "filePath"]);
  const base = armarArgumentos(["--json", '{"projectId":"p","filePath":"main.tex"}'], esquema);
  assert.equal(base.json, false);
  assert.deepEqual(base.argumentos, { projectId: "p", filePath: "main.tex" });

  const conOpcion = armarArgumentos(["--json", '{"projectId":"p","filePath":"f"}', "--json"], esquema);
  assert.equal(conOpcion.json, true);
  assert.deepEqual(conOpcion.argumentos, { projectId: "p", filePath: "f" });

  // Una opción suelta manda sobre lo que venga en el objeto base.
  const mezcla = armarArgumentos(["--json", '{"projectId":"p","filePath":"f"}', "--filePath", "main.tex"], esquema);
  assert.deepEqual(mezcla.argumentos, { projectId: "p", filePath: "main.tex" });
});

test("un texto vacío no vale cuando el esquema pide uno", () => {
  assert.throws(() => armarArgumentos(["--uno", ""], accion({ uno: texto })), /--uno no puede estar vacío/u);
});

test("el fallo es un Fallo con código 2: no llega a Overleaf", () => {
  try {
    armarArgumentos(["--inventada", "1"], accion({ uno: texto }, []));
    assert.fail("tenía que fallar");
  } catch (error) {
    assert.ok(error instanceof Fallo);
    assert.equal(error.codigo, 2);
  }
});
