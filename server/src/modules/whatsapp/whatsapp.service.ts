import { randomUUID } from "node:crypto";
import { sinAnuncios } from "../../core/eventos";
import type { Publicador, UnitOfWork } from "../../core/ports";
import type { AutomatizacionRepository } from "../automatizaciones/automatizacion.repository";
import type { AlertaRecienAbierta } from "../automatizaciones/automatizacion.eventos";
import type { ConfiguracionRepository } from "../configuraciones/configuracion.repository";
import type { EventosCambios } from "../cambios/cambio.eventos";
import type { DestinosDeAviso } from "./whatsapp.destinos";
import type { EnvioWhatsapp, ReglaDeFamilia } from "./whatsapp.entity";
import type { Mensajero } from "./whatsapp.mensajero";
import { decidirAvisoInicial, parametrosDePlantilla, plantillaPara, proximoMomentoPermitido, telefonoParaMeta } from "./whatsapp.reglas";
import type { EnvioWhatsappRepository } from "./whatsapp.repository";

const REGLAS_DE_FAMILIA: ReglaDeFamilia[] = ["deuda_cuotas", "inasistencias_seguidas"];
const esReglaDeFamilia = (regla: string): regla is ReglaDeFamilia => (REGLAS_DE_FAMILIA as string[]).includes(regla);

export class WhatsappService {
  constructor(
    private readonly envios: EnvioWhatsappRepository,
    private readonly automatizaciones: AutomatizacionRepository,
    private readonly configuracion: ConfiguracionRepository,
    private readonly destinos: DestinosDeAviso,
    readonly mensajero: Mensajero, // lo usa el enviador (Task 5)
    readonly unitOfWork: UnitOfWork, // lo usa el enviador (Task 5)
    private readonly anuncios: Publicador<EventosCambios> = sinAnuncios(),
  ) {}

  // Deja en el buzón de salida el aviso inicial de cada alerta recién abierta que corresponda. Corre DENTRO de la transacción que
  // abre la alerta (si algo falla, la alerta tampoco se abre) y no toma ningún bloqueo de regla. El momento de referencia de cada
  // alerta es el de la revisión que la abrió (`abiertaEn`).
  async encolarAvisos(alertas: AlertaRecienAbierta[], tx: unknown): Promise<void> {
    const conf = await this.configuracion.obtener(tx);
    const franja = { horaDesde: conf.whatsappHoraDesde, horaHasta: conf.whatsappHoraHasta };
    for (const alerta of alertas) {
      if (!esReglaDeFamilia(alerta.regla) || alerta.alumnoId === null) continue;
      const config = await this.automatizaciones.obtenerConfig(alerta.regla, tx);
      const ultimoEnvioDelCaso = await this.envios.ultimoEnvioDelCaso(alerta.regla, alerta.alumnoId, alerta.cursoId, tx);
      const decision = decidirAvisoInicial({ config, abiertaEn: alerta.abiertaEn, activadoDesde: conf.whatsappActivadoDesde, ultimoEnvioDelCaso, ahora: alerta.abiertaEn });
      if (!decision.crear) continue;

      const destino = await this.destinos.destinoDe(alerta.alumnoId, alerta.cursoId, tx);
      const telefono = telefonoParaMeta(destino?.telefono ?? null);
      const base = { id: randomUUID(), alertaId: alerta.id, numero: 0, regla: alerta.regla, alumnoId: alerta.alumnoId, padreId: destino?.padreId ?? null, intentos: 0, mensajeIdMeta: null, creadoEn: alerta.abiertaEn, enviadoEn: null };
      const plantilla = plantillaPara(alerta.regla, 0);
      const envio: EnvioWhatsapp =
        destino && telefono
          ? { ...base, telefono, plantilla, parametros: parametrosDePlantilla({ regla: alerta.regla, responsable: destino.responsable, alumno: destino.alumno, nivel: alerta.nivel, curso: destino.curso }), estado: "pendiente", proximoIntentoEn: proximoMomentoPermitido(alerta.abiertaEn, franja), detalle: null }
          : { ...base, telefono: null, plantilla, parametros: [], estado: "sin-telefono", proximoIntentoEn: alerta.abiertaEn, detalle: destino ? "El responsable no tiene un celular válido cargado" : "El alumno no tiene responsable" };
      if (await this.envios.crearSiNoExiste(envio, tx)) {
        await this.anuncios.publicar("datos.cambiaron", { dato: "whatsapp", accion: "estado", ids: {} }, tx);
      }
    }
  }
}
