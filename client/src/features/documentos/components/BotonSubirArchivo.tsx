import { useRef } from "react";
import { Upload } from "lucide-react";
import { Button, type ButtonProps } from "@/core/components/ui/button";
import { ApiError } from "@/core/lib/apiClient";
import { ACEPTA_ARCHIVOS, problemaDelArchivo } from "../archivo";
import { useSubirArchivo } from "../hooks/useSubirArchivo";
import type { TipoConArchivo } from "../types";

interface Props {
  alumnoId: string;
  tipo: TipoConArchivo;
  etiqueta?: string;
  variant?: ButtonProps["variant"];
  size?: ButtonProps["size"];
  onListo: (mensaje: string) => void;
  onError: (mensaje: string) => void;
}

// Botón que abre el selector de archivos y sube el elegido (PDF, JPG, PNG o WebP de hasta 5 MB).
export function BotonSubirArchivo({ alumnoId, tipo, etiqueta = "Subir archivo", variant, size, onListo, onError }: Props) {
  const entrada = useRef<HTMLInputElement>(null);
  const subir = useSubirArchivo();

  const alElegir = (archivo: File | undefined) => {
    // Se vacía el campo siempre, así se puede volver a elegir el mismo archivo.
    if (entrada.current) entrada.current.value = "";
    if (!archivo) return;
    const problema = problemaDelArchivo(archivo);
    if (problema) {
      onError(problema);
      return;
    }
    subir.mutate(
      { alumnoId, tipo, archivo },
      {
        onSuccess: () => onListo("Archivo subido correctamente"),
        onError: (error) => onError(error instanceof ApiError ? error.message : "No se pudo subir el archivo"),
      },
    );
  };

  return (
    <>
      <input
        ref={entrada}
        type="file"
        hidden
        accept={ACEPTA_ARCHIVOS}
        data-subir-documento={tipo}
        onChange={(e) => alElegir(e.target.files?.[0])}
      />
      <Button type="button" variant={variant} size={size} disabled={subir.isPending} onClick={() => entrada.current?.click()}>
        <Upload className="mr-1.5" size={12} /> {subir.isPending ? "Subiendo…" : etiqueta}
      </Button>
    </>
  );
}
