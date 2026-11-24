# Estado del proyecto — App interna de captación (Crediflexi / Rami Sise)

**Actualizado:** 24 de noviembre de 2026, al cerrar la Red de externos hasta R5f (R5e la página que acepta la invitación con su plantilla de correo; R5f la autoridad vigente para cancelar/reenviar, el reenvío y la pantalla de enlace vencido). Con esto el servidor y el flujo de invitación (R5) quedan completos; **lo siguiente es R6** (pantallas `/cuentas`). Antes: 23 de noviembre (Red hasta R5d), 18 de noviembre (etapa E del Sprint 2b completa y Red hasta R4) y 13 de noviembre (al empezar la etapa E). Secciones 0, 3, 4 y 11 con lo verificado en git. **Dueño:** Fernando Rocha (ejecutivo de inversiones).
**Para quién es este documento:** para retomar el trabajo en una conversación nueva sin perder nada. Si algo de aquí contradice lo que ves en el repositorio, manda el repositorio (`git log`, `git status`) y se corrige este archivo.

## 0. Cómo retomar (primeros pasos en una conversación nueva)

1. Pedirle a Fernando que corra, dentro de `C:\dev\crediflexi` (el prompt debe terminar en `C:\dev\crediflexi>`), estos tres comandos, uno a la vez: `git branch`, `git log --oneline -8` y `git status`.
2. Verificado con git el 24 de noviembre de 2026:
   - `main` = `origin/main` = `cc3ada7`: trae todo hasta el Sprint 8b (comparativo 0.6).
   - La rama `sprint-2bE` está **solo en local** (no existe en `origin`), con **45 commits** sobre `main` hasta `2d85d2b` (R5f, pruebas de la pantalla de enlace vencido y del reenvío). Árbol limpio. **No se ha fusionado ni subido:** eso lo decide Fernando aparte, después de ver el resumen completo.
   - Las ramas `sprint-6b` a `sprint-8b` ya están contenidas en `main`.
3. Lo que sigue es **R6** de la Red de externos (pantallas `/cuentas`: lista, alta, modificar, pasar a externo, desactivar, solicitudes de Director, con los botones de reenviar/cancelar invitación; sección 3). `git push`, `git merge`, `git checkout`, `git switch` y `git restore` solo con permiso de Fernando por mensaje.
4. Seguir el protocolo de la sección 9.

## 1. Qué es y para qué sirve

Una mesa de trabajo interna para cotizar, llevar el pipeline, planear la semana, proyectar cierres, medir meta y comisiones, y **sacar cada viernes los dos Excel que hoy se arman a mano**. Uso interno de 3 a 4 personas al inicio, diseñada desde el primer día con roles y sucursales. Objetivo de fondo: migrar todos los Excel y procesos manuales a una sola plataforma, con diseño premium (tema oscuro azul de marca, tarjetas de vidrio).

**Alcance fijo:**
- Sin datos sensibles: nada de RFC, CURP, CLABE, cuentas, tarjetas, INE, estados de cuenta, domicilio ni fecha de nacimiento. Eso vive en el CRM oficial de la empresa (HubSpot), que queda fuera.
- Sin integración con HubSpot, sin exportar a YUNIUS, sin enviar correos solo (la app prepara los archivos y Fernando los envía).
- Datos básicos de clientes sí (nombre, teléfono, monto invertido, vencimiento), con roles y bitácora.

## 2. Qué está hecho

