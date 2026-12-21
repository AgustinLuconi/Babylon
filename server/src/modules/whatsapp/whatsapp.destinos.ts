// Lo que el módulo necesita saber de otros módulos para armar un mensaje: a quién va y si la alerta sigue abierta. Es una
// lectura cruzada (como `reportes/`), así whatsapp/ no depende de los repositorios de alumnos, padres ni automatizaciones.
export interface DestinoDeAviso {
  padreId: string | null;
  // Nombre del responsable (el de su ficha; un adulto que estudia solo es su propio responsable).
  responsable: string;
  // Celular de la ficha tal como está guardado (+549…); null si no tiene.
  telefono: string | null;
  alumno: string;
  // El alumno es su propio responsable (un adulto): el mensaje le habla a él ("a tu nombre", "tu cursada"), no a una familia.
  propio: boolean;
  curso: string | null;
}

export interface DestinosDeAviso {
  destinoDe(alumnoId: string, cursoId: string | null, tx?: unknown): Promise<DestinoDeAviso | null>;
  // null si la alerta no existe.
  estadoDeAlerta(alertaId: string, tx?: unknown): Promise<{ abierta: boolean; nivel: number; cursoId: string | null } | null>;
}
