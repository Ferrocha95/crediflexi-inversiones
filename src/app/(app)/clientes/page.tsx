import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { ROLES_LECTURA_CADENA, puedeTenerCartera, puedeVerCarteraDe, puedeVerClientes } from "../../../aplicacion/carteraPropia/acceso";
import { alertasDeVencimiento } from "../../../aplicacion/carteraPropia/alertas";
import { TEXTOS_CLIENTES as T } from "../../../aplicacion/carteraPropia/textos";
import { fechaIsoEnMexico } from "../../../aplicacion/fecha";
import { ListaClientes } from "../../../componentes/carteraPropia/ListaClientes";
import { ResumenVencimientos } from "../../../componentes/carteraPropia/ResumenVencimientos";
import { SelectorEjecutivoCartera } from "../../../componentes/carteraPropia/SelectorEjecutivoCartera";
import { Aviso } from "../../../componentes/ui/Aviso";
import { listarClientes, listarDuenosCadena, MENSAJE_ERROR_LECTURA_CARTERA, type ClienteLeido } from "../../../servidor/carteraPropia/lecturas";
import { leerParametrosCartera } from "../../../servidor/parametros";
import { exigirUsuario } from "../../../servidor/sesion";
import { crearClienteServidor } from "../../../servidor/supabase/servidor";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Clientes · Crediflexi Inversiones",
};

const uno = (v: string | string[] | undefined) => (typeof v === "string" && v !== "" ? v : undefined);

/**
 * Cartera propia (rebanada 7, tramo 4). El EJECUTIVO y el EXTERNO ven y manejan
 * sus clientes. El GERENTE y el DIRECTOR_REGIONAL eligen a alguien de su cadena
 * (?ejecutivo=) y la ven en solo lectura. Un ?ejecutivo= fuera de alcance se
 * rechaza sin leer clientes. Cualquier otro rol pasa a Inicio. Todo se lee con
 * la sesión del usuario: RLS tiene la última palabra.
 */
export default async function PaginaClientes({
  searchParams,
}: {
  searchParams: Promise<{ ejecutivo?: string | string[]; archivados?: string | string[] }>;
}) {
  const usuario = await exigirUsuario();
  const propia = puedeTenerCartera(usuario);
  const superior = ROLES_LECTURA_CADENA.includes(usuario.rol);
  if (!puedeVerClientes(usuario)) redirect("/");
  await connection();

  const parametros = await searchParams;
  const pedido = uno(parametros.ejecutivo);
  const verArchivados = uno(parametros.archivados) === "1";
  const cliente = await crearClienteServidor();

  let cadena: { readonly id: string; readonly nombre: string }[] = [];
  let error: string | null = null;
  if (superior) {
    try {
      cadena = await listarDuenosCadena(cliente, usuario);
    } catch {
      error = MENSAJE_ERROR_LECTURA_CARTERA;
    }
  }
  const dueno = propia ? (pedido ?? usuario.id) : pedido;
  const permitido =
    dueno !== undefined &&
    puedeVerCarteraDe(
      usuario,
      dueno,
      cadena.map((p) => p.id),
    );

  let clientes: ClienteLeido[] = [];
  if (error === null && permitido) {
    try {
      clientes = await listarClientes(cliente, { ejecutivoId: dueno, archivados: verArchivados });
    } catch {
      error = MENSAJE_ERROR_LECTURA_CARTERA;
    }
  }

  const parametrosCartera = permitido && !verArchivados && error === null ? await leerParametrosCartera() : null;
  const hoy = fechaIsoEnMexico(new Date());
  const consulta = (archivados: boolean) => {
    const q = new URLSearchParams();
    if (superior && dueno !== undefined) q.set("ejecutivo", dueno);
    if (archivados) q.set("archivados", "1");
    const texto = q.toString();
    return texto === "" ? "/clientes" : `/clientes?${texto}`;
  };

  return (
    <div className="flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 sm:px-8 sm:py-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-4xl font-extrabold tracking-tight">{T.tituloLista}</h1>
        {propia && permitido && (
          <Link href="/clientes/nuevo" className="inline-flex min-h-11 items-center rounded-xl bg-hielo px-5 font-bold text-marino hover:bg-blanco">
            {T.nuevoCliente}
          </Link>
        )}
      </div>

      {superior && <SelectorEjecutivoCartera opciones={cadena} actual={pedido} />}

      {error !== null ? (
        <Aviso role="alert" tono="error" titulo={error} />
      ) : dueno === undefined ? (
        <p className="text-hielo">{T.eligeEjecutivo}</p>
      ) : !permitido ? (
        <Aviso role="alert" tono="error" titulo={T.sinPermisoEjecutivo} />
      ) : (
        <>
          {superior && <p className="text-hielo">{T.soloLectura}</p>}
          <nav aria-label={T.titulo} className="flex gap-4">
            <Link href={consulta(false)} aria-current={verArchivados ? undefined : "page"} className="underline-offset-4 aria-[current=page]:font-bold aria-[current=page]:underline">
              {T.activos}
            </Link>
            <Link href={consulta(true)} aria-current={verArchivados ? "page" : undefined} className="underline-offset-4 aria-[current=page]:font-bold aria-[current=page]:underline">
              {T.archivados}
            </Link>
          </nav>
          {parametrosCartera !== null &&
            (parametrosCartera.ok ? (
              <ResumenVencimientos
                grupos={alertasDeVencimiento(
                  clientes.flatMap((c) =>
                    c.inversiones.map((i) => ({
                      id: i.id,
                      clienteId: c.id,
                      cliente: c.nombre,
                      monto: i.monto,
                      fechaVencimiento: i.fechaVencimiento,
                      archivada: i.archivadoEn !== null,
                      clienteArchivado: c.archivadoEn !== null,
                    })),
                  ),
                  hoy,
                  parametrosCartera.valor.cortesVencimientoDias,
                )}
              />
            ) : (
              <Aviso role="alert" tono="error" titulo={parametrosCartera.error.mensaje} />
            ))}
          <ListaClientes clientes={clientes} />
        </>
      )}
    </div>
  );
}
