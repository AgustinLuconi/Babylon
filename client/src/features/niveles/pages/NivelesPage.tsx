import { useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { Badge } from "@/core/components/ui/badge";
import { Button } from "@/core/components/ui/button";
import { Modal } from "@/core/components/ui/modal";
import { mensajeDeError } from "@/core/lib/erroresDeCampo";
import { NivelModal } from "../components/NivelModal";
import { NivelPill } from "../components/NivelPill";
import { useActualizarNivel } from "../hooks/useActualizarNivel";
import { useEliminarNivel } from "../hooks/useEliminarNivel";
import { useNiveles } from "../hooks/useNiveles";
import { useOrdenarNiveles } from "../hooks/useOrdenarNiveles";
import type { Nivel } from "../types";

// Los niveles con los que se clasifican los cursos (color, filtros y gráfico del Resumen). Solo el administrador.
export default function NivelesPage() {
  const { data: niveles, isLoading, isError } = useNiveles();
  const ordenar = useOrdenarNiveles();
  const actualizar = useActualizarNivel();
  const eliminar = useEliminarNivel();
  const [modal, setModal] = useState<{ nivel?: Nivel } | null>(null);
  const [aBorrar, setABorrar] = useState<Nivel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const ocupado = ordenar.isPending || actualizar.isPending || eliminar.isPending;
  const lista = niveles ?? [];

  const mover = (indice: number, hacia: -1 | 1) => {
    const ids = lista.map((n) => n.id);
    [ids[indice], ids[indice + hacia]] = [ids[indice + hacia], ids[indice]];
    setError(null);
    ordenar.mutate(ids, { onError: (e) => setError(mensajeDeError(e)) });
  };
  const cambiarActivo = (nivel: Nivel) => {
    setError(null);
    actualizar.mutate({ id: nivel.id, datos: { activo: !nivel.activo } }, { onError: (e) => setError(mensajeDeError(e)) });
  };
  const confirmarBorrado = () => {
    if (!aBorrar) return;
    setError(null);
    eliminar.mutate(aBorrar.id, {
      onSuccess: () => setABorrar(null),
      onError: (e) => {
        setError(mensajeDeError(e));
        setABorrar(null);
      },
    });
  };
  const boton = "rounded p-1.5 text-muted-foreground hover:bg-accent disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-[13px] text-muted-foreground">
          Clasifican a los cursos: dan el color de cada etiqueta y los filtros. El orden de esta lista es el que se usa al elegir un nivel. Un nivel
          desactivado no se ofrece para cursos nuevos, pero los cursos que ya lo tienen lo conservan.
        </p>
        <Button onClick={() => setModal({})}>
          <Plus className="mr-1.5" size={14} /> Nuevo nivel
        </Button>
      </div>

      {error && <p className="text-sm text-destructive">{error}</p>}
      {isError && <p className="text-sm text-destructive">No se pudo cargar la lista de niveles.</p>}

      <div className="card-hl overflow-x-auto">
        <table className="tbl">
          <thead>
            <tr>
              <th>Nivel</th>
              <th className="hidden sm:table-cell">Cursos</th>
              <th>Estado</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {isLoading && (
              <tr>
                <td colSpan={4} className="text-center text-muted-foreground">
                  Cargando…
                </td>
              </tr>
            )}
            {!isLoading && lista.length === 0 && (
              <tr>
                <td colSpan={4} className="text-center text-muted-foreground">
                  Todavía no hay niveles. Creá el primero con “Nuevo nivel”.
                </td>
              </tr>
            )}
            {lista.map((nivel, i) => {
              const cursos = nivel.cursos ?? 0;
              return (
                <tr key={nivel.id}>
                  <td>
                    <NivelPill nivel={nivel} />
                  </td>
                  <td className="tnum hidden sm:table-cell">{cursos}</td>
                  <td>
                    <Badge variant={nivel.activo ? "success" : "neutral"}>{nivel.activo ? "Activo" : "Desactivado"}</Badge>
                  </td>
                  <td style={{ textAlign: "right" }}>
                    <div className="flex max-w-[108px] flex-wrap items-center justify-end gap-1 sm:max-w-none">
                      <button className={boton} disabled={ocupado || i === 0} onClick={() => mover(i, -1)} title="Subir">
                        <ArrowUp size={14} />
                      </button>
                      <button className={boton} disabled={ocupado || i === lista.length - 1} onClick={() => mover(i, 1)} title="Bajar">
                        <ArrowDown size={14} />
                      </button>
                      <button className={boton} onClick={() => setModal({ nivel })} title="Editar">
                        <Pencil size={14} />
                      </button>
                      <button className={boton} disabled={ocupado} onClick={() => cambiarActivo(nivel)} title={nivel.activo ? "Desactivar nivel" : "Activar nivel"}>
                        <Power size={14} />
                      </button>
                      <button
                        className={boton}
                        disabled={ocupado || cursos > 0}
                        onClick={() => setABorrar(nivel)}
                        title={cursos > 0 ? `Borrar nivel: tiene ${cursos} ${cursos === 1 ? "curso" : "cursos"}, desactivalo en vez de borrarlo` : "Borrar nivel"}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {modal && <NivelModal nivel={modal.nivel} onClose={() => setModal(null)} />}
      {aBorrar && (
        <Modal
          title="Borrar nivel"
          onClose={() => setABorrar(null)}
          footer={
            <>
              <Button variant="outline" className="flex-1" onClick={() => setABorrar(null)}>
                Cancelar
              </Button>
              <Button className="flex-1" disabled={eliminar.isPending} onClick={confirmarBorrado}>
                Sí, borrar
              </Button>
            </>
          }
        >
          <p className="text-sm">
            ¿Borrar el nivel <strong>{aBorrar.nombre}</strong>? No tiene cursos y no se puede deshacer.
          </p>
        </Modal>
      )}
    </div>
  );
}
