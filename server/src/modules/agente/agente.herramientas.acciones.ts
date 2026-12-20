import type { Herramienta } from "./agente.herramientas";
import { textoDelMensajeDictado } from "./agente.formato";

const REDACCION = "Redactá el mensaje listo para enviar, claro y breve, en primera persona de quien lo manda, sin \"avisale que…\". No agregues datos que la persona no dio: ni motivos, ni fechas, ni horas, ni nombres, ni números.";

// Herramientas que PROPONEN una acción (módulo acciones/): no hacen nada. El servidor guarda la propuesta con su resumen, el modelo solo
// recibe «listo» (o el motivo por el que no se pudo) y la persona confirma con un botón. Lo que se ejecuta es exactamente lo que se mostró.

const proponerMensajeAlInstituto: Herramienta = {
  nombre: "proponer_mensaje_al_instituto",
  descripcion: `Prepara un mensaje de la persona para el instituto (Mensajes); se envía recién cuando ella toca Confirmar. ${REDACCION}`,
  roles: ["padre"],
  canales: ["web", "telegram"],
  conAlumno: false,
  esAccion: true,
  parametros: { texto: { type: "string", description: "El mensaje redactado, sin datos nuevos" } },
  // El texto del mensaje no queda en la auditoría (como los textos de las acciones del profesor).
  sinAuditar: ["texto"],
  validar: (args) => (typeof args.texto === "string" && args.texto.trim() !== "" && args.texto.trim().length <= 2000 ? null : "El mensaje tiene que tener entre 1 y 2000 caracteres."),
  async ejecutar(ctx, args, lecturas) {
    if (!lecturas.proponerMensajeAlInstituto || !ctx.usuarioId || !ctx.padreId || ctx.canal === "whatsapp") return { datos: { decir: "Por ahora no puedo preparar mensajes desde acá. Escribile al instituto desde Mensajes en la app." } };
    const redactado = textoDelMensajeDictado(String(args.texto), ctx.pregunta);
    if ("decir" in redactado) return { datos: { decir: redactado.decir } };
    const r = await lecturas.proponerMensajeAlInstituto({ usuarioId: ctx.usuarioId, padreId: ctx.padreId, canal: ctx.canal, conversacionId: ctx.conversacionId ?? null }, redactado.texto);
    // Un tope: nada de acción, y el modelo repite el motivo tal cual.
    if (!r.ok) return { datos: { decir: r.texto } };
    return { datos: { listo: true, decir: "Te dejé el mensaje para que lo confirmes." }, acciones: [r.accion] };
  },
};

export const HERRAMIENTAS_DE_ACCIONES: Herramienta[] = [proponerMensajeAlInstituto];
