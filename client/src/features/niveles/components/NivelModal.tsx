import { useState } from "react";
import { Button } from "@/core/components/ui/button";
import { Input } from "@/core/components/ui/input";
import { Label } from "@/core/components/ui/label";
import { Modal } from "@/core/components/ui/modal";
import { erroresDeCampo } from "@/core/lib/erroresDeCampo";
import { useSinGuardar } from "@/core/sinGuardar/sinGuardar";
import { useActualizarNivel } from "../hooks/useActualizarNivel";
import { useCrearNivel } from "../hooks/useCrearNivel";
import { COLORES_DE_NIVEL, type ColorDeNivel, type Nivel } from "../types";

const MAXIMO_NOMBRE = 40;

// Crear un nivel o editar uno que existe: nombre y color (de la paleta cerrada del sistema).
export function NivelModal({ nivel, onClose }: { nivel?: Nivel; onClose: () => void }) {
  const crear = useCrearNivel();
  const actualizar = useActualizarNivel();
  const [nombre, setNombre] = useState(nivel?.nombre ?? "");
  const [color, setColor] = useState<ColorDeNivel>(nivel?.color ?? "celeste");
  const [errorDelNombre, setErrorDelNombre] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const modificado = nombre !== (nivel?.nombre ?? "") || color !== (nivel?.color ?? "celeste");
  useSinGuardar(modificado);

  const guardar = async () => {
    setErrorDelNombre(null);
    setGeneral(null);
    const limpio = nombre.trim();
    if (!limpio) return setErrorDelNombre("El nombre es requerido");
    if (limpio.length > MAXIMO_NOMBRE) return setErrorDelNombre(`El nombre admite hasta ${MAXIMO_NOMBRE} caracteres`);
    setGuardando(true);
    try {
      if (nivel) {
        // Solo se manda lo que cambió.
        const datos = { ...(limpio !== nivel.nombre ? { nombre: limpio } : {}), ...(color !== nivel.color ? { color } : {}) };
        if (Object.keys(datos).length > 0) await actualizar.mutateAsync({ id: nivel.id, datos });
      } else {
        await crear.mutateAsync({ nombre: limpio, color });
      }
      onClose();
    } catch (error) {
      const { campos, general: mensaje } = erroresDeCampo(error);
      if (campos.nombre) setErrorDelNombre(campos.nombre);
      else if (mensaje && /nombre/i.test(mensaje)) setErrorDelNombre(mensaje);
      else setGeneral(campos.color ?? mensaje);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <Modal
      title={nivel ? "Editar nivel" : "Nuevo nivel"}
      sinGuardar={modificado}
      onClose={onClose}
      footer={
        <>
          <Button variant="outline" className="flex-1" onClick={onClose}>
            Cancelar
          </Button>
          <Button className="flex-1" disabled={guardando} onClick={guardar}>
            {guardando ? "Guardando…" : "Guardar"}
          </Button>
        </>
      }
    >
      <div className="space-y-1.5">
        <Label htmlFor="nivelNombre">Nombre</Label>
        <Input id="nivelNombre" value={nombre} maxLength={MAXIMO_NOMBRE + 10} placeholder="Ej: Teens B1" onChange={(e) => setNombre(e.target.value)} />
        {errorDelNombre && <p className="text-sm text-destructive">{errorDelNombre}</p>}
      </div>
      <div className="space-y-1.5">
        <Label>Color</Label>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {COLORES_DE_NIVEL.map(({ clave, etiqueta }) => {
            const elegido = color === clave;
            return (
              <button
                key={clave}
                type="button"
                aria-pressed={elegido}
                onClick={() => setColor(clave)}
                className="flex min-w-0 items-center gap-2 rounded-md border px-2.5 py-2 text-left text-[12.5px]"
                style={{ borderColor: elegido ? `var(--nivel-${clave})` : "var(--border-hex)", background: elegido ? "var(--bg-subtle)" : "transparent", fontWeight: elegido ? 600 : 400 }}
              >
                <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: `var(--nivel-${clave})` }} />
                <span className="min-w-0 truncate">{etiqueta}</span>
              </button>
            );
          })}
        </div>
        <p className="text-[11.5px] text-muted-foreground">Vista previa: <span className={`level-pill nivel-${color}`}>{nombre.trim() || "Nombre del nivel"}</span></p>
      </div>
      {general && <p className="text-sm text-destructive">{general}</p>}
    </Modal>
  );
}
