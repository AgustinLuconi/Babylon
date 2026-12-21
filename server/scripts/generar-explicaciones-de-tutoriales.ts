// Copia al servidor lo que el asistente responde al abrir cada tutorial (`enElChat` del catálogo del cliente). Server y client no
// comparten código: correr esto después de cambiar `client/src/features/tutoriales/catalogo.ts` (la prueba `server/tests/tutoriales.test.ts`
// falla si la copia quedó vieja).
//   pnpm exec tsx scripts/generar-explicaciones-de-tutoriales.ts
import { writeFileSync } from "node:fs";
import { TUTORIALES } from "../../client/src/features/tutoriales/catalogo";
import { explicacionesDeTutoriales } from "../src/modules/agente/agente.tutoriales";

const explicaciones = explicacionesDeTutoriales(TUTORIALES);
const destino = new URL("../src/modules/agente/agente.tutoriales.explicaciones.ts", import.meta.url);
writeFileSync(
  destino,
  `// GENERADO por scripts/generar-explicaciones-de-tutoriales.ts desde client/src/features/tutoriales/catalogo.ts: no editar a mano.\n` +
    `// Lo que el asistente responde en el chat al abrir cada tutorial.\n` +
    `import type { ExplicacionDeTutorial } from "./agente.tutoriales";\n\n` +
    `export const EXPLICACIONES_DE_TUTORIALES: Record<string, ExplicacionDeTutorial> = ${JSON.stringify(explicaciones, null, 2)};\n`,
);
console.log(`Listo: ${Object.keys(explicaciones).length} tutoriales.`);
