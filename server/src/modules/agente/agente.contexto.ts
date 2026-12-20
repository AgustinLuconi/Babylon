import type { Rol } from "../../core/ports";

export type CanalAgente = "web" | "whatsapp" | "telegram";

// Un alumno tal como lo ve el modelo: una clave corta ("a1") y el nombre de pila. El id real nunca sale del servidor.
export interface AlumnoConClave {
  clave: string;
  id: string;
  nombreDePila: string;
}

// Quién pregunta. Lo arma el código desde la sesión (web) o el teléfono (WhatsApp, Fase 4), nunca el modelo: ninguna
// herramienta recibe un id de padre, profesor o cuenta como argumento.
export interface ContextoDelAgente {
  canal: CanalAgente;
  rol: Rol;
  usuarioId: string | null;
  padreId?: string;
  profesorId?: string;
  // La conversación en curso (la pone AgenteService): las propuestas del asistente quedan atadas a ella para la auditoría.
  conversacionId?: string;
  // El mensaje de la persona en esta pregunta (lo pone AgenteService): lo dictado (motivos, textos, notas) tiene que salir de acá.
  pregunta?: string;
  // Lo que la persona escribió en esta conversación: la pregunta actual primero y luego sus mensajes anteriores (solo los suyos, hasta 6).
  // Sirve para nombres y desempates; los textos dictados se siguen controlando contra la pregunta actual solamente.
  preguntasRecientes?: string[];
  // Las únicas claves que el modelo puede usar: para un responsable, sus alumnos; para el instituto, los que encontró
  // `buscar_alumno` en esta conversación.
  alumnos: AlumnoConClave[];
}

export function nombreDePila(nombre: string): string {
  return nombre.trim().split(/\s+/)[0] ?? "";
}

// Suma claves para alumnos que todavía no tienen una, siguiendo la numeración (a1, a2…). Un alumno ya conocido conserva la suya.
export function asignarClaves(existentes: AlumnoConClave[], nuevos: { id: string; nombre: string }[]): AlumnoConClave[] {
  const resultado = [...existentes];
  const conocidos = new Set(existentes.map((a) => a.id));
  let siguiente = existentes.reduce((max, a) => Math.max(max, Number(a.clave.slice(1)) || 0), 0) + 1;
  for (const n of nuevos) {
    if (conocidos.has(n.id)) continue;
    conocidos.add(n.id);
    resultado.push({ clave: `a${siguiente++}`, id: n.id, nombreDePila: nombreDePila(n.nombre) });
  }
  return resultado;
}
