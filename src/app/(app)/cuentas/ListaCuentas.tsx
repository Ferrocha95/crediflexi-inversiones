"use client";

import { MailClock } from "lucide-react";
import Link from "next/link";
import { useId, useMemo, useState } from "react";
import { Campo, Entrada } from "../../../componentes/ui/Campo";
import { EstadoVacio } from "../../../componentes/ui/EstadoVacio";
import { InsigniaTono } from "../../../componentes/ui/InsigniaTono";
import { Selector } from "../../../componentes/ui/Selector";

/** Una cuenta para la lista (lo que devuelve listarCuentas; sin correo, que vive en Auth). */
interface CuentaFila {
  readonly id: string;
  readonly nombre: string;
  readonly rol: string;
  readonly sucursal: string;
  readonly activo: boolean;
  readonly sistemas: boolean;
  readonly nivel: string | null;
}

const ROL_LEGIBLE: Record<string, string> = {
  DIRECTOR_REGIONAL: "Director Regional",
  GERENTE: "Gerente",
  EJECUTIVO: "Ejecutivo",
  EXTERNO: "Externo",
};
export const rolLegible = (rol: string) => ROL_LEGIBLE[rol] ?? rol;

/** Orden de los roles en el filtro. */
const ROLES = ["DIRECTOR_REGIONAL", "GERENTE", "EJECUTIVO", "EXTERNO"] as const;

type Estado = "todos" | "activos" | "inactivos";

/** Minúsculas y sin acentos, para una búsqueda tolerante. */
const normalizar = (s: string) =>
  s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().trim();

/**
 * Lista de cuentas con filtros en el cliente (rol, estado y búsqueda por nombre o
 * sucursal). El universo ya lo acota RLS en el servidor y la mesa es chica, así que
 * filtrar aquí sobre lo ya cargado basta y evita estado de servidor. Cada nombre
 * enlaza al detalle de la cuenta.
 *
 * `pendientes` son los ids de usuarios cuya invitación sigue sin aceptar (R6b,
 * D2+D3): esas filas llevan el distintivo «Invitación pendiente» y NO se ocultan.
 * «Activo» sigue significando usuarios.activo (no desactivado), no «ya puede
 * entrar»: una fila puede decir «Activo · Invitación pendiente» a la vez.
 */
export function ListaCuentas({
  cuentas,
  pendientes = [],
}: {
  readonly cuentas: readonly CuentaFila[];
  readonly pendientes?: readonly string[];
}) {
  const idsPendientes = useMemo(() => new Set(pendientes), [pendientes]);
  const idRol = useId();
  const idEstado = useId();
  const idBuscar = useId();
  const [rol, setRol] = useState("");
  const [estado, setEstado] = useState<Estado>("todos");
  const [busqueda, setBusqueda] = useState("");

  const filtradas = useMemo(() => {
    const q = normalizar(busqueda);
    return cuentas.filter((c) => {
      if (rol !== "" && c.rol !== rol) return false;
      if (estado === "activos" && !c.activo) return false;
      if (estado === "inactivos" && c.activo) return false;
      if (q !== "" && !normalizar(`${c.nombre} ${c.sucursal}`).includes(q)) return false;
      return true;
    });
  }, [cuentas, rol, estado, busqueda]);

  return (
    <div className="flex flex-col gap-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <Campo id={idRol} etiqueta="Rol">
          <Selector id={idRol} value={rol} onChange={(e) => setRol(e.target.value)}>
            <option value="">Todos</option>
            {ROLES.map((r) => (
              <option key={r} value={r}>
                {rolLegible(r)}
              </option>
            ))}
          </Selector>
        </Campo>
        <Campo id={idEstado} etiqueta="Estado">
          <Selector id={idEstado} value={estado} onChange={(e) => setEstado(e.target.value as Estado)}>
            <option value="todos">Todos</option>
            <option value="activos">Activos</option>
            <option value="inactivos">Inactivos</option>
          </Selector>
        </Campo>
        <Campo id={idBuscar} etiqueta="Buscar por nombre o sucursal">
          <Entrada
            id={idBuscar}
            type="search"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Nombre o sucursal"
            autoComplete="off"
          />
        </Campo>
      </div>

      {filtradas.length === 0 ? (
        <EstadoVacio
          titulo="No hay cuentas que coincidan"
          descripcion="Ajusta el rol, el estado o la búsqueda."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <caption className="sr-only">Cuentas visibles para ti</caption>
            <thead>
              <tr className="border-b border-hielo/25 text-sm text-hielo">
                <th scope="col" className="py-2 pr-4 font-semibold">Nombre</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Rol</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Sucursal</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Nivel</th>
                <th scope="col" className="py-2 pr-4 font-semibold">Estado</th>
              </tr>
            </thead>
            <tbody>
              {filtradas.map((c) => (
                <tr key={c.id} className="border-b border-hielo/10">
                  <td className="py-3 pr-4 font-semibold">
                    <Link
                      href={`/cuentas/${c.id}`}
                      className="rounded text-blanco underline-offset-4 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-hielo"
                    >
                      {c.nombre}
                    </Link>
                  </td>
                  <td className="py-3 pr-4 text-hielo">{rolLegible(c.rol)}</td>
                  <td className="py-3 pr-4 text-hielo">{c.sucursal}</td>
                  <td className="py-3 pr-4 text-hielo">{c.nivel ?? "—"}</td>
                  <td className="py-3 pr-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <InsigniaTono
                        etiqueta={c.activo ? "Activo" : "Inactivo"}
                        tono={c.activo ? "positivo" : "neutro"}
                      />
                      {c.sistemas && <InsigniaTono etiqueta="Sistemas" tono="atencion" />}
                      {idsPendientes.has(c.id) && (
                        <InsigniaTono etiqueta="Invitación pendiente" tono="neutro" Icono={MailClock} />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
