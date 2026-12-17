import type { ConexionDeAviso, DestinoDeAviso } from "./telegram.avisos.entity";

// Lo que los avisos necesitan saber de otros módulos (alumnos, responsables, cuentas, alertas, notas). Es una lectura cruzada, como
// `reportes/` y `whatsapp.destinos`: telegram/ no depende de los repositorios de los demás módulos.
export interface DestinosDeTelegram {
  destinoDe(alumnoId: string, cursoId: string | null, tx?: unknown): Promise<DestinoDeAviso | null>;
  // Meses (1 a 12) y año de las cuotas vencidas del alumno, de la más vieja a la más nueva. Sin montos.
  mesesVencidos(alumnoId: string, tx?: unknown): Promise<{ mes: number; anio: number }[]>;
  // La conexión de Telegram de una cuenta y si hoy puede recibir avisos de familia; null si no tiene Telegram conectado.
  conexionDe(usuarioId: string, tx?: unknown): Promise<ConexionDeAviso | null>;
  // null si la alerta no existe.
  estadoDeAlerta(alertaId: string, tx?: unknown): Promise<{ abierta: boolean; nivel: number; cursoId: string | null } | null>;
  // De esos alumnos (o de todos), los que tienen una nota cargada en la evaluación, solo si la evaluación está publicada.
  alumnosConNotaPublicada(evaluacionId: string, alumnoIds: string[] | null, tx?: unknown): Promise<string[]>;
}