| Sprint | Contenido | Estado |
|---|---|---|
| 0a | Base de datos con roles `DIRECTOR_REGIONAL`, `GERENTE`, `EJECUTIVO`, sucursales, cadena de mando, seguridad por fila, 116 pruebas de seguridad y pruebas de mutación (se rompieron las políticas a propósito y la suite lo detectó) | ✅ en `main` |
| 1a | Motor de tasas e interés en `src/domain`, pruebas de oro con valores independientes | ✅ en `main` (commit `24703fb`) |
| 1b | Cotizador `/cotizador` con vista previa, confirmación obligatoria y PDF de marca (dos entidades); solo local en 127.0.0.1; unas 890 pruebas unitarias | ✅ en `main` (verificado con git: `08cca23` a `ac7aa2f`, y `307f13b` "Tramos que empiezan en pesos enteros: semilla 0.6 y golden 0.5") |
| 2a | Sistema de diseño, Inicio, catálogo `/diseno`, cotizador rediseñado, pruebas en el navegador (Playwright) | ✅ en `main` (verificado con git: último commit `efbcdae`, igual a `origin/main`) |
| 2b, etapa A | Tabla `prospectos` con seguridad por fila (migración `20261005120000_prospectos.sql`), 79 pruebas de seguridad nuevas, mutaciones 10 a 18 | ✅ en `main` y en `origin/main` (`f899646`) |
| Calendario del PDF | Página 2 del PDF: calendario de las dos modalidades y comparación; el PDF pasa a 2 páginas | ✅ en `main` y en `origin/main` (`d3fe522`, `8984277`, `edfed10`, `2d35d74`; fusionado con `6e04a2b`) |
| 2b, etapas B1, B2, C y D | Sesión con Supabase (proxy, acceso, usuarios sintéticos), seguridad por usuario activo, pipeline (alta, edición, archivo, filtros, semana), Excel del pipeline (exportar e importar) y tope real contra bombas ZIP | ✅ en `main` y en `origin/main` (`161e05c`, `d8ee80e`, `a8fdfc3`, `5c9dd04`, `654d5a8`) |
| 3a | USD solo para Rami Sise (semilla 0.7); puntos extra y plazo especial; PDF con SIPRES (solo Rami Sise), aviso del fondo, Modalidad 2 anualizada, sin reinversión y terminología "ganancia" (textos 0.5); comparativo de tasas en la página 2 (`seed/benchmark.json` 0.2) | ✅ en `main` y en `origin/main` (`c975adc` a `e84a959`) |
| 4 | Motor de comisiones (`src/domain/comisiones`, semilla 0.8), simulador `/comisiones` (interno y externo, desbloqueo al 80%, bono, calendario por quincena) y modo reclutamiento `/comisiones/reclutamiento` con el PDF "Propuesta de ingresos" (textos 0.6) | ✅ en `main` y en `origin/main` (`ee82598` a `9c3e7a3`) |
| 5 | Ajustes del dueño: bono de externos reactivado (semilla 0.9, `bonoExterno.ts`); comparativo con el esquema 0.4.1 (dos grupos, fecha por instrumento, interruptores); PDF del prospecto con textos 0.7, logos juntos, SIPRES y disclaimer para las dos entidades; modo reclutamiento con un solo dato, comparativo por plazos, escalera de bonos y PDF de una página (textos 0.7.1) | ✅ en `main` y en `origin/main` (`9bb5e82` a `d10da21`; benchmark 0.4.2 en `1e46d30`) |
| 6a | Glosario único y "Tasa anual neta" (textos 0.8), disclaimer nuevo; plazo especial de 6 a 60 meses, puntos extra hasta 4.0 y aviso con 4 puntos; tercera página del PDF con más de 24 meses; pantalla del cotizador sin el cálculo | ✅ en `main` y en `origin/main` (`35d79c1` a `09ec4d5`) |
| 6c | Comisiones: comisión por externos (30%, confirmada el 9/10/2026 para el interno que patrocina, (zzzz)) sujeta al desbloqueo del interno (semilla 0.9.1, `redExterna.ts`); externo sin comisión bloqueada; tabla de incentivos del externo y tabla de metas del ejecutivo con la fila alcanzada; bloque "Mis externos" (textos 0.9) | ✅ en `main` y en `origin/main` (`ed2bd58` a `f80f1fd`) |
| 6b | Rendimientos a días naturales (base 365) y fechas de pago; fecha de inicio en el cotizador (semilla 0.9.2); tabla de la página 2 por fechas de pago, con días y vencimiento ((wwww), (xxxx)) | ✅ en `main` y en `origin/main` (`43941a0` a `681d7b3`) |
| 7a | Comparativo 0.5; PDF de comisiones (Gerente y Ejecutivo); reclutamiento para internos y externos; pie nuevo de la cotización; `npm run seed:dev` con usuarios de desarrollo; "Rendimientos esperados del periodo" (textos 0.14) | ✅ en `main` y en `origin/main` (`6cf7cc0` a `8199a03`) |
| 7b | Biblioteca `/biblioteca`: migración, bucket privado, 4 categorías, validación de tipos por bytes, subida y descarga, archivado | ✅ en `main` y en `origin/main` (`526d620` a `250e47a`) |
| 7c | Biblioteca: subcarpetas de un nivel (migración `biblioteca_carpetas`), mover y archivar, corrección de seguridad de `exigir_carpeta_activa()` | ✅ en `main` y en `origin/main` (`cb7ab52` a `e56b0b4`) |
| 7d | Cotización: se quita el texto base de la página 1 (textos 0.17) | ✅ en `main` y en `origin/main` (`7a49f5c`) |
| 8a | Preparación del despliegue de prueba (Vercel y Supabase en la nube): `HOSTS_PERMITIDOS`, `ENTORNO`, cookies seguras, topes de 4 MiB, `maxDuration`, franja "ENTORNO DE PRUEBA", noindex, `scripts/sql-alta-usuario.mjs` y guía en el README. Si ya se hizo el despliegue real: sin confirmar en el repositorio | ✅ en `main` y en `origin/main` (`0b5f21e` a `92e9849`) |
| 8b | Comparativo 0.6 (seis instrumentos, solo datos) y sus pendientes | ✅ en `main` y en `origin/main` (`6b55885` a `cc3ada7`) |

Respaldo: se hizo un bundle de git (`C:\dev\respaldos\crediflexi-sprint0a.bundle`) y la copia remota privada en GitHub (repositorio `crediflexi-inversiones`). Se verificó una restauración desde GitHub con éxito en octubre 1.

## 3. Qué está en curso

