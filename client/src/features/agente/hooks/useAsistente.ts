import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError } from "@/core/lib/apiClient";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { agenteService } from "../agenteService";
import { idsDeTutorialesDelRol } from "@/features/tutoriales/catalogo";
import { rutaPermitida } from "../rutasPermitidas";
import type { MensajeDelAsistente } from "../types";

const TEXTO_MUY_SEGUIDO = "Estás preguntando muy seguido. Esperá unos minutos y probá de nuevo.";
const TEXTO_ERROR = "No pude responder en este momento. Probá de nuevo en un rato.";

// La conversación con el asistente: el hilo, el id que sigue el servidor y qué hacer con las acciones que vuelven. Vive en el
// layout, así sobrevive al cambio de pantalla; al volver a entrar se retoma la última conversación de la cuenta (la guarda el
// servidor) y "Nueva conversación" abre una nueva también allá.
export function useAsistente(alNavegar?: () => void, alMostrarTutorial?: (id: string) => void) {
  const navigate = useNavigate();
  const { usuario } = useAuth();
  const [mensajes, setMensajes] = useState<MensajeDelAsistente[]>([]);
  const conversacionId = useRef<string | undefined>(undefined);
  const siguienteId = useRef(1);
  const agregar = useCallback((autor: MensajeDelAsistente["autor"], texto: string, error = false) => {
    setMensajes((actuales) => [...actuales, { id: siguienteId.current++, autor, texto, ...(error ? { error: true } : {}) }]);
  }, []);

  // La última conversación, una sola vez por sesión y cuenta: si el usuario ya empezó a escribir, no se le pisa nada.
  const ultima = useQuery({
    queryKey: ["asistente", "ultima", usuario?.id, usuario?.rol],
    queryFn: () => agenteService.ultimaConversacion(),
    enabled: !!usuario,
    staleTime: Infinity,
    gcTime: 0,
    meta: { segundoPlano: true },
  });
  const cargada = useRef(false);
  useEffect(() => {
    if (cargada.current || !ultima.isSuccess) return;
    cargada.current = true;
    const c = ultima.data;
    if (!c || conversacionId.current || siguienteId.current > 1) return;
    conversacionId.current = c.conversacionId;
    setMensajes(c.mensajes.map((m) => ({ id: siguienteId.current++, autor: m.autor, texto: m.texto })));
  }, [ultima.isSuccess, ultima.data]);

  const preguntar = useMutation({
    mutationFn: (texto: string) => agenteService.preguntar(texto, conversacionId.current),
    // Preguntarle al asistente no guarda nada: no cuenta como "algo guardado" para el aviso de versión nueva.
    meta: { segundoPlano: true },
    onSuccess: (r) => {
      conversacionId.current = r.conversacionId;
      agregar("asistente", r.respuesta);
      // La ruta viene de un modelo: solo se navega a una que está en la lista del rol, y pasa por la protección de cambios sin guardar.
      const accion = r.acciones.at(-1);
      if (accion?.type === "navigate" && usuario && rutaPermitida(usuario.rol, accion.path)) {
        void navigate(accion.path);
        alNavegar?.();
      } else if (accion?.type === "tutorial" && usuario && idsDeTutorialesDelRol(usuario.rol).includes(accion.id)) {
        // Igual que con las rutas: el id viene de un modelo y solo vale si es uno de los tutoriales de este rol.
        alMostrarTutorial?.(accion.id);
      }
    },
    onError: (error) => agregar("asistente", error instanceof ApiError && error.status === 429 ? TEXTO_MUY_SEGUIDO : TEXTO_ERROR, true),
  });

  const enviar = (texto: string) => {
    const limpio = texto.trim();
    if (!limpio || preguntar.isPending) return false;
    agregar("usuario", limpio);
    preguntar.mutate(limpio);
    return true;
  };

  const nuevaConversacion = () => {
    if (preguntar.isPending) return;
    conversacionId.current = undefined;
    setMensajes([]);
    // También en el servidor: si no, al volver a entrar reaparecería la conversación anterior.
    void agenteService.nuevaConversacion().then(
      (c) => {
        if (!conversacionId.current) conversacionId.current = c.conversacionId;
      },
      () => undefined,
    );
  };

  return { mensajes, enviar, nuevaConversacion, pensando: preguntar.isPending };
}
