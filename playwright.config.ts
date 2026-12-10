import { defineConfig, devices } from "@playwright/test";
import { RUTA_SESION } from "./tests/e2e/usuarios";

/**
 * Pruebas en el navegador (accesibilidad, sesión) y capturas de pantalla.
 * Corren contra la versión compilada en 127.0.0.1:3200, con la semilla del
 * repo y Supabase local (npm run start pasa por scripts/con-entorno.mjs).
 * Vitest no las toma: solo incluye tests/unit y *.test.ts.
 *
 * El proyecto "setup" crea un usuario @e2e.test e inicia sesión; las pruebas
 * usan esa sesión (guardada fuera del repositorio) y el proyecto "limpieza"
 * borra los usuarios al final. Playwright corre siempre las dependencias,
 * aunque se filtre con --grep.
 */
const PUERTO = 3200;

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  // 60 s por prueba (antes 30, el valor por omisión): desde el segundo factor
  // (Sprint 2b, E13) cada usuario de prueba registra su TOTP al crearse y cada
  // inicio de sesión pasa por /acceso/segundo-factor. Solas tardan de 7 a 17 s;
  // con la suite completa en paralelo, cinco pasaron de 30 s sin ningún error.
  timeout: 60_000,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PUERTO}`,
    locale: "es-MX",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /sesion\.setup\.ts/, teardown: "limpieza" },
    { name: "limpieza", testMatch: /limpieza\.teardown\.ts/ },
    {
      name: "chromium",
      testIgnore: /\.(setup|teardown)\.ts$/,
      dependencies: ["setup"],
      use: { ...devices["Desktop Chrome"], storageState: RUTA_SESION },
    },
  ],
  webServer: {
    command: `npm run build && npm run start -- -p ${PUERTO}`,
    url: `http://127.0.0.1:${PUERTO}/acceso`,
    // Siempre un servidor nuevo, con el entorno de abajo (decisión del 10/12/2026):
    // reutilizar uno ya abierto podría traer otra PLATAFORMA_DB_URL.
    reuseExistingServer: false,
    timeout: 240_000,
    // Datos SINTÉTICOS de la plataforma: el servidor de pruebas nunca se conecta a
    // la plataforma. Playwright pone esta variable sobre la del proceso y next
    // start no la pisa con .env.local (tests/unit/plataforma/playwright.test.ts).
    env: { PLATAFORMA_DB_URL: "sintetica" },
  },
});
