// cubre: documentos
// Subida y descarga real de archivos de documentos (PUT/GET /api/documentos/alumnos/:id/:tipo/archivo) por HTTP contra la API de
// pruebas, con una carpeta temporal como ARCHIVOS_DIR: permisos por rol, validación por firma y tamaño, reemplazo sin dejar
// archivos viejos, la clave de disco que nunca sale en ninguna respuesta y "marcar recibido" solo para el personal. Requiere la
// API levantada (pruebas/bin/api.sh la pone con el mismo ARCHIVOS_DIR).
// No cubre por HTTP: el borrado del archivo nuevo cuando la transacción falla (no se puede provocar sin trucos); se revisa en
// el código de DocumentoService.subirArchivo (try/catch que borra la clave nueva) y con una prueba aparte sin red.
import { PrismaClient } from "@prisma/client";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ok } from "./_check";
import { CLAVE, crearMundo, email, limpiarMundo } from "./_mundo-avisos";

const API = "http://localhost:4000";
const DIR = process.env.ARCHIVOS_DIR ?? "/tmp/babylon-archivos-pruebas";
const MAX = 5 * 1024 * 1024;
const prisma = new PrismaClient();

const PDF = Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(100, 32)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]);

async function login(quien: string): Promise<string> {
  const r = await fetch(`${API}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email(quien), password: CLAVE }),
  });
  return ((await r.json()) as { token: string }).token;
}

const carpetaDe = (alumnoId: string) => join(DIR, "documentos", alumnoId);
const archivosDe = (alumnoId: string): string[] => (existsSync(carpetaDe(alumnoId)) ? readdirSync(carpetaDe(alumnoId)) : []);
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function subir(token: string | null, alumnoId: string, tipo: string, bytes: Uint8Array | null, contentType: string) {
  const r = await fetch(`${API}/api/documentos/alumnos/${alumnoId}/${tipo}/archivo`, {
    method: "PUT",
    headers: { "Content-Type": contentType, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(bytes ? { body: bytes } : {}),
  });
  const texto = await r.text();
  return { status: r.status, texto, cuerpo: (texto ? JSON.parse(texto) : {}) as Record<string, unknown> };
}

async function bajar(token: string | null, alumnoId: string, tipo: string) {
  const r = await fetch(`${API}/api/documentos/alumnos/${alumnoId}/${tipo}/archivo`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  return { status: r.status, headers: r.headers, bytes: Buffer.from(await r.arrayBuffer()) };
}

async function pedir(token: string, metodo: string, ruta: string, cuerpo?: unknown) {
  const r = await fetch(`${API}/api/documentos${ruta}`, {
    method: metodo,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    ...(cuerpo ? { body: JSON.stringify(cuerpo) } : {}),
  });
  const texto = await r.text();
  return { status: r.status, texto, cuerpo: texto ? JSON.parse(texto) : null };
}

const sinClave = (texto: string) => !texto.includes('"urlArchivo"') && !texto.includes('"tipoArchivo"') && !texto.includes("documentos/");

(async () => {
  const m = await crearMundo(prisma);
  const alumnos = [m.hijo1, m.hijo2, m.alumnoAjeno];
  const limpiarArchivos = async () => {
    for (const a of alumnos) rmSync(carpetaDe(a), { recursive: true, force: true });
    await prisma.documento.deleteMany({ where: { alumnoId: { in: alumnos } } });
  };
  await limpiarArchivos();
  try {
    const [padre, ajeno, secre, admin, profe] = [await login("padre"), await login("ajeno"), await login("secre"), await login("admin"), await login("profe")];

    ok("sin sesión: subir da 401", (await subir(null, m.hijo1, "copia_dni", PDF, "application/pdf")).status, 401);
    ok("sin sesión: bajar da 401", (await bajar(null, m.hijo1, "copia_dni")).status, 401);

    // 2. La familia sube la copia del DNI de su hijo.
    const s1 = await subir(padre, m.hijo1, "copia_dni", PDF, "application/pdf");
    ok("el padre sube un PDF de su hijo: 200, cargado y con archivo", `${s1.status} ${s1.cuerpo.estado} ${s1.cuerpo.tieneArchivo}`, "200 cargado true");
    ok("la respuesta no trae la clave de disco ni el tipo guardado", sinClave(s1.texto), true);
    const enDisco = archivosDe(m.hijo1);
    ok("en disco (ARCHIVOS_DIR de la prueba) hay un solo archivo con el nombre esperado", `${enDisco.length} ${/^copia_dni-[0-9a-f-]+\.pdf$/.test(enDisco[0] ?? "")}`, "1 true");

    // 3. Bajarlo.
    const g1 = await bajar(padre, m.hijo1, "copia_dni");
    ok("el padre lo baja: 200 y PDF", `${g1.status} ${g1.headers.get("content-type")}`, "200 application/pdf");
    ok("sin caché compartida", g1.headers.get("cache-control"), "private, no-store");
    ok("se muestra en la pestaña (inline)", (g1.headers.get("content-disposition") ?? "").startsWith("inline"), true);
    ok("no se adivina el tipo (nosniff)", g1.headers.get("x-content-type-options"), "nosniff");
    ok("los bytes son idénticos a los subidos", g1.bytes.equals(PDF), true);

    // 4. Ninguna respuesta de documentos trae la clave.
    const lP = await pedir(padre, "GET", `/alumnos/${m.hijo1}`);
    const lS = await pedir(secre, "GET", `/alumnos/${m.hijo1}`);
    const filaP = (lP.cuerpo as { tipo: string; tieneArchivo: boolean }[]).find((d) => d.tipo === "copia_dni");
    const filaS = (lS.cuerpo as { tipo: string; tieneArchivo: boolean }[]).find((d) => d.tipo === "copia_dni");
    ok("listar (padre): la fila trae tieneArchivo y nada de la clave", `${filaP?.tieneArchivo} ${sinClave(lP.texto)}`, "true true");
    ok("listar (secretaría): lo mismo", `${filaS?.tieneArchivo} ${sinClave(lS.texto)}`, "true true");
    const man = await pedir(secre, "PATCH", `/alumnos/${m.hijo1}/autorizacion-imagen/manual`);
    ok("autorización manual: 200 y sin clave", `${man.status} ${sinClave(man.texto)}`, "200 true");
    const aut = await pedir(secre, "GET", `/alumnos/${m.hijo1}/autorizacion-imagen`);
    ok("ver la autorización de imagen: 200 y sin clave", `${aut.status} ${sinClave(aut.texto)}`, "200 true");
    const rev = await pedir(secre, "PATCH", `/alumnos/${m.hijo1}/autorizacion-imagen/revocar`);
    ok("revocarla: 200 y sin clave", `${rev.status} ${sinClave(rev.texto)}`, "200 true");

    // 5. La familia no reemplaza un documento ya cargado.
    const s2 = await subir(padre, m.hijo1, "copia_dni", PDF, "application/pdf");
    ok("el padre vuelve a subir lo ya cargado: 409 con el texto de secretaría", `${s2.status} ${s2.cuerpo.error}`, "409 Este documento ya está cargado: para reemplazarlo, comunicate con secretaría.");
    ok("no quedó otro archivo en disco", archivosDe(m.hijo1).length, 1);

    // 6. Archivos que no valen.
    const antes = archivosDe(m.hijo2).length;
    const falsoPdf = await subir(secre, m.hijo2, "copia_dni", PNG, "application/pdf");
    ok("un PNG mandado como PDF: 400 por la firma", `${falsoPdf.status} ${falsoPdf.cuerpo.error}`, "400 El archivo no es un PDF, JPG, PNG o WebP válido.");
    const texto = await subir(secre, m.hijo2, "copia_dni", Buffer.from("hola"), "text/plain");
    ok("un tipo que no se admite: 400 «No llegó ningún archivo.»", `${texto.status} ${texto.cuerpo.error}`, "400 No llegó ningún archivo.");
    const vacio = await subir(secre, m.hijo2, "copia_dni", new Uint8Array(0), "application/pdf");
    ok("cuerpo vacío: 400 «No llegó ningún archivo.»", `${vacio.status} ${vacio.cuerpo.error}`, "400 No llegó ningún archivo.");
    const grande = await subir(secre, m.hijo2, "copia_dni", Buffer.concat([Buffer.from("%PDF-1.4\n"), Buffer.alloc(MAX + 1 - 9, 32)]), "application/pdf");
    ok("5 MB + 1 byte: 400 «pesa más de 5 MB»", `${grande.status} ${grande.cuerpo.error}`, "400 El archivo pesa más de 5 MB.");
    const enorme = await subir(secre, m.hijo2, "copia_dni", Buffer.alloc(7 * 1024 * 1024, 32), "application/pdf");
    ok("7 MB: lo corta el límite del cuerpo (413)", enorme.status, 413);
    ok("ninguno de esos dejó archivos en disco", archivosDe(m.hijo2).length, antes);
    ok("ni un registro de documento", await prisma.documento.count({ where: { alumnoId: m.hijo2, tipo: "copia_dni" } }), 0);

    // 7. Permisos.
    ok("otra familia no sube al hijo ajeno: 403", (await subir(ajeno, m.hijo1, "formulario_inscripcion", PDF, "application/pdf")).status, 403);
    ok("otra familia no baja el archivo de un hijo ajeno: 403", (await bajar(ajeno, m.hijo1, "copia_dni")).status, 403);
    ok("el profesor no sube: 403", (await subir(profe, m.hijo1, "formulario_inscripcion", PDF, "application/pdf")).status, 403);
    ok("el profesor no baja: 403", (await bajar(profe, m.hijo1, "copia_dni")).status, 403);
    ok("la autorización de imagen no lleva archivo: 400", (await subir(secre, m.hijo1, "autorizacion_imagen", PDF, "application/pdf")).status, 400);

    // 8. Reemplazo por el personal: queda un solo archivo, el nuevo.
    const re = await subir(secre, m.hijo1, "copia_dni", PNG, "image/png");
    ok("secretaría reemplaza el archivo: 200 con archivo", `${re.status} ${re.cuerpo.tieneArchivo} ${sinClave(re.texto)}`, "200 true true");
    await esperar(300); // el archivo anterior se borra recién al confirmarse la transacción
    const despues = archivosDe(m.hijo1);
    ok("queda un solo archivo en disco y es el PNG nuevo", `${despues.length} ${despues[0]?.endsWith(".png")}`, "1 true");
    const g2 = await bajar(secre, m.hijo1, "copia_dni");
    ok("ahora se baja el PNG", `${g2.status} ${g2.headers.get("content-type")} ${g2.bytes.equals(PNG)}`, "200 image/png true");

    // 9. «Marcar recibido» (sin archivo) es solo del personal.
    ok("el padre ya no marca como cargado: 403", (await pedir(padre, "PATCH", `/alumnos/${m.hijo2}/cargar`, { tipo: "formulario_inscripcion" })).status, 403);
    const cargar = await pedir(secre, "PATCH", `/alumnos/${m.hijo2}/cargar`, { tipo: "formulario_inscripcion" });
    ok("secretaría lo marca recibido: 200, cargado y sin archivo", `${cargar.status} ${cargar.cuerpo?.estado} ${cargar.cuerpo?.tieneArchivo} ${sinClave(cargar.texto)}`, "200 cargado false true");
    ok("bajar un documento sin archivo: 404", (await bajar(secre, m.hijo2, "formulario_inscripcion")).status, 404);
    const s3 = await subir(padre, m.hijo2, "formulario_inscripcion", PDF, "application/pdf");
    ok("la familia no sube sobre algo ya marcado como recibido: 409", s3.status, 409);
    const admin1 = await subir(admin, m.hijo2, "formulario_inscripcion", PDF, "application/pdf");
    ok("administración sí le puede subir el archivo: 200 con archivo", `${admin1.status} ${admin1.cuerpo.tieneArchivo}`, "200 true");
  } finally {
    await limpiarArchivos();
    await limpiarMundo(prisma);
    await prisma.$disconnect();
  }
  process.exit(0);
})();
