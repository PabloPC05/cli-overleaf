# cli-overleaf

Los proyectos de LaTeX de Overleaf desde la terminal: leer, escribir, compilar y revisar, sin abrir
el navegador y sin ningún servidor en medio. Trae las **31 acciones** del MCP de
[`overleaf-web-mcp`](https://www.npmjs.com/package/overleaf-web-mcp) (MIT), que va dentro como
dependencia y se usa como librería.

Funciona sola en cualquier ordenador (Linux o macOS, Node 22 o más) con tu propia sesión de Overleaf,
que es un archivo de cookies que tú le das. No necesita nada más: ni servidor, ni servicio aparte, ni
daemon.

```
overleaf list_projects --query tesis
overleaf read_file --projectId 5f0f0f0f0f0f0f0f0f0f0f00 --filePath main.tex
overleaf write_file --projectId 5f0f0f0f0f0f0f0f0f0f0f00 --filePath main.tex --revision '<la del read>' --content 'Hola.' --si
overleaf compile_project --projectId 5f0f0f0f0f0f0f0f0f0f0f00
overleaf get_compile_log --projectId 5f0f0f0f0f0f0f0f0f0f0f00
```

## Instalación

Con Nix, sin instalar nada:

```bash
nix run github:PabloPC05/cli-overleaf -- --help
nix profile install github:PabloPC05/cli-overleaf
```

Con npm (o desde el repo):

```bash
npm install -g .
# o, sin instalar:
node src/overleaf.mjs --help
```

Deja el comando `overleaf` en el PATH. Las dependencias (la librería de Overleaf y `zod`) vienen
fijadas en `package-lock.json`; `ws` solo hace falta para las pruebas.

## La sesión: un archivo de cookies

Overleaf no tiene claves de API para esto: la CLI trabaja con la **sesión de tu navegador**, igual
que la web. Lo que hay que darle es el archivo de cookies en formato Netscape, con la cookie de
sesión (`overleaf_session2` en overleaf.com, `overleaf.sid` en una instalación propia).

1. Entra en Overleaf con tu navegador.
2. Exporta las cookies de `www.overleaf.com` en formato Netscape. Vale cualquier extensión que lo
   haga (por ejemplo «Get cookies.txt LOCALLY» en Chrome o Firefox).
3. Guárdalo donde la CLI lo busca, con permisos de solo tu usuario:

```bash
install -d -m 0700 ~/.config/cli-overleaf
install -m 0600 ~/Descargas/cookies.txt ~/.config/cli-overleaf/cookies.txt
overleaf auth_status          # ¿vale la sesión?
```

La ruta se cambia con `OVERLEAF_COOKIE_JAR_FILE`, y la dirección del servicio con
`OVERLEAF_BASE_URL` (por defecto `https://www.overleaf.com`; para una instalación propia, tu URL).

Dos cosas que conviene saber:

- **La CLI se niega a leer el archivo si no está en 0600.** Con permisos más abiertos, cualquiera de
  la máquina podría usar tu sesión; se arregla con `chmod 0600 ~/.config/cli-overleaf/cookies.txt`.
- **La librería reescribe el archivo** cada vez que Overleaf renueva la cookie. Eso es lo que
  conserva la sesión durante semanas: el archivo se queda con el valor nuevo, no con el viejo. Si
  el archivo es de solo lectura, las órdenes que renuevan fallan (`PARTIAL_CLEANUP`).

La sesión caduca si no se usa (Overleaf la olvida a los cinco días sin actividad). `auth_status`
dice cuándo: `sessionExpiresAt`.

## Las acciones

Son las 31 del MCP, con los mismos nombres, los mismos argumentos y la misma salida. Cada una tiene
su ayuda, con la descripción entera y un ejemplo: `overleaf <acción> --help`.

| Para qué | Acciones |
|---|---|
| Sesión y proyectos | `auth_status`, `list_projects`, `create_project`, `clone_project`, `import_project_zip`, `manage_project`, `update_project_settings` |
| Árbol y documentos | `get_project_tree`, `read_file`, `write_file`, `create_file`, `manage_entity`, `upload_file`, `batch_upload`, `download_file`, `download_project_zip` |
| Una carpeta entera | `plan_sync`, `sync_directory`, `delete_entities` |
| Apartados de un archivo | `get_sections`, `get_section_content`, `write_section` |
| Compilar | `compile_project`, `stop_compile`, `get_compile_log`, `download_compile_output` |
| Comentarios | `list_comments`, `reply_to_comment`, `add_comment`, `set_comment_status` |
| Historial | `monitor_project_history` |

`overleaf --help` las lista todas con su firma en una línea:
`read_file(projectId: string, filePath: string)`. Los nombres se aceptan con guiones (`read-file`).

**Escribir es con revisión.** `read_file` devuelve una `revision` opaca; `write_file` y
`write_section` la piden y la comprueban antes de aplicar un cambio mínimo, así que si alguien tocó
el documento mientras tanto la CLI falla con `REVISION_CONFLICT` en vez de pisar su trabajo. Lo que
escribe se relee y se comprueba antes de darlo por hecho.

### Las que pueden perder algo piden `--si`

Trece acciones salen con **2** y no llaman a Overleaf si no se repiten con `--si`: las que
sobrescriben, borran o suben algo que no se recupera. `--simular` enseña lo que se enviaría, sin
enviarlo (y sin necesitar la sesión).

```bash
overleaf delete_entities --projectId P --paths '["viejo.tex"]' --confirmCount 1 --simular
overleaf write_file --projectId P --filePath main.tex --revision '<la del read>' --content 'Hola.' --si
```

Las trece son `manage_project`, `write_file`, `manage_entity`, `upload_file`, `batch_upload`,
`download_file`, `download_project_zip`, `sync_directory`, `delete_entities`, `write_section`,
`stop_compile`, `download_compile_output` y `set_comment_status`. Cuando lo que hacen no es en
Overleaf sino en este ordenador (las dos descargas), el aviso lo dice así.

Las otras dieciocho no lo piden nunca: las diez de solo lectura (`auth_status`, `list_projects`,
`get_project_tree`, `read_file`, `plan_sync`, `get_sections`, `get_section_content`,
`get_compile_log`, `list_comments`, `monitor_project_history`) y las ocho que Overleaf anota como
nada destructivas, que son las que crean o actualizan sin pisar nada (`create_project`,
`clone_project`, `import_project_zip`, `update_project_settings`, `create_file`, `compile_project`,
`add_comment`, `reply_to_comment`).

### Compilar en dos órdenes

`compile_project` devuelve un `buildRef`. `get_compile_log` y `download_compile_output` lo aceptan con
`--buildRef`, y si no se les da usan la última compilación **recordada** de ese proyecto (en
`~/.cache/cli-overleaf/compilaciones.json`), para que las dos órdenes puedan ser procesos distintos:

```bash
overleaf compile_project --projectId P
overleaf get_compile_log --projectId P --tail 60
```

## Opciones de la CLI

| Opción | Qué hace |
|---|---|
| `--<argumento> valor` | Un argumento de la acción, según su esquema. Una lista se da repitiendo la opción. |
| `--json '<objeto>'` | Los argumentos enteros, en un objeto JSON. `-` los lee de stdin. |
| `--json` | La salida en JSON. Es también el formato de siempre, así que sale lo mismo. |
| `--si` | Confirma una acción que puede perder algo (en Overleaf o en este ordenador). |
| `--simular` | Enseña la acción y los argumentos, sin llamar. |
| `--verbose` | El progreso y los diagnósticos de la librería, por stderr. |
| `--esquemas` | Las 31 definiciones crudas (JSON Schema) en JSON, con el nombre de la operación (`read_file`, sin prefijo), sus anotaciones y sus efectos. |
| `--version`, `--help` | La versión y la ayuda. |

Los códigos de salida: **0** bien, **1** la acción falló (Overleaf o la librería dicen por qué, en
JSON por stderr), **2** la orden o la configuración no valen (no se llegó a intentarlo), **3** no se
llegó a Overleaf o se cortó la conexión.

Un fallo de sesión (no está el archivo, o está con permisos de más) sale con **2** y en español,
diciendo la ruta y cómo arreglarlo. La excepción es `auth_status`, que es la orden con la que se
diagnostica: esa contesta el error de la librería (`AUTH_EXPIRED`, `PERMISSION_DENIED`) en JSON y con
**1**, para que una sonda pueda leerlo.

## Configuración

Todo por variables de entorno; ninguna credencial por argumentos.

| Variable | Para qué |
|---|---|
| `OVERLEAF_BASE_URL` | La dirección de Overleaf. Por defecto `https://www.overleaf.com`. |
| `OVERLEAF_COOKIE_JAR_FILE` | El archivo de cookies. Por defecto `~/.config/cli-overleaf/cookies.txt`. |
| `OVERLEAF_ALLOWED_PROJECTS` | Los proyectos que se pueden tocar, por id y separados por comas. |
| `OVERLEAF_ALLOWED_EFFECTS` | Los efectos permitidos: `overleaf-read`, `overleaf-write`, `overleaf-delete`, `project-lifecycle`, `compile`, `local-read`, `local-write`, `unchecked-replace`. |
| `OVERLEAF_LOCAL_READ_ROOTS` | Las carpetas de las que se puede leer un archivo local (separadas por `:`, rutas absolutas). Sin ella, cualquiera que el proceso pueda leer. |
| `OVERLEAF_LOCAL_WRITE_ROOTS` | Las carpetas donde se puede escribir una descarga. Sin ella, cualquiera menos los archivos de la sesión. |
| `https_proxy`, `HTTPS_PROXY` | El proxy, si hace falta. |
| `OVERLEAF_REQUEST_TIMEOUT_MS`, `OVERLEAF_COMPILE_TIMEOUT_MS` | Los tiempos máximos, si los de por defecto no valen. |

Las que acotan (`ALLOWED_*`, `LOCAL_*_ROOTS`) son la forma de dejar la CLI en un sitio donde la use
un agente: se le da un proyecto y una carpeta, y lo demás lo rechaza antes de hacer nada.

## Seguridad

- **La sesión no sale de su archivo.** No se acepta por argumentos, no se imprime nunca (ni en los
  errores, ni en `--verbose`, ni en la salida de ninguna acción) y solo viaja a `OVERLEAF_BASE_URL`:
  la librería rechaza cualquier petición que resuelva a otro sitio.
- **El archivo, en 0600.** La CLI lo comprueba antes de leerlo, y lo escribe siempre con esos
  permisos.
- **No es un sandbox.** Las variables de arriba limitan lo que la CLI hace, pero el proceso corre con
  tu usuario y puede leer lo que puedas leer tú. Para un agente, lo razonable es ejecutarla en una
  cuenta o un contenedor aparte con el archivo de cookies y las carpetas que toquen.
- **Nada que no se pueda deshacer sin querer**: lo que sobrescribe, borra o sube pide `--si`, y
  `manage_project --action delete` y `manage_entity --action delete` piden además el nombre o la
  ruta de lo que se borra.

## Pruebas

```bash
npm install          # añade `ws`, que solo usan las pruebas
npm test             # node --test test/*.test.mjs
```

Las pruebas hablan con un **Overleaf de juguete** en `127.0.0.1` (`test/simulador.mjs`): un servidor
HTTP con la página de arranque, la lista de proyectos, el alta de documentos, la compilación y sus
salidas; y el socket del proyecto (Socket.IO 0.9 y el WebSocket) con `joinDoc`, `leaveDoc`,
`applyOtUpdate` y el `joinProjectResponse` del saludo. Nada toca el Overleaf de verdad.

La CLI se lanza como la lanzaría cualquiera: `node src/overleaf.mjs …`, un proceso por orden, con un
HOME de usar y tirar. Contra el simulador se ejecutan **doce** acciones de punta a punta
(`auth_status`, `list_projects`, `get_project_tree`, `read_file`, `write_file`, `create_file`,
`get_sections`, `get_section_content`, `compile_project`, `get_compile_log`, `list_comments` y
`plan_sync` con `--simular`), y el **catálogo de las 31** se comprueba aparte (nombre, esquema,
anotaciones y lo que pide `--si`, con la lista de las trece fijada a mano para que no derive).

De lo demás se prueban los caminos que no dependen de Overleaf: la ayuda, los códigos de salida,
`--si` y su texto, `--simular`, `--json`, el rechazo de una sesión con permisos abiertos, el 3 cuando
no se puede ni abrir la sesión, y que la cookie renovada se guarda en su archivo.

## Cómo está hecho

`src/` son cuatro piezas y ninguna lista de acciones a mano:

- `catalogo.mjs`: las 31 acciones, sacadas del contrato de la librería (`OPERATIONS`), con sus
  esquemas en JSON Schema, sus anotaciones (las que deciden lo de `--si`: no lo piden las de
  `readOnlyHint: true` ni las de `destructiveHint: false`) y sus efectos.
- `argumentos.mjs`: los argumentos de una orden, comprobados antes de abrir la sesión.
- `ajustes.mjs`: la sesión, la configuración y la librería.
- `overleaf.mjs`: el reparto, la salida y los códigos.

Si la librería añade o cambia una acción, la CLI la trae con solo actualizar la dependencia.

## Licencia

MIT. Ver [LICENSE](LICENSE). La librería `overleaf-web-mcp` es MIT, de mhmdaskari.
