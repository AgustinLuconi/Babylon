import type { ReglaId } from "./automatizacion.reconciliar";

// Una alerta que se acaba de abrir (lo que el módulo de WhatsApp necesita para decidir si avisa a la familia).
export interface AlertaRecienAbierta {
  id: string;
  regla: ReglaId;
  alumnoId: string | null;
  cursoId: string | null;
  nivel: number;
  // El momento de la revisión que la abrió.
  abiertaEn: Date;
}

export interface EventosAutomatizaciones {
  // Se publica dentro de la transacción de la revisión, con las alertas que esa pasada abrió (no las que ya estaban abiertas).
  "alertas.abiertas": { alertas: AlertaRecienAbierta[] };
  // Se publica dentro de la transacción cuando el administrador cambia el interruptor o la configuración del aviso por WhatsApp
  // de una regla (o la enciende o apaga): el módulo de WhatsApp cancela los recordatorios que ya no corresponden.
  "alertas.avisoConfigurado": { regla: ReglaId };
  // Se publica dentro de la transacción de la revisión, solo si cambió alguna alerta de esas reglas: los avisos de la
  // campana se sincronizan con esto.
  "alertas.cambiaron": { reglaIds: ReglaId[] };
}
