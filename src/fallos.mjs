/**
 * Un fallo de la CLI con su código de salida, para que quien la llama distinga de un vistazo lo que
 * pasó sin leer el mensaje: 1 la acción falló, 2 la orden o la configuración no valen.
 *
 * Es a propósito el mismo reparto de códigos que la CLI de la que sale esta: 0 bien, 1 el error de
 * la herramienta, 2 uso o configuración.
 */
export class Fallo extends Error {
  constructor(mensaje, codigo = 1) {
    super(mensaje);
    this.name = "Fallo";
    this.codigo = codigo;
  }
}

/** Un error de uso o de configuración: no llega a Overleaf y sale con 2. */
export const falloDeUso = mensaje => new Fallo(mensaje, 2);

/** Códigos de salida, tal cual se documentan en la ayuda. */
export const CODIGOS = Object.freeze({ bien: 0, error: 1, uso: 2 });
