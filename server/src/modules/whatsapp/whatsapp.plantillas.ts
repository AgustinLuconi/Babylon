import type { PlantillaId } from "./whatsapp.entity";

// Las plantillas de WhatsApp del sistema: única fuente de su texto. Las usa el script que las crea en YCloud
// (`scripts/whatsapp-probar.ts plantillas-crear`), la documentación y las pruebas. Un texto ya aprobado por Meta no se cambia
// acá sin volver a aprobarlo.
//
// Dos variables en todas: {{1}} el nombre del responsable y {{2}} el detalle de cada alumno, que arma `parametrosDelMensaje`
// ("de Tomás Pérez (2 cuotas)", "a tu nombre (2 cuotas)", "de Tomás Pérez en Kids 1 (3 clases seguidas)"…). El texto de la
// plantilla no lleva plurales ni nombres: así sirve igual para un hijo, para varios y para un adulto que estudia por su cuenta.
export const IDIOMA_DE_PLANTILLAS = "es_AR";
export const CATEGORIA_DE_PLANTILLAS = "UTILITY";

export interface DefinicionDePlantilla {
  nombre: PlantillaId;
  texto: string;
  // Valores de muestra para {{1}} y {{2}}: Meta los pide al revisar la plantilla.
  ejemplo: [string, string];
}

export const PLANTILLAS: DefinicionDePlantilla[] = [
  {
    nombre: "babylon_cuotas_vencidas",
    texto: "Hola {{1}}, te escribimos de Babylon Instituto de Inglés. Hay cuotas vencidas sin pagar {{2}}. Si ya las abonaste, ignorá este mensaje. Cualquier duda, respondé por acá.",
    ejemplo: ["Marta", "de Lucía Pérez (1 cuota) y de Tomás Pérez (2 cuotas)"],
  },
  {
    nombre: "babylon_faltas_seguidas",
    texto: "Hola {{1}}, te escribimos de Babylon Instituto de Inglés. Registramos faltas seguidas sin justificar {{2}}. Si hubo un motivo, avisanos respondiendo este mensaje.",
    ejemplo: ["Marta", "de Tomás Pérez en Kids 1 (3 clases seguidas)"],
  },
  {
    nombre: "babylon_cuotas_vencidas_recordatorio",
    texto: "Hola {{1}}, te recordamos que en Babylon Instituto de Inglés siguen sin pagar cuotas vencidas {{2}}. Si ya las abonaste, ignorá este mensaje. Cualquier duda, respondé por acá.",
    ejemplo: ["Juan", "a tu nombre (2 cuotas)"],
  },
  {
    nombre: "babylon_faltas_seguidas_recordatorio",
    texto: "Hola {{1}}, te escribimos de Babylon Instituto de Inglés: siguen las faltas seguidas sin justificar {{2}}. Si hay algo que debamos saber, respondé este mensaje.",
    ejemplo: ["Juan", "en tu cursada de Adults B1 (4 clases seguidas)"],
  },
];

// Cómo se lee el mensaje con esos parámetros (para las pruebas y para mostrarlo antes de crear la plantilla).
export function textoDelMensaje(texto: string, parametros: string[]): string {
  return texto.replace(/\{\{(\d+)\}\}/g, (marca, n: string) => parametros[Number(n) - 1] ?? marca);
}
