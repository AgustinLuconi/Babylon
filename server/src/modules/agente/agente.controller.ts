import type { Request, Response } from "express";
import type { PadreService } from "../padres/padre.service";
import { ValidationError } from "../../core/errors";
import type { ProfesorService } from "../profesores/profesor.service";
import { MAX_BYTES_DE_VOZ, type VozDeTelegram } from "../telegram/telegram.voz";
import { formatoDeAudio } from "./agente.voz";
import { duracionDeAudioSchema, MAX_CARACTERES_DE_MENSAJE, mensajeAlAsistenteSchema } from "./agente.schema";
import type { AgenteService, QuienPregunta } from "./agente.service";

export class AgenteController {
  constructor(
    private readonly agenteService: AgenteService,
    private readonly padreService: PadreService,
    private readonly profesorService: ProfesorService,
    // Dictado por voz: la misma instancia (y los mismos topes) que usa Telegram. Sin Groq responde que todavía no puede escuchar.
    private readonly voz: VozDeTelegram,
  ) {}

  // Quién pregunta sale de la sesión, nunca del cuerpo del pedido ni del modelo.
  private async quien(req: Request): Promise<QuienPregunta> {
    const { sub, rol } = req.auth!;
    const padreId = rol === "padre" ? (await this.padreService.buscarPorUsuarioId(sub)).id : undefined;
    const profesorId = rol === "profesor" ? (await this.profesorService.buscarPorUsuarioId(sub)).id : undefined;
    return { canal: "web", rol, usuarioId: sub, ...(padreId ? { padreId } : {}), ...(profesorId ? { profesorId } : {}) };
  }

  chat = async (req: Request, res: Response) => {
    const entrada = mensajeAlAsistenteSchema.parse(req.body);
    res.status(200).json(await this.agenteService.conversar(await this.quien(req), entrada));
  };

  // Dictado: el navegador manda el audio crudo (cuerpo binario, `?duracion=` en segundos) y vuelve el texto para la caja del mensaje.
  // No se envía solo ni se guarda nada: ni el audio ni el texto. Un problema de la persona (audio dudoso, tope diario, sin Groq) es un
  // 200 con `ok: false` y un texto amable, igual que en Telegram.
  dictar = async (req: Request, res: Response) => {
    const duracion = duracionDeAudioSchema.safeParse(req.query.duracion);
    if (!duracion.success) throw new ValidationError("Falta la duración del audio.");
    const formato = formatoDeAudio(req.headers["content-type"]);
    if (!formato) throw new ValidationError("Ese formato de audio no lo puedo escuchar.");
    const audio = Buffer.isBuffer(req.body) ? req.body : null;
    if (!audio || audio.length === 0) throw new ValidationError("No llegó ningún audio.");
    if (audio.length > MAX_BYTES_DE_VOZ) {
      res.status(200).json({ ok: false, mensaje: "Ese audio es muy pesado. Probá con uno más corto o escribí el mensaje." });
      return;
    }
    const r = await this.voz.transcribir(req.auth!.sub, new Uint8Array(audio), duracion.data, new Date(), formato);
    if (r.ok && r.texto.length > MAX_CARACTERES_DE_MENSAJE) {
      res.status(200).json({ ok: false, mensaje: "Ese audio es muy largo. Dictá algo más corto o escribí el mensaje." });
      return;
    }
    res.status(200).json(r);
  };

  // Al abrir el panel: la última conversación de la cuenta (o null).
  ultima = async (req: Request, res: Response) => {
    res.status(200).json(await this.agenteService.ultimaConversacion(await this.quien(req)));
  };

  nueva = async (req: Request, res: Response) => {
    res.status(200).json(await this.agenteService.iniciarConversacion(await this.quien(req)));
  };
}
