import { describe, expect, it, vi } from "vitest";

// Rebanada 5, tramo 2a (decisión 2 de Fernando, 14/12/2026): los mensajes de
// error de las tarjetas de Inicio son copias de las constantes del servidor
// (que importan server-only y no se pueden usar desde src/aplicacion). Si
// alguien cambia una de las dos, esta prueba se pone roja.

vi.mock("server-only", () => ({}));

import * as tarjetas from "../../../src/aplicacion/inicio/tarjetasPlan";
import { MENSAJE_ERROR_LECTURA_PLAN } from "../../../src/servidor/planSemanal/plan";
import { MENSAJE_ERROR_LECTURA_PROYECCION } from "../../../src/servidor/planSemanal/proyeccion";

describe("tarjetasPlan: los mensajes de error son los mismos del servidor", () => {
  it("la copia del mensaje del plan es igual a MENSAJE_ERROR_LECTURA_PLAN", () => {
    expect(tarjetas.MENSAJE_ERROR_LECTURA_PLAN).toBe(MENSAJE_ERROR_LECTURA_PLAN);
  });

  it("la copia del mensaje de la proyección es igual a MENSAJE_ERROR_LECTURA_PROYECCION", () => {
    expect(tarjetas.MENSAJE_ERROR_LECTURA_PROYECCION).toBe(MENSAJE_ERROR_LECTURA_PROYECCION);
  });
});
