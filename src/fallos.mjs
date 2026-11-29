/**
 * Un fallo de la CLI con su código de salida, para que quien la llama distinga de un vistazo lo que
 * pasó sin leer el mensaje.
 *
 * Son los mismos códigos que los de la CLI de la que sale esta: 0 bien, 1 la acción falló, 2 la
 * orden o la configuración no valen, 3 no se llegó a Overleaf (red o protocolo).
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
export const CODIGOS = Object.freeze({ bien: 0, error: 1, uso: 2, red: 3 });
