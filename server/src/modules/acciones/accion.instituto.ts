import { z } from "zod";
import type { Rol } from "../../core/ports";
import type { AlumnoService } from "../alumnos/alumno.service";
import { nuevoAlumnoSchema } from "../alumnos/alumno.schema";
import type { ChatService } from "../chats/chat.service";
import type { CicloService } from "../ciclos/ciclo.service";
import type { CuotaService } from "../cuotas/cuota.service";
import type { CursoService } from "../cursos/curso.service";
import { crearObservacionSchema } from "../observaciones/observacion.schema";
import { CATEGORIAS_PREDEFINIDAS } from "../observaciones/observacion.entity";
import type { ObservacionService } from "../observaciones/observacion.service";
import type { PadreService } from "../padres/padre.service";
import { MAX_MENSAJES_A_FAMILIAS_POR_HORA, huellaDeCuota, pesos } from "./accion.instituto.reglas";
import type { DefinicionDeAccion } from "./accion.tipos";

// Las acciones de secretaría y administración (tanda A3): cada una llama al caso de uso de siempre con la cuenta que confirma.
// Todo lo que se ejecuta está en `datos` (ids y textos mostrados al proponer); `reverificar` comprueba que nada de eso cambió.

export const TIPO_COBRO = "cobro";
export const TIPO_MENSAJE_FAMILIA = "mensaje_familia";
export const TIPO_OBSERVACION_INSTITUTO = "observacion_instituto";
export const TIPO_INSCRIPCION = "inscripcion";

const id = z.string().min(1);
export const datosDeCobroSchema = z
  .object({ cuotaIds: z.array(id).min(1).max(24), metodo: z.enum(["efectivo", "transferencia", "mercadopago", "otro"]), antes: z.record(z.string(), z.string()) })
  .strict();
export const datosDeMensajeAFamiliaSchema = z.object({ padreId: id, texto: z.string().min(1).max(2000) }).strict();
export const datosDeObservacionDelInstitutoSchema = z.object({ alumnoId: id, categoria: id, texto: z.string().min(1).max(1000) }).strict();
export const datosDeInscripcionSchema = z
  .object({ nombre: id, apellido: id, cursoId: id, cursoNombre: id, padreId: id, vinculo: z.enum(["padre", "madre", "tutor"]) })
  .strict();

export interface ServiciosDeAccionesDelInstituto {
  cuotaService: Pick<CuotaService, "listarTodas" | "registrarPago">;
  chatService: Pick<ChatService, "iniciarConversacion" | "enviarMensaje">;
  padreService: Pick<PadreService, "listarPadres">;
  alumnoService: Pick<AlumnoService, "buscarPorId" | "listarPorPadre" | "inscribirAlumno">;
  observacionService: Pick<ObservacionService, "crearObservacion">;
  cursoService: Pick<CursoService, "buscarConHorarios">;
  cicloService: Pick<CicloService, "buscarActivo">;
}

const ROLES: Rol[] = ["admin", "secretario"];
const base = { roles: ROLES, canales: ["web" as const, "telegram" as const] };
const NO_VALE = "La propuesta no es válida";

