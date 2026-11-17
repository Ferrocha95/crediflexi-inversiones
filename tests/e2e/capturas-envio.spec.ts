import path from "node:path";
import { test } from "@playwright/test";
import { correoUnico, crearProspectoE2E, crearUsuarioE2E, entrar } from "./usuarios";

// Capturas del envío del viernes con datos sintéticos, para revisar el diseño.
// Se guardan FUERA del repositorio, en CAPTURAS_DIR (por omisión C:\dev\informes).
// Solo corren con `npm run capturas` (etiqueta @capturas).

const DIR = process.env.CAPTURAS_DIR ?? path.join("C:", "dev", "informes");
const archivo = (nombre: string) => path.join(DIR, `${nombre}.png`);

test.use({ storageState: { cookies: [], origins: [] } });

test.describe("capturas del envío del viernes @capturas", () => {
  for (const ancho of [390, 1280]) {
    test(`envío a ${ancho} px`, async ({ page }) => {
      const u = await crearUsuarioE2E({ correo: correoUnico("capturas-envio"), nombre: "Ejecutiva Sintética Capturas", rol: "EJECUTIVO" });
      await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Prospecto Sintético Alfa", contacto: "5500000811", estatus: "INTERESADO", seguimiento: "2025-01-15" });
      await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Prospecto Sintético Beta", contacto: "5500000812", estatus: "INTERMITENTE" });
      await crearProspectoE2E({ ejecutivoId: u.usuarioId, nombre: "Prospecto Sintético Gamma", contacto: "5500000812", estatus: "INTERESADO" });
      await page.setViewportSize({ width: ancho, height: ancho === 390 ? 844 : 900 });
      await entrar(page, u.correo, u.contrasena);
      await page.goto("/pipeline/envio");
      await page.getByRole("heading", { level: 1, name: "Envío del viernes" }).waitFor();
      await page.screenshot({ path: archivo(`paso69-envio-${ancho}`), fullPage: true });
    });
  }
});
