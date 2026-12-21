import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/core/lib/apiClient";
import { agenteService } from "../agenteService";

// Lo más largo que se dicta: el servidor rechaza más de 60 s, así que se corta solo ahí.
export const MAX_SEGUNDOS_DE_DICTADO = 60;
// Menos que esto es un toque sin querer: no se manda (Whisper inventa frases con silencio).
const MIN_SEGUNDOS_DE_DICTADO = 1;
// 32 kbps: 60 s entran holgados en 1 MB (Safari graba mp4/AAC y sin tope pesaría bastante más).
const BITS_POR_SEGUNDO = 32_000;
// El primero que el navegador sepa grabar: Chrome y Firefox, Safari y, por último, ogg.
const TIPOS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus"];

const TEXTO_SIN_PERMISO = "Para dictar, permití el micrófono en el navegador.";
const TEXTO_NO_SE_ESCUCHO = "No te escuché bien, ¿lo repetís o me lo escribís?";
const TEXTO_ERROR = "No pude entender el audio ahora, escribilo.";

export type EstadoDeLaGrabadora = "inactivo" | "grabando" | "transcribiendo";

// El navegador sabe grabar si tiene micrófono y MediaRecorder; sin eso (o sin https, que el navegador no da el micrófono) no se ofrece.
export const puedeGrabar = (): boolean => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
// Por qué no se puede grabar acá (sin https el navegador no da el micrófono; algunos navegadores no tienen MediaRecorder).
const motivoSinGrabacion = (): string =>
  typeof window !== "undefined" && !window.isSecureContext
    ? "El micrófono solo funciona en una conexión segura (https). Escribí el mensaje, por favor."
    : "Este navegador no permite grabar audio. Probá con Chrome o Firefox, o escribí el mensaje.";
const tipoQueSoporta = (): string | undefined => TIPOS.find((t) => MediaRecorder.isTypeSupported(t));

// Dictado por voz del asistente: graba con MediaRecorder, manda el audio al servidor y entrega el texto con `alTerminar` (va a la caja
// de texto: no se envía solo). Al terminar, descartar o desmontar se apaga el micrófono (desaparece el indicador del navegador).
export function useGrabadora(alTerminar: (texto: string) => void) {
  const [estado, setEstado] = useState<EstadoDeLaGrabadora>("inactivo");
  const [segundos, setSegundos] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const grabador = useRef<MediaRecorder | null>(null);
  const flujo = useRef<MediaStream | null>(null);
  const trozos = useRef<Blob[]>([]);
  const reloj = useRef<ReturnType<typeof setInterval> | null>(null);
  const inicio = useRef(0);
  const descartado = useRef(false);
  const vivo = useRef(true);
  const callback = useRef(alTerminar);
  useEffect(() => {
    callback.current = alTerminar;
  }, [alTerminar]);

  const apagar = useCallback(() => {
    if (reloj.current) clearInterval(reloj.current);
    reloj.current = null;
    flujo.current?.getTracks().forEach((p) => p.stop());
    flujo.current = null;
  }, []);

  const terminarGrabacion = useCallback(
    async (tipo: string, duracion: number) => {
      const audio = new Blob(trozos.current, { type: tipo });
      trozos.current = [];
      if (descartado.current) {
        if (vivo.current) setEstado("inactivo");
        return;
      }
      if (duracion < MIN_SEGUNDOS_DE_DICTADO || audio.size === 0) {
        if (vivo.current) {
          setError(TEXTO_NO_SE_ESCUCHO);
          setEstado("inactivo");
        }
        return;
      }
      try {
        const r = await agenteService.dictar(audio, duracion);
        if (!vivo.current) return;
        if (r.ok) callback.current(r.texto);
        else setError(r.mensaje);
      } catch (e) {
        if (vivo.current) setError(e instanceof ApiError && e.status === 429 ? "Estás pidiendo muchos audios seguidos. Esperá un momento." : TEXTO_ERROR);
      }
      if (vivo.current) setEstado("inactivo");
    },
    [],
  );

  const iniciar = useCallback(async () => {
    if (estado !== "inactivo") return;
    if (!puedeGrabar()) {
      setError(motivoSinGrabacion());
      return;
    }
    setError(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError(TEXTO_SIN_PERMISO);
      return;
    }
    if (!vivo.current) {
      stream.getTracks().forEach((p) => p.stop());
      return;
    }
    const tipo = tipoQueSoporta();
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(stream, { ...(tipo ? { mimeType: tipo } : {}), audioBitsPerSecond: BITS_POR_SEGUNDO });
    } catch {
      stream.getTracks().forEach((p) => p.stop());
      setError(TEXTO_ERROR);
      return;
    }
    flujo.current = stream;
    grabador.current = rec;
    trozos.current = [];
    descartado.current = false;
    inicio.current = Date.now();
    rec.ondataavailable = (e) => {
      if (e.data.size > 0) trozos.current.push(e.data);
    };
    rec.onstop = () => {
      const duracion = Math.round((Date.now() - inicio.current) / 1000);
      apagar();
      grabador.current = null;
      if (vivo.current && !descartado.current) setEstado("transcribiendo");
      void terminarGrabacion(rec.mimeType || tipo || "audio/webm", duracion);
    };
    rec.start();
    setSegundos(0);
    setEstado("grabando");
    reloj.current = setInterval(() => {
      const s = Math.floor((Date.now() - inicio.current) / 1000);
      setSegundos(s);
      if (s >= MAX_SEGUNDOS_DE_DICTADO && rec.state === "recording") rec.stop();
    }, 250);
  }, [estado, apagar, terminarGrabacion]);

  const detener = useCallback(() => {
    if (grabador.current?.state === "recording") grabador.current.stop();
  }, []);

  const descartar = useCallback(() => {
    descartado.current = true;
    if (grabador.current?.state === "recording") grabador.current.stop();
    else apagar();
    setError(null);
  }, [apagar]);

  // Al desmontar (o cerrar sesión) no queda el micrófono prendido ni nada por mandar.
  useEffect(() => {
    vivo.current = true;
    return () => {
      vivo.current = false;
      descartado.current = true;
      if (grabador.current?.state === "recording") grabador.current.stop();
      apagar();
    };
  }, [apagar]);

  return { estado, segundos, error, limpiarError: () => setError(null), iniciar, detener, descartar };
}
