import { useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "@/core/components/ui/button";
import { Modal } from "@/core/components/ui/modal";

interface Props {
  email: string;
  password: string;
  onCerrar: () => void;
}

// Se muestra una sola vez, justo al guardar: la contraseña se guarda cifrada y no se puede volver a ver. Vive solo en el
// estado de la pantalla: no va a localStorage, sessionStorage, la dirección ni la consola.
export function ContrasenaGuardada({ email, password, onCerrar }: Props) {
  const [copiada, setCopiada] = useState(false);
  const [fallo, setFallo] = useState(false);
  const texto = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!copiada) return;
    const t = setTimeout(() => setCopiada(false), 3000);
    return () => clearTimeout(t);
  }, [copiada]);

  const seleccionar = () => {
    const nodo = texto.current;
    if (!nodo) return;
    const rango = document.createRange();
    rango.selectNodeContents(nodo);
    const seleccion = window.getSelection();
    seleccion?.removeAllRanges();
    seleccion?.addRange(rango);
  };

  const copiar = async () => {
    try {
      if (!navigator.clipboard) throw new Error("sin portapapeles");
      await navigator.clipboard.writeText(password);
      setFallo(false);
      setCopiada(true);
    } catch {
      setFallo(true);
      seleccionar();
    }
  };

  return (
    <Modal
      tour="usuarios.contrasena-guardada"
      title="Contraseña guardada"
      onClose={onCerrar}
      footer={
        <Button className="flex-1" data-contrasena-listo onClick={onCerrar}>
          Listo
        </Button>
      }
    >
      <div className="space-y-4">
        <div className="space-y-1">
          <p className="label">Cuenta</p>
          <p className="font-mono text-[13px]" data-contrasena-email>
            {email}
          </p>
        </div>
        <div className="space-y-1.5">
          <p className="label">Contraseña</p>
          <div className="flex items-center gap-2">
            <code ref={texto} data-contrasena-valor className="min-w-0 flex-1 select-all break-all rounded-md px-3 py-2 font-mono text-[14px]" style={{ background: "var(--bg-subtle)", border: "1px solid var(--border-hex)" }}>
              {password}
            </code>
            <Button type="button" variant="outline" data-contrasena-copiar onClick={() => void copiar()}>
              {copiada ? <Check size={14} /> : <Copy size={14} />} {copiada ? "Copiada" : "Copiar"}
            </Button>
          </div>
          {fallo && <p className="text-[12px] text-muted-foreground">Copiala a mano.</p>}
        </div>
        <p className="text-[12.5px]" style={{ color: "var(--text-muted)" }}>
          Pasásela a la persona. Por seguridad no se guarda en ningún lado: cuando cierres esta ventana no se va a poder ver de nuevo (si hace falta, se le pone una nueva).
        </p>
      </div>
    </Modal>
  );
}
