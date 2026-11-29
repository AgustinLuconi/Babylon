// "Responsable de sí mismo" es para que el alumno tenga su propio acceso al sistema. La opción se ofrece mientras la fecha de
// nacimiento no esté cargada (`null`: se pedirá al elegirla) o cuando el alumno tiene 18 años o más; a un menor no. Nunca
// depende del curso ni de su nivel: la edad no limita a qué curso entra un alumno.
export function puedeSerPropio(edad: number | null): boolean {
  return edad === null || edad >= 18;
}