export function accionesDelInstituto(s: ServiciosDeAccionesDelInstituto): DefinicionDeAccion[] {
  // Ejecutar una acción con datos que no pasan el esquema es una propuesta mal armada: reverificar la frena antes.
  const conDatos = <T>(esquema: z.ZodType<T>, reverificar: (datos: T) => Promise<string | null>): DefinicionDeAccion["reverificar"] =>
    async (p) => {
      const datos = esquema.safeParse(p.datos);
      if (!datos.success) return NO_VALE;
      try {
        return await reverificar(datos.data);
      } catch {
        return "Mientras tanto cambió algo";
      }
    };

  const cobro: DefinicionDeAccion = {
    tipo: TIPO_COBRO,
    ...base,
    // Cada cuota sigue impaga y con el mismo monto que se mostró.
    reverificar: conDatos(datosDeCobroSchema, async (d) => {
      const actuales = new Map((await s.cuotaService.listarTodas()).map((c) => [c.id, c]));
      for (const cuotaId of d.cuotaIds) {
        const c = actuales.get(cuotaId);
        if (!c) return "Una de las cuotas ya no existe";
        if (c.estado === "pagada") return "Una de las cuotas ya está pagada";
        if (huellaDeCuota(c) !== d.antes[cuotaId]) return "Una de las cuotas cambió";
      }
      return null;
    }),
    async ejecutar(p) {
      const d = datosDeCobroSchema.parse(p.datos);
      const pagos = await s.cuotaService.registrarPago({ cuotaIds: d.cuotaIds, metodo: d.metodo, registradoPor: p.usuarioId });
      const total = pagos.reduce((suma, x) => suma + x.monto, 0);
      return `Listo: cobro registrado (${pagos.length} ${pagos.length === 1 ? "cuota" : "cuotas"}, total ${pesos(total)}).`;
    },
  };

  const mensajeAFamilia: DefinicionDeAccion = {
    tipo: TIPO_MENSAJE_FAMILIA,
    ...base,
    topePorHora: { maximo: MAX_MENSAJES_A_FAMILIAS_POR_HORA, texto: "Ya mandaste muchos mensajes a familias en la última hora. Seguí desde Mensajes en la app." },
    reverificar: conDatos(datosDeMensajeAFamiliaSchema, async (d) => ((await s.padreService.listarPadres()).some((x) => x.id === d.padreId) ? null : "La ficha del responsable ya no existe")),
    async ejecutar(p) {
      const d = datosDeMensajeAFamiliaSchema.parse(p.datos);
      const chat = await s.chatService.iniciarConversacion(d.padreId);
      await s.chatService.enviarMensaje(chat.id, d.texto, p.usuarioId, p.rol === "admin" ? "admin" : "secretario");
      return "Listo: mensaje enviado.";
    },
  };

  const observacion: DefinicionDeAccion = {
    tipo: TIPO_OBSERVACION_INSTITUTO,
    ...base,
    reverificar: conDatos(datosDeObservacionDelInstitutoSchema, async (d) => {
      const alumno = await s.alumnoService.buscarPorId(d.alumnoId);
      if (!alumno || alumno.estado !== "activo") return "El alumno ya no está activo";
      return (CATEGORIAS_PREDEFINIDAS as string[]).includes(d.categoria) ? null : "La categoría no es válida";
    }),
    async ejecutar(p) {
      const d = datosDeObservacionDelInstitutoSchema.parse(p.datos);
      await s.observacionService.crearObservacion(crearObservacionSchema.parse({ alumnoId: d.alumnoId, texto: d.texto, categoria: d.categoria }), p.usuarioId, p.rol);
      return "Listo: observación guardada. La familia la ve y recibe el aviso.";
    },
  };

  const inscripcion: DefinicionDeAccion = {
    tipo: TIPO_INSCRIPCION,
    ...base,
    // El curso sigue en el ciclo activo, la ficha existe y el responsable no tiene ya un alumno activo con ese nombre.
    reverificar: conDatos(datosDeInscripcionSchema, async (d) => {
      const [curso, activo] = [await s.cursoService.buscarConHorarios(d.cursoId), await s.cicloService.buscarActivo()];
      if (!curso || curso.curso.cicloId !== activo.id || curso.curso.estado !== "activo") return "El curso ya no está disponible en el ciclo activo";
      if (!(await s.padreService.listarPadres()).some((x) => x.id === d.padreId)) return "La ficha del responsable ya no existe";
      const clave = `${d.nombre} ${d.apellido}`.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
      const repetido = (await s.alumnoService.listarPorPadre(d.padreId)).some((a) => a.estado === "activo" && `${a.nombre} ${a.apellido}`.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim() === clave);
      return repetido ? "Ese responsable ya tiene un alumno activo con ese nombre" : null;
    }),
    async ejecutar(p) {
      const d = datosDeInscripcionSchema.parse(p.datos);
      await s.alumnoService.inscribirAlumno(nuevoAlumnoSchema.parse({ nombre: d.nombre, apellido: d.apellido, cursoId: d.cursoId, responsable: { tipo: "existente", padreId: d.padreId, vinculo: d.vinculo } }));
      return `Listo: ${d.nombre} quedó inscripto en ${d.cursoNombre}.`;
    },
  };

  return [cobro, mensajeAFamilia, observacion, inscripcion];
}
