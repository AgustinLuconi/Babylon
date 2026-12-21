import type { TipoDelInstituto } from "./agente.acciones.instituto";
import type { Herramienta } from "./agente.herramientas";
import { saleDeLaPregunta, textoDelMensajeDictado } from "./agente.formato";

// Las herramientas de secretaría y administración que PROPONEN una acción (tanda A3): no hacen nada. Traen solo lo que dijo la persona,
// como texto; el servidor resuelve alumnos, cuotas, fichas y cursos, arma el resumen (los montos salen del sistema) y la persona confirma
// con un botón. Cortas a propósito: cada palabra viaja en cada pedido. Todos los parámetros son obligatorios: "" = no lo dijo.

const MAX = 1500;

// Lo dictado tiene que salir del mensaje de la persona (el modelo no lo inventa). Devuelve lo que hay que preguntar, o null si está bien.
type Control = (pedido: Record<string, string>, pregunta: string) => string | null;
const textoDe = (campo: string, falta: string): Control => (p, q) => (saleDeLaPregunta(p[campo] ?? "", q) ? null : falta);

function propuesta(nombre: string, tipo: TipoDelInstituto, descripcion: string, parametros: Herramienta["parametros"], sinAuditar: string[], control?: Control): Herramienta {
  const claves = Object.keys(parametros as Record<string, unknown>);
  return {
    nombre,
    descripcion,
    roles: ["admin", "secretario"],
    canales: ["web", "telegram"],
    conAlumno: false,
    esAccion: true,
    sinAuditar,
    parametros,
    validar: (args) => (claves.every((k) => args[k] === undefined || (typeof args[k] === "string" && (args[k] as string).length <= MAX)) ? null : `Los parámetros son texto de hasta ${MAX} letras.`),
    async ejecutar(ctx, args, lecturas) {
      if (!lecturas.proponerDelInstituto || !ctx.usuarioId || (ctx.rol !== "admin" && ctx.rol !== "secretario") || ctx.canal === "whatsapp") return { datos: { decir: "Por ahora no puedo preparar eso desde acá. Hacelo desde la app." } };
      const pedido = Object.fromEntries(claves.map((k) => [k, typeof args[k] === "string" ? (args[k] as string) : ""]));
      // Sin pregunta (un script que arma el contexto a mano) no hay contra qué comparar; AgenteService siempre la pone.
      if (control && ctx.pregunta !== undefined) {
        const falta = control(pedido, ctx.pregunta);
        if (falta) return { datos: { decir: falta } };
      }
      // El mensaje lo redacta el modelo; si suma datos que la persona no dijo, sale el respaldo sin modelo (o se pregunta).
      if (tipo === "mensaje_familia" && pedido.texto) {
        const redactado = textoDelMensajeDictado(pedido.texto, ctx.pregunta);
        if ("decir" in redactado) return { datos: { decir: redactado.decir } };
        pedido.texto = redactado.texto;
      }
      const r = await lecturas.proponerDelInstituto(
        { usuarioId: ctx.usuarioId, rol: ctx.rol, canal: ctx.canal, conversacionId: ctx.conversacionId ?? null, escrito: ctx.preguntasRecientes ?? (ctx.pregunta !== undefined ? [ctx.pregunta] : undefined), claves: ctx.alumnos.map((a) => ({ clave: a.clave, id: a.id })) },
        tipo,
        pedido,
      );
      // Algo ambiguo, inexistente o rechazado por una regla: nada de acción, y el modelo repite la pregunta o el motivo tal cual.
      if (!r.ok) return { datos: { decir: r.texto } };
      return { datos: { listo: true }, acciones: [r.accion] };
    },
  };
}

const ALUMNO = { type: "string", description: "Nombre o clave (a1)" };

// El nombre y el apellido del alumno nuevo se controlan dentro de la inscripción (contra lo escrito en los últimos mensajes y después de
// resolver responsable, curso y vínculo, para preguntar en ese orden).

