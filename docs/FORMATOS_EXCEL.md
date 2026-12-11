# Formatos de Excel que la app debe producir

Leídos por código de los archivos reales (octubre 2026). **No contiene datos de personas.** Los Excel originales NO van al repositorio: se quedan en la computadora de Fernando (el `.gitignore` ya excluye `*.xlsx`).

Dos archivos se mandan por correo cada viernes por la mañana:

| Archivo | Contenido | Nombre |
|---|---|---|
| Pipeline | Prospectos de la semana que termina | `PIPELINE_{MES}.xlsx` (ej. `PIPELINE_OCTUBRE.xlsx`) |
| Plan y proyección | Planeación y proyección de la SIGUIENTE semana (2 hojas) | `PLAN Y PROYECCION SEMANAL DEL {dd} AL {dd} DE {MES} DEL {año}.xlsx` (ej. `PLAN Y PROYECCION SEMANAL DEL 09 AL 13 DE MARZO DEL 2026.xlsx`) |

Imagen de encabezado (la misma en ambos): `public/logo-encabezado-excel.png` (2046 × 1151, **con transparencia**; logo blanco con "FONDO DE INVERSIÓN PRIVADO"; solo se ve bien sobre el azul #012553).

## 1. Pipeline — hoja `PROSPECTOS SUCURSAL`

La app lo genera con `src/servidor/excel/pipeline.ts` (`exportarPipeline`) y lo descarga en `GET /pipeline/excel?semana=AAAA-MM-DD&ejecutivo=<id>`.

- **Qué filas lleva:** todos los prospectos **activos** del ejecutivo (supuesto D1 aprobado en el plan del Sprint 2b). La semana elegida solo cambia el rango de `D1:F2` y el mes del nombre del archivo. Antes este documento decía "los de la semana que se reporta"; se corrigió.
- **Un ejecutivo por archivo.** `C2` lleva un solo nombre: un ejecutivo descarga lo suyo y un superior elige a un ejecutivo de su equipo.
- **Nombre del archivo:** `PIPELINE_{MES}.xlsx`, con el mes del viernes de la semana (una semana del 28 de septiembre al 2 de octubre da `PIPELINE_OCTUBRE.xlsx`).
- Anchos de columna (caracteres): A 49.1 · B 19.1 · C 114.0 · D 19.4 · E 17.7 · F 29.0.
- **Filas 1 y 2** (alto 64.5 y 60.0): fondo **#012553** en A–F.
  - `A1:B2` combinadas, con la imagen anclada en ese rango.
  - `C1` = " PIPELINE INVERSIONES" (con el espacio inicial): Arial 30, blanco, centrado.
  - `C2` = nombre del ejecutivo en MAYÚSCULAS: Arial 24, blanco.
  - `D1:F2` combinadas = rango de la semana en texto (ej. "28 DE SEPTIEMBRE A 2 DE OCTUBRE 2026"): Arial 30, blanco, centrado.
- **Fila 3**, encabezados con fondo **#DAE9F8**: NOMBRE · CONTACTO · COMENTARIOS · ESTATUS · SEGUIMIENTO · EJECUTIVO.
- **La fila 3 y todas las filas de datos** van en Arial 12 **negrita**, color **#012653** (no negro), con bordes finos.
- **Filas de datos desde la 4:**
  - NOMBRE y EJECUTIVO en MAYÚSCULAS;
  - CONTACTO como número, con formato General (si empezara con 0 se escribe como texto para no perder el cero);
  - COMENTARIOS con ajuste de texto y alineado a la izquierda;
  - ESTATUS con espacio ("NO INTERESADO");
  - SEGUIMIENTO como fecha con formato `D/M/YYYY`, escrita como fecha en UTC para que el día no se mueva.
- **Toda la fila (A–F) se pinta según el estatus. Son tres colores:**

| ESTATUS (texto exacto) | Color de la fila |
|---|---|
| INTERESADO | **#A8D08D** (verde) |
| INTERMITENTE | **#FFD965** (amarillo) |
| NO INTERESADO | **#F4B083** (naranja) |

- **Textos que empiezan con =, +, - o @** (por ejemplo, un nombre "=HYPERLINK(…)" o un comentario "- llamar"): se escriben como celdas de **texto**, nunca como fórmula, y el texto visible no cambia. No llevan el apóstrofo oculto de Excel (`quotePrefix`): exceljs 4.4.0 no lo soporta. Son inertes al abrir el archivo, pero si alguien edita la celda en Excel, Excel puede convertirla en fórmula (ver `PENDIENTES_TECNICOS.md`).

### Importar el pipeline

La app lee un `.xlsx` en `POST /pipeline/importar` (`src/servidor/excel/importar.ts`), muestra una vista previa y solo guarda al confirmar (acción `confirmarImportacion`, que vuelve a validar todo).

- **Archivo:**
  - extensión `.xlsx` y firma ZIP;
  - 5 MB como máximo (content-length y bytes reales);
  - sin `xl/vbaProject.bin` (macros);
  - 50 MB como máximo descomprimido, según lo que declara el índice del ZIP;
  - 2,000 filas como máximo.
- **Hoja y encabezados:** se lee la hoja `PROSPECTOS SUCURSAL` (o la primera). La fila de encabezados se busca por su texto, en cualquier fila y orden; son obligatorias NOMBRE, CONTACTO y ESTATUS.
- **Fórmulas:** nunca se evalúan. Una fila con una celda de fórmula se rechaza ("la celda C7 tiene una fórmula"). Un texto que empieza con =, +, - o @ no es fórmula: se importa como texto.
- **Normalización** (las mismas reglas de la pantalla):
  - estatus con espacios de más o en minúsculas;
  - teléfono guardado como número, con guiones, espacios o +52;
  - seguimiento como fecha, número de serie de Excel o texto `D/M/AAAA`;
  - el nombre se queda tal cual (también en mayúsculas).
- **Ejecutivo:** cada fila queda a nombre de quien importa. Si venía vacía o con otro nombre, se reporta como corregida.
- **Reporte, una línea por fila:**
  - "se importa", con sus correcciones;
  - "se importa con aviso": seguimiento de otro año o de hace más de 60 días, o teléfono repetido contra los activos visibles o dentro del archivo;
  - "no se importa", con el motivo (incluido el guardia de CLABE, RFC o CURP).
- **Confirmar:** inserta todo en una sola operación. Si una fila falla, no se inserta ninguna y se dice cuál.

## 2. Plan y proyección

La app lo genera con `src/servidor/excel/planYProyeccion.ts` (`exportarPlanYProyeccion`) y lo descarga en `GET /plan-semanal/excel?ejecutivo=<id>` desde el Envío del viernes (rebanada 3, plan `C:\dev\informes\rebanada3_plan_envio.md`, recomendaciones aceptadas por Fernando el 10/12/2026).

- **Qué semana:** la del plan, la SIGUIENTE a la del envío (lunes a viernes). El sábado y el domingo cuentan como la semana que acaba de terminar, así que el plan es el de la semana que empieza el lunes.
- **Qué versiones lleva:** la última versión **enviada** del plan y de la proyección. Si alguno no tiene versión enviada, la ruta responde 409 y la descarga no se activa. Si hay un borrador más nuevo, la pantalla avisa que el archivo no lo incluye.
- **Cómo se envía:** en el Envío del viernes, el ejecutivo dueño usa un solo botón, «Enviar plan y proyección», que pide confirmación. Llama a las funciones de base `enviar_proyeccion` y luego `enviar_plan`, que revisan segundo factor, dueño, borrador y semana del plan. Una versión enviada queda congelada. Gerente y director solo ven y descargan lo enviado.
- **Para enviar:** el plan necesita al menos un bloque. La proyección puede ir vacía, con aviso. Sin versión no hay envío.
- **Un ejecutivo por archivo.**
- **Nombre del archivo**, como el archivo real, con días de dos dígitos y sin acentos:
  - `PLAN Y PROYECCION SEMANAL DEL 09 AL 13 DE MARZO DEL 2026.xlsx`;
  - si cruza de mes: `… DEL 30 DE MARZO AL 03 DE ABRIL DEL 2026.xlsx`;
  - si cruza de año: `… DEL 28 DE DICIEMBRE DEL 2026 AL 01 DE ENERO DEL 2027.xlsx`.
- **Sin nombres definidos ni tablas de Excel.** El original usa `Primer_Día`, `Programación_tabla` y `Tabla2`; exceljs 4.4.0 escribe mal las tablas.
- **Meta y captado no van en el archivo:** el original no los trae. En la pantalla del envío se muestran con el aviso «Datos de ejemplo (sintéticos)».
- **Textos que empiezan con =, +, - o @:** como en el pipeline, se escriben como texto, nunca como fórmula.

### Hoja `PLANEACIÓN SEMANAL`

- **Solo lunes a viernes.** No van las columnas «Quién», «Listo», sábado ni domingo; en el original existen pero ocultas (B, C, N y O). Las columnas se recorren: A = HORA, B–C LUN, D–E MAR, F–G MIÉ, H–I JUE, J–K VIE. Cada día tiene dos columnas, ¿DÓNDE? y QUÉ.
- **Anchos** (caracteres): A 9.625 · B 16.375 · C 18.625 · D 13.625 · E 24.125 · F 13.625 · G 24 · H 13.625 · I 24.875 · J 13.625 · K 25.875.
- **Filas 1 y 2** (alto 81 y 47.1), fondo **#012553** de A a K:
  - imagen en `A1:D2`;
  - `E1:K1` con el título en Arial 22 blanco, por ejemplo «PLANEACIÓN SEMANAL DEL 14 DE DICIEMBRE AL 18 DE DICIEMBRE DEL 2026»;
  - `E2:K2` con «EJECUTIVO: {NOMBRE}» en mayúsculas.
- **Fila 4** (alto 27): LUN · MAR · MIÉ · JUE · VIE en celdas combinadas de dos columnas (`B4:C4` … `J4:K4`), fondo #012553.
- **Fila 5** (alto 27): la fecha de cada día, combinada igual, fondo **#DAE9F8**. Es un valor fijo, no `HOY()`, con formato `d/m/yyyy`, escrito en UTC.
- **Fila 6** (alto 27): «HORA » en A y luego ¿DÓNDE? y QUÉ por día, fondo **#0E396D**.
- **Desde la fila 7** (alto 21): una fila por hora de la semilla (`plan_semanal.horas`, hoy de 9:00 a 18:00), con la hora en A como hora de Excel y formato `h:mm`. Las celdas van con fondo **#E6E6E6**, Arial 11, centradas y bordes finos. Un bloque libre deja su par de celdas vacío. Un bloque que no cabe en la rejilla no se exporta, y la pantalla lo avisa.
- **Valores:** solo los de las listas de la semilla (`plan_semanal.lugares` y `plan_semanal.tareas`); no hay texto libre en QUÉ.
- **Nota fija** en la fila 24 (`A24:K24`, alto 26.1, fondo #0E396D): «NOTA: POSIBLES CITAS EN EL TRANSCURSO DE LA SEMANA, SE NOTIFICARÁ A GERENCIA Y SE EDITARÁ ESTE PLAN SEMANAL». Con otras horas en la semilla, la nota queda siete filas debajo de la última hora.

### Hoja `PROYECCIÓN SEMANAL`

- **Anchos:** A 19.625 · B 17.125 · C 14.875 · D 14.875 · E 23.125. **Alto de filas:** 1 → 75.75 · 2 → 23.25 · 3 → 7.5 (separador).
- **Encabezado:**
  - `A1:E1` combinadas, fondo **#012553**, con la imagen de encabezado;
  - `A2:E2` combinadas, «PROYECCIÓN SEMANAL», fondo **#DAE9F8**, Arial 11, texto **#012553**.
- **Fila 4**, encabezados con fondo **#0E396D**: FECHA · EJECUTIVO · CANTIDAD · % CIERRE · INVERSIONISTA.
- **Datos desde la fila 5**, una fila por fila guardada, ordenadas por fecha, con filas alternadas en gris. Formatos:
  - FECHA: `d/m/yyyy`;
  - EJECUTIVO e INVERSIONISTA: en mayúsculas. El inversionista es el prospecto del pipeline;
  - CANTIDAD: moneda `_-[$$-80A]* #,##0.00_-;…`;
  - % CIERRE: como fracción (40 % = 0.4), formato `0%`.
- **Total:** la fórmula `=SUM(C5:Cn)` dos filas debajo de la última fila de datos (con la proyección vacía, `=SUM(C5:C5)` en `C7`). Formato moneda sin decimales, `"$"* #,##0`, como el original, y borde fino. **Es la suma simple, sin ponderar por el % de cierre.** El resultado guardado se calcula con decimal.js.
- **Montos:** pasan a número solo al escribir la celda. El tope de la app (12 enteros y 2 decimales) cabe exacto en los 15 dígitos de Excel.

## 3. Reglas de datos que conviene imponer en la app

Problemas vistos en el pipeline real (17 filas):
- Estatus con espacio al final ("INTERMITENTE ") → la app guarda solo los tres valores exactos.
- 1 fila sin ejecutivo → ejecutivo obligatorio (se llena con quien inicia sesión).
- 1 fecha de SEGUIMIENTO con año 2025 en un pipeline de 2026 → avisar cuando la fecha sea anterior a hace más de 60 días o de otro año.
- Teléfono guardado como número → guardar como texto de 10 dígitos y mostrar con formato.

## 4. Semana

- El pipeline lleva todos los prospectos activos del ejecutivo; la semana (de lunes a viernes) solo define el encabezado y el mes del nombre del archivo.
- El encabezado del pipeline lleva el rango lunes a viernes de la semana que se reporta.
- El plan cubre lunes a viernes de la semana siguiente (en el ejemplo, del 6 al 10 de octubre).
- La app muestra, además, el total ponderado (CANTIDAD × % CIERRE). **No va en el Excel**, para no alterar el formato que se manda.

## 5. Lectura en la app: formatos SUPUESTOS (pendientes de confirmar con Félix/Sistemas)

Versiones básicas/visuales del 1/12/2026. La app solo lee los **ejemplos sintéticos** del repositorio (`seed/ejemplos/`, nombres y montos inventados); no hay subida ni sincronización diaria. Los lectores buscan las hojas y las columnas **por su nombre** (sin acentos ni mayúsculas), así que ajustarlos al formato real es cambiar los nombres.

**Candado común (no se relaja):** si un encabezado de cualquier hoja nombra CLABE, cuenta, tarjeta, RFC, CURP o INE, el archivo completo se rechaza con un mensaje claro (`src/servidor/excel/columnasProhibidas.ts`).

### Plan y proyección semanal (`/plan-semanal`, `src/servidor/excel/planSemanal.ts`)

- **PLANEACIÓN SEMANAL** y **PROYECCIÓN SEMANAL**: como la sección 2 (versión exportada: A = HORA y luego LUN a VIE de dos columnas, ¿DÓNDE? y QUÉ). Lo que se lee: el ejecutivo ("EJECUTIVO: …" en las primeras filas), los días con su fecha, las horas y, en la proyección, FECHA · EJECUTIVO · CANTIDAD · % CIERRE · INVERSIONISTA. Las filas sin fecha ni inversionista (por ejemplo, la del total `=SUM(...)`) se saltan; una celda con fórmula en una fila de datos no se lee.
- **Por confirmar:** si el archivo real ("PLAN Y PROYECCION SEMANAL DEL 09 AL 13 DE MARZO DEL 2026") trae las columnas laterales "dom", "sáb", "Quién" y "Listo" del original: el lector toma solo LUN a VIE y las ignora.
- **META Y CAPTACIÓN — hoja SUPUESTA, no existe en el archivo documentado.** El archivo real de la sección 2 no trae meta ni captado. Para la pantalla se supuso una tercera hoja: la celda "META MENSUAL" con el monto a su derecha, y una tabla FECHA · CAPTADO (un renglón por día). El avance del mes es captado acumulado del mes ÷ meta mensual × 100 (2 decimales, mitad hacia arriba).
  - **Confirmado con Félix el 2/12/2026 (ya no es supuesto):** **no existe meta semanal; la meta de Crediflexi es MENSUAL.** La etiqueta "META SEMANAL" que usó la primera versión (1/12/2026) fue un supuesto equivocado y se cambió a "META MENSUAL". No se deriva ninguna meta semanal (por ejemplo, mensual ÷ 4): la pantalla muestra la meta mensual tal cual. El desglose es **por ejecutivo** (cada archivo es de un solo ejecutivo), y el desglose por día de la semana es informativo dentro del mes, no una submeta. **Lo captado se calcula de Cartera.**
  - **Sigue siendo supuesto:** que la meta mensual y lo captado vengan en esta hoja del archivo. Mientras Cartera no tenga datos reales conectados, lo captado se sigue leyendo de la tabla FECHA · CAPTADO del ejemplo sintético; cuando los tenga, debe derivarse de Cartera y no de un archivo aparte.

### Cartera (`/cartera`, `src/servidor/excel/cartera.ts`)

- **El formato del archivo de Junius no está documentado.** Se supusieron hojas cuyo nombre termina en `_Vigente`, `_Abiertos` y `_Vencidos` con las columnas INVERSION · CLIENTE · ENTIDAD · MONTO · PLAZO (MESES) · FECHA INICIO · FECHA VENCIMIENTO (se usan INVERSION, CLIENTE, MONTO y la que contenga VENCIMIENTO).
- **Por confirmar:** las columnas reales, qué significa "Abiertos" (en el ejemplo: inversiones abiertas en los últimos 20 días) y dónde dejará Félix el archivo real (bloquea la sincronización diaria).
