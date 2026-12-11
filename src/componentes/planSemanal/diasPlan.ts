/** Nombre completo de cada día de la rejilla, para etiquetas accesibles («Lunes 9:00, ¿dónde?»). */
const NOMBRES: Record<string, string> = { LUN: "Lunes", MAR: "Martes", "MIÉ": "Miércoles", JUE: "Jueves", VIE: "Viernes" };

export const nombreDia = (etiqueta: string): string => NOMBRES[etiqueta] ?? etiqueta;

/** "09:00" → "9:00". */
export const horaVisible = (hora: string): string => hora.replace(/^0(\d)/, "$1");
