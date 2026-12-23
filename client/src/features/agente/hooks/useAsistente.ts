import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ApiError } from "@/core/lib/apiClient";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { agenteService } from "../agenteService";
import { idsDeTutorialesDelRol } from "@/features/tutoriales/catalogo";
import { esClaveDeCuenta, rutaDeCrearCuenta, rutaPermitida } from "../rutasPermitidas";
import type { MensajeDelAsistente, PropuestaDelAsistente } from "../types";

const TEXTO_MUY_SEGUIDO = "Estás preguntando muy seguido. Esperá unos minutos y probá de nuevo.";
const TEXTO_ERROR = "No pude responder en este momento. Probá de nuevo en un rato.";
const TEXTO_ERROR_DE_ACCION = "No pude hacerlo en este momento. Probá de nuevo desde la app.";

// La conversación con el asistente: el hilo, el id que sigue el servidor y qué hacer con las acciones que vuelven. Vive en el
// layout, así sobrevive al cambio de pantalla; al volver a entrar se retoma la última conversación de la cuenta (la guarda el
// servidor) y "Nueva conversación" abre una nueva también allá.
export function useAsistente(alNavegar?: () => void, alMostrarTutorial?: (id: string) => void) {
  const navigate = useNavigate();
  const { usuario } = useAuth();
  const queryClient = useQueryClient();
  const [mensajes, setMensajes] = useState<MensajeDelAsistente[]>([]);
  const conversacionId = useRef<string | undefined>(undefined);
  const siguienteId = useRef(1);
  // La creación de "Nueva conversación" que todavía puede estar en camino: una pregunta la espera para salir con su id.
  const creando = useRef<Promise<void> | null>(null);
  const agregar = useCallback((autor: MensajeDelAsistente["autor"], texto: string, error = false, propuesta?: PropuestaDelAsistente) => {
    setMensajes((actuales) => [...actuales, { id: siguienteId.current++, autor, texto, ...(error ? { error: true } : {}), ...(propuesta ? { propuesta } : {}) }]);
  }, []);
  const actualizarPropuesta = useCallback((id: string, cambios: Partial<PropuestaDelAsistente>) => {
    setMensajes((actuales) => actuales.map((m) => (m.propuesta?.id === id ? { ...m, propuesta: { ...m.propuesta, ...cambios } } : m)));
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

  // Una acción que quedó por confirmar (se recarga la pantalla, se cierra el panel…): se vuelve a mostrar, una sola vez por sesión.
  const pendiente = useQuery({
    queryKey: ["asistente", "pendiente", usuario?.id, usuario?.rol],
    queryFn: () => agenteService.propuestaPendiente(),
    enabled: !!usuario && ultima.isSuccess,
    staleTime: Infinity,
    gcTime: 0,
    meta: { segundoPlano: true },
  });
  const pendienteMostrada = useRef(false);
  useEffect(() => {
    if (pendienteMostrada.current || !pendiente.isSuccess) return;
    pendienteMostrada.current = true;
    const p = pendiente.data;
    if (!p || p.estado !== "pendiente") return;
    setMensajes((actuales) => {
      if (actuales.some((m) => m.propuesta?.id === p.id)) return actuales;
      return [...actuales, { id: siguienteId.current++, autor: "asistente", texto: "Tenés algo para confirmar:", propuesta: { id: p.id, resumen: p.resumen, venceEn: p.venceEn, estado: "pendiente" } }];
    });
  }, [pendiente.isSuccess, pendiente.data]);

  // Una propuesta que no se confirmó a tiempo deja de ofrecer los botones (el servidor la rechazaría igual).
  useEffect(() => {
    const vencimientos = mensajes.flatMap((m) => (m.propuesta?.estado === "pendiente" ? [m.propuesta] : []));
    const timers = vencimientos.map((p) => setTimeout(() => actualizarPropuesta(p.id, { estado: "vencida" }), Math.max(0, new Date(p.venceEn).getTime() - Date.now())));
    return () => timers.forEach(clearTimeout);
  }, [mensajes, actualizarPropuesta]);

  // Confirmar es un guardado de verdad (cuenta para el aviso de versión nueva); cancelar no.
  const confirmar = useMutation({
    mutationFn: (id: string) => agenteService.confirmarPropuesta(id),
    onSuccess: (r, id) => {
      actualizarPropuesta(id, { estado: r.estado, texto: r.texto });
      // Lo que se hizo (un mensaje al instituto) aparece en Mensajes sin recargar.
      if (r.estado === "confirmada") {
        void queryClient.invalidateQueries({ queryKey: ["chats"] });
        void queryClient.invalidateQueries({ queryKey: ["mensajes"] });
      }
    },
    onError: (_error, id) => actualizarPropuesta(id, { estado: "fallida", texto: TEXTO_ERROR_DE_ACCION }),
  });
  const cancelar = useMutation({
    mutationFn: (id: string) => agenteService.cancelarPropuesta(id),
    meta: { segundoPlano: true },
    onSuccess: (r, id) => actualizarPropuesta(id, { estado: r.estado, texto: r.texto }),
    onError: (_error, id) => actualizarPropuesta(id, { estado: "fallida", texto: TEXTO_ERROR_DE_ACCION }),
  });

  const preguntar = useMutation({
    mutationFn: async (texto: string) => {
      await creando.current;
      return agenteService.preguntar(texto, conversacionId.current);
    },
    // Preguntarle al asistente no guarda nada: no cuenta como "algo guardado" para el aviso de versión nueva.
    meta: { segundoPlano: true },
    onSuccess: (r) => {
      conversacionId.current = r.conversacionId;
      // La propuesta tiene prioridad sobre cualquier otra acción: se dibuja con Confirmar / Cancelar y no se navega.
      const accion = r.acciones.find((a) => a.type === "propuesta") ?? r.acciones.at(-1);
      agregar("asistente", r.respuesta, false, accion?.type === "propuesta" ? { id: accion.id, resumen: accion.resumen, venceEn: accion.venceEn, estado: "pendiente" } : undefined);
      // La ruta viene de un modelo: solo se navega a una que está en la lista del rol, y pasa por la protección de cambios sin guardar.
      if (accion?.type === "navigate" && usuario && rutaPermitida(usuario.rol, accion.path)) {
        void navigate(accion.path);
        alNavegar?.();
      } else if (accion?.type === "crear_cuenta" && usuario?.rol === "admin" && esClaveDeCuenta(accion.clave)) {
        // Solo el administrador y solo una ficha con la forma de siempre; pasa por la protección de cambios sin guardar.
        void navigate(rutaDeCrearCuenta(accion.clave));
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
    // Si la creación falla, la pregunta sale sin id. Con dos seguidas vale la última: la respuesta de la anterior se ignora.
    const creacion: Promise<void> = agenteService.nuevaConversacion().then(
      (c) => {
        if (creando.current === creacion) conversacionId.current = c.conversacionId;
      },
      () => undefined,
    );
    creando.current = creacion;
  };

  return {
    mensajes,
    enviar,
    nuevaConversacion,
    pensando: preguntar.isPending,
    confirmarPropuesta: (id: string) => confirmar.mutate(id),
    cancelarPropuesta: (id: string) => cancelar.mutate(id),
    resolviendoPropuesta: confirmar.isPending || cancelar.isPending,
  };
}
