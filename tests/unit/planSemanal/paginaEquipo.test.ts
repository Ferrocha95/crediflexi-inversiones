import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Rebanada 4, tramo 3 (pantalla), pruebas T11 a T19: /plan-semanal deja al
// gerente y al director editar la semana de su equipo.
// Sin @testing-library ni jsdom en el proyecto: lo que se pinta se prueba con
// renderToStaticMarkup, y qué acción llama cada componente (y con qué
// argumentos) se revisa en el texto del archivo, como en pagina.test.ts. El
// clic real es la e2e del tramo 4.
// Plan: C:\dev\informes\rebanada4_tramo3_plan.md (§1, §4 y §6.3). Datos sintéticos.

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => undefined }) }));

import { FormularioProyeccion } from "../../../src/componentes/planSemanal/FormularioProyeccion";
import { SelectorDuenoProyeccion } from "../../../src/componentes/planSemanal/SelectorDuenoProyeccion";

const leer = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8").replace(/\r/g, "");
const PAGINA = "src/app/(app)/plan-semanal/page.tsx";
const COMPONENTES = "src/componentes/planSemanal";

/** El texto de la etiqueta JSX `<Nombre … />` (la primera que aparezca). */
function etiqueta(codigo: string, nombre: string): string {
  const inicio = codigo.search(new RegExp(`<${nombre}\\b`));
  if (inicio < 0) return "";
  const fin = codigo.indexOf("/>", inicio);
  return fin < 0 ? "" : codigo.slice(inicio, fin + 2);
}

describe("página /plan-semanal: edición del equipo", () => {
  const pagina = leer(PAGINA);

  it("T11: el selector sale del equipo editable completo (defecto 2), unido a los visibles de solo lectura", () => {
    expect(pagina).toMatch(/listarEquipoEditable\(/);
    expect(pagina).toMatch(/opcionesSelector\(/);
    expect(pagina).toMatch(/elegirSemana\(/);
  });

  it("T12: editable sale de puedeEditarSeccion en las dos secciones", () => {
    expect(pagina.match(/puedeEditarSeccion\(/g) ?? []).toHaveLength(2);
    expect(pagina).not.toMatch(/const editable = propia &&/);
  });

  it("T13: los prospectos del formulario son los del ejecutivo elegido, no los de la sesión", () => {
    expect(pagina).toMatch(/listarProspectosElegibles\(/);
    expect(pagina).not.toMatch(/listarProspectosElegibles\(cliente, usuario\.id\)/);
  });

  it("T14: muestra el aviso «Estás editando…» y «Último cambio»", () => {
    expect(pagina).toMatch(/textoEstasEditando\(\s*"proyeccion"/);
    expect(pagina).toMatch(/textoEstasEditando\(\s*"plan"/);
    expect(pagina).toMatch(/textoUltimoCambio\(/);
  });

  it.each(["FormularioProyeccion", "RejillaPlanEditable", "BotonCopiarSemana", "BotonVersionNueva", "BotonVersionNuevaPlan"])(
    "T15: pasa ejecutivoId a <%s>",
    (componente) => {
      expect(etiqueta(pagina, componente)).toMatch(/\bejecutivoId=/);
    },
  );
});

describe("T16: cada componente manda ejecutivoId a su acción", () => {
  it.each([
    ["FormularioProyeccion.tsx", /crearFilaProyeccion\(valores,\s*ejecutivoId\)/],
    ["RejillaPlanEditable.tsx", /guardarBloque\(\{[^}]*\},\s*ejecutivoId\)/],
    ["BotonCopiarSemana.tsx", /copiarSemanaAnterior\(confirmado,\s*ejecutivoId\)/],
    ["BotonCopiarSemana.tsx", /crearVersionNuevaPlan\(ejecutivoId\)/],
    ["BotonVersionNueva.tsx", /crearVersionNueva\(ejecutivoId\)/],
  ])("%s: %s", (archivo, patron) => {
    expect(leer(`${COMPONENTES}/${archivo}`)).toMatch(patron);
  });

  it("editarFilaProyeccion sigue igual (el dueño sale de la fila)", () => {
    expect(leer(`${COMPONENTES}/FormularioProyeccion.tsx`)).toMatch(/editarFilaProyeccion\(fila\.id, valores\)/);
  });
});

const PROSPECTOS = [{ id: "0b6c7d2e-1f3a-4b5c-8d9e-0a1b2c3d4e5f", nombre: "Prospecto Sintético 01" }];
const SEMANA = { lunes: "2026-12-14", viernes: "2026-12-18" };
const formulario = (props: Record<string, unknown>) =>
  renderToStaticMarkup(
    createElement(FormularioProyeccion, {
      prospectos: PROSPECTOS,
      opcionesCierre: [0, 10, 20, 30, 40, 50],
      semana: SEMANA,
      filas: [],
      ...props,
    } as never),
  );

describe("T17 y T18: FormularioProyeccion dice de quién es el pipeline", () => {
  it("T17: para el superior, la ayuda nombra al ejecutivo", () => {
    expect(formulario({ ejecutivoId: "e1000000-0000-4000-8000-000000000001", nombreDueno: "Beatriz Sintética" })).toContain(
      "De los prospectos del pipeline de Beatriz Sintética.",
    );
  });

  it("T17: para el superior, sin prospectos, lo dice con el nombre del ejecutivo", () => {
    expect(
      formulario({ prospectos: [], ejecutivoId: "e1000000-0000-4000-8000-000000000001", nombreDueno: "Beatriz Sintética" }),
    ).toContain("Beatriz Sintética no tiene prospectos activos en su pipeline. Agrega uno en el Pipeline para proyectarlo aquí.");
  });

  it("T18 (red): para el dueño, sigue diciendo «tu pipeline»", () => {
    const h = formulario({});
    expect(h).toContain("De los prospectos de tu pipeline.");
    expect(h).not.toContain("del pipeline de");
  });
});

describe("T19: SelectorDuenoProyeccion", () => {
  const html = () =>
    renderToStaticMarkup(
      createElement(SelectorDuenoProyeccion, {
        opciones: [
          { id: "e1000000-0000-4000-8000-000000000001", nombre: "Andrés Sintético", soloLectura: false },
          { id: "e5000000-0000-4000-8000-000000000005", nombre: "Carlos Sintético", soloLectura: true },
        ],
        actual: "",
      } as never),
    );

  it("la primera opción sigue siendo «Mi proyección»", () => {
    expect(html()).toMatch(/<select[^>]*>\s*<option value=""[^>]*>Mi proyección<\/option>/);
  });

  it("el equipo se lista con su nombre; quien solo se puede ver, marcado «(solo lectura)»", () => {
    const h = html();
    expect(h).toMatch(/<option value="e1000000-0000-4000-8000-000000000001">Andrés Sintético<\/option>/);
    expect(h).toMatch(/<option value="e5000000-0000-4000-8000-000000000005">Carlos Sintético \(solo lectura\)<\/option>/);
  });
});
