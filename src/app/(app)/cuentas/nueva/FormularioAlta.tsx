"use client";

import { UserPlus } from "lucide-react";
import Link from "next/link";
import { useActionState, useId, useState } from "react";
import { Aviso } from "../../../../componentes/ui/Aviso";
import { Boton } from "../../../../componentes/ui/Boton";
import { Campo, Entrada } from "../../../../componentes/ui/Campo";
import { Selector } from "../../../../componentes/ui/Selector";
import type { CandidatoAlta, SucursalParaAlta } from "../../../../servidor/cuentas/consultas";
import { darDeAlta, type EstadoAlta } from "./acciones";

const INICIAL: EstadoAlta = { estado: "inicial" };

interface Props {
  readonly sucursales: readonly SucursalParaAlta[];
  readonly candidatos: readonly CandidatoAlta[];
}

/**
 * Alta por invitación (R6b). El rol decide el selector de abajo: para un interno
 * es «Jefe» (opcional); para un externo, «Patrocinador» (requerido, N4). Los
 * candidatos se acotan a la organización de la sucursal elegida. No se pide
 * nivel (D6). Tras un alta buena se muestra el desglose y un «Dar de alta otra»,
 * que remonta el formulario (la llave de AltaCuenta) para dejarlo limpio.
 */
function FormularioAlta({ sucursales, candidatos, alOtra }: Props & { readonly alOtra: () => void }) {
  const idNombre = useId();
  const idCorreo = useId();
  const idRol = useId();
  const idSucursal = useId();
  const idJefe = useId();

  const [estado, accion, enviando] = useActionState(darDeAlta, INICIAL);
  const [rol, setRol] = useState("EJECUTIVO");
  const [sucursalId, setSucursalId] = useState("");
  const [jefeId, setJefeId] = useState("");

  if (estado.estado === "ok") {
    const d = estado.desglose;
    return (
      <div className="flex flex-col gap-5">
        <Aviso role="status" tono="exito" titulo="Invitación enviada">
          Invitaste a <strong>{d.nombre}</strong> ({d.correo}) como <strong>{d.rolLegible}</strong> en{" "}
          <strong>{d.sucursal}</strong>. Se envió la invitación por correo.
        </Aviso>
        <div className="flex flex-wrap gap-3">
          <Boton onClick={alOtra} icono={<UserPlus aria-hidden="true" className="size-5" />}>
            Dar de alta otra
          </Boton>
          <Link
            href="/cuentas"
            className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl px-5 font-bold text-hielo transition-colors duration-150 hover:bg-hielo/10"
          >
            Volver a Cuentas
          </Link>
        </div>
      </div>
    );
  }

  const esExterno = rol === "EXTERNO";
  const organizacionId = sucursales.find((s) => s.id === sucursalId)?.organizacionId;
  const sucursalNombre = sucursales.find((s) => s.id === sucursalId)?.nombre ?? "";
  const opciones = candidatos.filter(
    (c) => c.organizacionId === organizacionId && (esExterno ? c.puedeSerPatrocinador : c.puedeSerJefe),
  );

  return (
    <form action={accion} className="flex max-w-xl flex-col gap-5">
      <input type="hidden" name="sucursalNombre" value={sucursalNombre} />

      {estado.estado === "error" && (
        <Aviso role="alert" tono="error" titulo="No se pudo dar de alta">
          {estado.mensaje}
        </Aviso>
      )}

      <Campo id={idNombre} etiqueta="Nombre">
        <Entrada id={idNombre} name="nombre" type="text" required maxLength={120} autoComplete="off" />
      </Campo>

      <Campo id={idCorreo} etiqueta="Correo" ayuda="De un externo, cualquier correo; de un interno, el dominio oficial de la empresa.">
        <Entrada id={idCorreo} name="correo" type="email" required maxLength={320} autoComplete="off" aria-describedby={`${idCorreo}-ayuda`} />
      </Campo>

      <Campo id={idRol} etiqueta="Rol">
        <Selector
          id={idRol}
          name="rol"
          value={rol}
          onChange={(e) => {
            setRol(e.target.value);
            setJefeId("");
          }}
        >
          <option value="EJECUTIVO">Ejecutivo</option>
          <option value="GERENTE">Gerente</option>
          <option value="EXTERNO">Externo</option>
        </Selector>
      </Campo>

      <Campo id={idSucursal} etiqueta="Sucursal">
        <Selector
          id={idSucursal}
          name="sucursalId"
          value={sucursalId}
          required
          onChange={(e) => {
            setSucursalId(e.target.value);
            setJefeId("");
          }}
        >
          <option value="">Elige una sucursal</option>
          {sucursales.map((s) => (
            <option key={s.id} value={s.id}>
              {s.nombre}
            </option>
          ))}
        </Selector>
      </Campo>

      <Campo
        id={idJefe}
        etiqueta={esExterno ? "Patrocinador" : "Jefe"}
        ayuda={
          esExterno
            ? "Un externo necesita patrocinador: un interno, o un externo patrocinado por un interno."
            : "Opcional. Arma la cadena de mando del nuevo interno."
        }
      >
        <Selector
          id={idJefe}
          name="jefeId"
          value={jefeId}
          required={esExterno}
          onChange={(e) => setJefeId(e.target.value)}
          aria-describedby={`${idJefe}-ayuda`}
        >
          <option value="">{esExterno ? "Elige un patrocinador" : "(Sin jefe)"}</option>
          {opciones.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </Selector>
      </Campo>

      <Boton type="submit" cargando={enviando} icono={<UserPlus aria-hidden="true" className="size-5" />} className="mt-1">
        Dar de alta
      </Boton>
    </form>
  );
}

/** Envoltura: la llave remonta el formulario limpio al «Dar de alta otra». */
export function AltaCuenta(props: Props) {
  const [intento, setIntento] = useState(0);
  return <FormularioAlta key={intento} {...props} alOtra={() => setIntento((n) => n + 1)} />;
}