export const HERRAMIENTAS_DE_ACCIONES_DEL_INSTITUTO: Herramienta[] = [
  propuesta("proponer_cobro", "cobro", "Prepara registrar un cobro de cuotas. Los montos los pone el sistema.", {
    cobro: { type: "string", description: "\"Alumno: meses; Alumno: meses\" (ej. \"Tomás: octubre, noviembre; Luna: todas\")" },
    medio: { type: "string", description: "efectivo, transferencia, mercadopago u otro (\"\" si no dijo)" },
  }, ["cobro"]),
  propuesta("proponer_mensaje_familia", "mensaje_familia", "Prepara un mensaje del instituto a la familia de un alumno (o a un responsable). Redactá el mensaje listo para enviar, claro y breve, en primera persona del instituto, sin \"avisale que…\". No agregues datos que la persona no dio: ni motivos, ni fechas, ni horas, ni nombres, ni números.", {
    para: { type: "string", description: "Alumno (nombre o clave) o responsable" },
    texto: { type: "string", description: "El mensaje redactado, sin datos nuevos" },
  }, ["para", "texto"]),
  propuesta("proponer_observacion_instituto", "observacion", "Prepara una observación sobre un alumno, con el texto tal cual.", {
    alumno: ALUMNO,
    categoria: { type: "string", description: "académica, comportamiento, felicitación o administrativa (\"\" si no dijo)" },
    texto: { type: "string", description: "Texto tal cual" },
  }, ["alumno", "texto"], textoDe("texto", "¿Qué querés que diga la observación?")),
  propuesta("proponer_inscripcion", "inscripcion", "Prepara inscribir a un alumno nuevo con un responsable que ya existe.", {
    nombre: { type: "string", description: "Nombre del alumno" },
    apellido: { type: "string", description: "Apellido del alumno" },
    curso: { type: "string", description: "Curso (\"\" si no dijo)" },
    responsable: { type: "string", description: "Nombre del responsable existente" },
    vinculo: { type: "string", description: "padre, madre o tutor (\"\" si no dijo)" },
  }, ["nombre", "apellido", "responsable"]),
];

// Crear cuenta asistida: no prepara nada. Abre en la web el formulario de «Sin cuenta» de esa persona; la contraseña y el email nunca pasan
// por el chat. Solo el administrador y solo en la web (por Telegram dice dónde se hace).
export const TEXTO_CUENTA_POR_TELEGRAM = "Las cuentas se crean desde la web: Usuarios → Sin cuenta.";
export const TEXTO_FORMULARIO_ABIERTO = "Te abrí el formulario para crear la cuenta: cargá la contraseña y guardá.";

export const abrirCrearCuenta: Herramienta = {
  nombre: "abrir_crear_cuenta",
  descripcion: "Abre el formulario para crear la cuenta de un responsable o profesor que todavía no la tiene.",
  roles: ["admin"],
  canales: ["web", "telegram"],
  conAlumno: false,
  esAccion: true,
  sinAuditar: ["persona"],
  parametros: { persona: { type: "string", description: "Nombre de la persona o de su alumno" } },
  validar: (args) => (typeof args.persona === "string" && args.persona.trim().length >= 2 && args.persona.length <= 80 ? null : "Indicá el nombre de la persona."),
  async ejecutar(ctx, args, lecturas) {
    if (ctx.canal !== "web") return { datos: { decir: TEXTO_CUENTA_POR_TELEGRAM } };
    if (!lecturas.abrirCrearCuenta) return { datos: { decir: "Por ahora no puedo hacer eso desde acá. Hacelo desde Usuarios → Sin cuenta." } };
    const r = await lecturas.abrirCrearCuenta(String(args.persona), ctx.alumnos.map((a) => ({ clave: a.clave, id: a.id })));
    if (!r.ok) return { datos: { decir: r.texto } };
    return { datos: { listo: true }, acciones: [{ type: "crear_cuenta", clave: r.clave }] };
  },
};
