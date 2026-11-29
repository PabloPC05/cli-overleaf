# Notas para agentes

`overleaf` es una CLI de Overleaf: lee, escribe, compila y revisa proyectos con la sesión del
navegador. Lo que sigue es lo que hace falta saber para usarla o cambiarla sin romper nada.

## Usarla

```bash
overleaf --help                     # las 31 acciones, con su firma en una línea
overleaf read_file --help           # los argumentos de una, con un ejemplo
overleaf list_projects --query tesis --json
```

- Cada orden es una acción: `overleaf <acción> [--argumento valor …]`. Los nombres llevan guiones
  bajos (`read_file`), aunque con guiones (`read-file`) también vale.
- **Lo que no es de solo lectura pide `--si`.** Sin él sale con **2** y no llama. Las de solo
  lectura son diez y no lo piden nunca: `auth_status`, `list_projects`, `get_project_tree`,
  `read_file`, `plan_sync`, `get_sections`, `get_section_content`, `get_compile_log`,
  `list_comments`, `monitor_project_history`.
- **Mira antes de escribir.** `read_file` da una `revision`; `write_file` la exige y la comprueba. Si
  el documento cambió, falla con `REVISION_CONFLICT`: vuelve a leer y no reintentes con la vieja.
- `--simular` enseña lo que se enviaría sin enviarlo, y sin necesitar la sesión. Úsalo antes de
  cualquier cosa que borre o cambie mucho.
- La salida es JSON. Los errores van por stderr como `{ code, message, retryable, details? }`.
- Códigos de salida: **0** bien, **1** la acción falló, **2** la orden o la configuración no valen.
  Un 2 no llegó a Overleaf.
- Para dos órdenes seguidas sobre una compilación: `compile_project --si` y después
  `get_compile_log --projectId P`; el `buildRef` se recuerda, o se pasa con `--buildRef`.
- La sesión está en `~/.config/cli-overleaf/cookies.txt` (o `OVERLEAF_COOKIE_JAR_FILE`), en 0600. Si
  falta o está demasiado abierta, la CLI lo dice con un 2: no la busques ni la imprimas, se arregla
  exportando las cookies del navegador.

## Cambiarla

- `src/catalogo.mjs` saca las acciones del contrato de la librería (`overleaf-web-mcp/core`): no hay
  listas a mano. No las escribas: si falta una acción, actualiza la dependencia.
- `src/argumentos.mjs` valida antes de abrir sesión; `src/ajustes.mjs` tiene la sesión y la
  configuración; `src/overleaf.mjs`, el reparto, la salida y los códigos.
- Todo en español, salvo las descripciones de las acciones, que vienen de la librería y se muestran
  tal cual (son las mismas que veía el MCP).
- Ni rutas, ni dominios, ni datos de nadie en el código: este repo es público. Los ejemplos van con
  ids inventados.
- Pruebas: `npm test` (necesita `npm install`, que trae `ws`). Son `node --test`,
  contra un Overleaf de juguete en `127.0.0.1` (`test/simulador.mjs`); nada contra el Overleaf real.
  Si tocas el socket, el handshake o la compilación, amplía el simulador en vez de saltarte la prueba.
- La sesión nunca por argumentos, nunca en la salida, y el archivo siempre en 0600.