**Red de externos** (en la misma rama `sprint-2bE`, empezada el 17 de noviembre de 2026). Planes y diseños en `C:\dev\informes\`: `paso71-red-externos-plan.md` (decisiones H1 a H8, N1 a N4 y la forma A), `paso71-r1-verificaciones.md`, `paso71-r4-diseno.md`, `paso71-r4b-y-atar-invitacion-preguntas.md`, `paso71-r5-plan.md` y `paso71-r5d-alcance.md`.
- **Hecho antes:** R0 documentación (`52c0824`: `CLAUDE.md` autoriza que los externos tengan cuenta); R1 verificaciones; R2 rol `EXTERNO` en el enum (`e109f14`); vencimiento de los enlaces de correo a 24 horas (`a46a7d4`); R3 bandera Sistemas, historial de rol y patrocinio, reglas de la red de un solo nivel, bitácora de cuentas y solicitudes de alta de Director (`c4b974c`); decisiones del 18/11 (`8b988a5`); R4 las 10 funciones de escritura `security definer` y `parametros_cuentas` (`c4bfbea`); e2e intermitente anotada (`a23b842`). **Mutaciones 25 a 54: todas MATADAS** (R3 y R4).
- **Hecho el 23/11/2026, cada paso con su prueba de oro rojo→verde:**
  - **R4b** (`0252dbe`): protección de la bandera Sistemas (opción a y b). Solo quien tiene la bandera puede modificar, cambiar de jefe o pasar a externo a alguien con la bandera; y una cuenta con la bandera **no puede ser externa** (restricción en la base, por cualquier vía).
  - **R5a** (`5e7cb10`): amarre de la invitación. `registrar_cuenta` exige que `app_metadata.alta` (quién invitó, organización y sucursal) coincida con el alta; si falta o no coincide, rechaza.
  - **R5b** (`0eee900`): la llave secreta en un módulo `server-only` (`administrador.ts`), solo para `auth.admin`. Guardias de seguridad ajustados (la llave solo en ese módulo).
  - **R5c** (`d9a22d6`, `ad6c0ca`, `3d5c0a4`): módulo de invitación. `invitar` manda la invitación y escribe el amarre; endurecido para no secuestrar ni borrar cuentas ajenas; reenvío legítimo (misma alta) permitido.
  - **R5d-1** (`69136ee`): orquestación del alta — validar en seco → invitar → registrar → deshacer si registrar falla.
  - **R5d-2** (`c9452d4`): cancelar una invitación pendiente, con autorización en la base y borrado guardado. (En R5f la autorización se rehizo a autoridad vigente.)
- **Hecho el 24/11/2026, cada paso con su prueba de oro rojo→verde:**
  - **R5e** (`a73bfa6`, `fcbe07d`, `a196f20`, `e4eabfa`): página `/acceso/invitacion` (no gasta el token al abrirse; contraseña + confirmación → `verifyOtp({type:'invite'})` → `updateUser` → segundo factor en modo registrar), plantilla del correo con `{{ .TokenHash }}` en `config.toml`, y e2e de punta a punta contra Mailpit local. `activarCuenta` con 5 mutaciones MATADAS.
  - **R5f** (`cb455cc`, `64e0ac2`, `49cc11a`, `73f9472`, `3f3c4cb`, `2d85d2b`): autoridad **vigente** para cancelar y reenviar (helper privado `tiene_autoridad_sobre_invitacion` + envolturas `puede_cancelar_invitacion(uuid)` y `puede_reenviar_invitacion(uuid)`; se quitó la rama "quien invitó" sin autoridad de hoy); `reenviarInvitacion`; y la pantalla de enlace vencido/usado (dos caminos: Entrar o pedir reenvío). Helper con 2 mutaciones MATADAS (cancelar y reenviar).
  - **Mutación pendiente** (pruebas de oro ya pasan; Fernando decide si va antes de R6 o en el cierre R9): R4b (protección de la bandera en `modificar_cuenta`/`cambiar_a_externo`/`cambiar_patrocinador`), R5a (amarre en `registrar_cuenta`), R5c (`invitar`/deshacer), y la orquestación TS de `cancelarInvitacion`/`reenviarInvitacion` (su autorización en la base sí tiene mutación; la orquestación no).
- **Siguiente: R6** — pantallas `/cuentas` (lista, alta, modificar, pasar a externo con el momento exacto, desactivar, solicitudes de Director con sus autorizaciones, y los botones de reenviar/cancelar invitación ya construidos). Accesibilidad con axe a 390 y 1280 px. Detalle en `paso71-r6-diseno.md`.
  - **H5** (qué ve y qué hace un externo): **decidida el 17/11/2026** — el gerente y el director ven al externo y sus prospectos igual que la cadena de mando ya funciona hoy; sin políticas nuevas de lectura. R7 solo construye la pantalla sobre lo que el modelo ya permite.
  - **V7:** confirmar en el panel de la nube que existe `btree_gist` (hoy se usa el plan B, sin la extensión).
  - **En la nube, a mano:** *Email OTP expiration* = 86400 en el panel (pendiente (kkkkkkk)).
  - Las 5 preguntas abiertas del plan (ggggggg): dominio oficial, rol de Sergio en la base real, porcentaje externo-recluta-externo, si un externo vuelve a interno, revisión de compliance.

**Sprint 2b, etapa E: completa** (rama `sprint-2bE`, del 13 al 17 de noviembre de 2026). Plan aprobado en `C:\dev\informes\paso69-2bE-plan.md`. Hecho: E0 documentación (`3ac9796`); E1 a E4 "Envío del viernes" (`ae5ab7c`, `3f10a3f`, `ca31094`, `93f3a68`); E5 a E7 Inicio con datos (`f8078c8`); E8 a E10 respaldo local con restauración probada (`7ec85fe`, `09f4168`, `f4dafc6`); E11 a E14 segundo factor: pantallas (`9f5c005`), la app lo exige (`5085e2d`) y la base lo exige con 7 políticas restrictivas de aal2 (`c020ffa`), con las decisiones de Fernando en (ddddddd). Pasos: E0 este documento; E1 a E4 "Envío del viernes" (solo el Excel del pipeline; el de Plan y Proyección se muestra como pendiente hasta la 2c); E5 a E7 Inicio con datos (pipeline por estatus, seguimientos de hoy y envío del viernes); E8 a E10 respaldo local con restauración probada; E11 a E15 segundo factor (MFA). Decisiones de Fernando (13/11/2026):
- un ejecutivo por archivo, como dice `docs/FORMATOS_EXCEL.md`; un superior elige a cuál de su equipo descargar;
- "Listo" en el envío = sin avisos en la revisión previa;
- respaldo local sin cifrar mientras solo haya datos sintéticos; el de producción debe ir cifrado (lista previa a datos reales del README);
- permiso para escribir en `seed/` los umbrales de E2;
- la migración del MFA (E14) se decide al llegar a ese paso.

**Sprints 6b a 8b** (ya en `main`). Informes: `C:\dev\informes\paso64-6b.md` a `paso68-8a.md`. Lo que queda abierto está en `PENDIENTES_TECNICOS.md`, (wwww) a (aaaaaaa); los más cercanos: vigencias del comparativo (Nu Cajita Turbo vence el 18/11/2026, Banamex venció el 30/10/2026, (yyyyyy)), quitar `periodo` del S&P 500 y BlackRock (zzzzzz), cómo se rotula BlackRock (aaaaaaa), y MFA y respaldos antes de datos reales (jjjjjj), (kkkkkk).

**Sprint 6c** (ya en `main`). Informes: `C:\dev\informes\paso63-c1.md` y `paso63-6c.md`. Capturas: `C:\dev\informes\sprint-6c`. El 30% por externos quedó confirmado para el interno que los patrocina ((zzzz)); supuestos en (tttt).

**Sprint 6a** (ya en `main`). Informe: `C:\dev\informes\paso62.md`. Capturas y PDF de muestra: `C:\dev\informes\sprint-6a`. **Prioridad media:** el contador confirmó de palabra que la tasa ya es neta; falta guardarlo por escrito ((nnnn)). Siguen la parte B ("Fecha de pago" y el criterio de los valores, (qqqq)) y los textos nuevos por aprobar ((oooo)).

**Sprint 5** (ya en `main`): Informes: `C:\dev\informes\paso60-c1.md` a `paso60-c4.md`. Capturas y PDF de muestra: `C:\dev\informes\sprint-5`. Por confirmar (`PENDIENTES_TECNICOS.md`, (eeee) a (llll)): qué banco, qué NASDAQ, qué tasa de Caja Libertad, quién actualiza el benchmark y el periodo nuevo de Nu; el logo definitivo; la aprobación de RH de las frases y de los textos nuevos del modo reclutamiento; la fecha de pago del bono de externos.

**Sprint 4** (ya en `main`). Lo que se decidió entonces sigue vigente:
- en el modo reclutamiento, el monto de cada plazo se reparte en "inversiones por plazo" (1 a 20) con su aviso; el nombre de quien presenta se limpia, se corta a 60 caracteres y no admite lenguaje de promesa;
- la red externa ya no suma a la meta (decisión de Fernando, semilla 0.8.1); el gerente tiene un bono de 30% de la comisión N1 de su equipo, por confirmar; su meta se mide sobre su propia captación (confirmado);
- sueldo base de $15,000 como "Sueldo base (propuesta)", solo para el Ejecutivo interno y nunca en reclutamiento;
- el texto del modo reclutamiento ya lo revisó y aprobó RH (confirmado el 8 de octubre de 2026; se quitó el aviso interno, textos 0.6.2).

**Logos:** desde el Sprint 5 los dos PDF llevan, con las dos entidades, una sola imagen con los dos logos juntos (`public/logos-crediflexi-rami-sise.png`, provisional; pendiente (ffff)).

## 4. Orden de lo que sigue

Hecho: 2a, 2b (etapas A a D), 3a, 4 (simulador de comisiones, sin guardar inversiones), 5 (ajustes del dueño al PDF y al modo reclutamiento), 6a (glosario, tasa neta, límites, tercera página y pantalla sin cálculo), 6b (días naturales y fechas de pago; resuelve la parte B del 6a, (qqqq)), 6c (ajustes de comisiones), 7a (PDF de comisiones, reclutamiento para internos, comparativo 0.5), 7b y 7c (Biblioteca con subcarpetas; era la 2e), 7d (texto base fuera), 8a (preparación del despliegue de prueba) y 8b (comparativo 0.6). Lo que sigue:
1. ~~**2b, etapa E**~~: completa el 17 de noviembre de 2026 (rama `sprint-2bE`, sin fusionar).
2. **2c** **plan semanal** y **proyección** con exportación a Excel; completa el "Envío del viernes" con el segundo archivo.
3. **2d** **Cartera** (mini CRM) y registro de cierres, con vencimientos a 30, 60 y 90 días. Con ella, las comisiones pueden leer las inversiones reales en vez de simularlas (pendiente (qqq)).
4. ~~**2e** Biblioteca~~: hecha en los Sprints 7b y 7c (sin versiones ni vigencias, (ggggg)).
5. **Red de externos** (en curso desde el 17 de noviembre de 2026, en `sprint-2bE`; R0 a R5d hechos, sigue R5e; plan `C:\dev\informes\paso71-red-externos-plan.md`) y **checklist de alta**.
6. **Parámetros editables** con historial.
7. **Agente IA** (se cobra por uso; usa los mismos permisos del usuario).

## 5. Módulos definidos (qué ve y hace cada usuario)

- **Inicio:** tablero del día. Ejecutivo: meta del mes con anillo, pipeline por estatus, seguimientos de hoy, proyección, plan de hoy, envío del viernes, cartera y vencimientos, documentos por vencer. Gerente: además el equipo. Director: por sucursal y gerente.
- **Cotizador y PDF:** ya funciona (sección 6).
- **Pipeline:** prospectos con tres estatus (INTERESADO, INTERMITENTE, NO INTERESADO), fecha de seguimiento, filtros por estatus y semana. Importa el Excel actual y exporta el suyo. Un prospecto que cierra pasa a Cartera.
- **Plan semanal:** lunes a viernes, 9:00 a 18:00, "¿Dónde?" (Sucursal, Campo, Comida) y "Qué" (Gestión cartera, Carta invitación, Llamadas, o cita ligada a un prospecto). Copia la semana anterior.
- **Proyección:** fecha, ejecutivo, cantidad, % de cierre, inversionista (tomado del pipeline). Total simple (el del Excel) y total ponderado (solo en pantalla).
- **Cartera (mini CRM):** cliente (nombre, teléfono, correo opcional, ejecutivo, origen, fecha de alta) e inversiones (entidad, monto, plazo, esquema, tasa congelada, inicio, vencimiento, tipo, estado). Lista con filtros, ficha por cliente, alertas de vencimientos. Guardia contra texto que parezca CLABE, RFC o CURP en notas. El vencimiento se calcula como inicio + plazo y se puede corregir.
- **Biblioteca** (hecha en los Sprints 7b y 7c, con 4 categorías fijas, subcarpetas de un nivel y tope de 4 MB por archivo en el despliegue; sin versiones ni vigencias): documentos públicos o internos de la empresa (registros, constancias públicas, contratos modelo en blanco, material comercial, capacitación, marca, formatos en blanco). Categorías editables, versiones, vigencia con alertas, casilla "sin datos personales", tope 25 MB, almacenamiento privado, bitácora, suben directores y gerentes. Se excluyen por defecto las cuentas bancarias de la empresa.
- **Metas y comisiones:** meta mensual (1,000,000 ejecutivo; 2,000,000 gerente), comisión que se acumula pero queda **bloqueada hasta el 80%** de la meta (solo con captación nueva), después se paga todo lo del mes, nuevas y renovaciones. La red externa ya no cuenta para la meta; el gerente tiene un bono de 30% de la comisión N1 de su equipo (por confirmar). **Hoy es un simulador en `/comisiones`** (Sprint 4): nada se guarda. Tabla N1 con tasas completas; pago por quincena (del 1 al 15, el 16; del 16 a fin de mes, el 1 del siguiente). Modo reclutamiento para candidatos a externos en `/comisiones/reclutamiento`.
- **Red de externos, checklist de alta, parámetros, agente IA:** como se describe en la sección 4.

## 6. Cotizador: reglas y datos vigentes

- **Tasas correctas:** la Tabla de Diseño (imagen y Excel `Tasas_Interes_Pesos_y_Dolares_2026.xlsx`; se compararon celda por celda y coinciden). Plazos 6, 12, 18 y 24 meses. Dos esquemas: rendimientos mensuales y al final del plazo. Tramos que empiezan en 30,000; 200,001; 400,001; 600,001; 800,001 y 1,000,001 (un monto exacto de 200,000 paga el tramo 1; un monto con centavos entre 200,000.00 y 200,000.99 cae en el tramo 1).
- **Decisiones y por qué:** el PowerPoint de ejemplos (`TABLA_RENDIMIENTOS_EJEMPLOS.pptx`) **se descartó**: traía 20% para $30,000 y límites distintos. **No existe el plazo de 36 meses.** USD: solo para Rami Sise (semilla 0.7, Sprint 3a), con prueba de oro propia (`tests/golden/rendimientos_usd.json`).
- **Ajustes de tasa (Sprint 3a; límites del Sprint 6a):** puntos extra de 0 a 4.0 en pasos de 0.5 sobre la tasa de tabla de las dos modalidades, con desglose "Tasa de tabla X% + Y puntos extra = Z%"; plazo especial de 6 a 60 meses con tasa acordada por modalidad (aviso no bloqueante si pasa de la máxima de la tabla más 4 puntos). Esos umbrales siguen en código (pendientes (ooo) y (pppp)).
- **Pantalla del cotizador (Sprint 6a):** sin importes ni tablas; solo datos capturados, tasa con su desglose, tramo, avisos y errores. Casilla "Confirmo que los datos capturados son correctos".
- **Cálculo:** interés simple. Salidas: pago mensual (monto × tasa ÷ 12), rendimiento anual equivalente (monto × tasa) y ganancia total del plazo (monto × tasa × meses ÷ 12). Cada cifra se redondea una sola vez desde su valor exacto. El anual es un equivalente a 12 meses, no lo que recibe el cliente en plazos menores a 12.
- **Versiones vigentes en `main` (13/11/2026):** `seed/parametros_iniciales.json` **0.9.2**, `seed/textos_cotizacion.json` **0.19** y `seed/benchmark.json` **0.6**. El detalle de cada cambio está en `PENDIENTES_TECNICOS.md` y en los mensajes de commit; la lista de abajo es la del Sprint 6a y se conserva como historia.
- **Archivos de datos** (al Sprint 6a):
  - `seed/parametros_iniciales.json` **v0.9**: tasas, tramos, comisiones N1 a N3, incentivos INTERNOS y EXTERNOS con bono numérico (externos: 15,000; 20,000 y 25,000 por captación nueva), parámetros de comisión y bono de gerente.
  - `seed/textos_cotizacion.json` **v0.8**: bloque `glosario` (10 términos: "Rendimiento mensual", "Rendimiento anual (12 meses)", "Rendimiento total (N meses)", "Capital + rendimiento total", "Pago de rendimiento mensual", "Pago de rendimiento: al final del plazo (mes N), junto con el capital", "Mensual", "Al final del plazo", "Rendimiento acumulado" y "Tasa anual neta"), disclaimer con la clave 696338 y la autoridad del registro, nota de tasa neta, SIPRES para las dos entidades, leyenda del comparativo y bloque `reclutamiento` del Sprint 5.
  - `seed/benchmark.json` **v0.4.1**: grupos "Última tasa publicada" y "Rendimiento histórico, no garantizado", fecha por instrumento e interruptores apagados.
  - `tests/golden/rendimientos_pptx.json` **v0.5** (168 celdas; el nombre quedó por historia, ya no trae datos del pptx) y `tests/golden/rendimientos_usd.json` (128 celdas).
- **Entidades:** CREDIFLEXI, S.A.P.I. DE C.V. y RAMI SISE, S.A.P.I. DE C.V., SOFOM, E.N.R. Hoy usan la misma tabla de tasas en pesos. Logo del PDF: los dos logos juntos, con las dos entidades (provisional). Pitágoras es la marca comercial de los servicios financieros.
- **PDF de la cotización:** Carta, **exactamente 2 páginas** con 24 meses o menos y **3** con más (la tercera, el calendario mensual en dos columnas); "Página N de M"; fuente Nunito (licencia OFL).
  - Página 1: cifra principal, la línea "Pago de rendimiento…" con el plazo, "Esquema: Mensual / Al final del plazo", "Tasa anual neta", resultados con el glosario ("Rendimiento mensual", "Rendimiento anual (12 meses)", "Rendimiento total (N meses)") y "Cómo se calculó".
  - Pie de las dos páginas, con las dos entidades: la línea SIPRES y el disclaimer del fondo (acción de $1,000.00 MXN, tasas sujetas a cambio).
  - **Sin promesas propias**; una prueba vigila el lenguaje prohibido. Únicas excepciones exactas: la línea SIPRES, el disclaimer y las dos negaciones del grupo histórico del comparativo.
- **Página 2 del PDF:**
  - Las dos modalidades lado a lado, con su franja de tiempo. Modalidad 1 con su tabla mes a mes; Modalidad 2 anualizada, sin filas.
  - Comparación de modalidades.
  - Comparativo de tasas (CETES 1 año, Mercado Pago, Nu, pagaré Inbursa; histórico: S&P 500 en dólares y BlackRock), con la fecha de cada instrumento junto a su barra: se omite en USD.
  - Ya **no** lleva el escenario de reinversión (`escenario.ts` quedó sin usar).
  - Bandas #00860D (verde) y #8F7104 (mostaza), con 4.5:1 de contraste con texto blanco.
- **PDF "Propuesta de ingresos"** (modo reclutamiento): una página, con la cifra grande (comisión más bono), el comparativo por plazos, la escalera de bonos con el aviso de incorporación y el aviso fijo "no es una oferta de empleo ni una garantía de ingresos".
- **Protecciones del cotizador:** solo atiende a Host local (no es seguridad real, es un seguro contra despliegue accidental), `npm run dev` y `start` escuchan solo en 127.0.0.1, nada de lo escrito se guarda, el PDF recalcula en el servidor y detecta si las tasas cambiaron entre la vista previa y la descarga.

## 7. Formatos de Excel (cada viernes por correo)

Detalle exacto (anchos, celdas combinadas, formatos, colores) en `docs/FORMATOS_EXCEL.md`. Resumen:
- `PIPELINE_{MES}.xlsx`: hoja `PROSPECTOS SUCURSAL`. Encabezado azul #012553 con imagen. Columnas NOMBRE, CONTACTO, COMENTARIOS, ESTATUS, SEGUIMIENTO, EJECUTIVO. **Toda la fila se pinta por estatus:** INTERESADO #A8D08D, INTERMITENTE #FFD965, NO INTERESADO #F4B083. Lleva los prospectos de la semana.
- `PLAN_Y_PROYECCION_SEMANAL_DEL_{d1}_AL_{d2}_DE_{MES}_DEL_{año}.xlsx`: hojas `PLANEACIÓN SEMANAL` (lunes a viernes, sin columnas de domingo y sábado) y `PROYECCIÓN SEMANAL` (total simple).
- Imagen de encabezado: `public/logo-encabezado-excel.png` (transparente, logo blanco con "FONDO DE INVERSIÓN PRIVADO").
- Datos sucios que la app debe impedir: estatus con espacio al final, fila sin ejecutivo, fecha de seguimiento de otro año, teléfono guardado como número.
- Los Excel reales **no van al repositorio** (`*.xlsx`, `*.csv` y `*.pdf` están en `.gitignore`).

## 8. Pendientes

**De negocio (decide Fernando):**
- Reglas de comisión ya confirmadas (semilla 0.8, 7 de octubre de 2026): las renovaciones pagan comisión y no cuentan para la meta; tasas completas, sin redondear; nivel vigente N1; desbloqueo al 80% de la captación nueva.
- Reglas de comisión aún por confirmar:
  - el nivel de cada persona (N2 y N3 sin uso);
  - qué pasa con la comisión bloqueada si el mes cierra por debajo del 80% (hoy "se pierde", por confirmar);
  - el bono de gerente en sí (30% de la comisión N1 del equipo). Confirmado el 8 de octubre de 2026: la meta del gerente se mide sobre su propia captación y el bono no requiere que el equipo desbloquee;
  - la comisión por externos (30% de la comisión N1 de sus externos, Sprint 6c): si es para el interno que los patrocina y si el gerente también la recibe ((ssss));
  - fecha de pago del sueldo base y del bono;
  - bono del Gerente.
- Cuándo cuenta una inversión como captada: hoy se supone la fecha de inicio de la inversión, por confirmar.
- Dónde vive la app para que otros la usen. Hoy corre solo en su computadora. Hechos verificados: Vercel Hobby no sirve para uso comercial según sus términos; Supabase gratuito no incluye respaldos automáticos, pausa tras una semana sin uso y da 1 GB de archivos; Supabase Pro cuesta desde 25 USD al mes; GitHub gratuito permite repositorios privados ilimitados. Otros hostings: sin verificar. El agente IA se cobra por uso (precio de Claude Haiku 4.5 según fuentes de terceros: 1 USD y 5 USD por millón de tokens, sin confirmar en la página oficial).
- Quién sube a la Biblioteca y si entran las cuentas bancarias de la empresa (recomendado que no).
- **Verificación en dos pasos de su cuenta de GitHub:** sin confirmar, con el repositorio ya en internet.
- Aclarar con la empresa de quién es lo construido si se piensa vender.

**Técnicos (lista completa en `PENDIENTES_TECNICOS.md`):** traducir errores de la base de datos a español; ~~MFA en las políticas~~ (hecho en E14, `c020ffa`); ~~convertir el trigger de cadena de mando a `security definer`~~ (hecho en R3, `c4b974c`); rehacer las pruebas de escritura al abrir permisos (hecho para cuentas en R4; faltan prospectos y biblioteca); bitácora de cambios (existe la de cuentas, `bitacora_cuentas`; falta la general de parámetros de negocio); e2e intermitentes (zzz), (aaaaaa), (lllllll), (mmmmmmm) y (nnnnnnn); `seed.sql` con datos sintéticos; `.gitattributes` para finales de línea; ESLint 9 descontinuado; semilla con `desde` y `hasta` como texto; vigencias y tablas por entidad; actualizar la sección 9 del blueprint; semilla sintética para pruebas de lógica; etiqueta legible para el estatus del tramo; prueba de extremo a extremo con Playwright; mapa de la lógica del plazo adicional sin uso real.

## 9. Protocolo de trabajo (aprendido a base de tropiezos)

**Con Fernando:** pasos pequeños, uno a la vez, y avanza cuando dice "listo". Quiere ahorrar tokens: sin pruebas ni ediciones de más. Tono directo, formal, motivador y con humor negro ligero. Cifras con fórmula y fuente; si algo no se puede confirmar, decirlo literalmente. Sus errores típicos: olvidar `cd` antes de una ruta y pegar varios comandos juntos. Dar los comandos de uno en uno y pedirle que confirme que el prompt termina en `C:\dev\crediflexi>`. No ve los PDFs ni los diseños por mí: pedirle capturas.

**Con Claude Code (siempre en modo manual):**
1. Primero un **plan** en modo plan (Shift + Tab). El plan no se aprueba hasta que Claude lo revise.
2. **Pruebas primero**: cada prueba nueva debe fallar antes de pasar. Si una prueba contra el golden falla, se arregla el código, nunca el golden ni la semilla.
3. No tocar `src/domain`, `seed/`, `tests/golden/` ni migraciones sin permiso explícito. Sin `git push` ni fusiones sin permiso.
4. Un commit por punto, mostrando `git status` y la lista exacta de archivos antes; escanear caracteres invisibles en archivos y mensajes.
5. Informes en `C:\dev\informes\paso{N}.md`; Fernando los copia al portapapeles y los pega en el chat. La señal de que Claude Code terminó es que exista el informe.
6. Los valores esperados de las pruebas salen de fuentes independientes (el golden o tablas calculadas fuera del motor), nunca de lo que devuelva el motor.
7. Las dependencias nuevas se verifican en su documentación oficial antes de instalar. Skills de terceros: no.

**Lecciones (errores ya cometidos, para no repetirlos):** una tabla de tasas se tomó de un PowerPoint sin cotejarla con el Excel y el folleto, y estaba mal; se dijo que el logo era transparente y no lo es (tiene fondo blanco; el de los Excel sí es transparente); un mensaje del dominio decía "sin comas" mientras la pantalla las aceptaba; hay que cotejar datos de entrada contra una segunda fuente antes de convertirlos en pruebas.

## 10. Entorno técnico

- Windows 11 Home (25H2), 16 GB de RAM. Node 24.15.0, npm 11.12.1, Git, Docker Desktop (WSL 3.0.1), Python 3.14.
- Supabase CLI 2.119.0, Postgres 17, local con Docker (API en 54321, base en 54322, panel en 54323, correo de prueba en 54324). Analytics desactivado.
- Next.js 16.3.8, React 19.2.8, TypeScript 5.9.3, Tailwind 4, Vitest 5.0.3, decimal.js 10.6.0, Zod 4.6.5, `@react-pdf/renderer` 4.9.0, `pdfjs-dist` 6.3.289 y `@napi-rs/canvas` 1.0.10 (solo desarrollo), fuente Nunito (`@fontsource/nunito` 5.3.0).
- Estructura: `src/domain` (motor, sin UI ni base de datos), `src/aplicacion` (funciones puras de pantalla y PDF), `src/servidor` (lectura de archivos y PDF), `src/app` (pantallas), `supabase/migrations`, `tests/unit`, `tests/rls`, `tests/golden`, `seed`, `docs`, `scripts/mutacion.mjs`, `public`.
- Archivos de referencia en la carpeta del Project: `BLUEPRINT_SISTEMA_INVERSIONES.md` (versión inicial, la manda `CLAUDE.md`), `CLAUDE.md`, y los Excel y PDFs de la empresa que se subieron como contexto (no van al repositorio).

## 11. Mensaje sugerido para abrir la conversación nueva

> Estoy continuando el proyecto de la app interna de Crediflexi, en la Red de externos. Antes de escribir nada:
> 1. Lee `docs/ESTADO_DEL_PROYECTO.md` (sección 3: qué está hecho y qué sigue) y los planes en `C:\dev\informes\`: `paso71-red-externos-plan.md`, `paso71-r5-plan.md` (R5e: la página de la invitación y la plantilla de correo) y `paso71-r5d-alcance.md`.
> 2. Corre `git status` y `git log --oneline -9` y confirma que seguimos en `sprint-2bE`, con el árbol limpio, que `c9452d4` (R5d-2) es el último commit y que debajo están R5d-1, R5c, R5b, R5a y R4b (hasta `0252dbe`). Si hay algo distinto, dímelo y no sigas.
> 3. Lo que sigue es R5e: la página `/acceso/invitacion`, la plantilla de invitación en `config.toml` y en el panel de la nube, y la primera invitación real por e2e contra Mailpit local (`127.0.0.1`). No toques `config.toml` ni dispares invitaciones reales sin que te lo confirme.
> No fusiones a `main` ni subas a `origin` sin que te lo pida.
