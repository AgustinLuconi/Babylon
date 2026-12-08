import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { ApiError } from "@/core/lib/apiClient";
import { AuthLayout } from "../components/AuthLayout";
import { AvisoError } from "../components/AvisoError";
import { ACCESO } from "../components/acceso";
import { useLogin } from "../hooks/useAuth";
import { ROL_LABELS, type Rol } from "../types";

const loginSchema = z.object({
  email: z.email("Ingresá un email válido"),
  password: z.string().min(1, "La contraseña es requerida"),
});

type LoginForm = z.infer<typeof loginSchema>;

// Avisos que llegan por ?motivo= desde otras pantallas.
const MENSAJES_MOTIVO: Record<string, { texto: string; tono: "warning" | "success" }> = {
  "sesion-vencida": { texto: "Tu sesión venció, ingresá de nuevo.", tono: "warning" },
  "cerrada-por-el-usuario": { texto: "Cerraste la sesión en otra pestaña.", tono: "warning" },
  "cerrada-desde-otro-dispositivo": { texto: "Tu sesión se cerró desde otro dispositivo.", tono: "warning" },
  "contrasena-cambiada": { texto: "Tu contraseña cambió: ingresá con la nueva.", tono: "warning" },
  "roles-cambiados": { texto: "Tus permisos cambiaron: ingresá de nuevo.", tono: "warning" },
  "cuenta-desactivada": { texto: "Tu cuenta fue desactivada. Consultá con el instituto.", tono: "warning" },
};

// Etiqueta en versalitas y campo con solo la línea de abajo, como en el diseño.
const ETIQUETA = "block text-[10.5px] font-semibold uppercase tracking-[0.16em]";
const CAMPO =
  "w-full rounded-none border-0 border-b border-[rgba(27,36,32,0.55)] bg-transparent px-0 pb-2 pt-2.5 text-[15px] text-[#1B2420] outline-hidden transition-shadow placeholder:text-[#9A9C95] focus:border-[#0B2D24]! focus:shadow-[0_1px_0_0_#0B2D24]!";
const BOTON_PRINCIPAL =
  "flex w-full items-center justify-center gap-2 rounded-full px-6 py-3.5 text-[13px] font-semibold uppercase tracking-[0.14em] transition-opacity hover:opacity-90 disabled:opacity-60";

export default function LoginPage() {
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginForm>({ resolver: zodResolver(loginSchema) });
  const [params] = useSearchParams();
  const aviso = MENSAJES_MOTIVO[params.get("motivo") ?? ""];

  const login = useLogin();
  const [credenciales, setCredenciales] = useState<LoginForm | null>(null);
  const [mostrarPassword, setMostrarPassword] = useState(false);

  const onSubmit = (datos: LoginForm) => {
    setCredenciales(datos);
    login.mutate(datos);
  };

  const elegirRol = (rolElegido: Rol) => {
    if (!credenciales) return;
    login.mutate({ ...credenciales, rolElegido });
  };

  const resultado = login.data;
  const seleccionRol = resultado && resultado.requiereSeleccionRol ? resultado : undefined;
  const error = login.isError
    ? login.error instanceof ApiError
      ? login.error.message
      : "No se pudo iniciar sesión"
    : null;

  return (
    <AuthLayout>
      <div className="text-center">
        <h2 className="font-serif text-[38px] leading-none" style={{ fontWeight: 600, letterSpacing: "-0.01em" }}>
          {seleccionRol ? "Welcome back." : "Come in."}
        </h2>
        <p className="mt-2 text-[13.5px]" style={{ color: ACCESO.tintaSuave }}>
          {seleccionRol ? "Esta cuenta tiene más de un rol. Elegí con cuál entrar." : "Pasá, estás en casa."}
        </p>
      </div>

      {aviso && !seleccionRol && (
        <p
          role="status"
          className="mt-6 rounded-sm border px-3.5 py-3 text-[12.5px]"
          style={{ borderColor: `var(--${aviso.tono})`, background: `var(--${aviso.tono}-soft)`, color: `var(--${aviso.tono})` }}
        >
          {aviso.texto}
        </p>
      )}

      {seleccionRol ? (
        <div className="mt-7 space-y-3">
          {seleccionRol.rolesDisponibles.map((rol) => (
            <button
              key={rol}
              type="button"
              disabled={login.isPending}
              onClick={() => elegirRol(rol)}
              className={BOTON_PRINCIPAL}
              style={{ border: `1px solid ${ACCESO.fondo}`, color: ACCESO.fondo, background: "transparent" }}
            >
              Entrar como {ROL_LABELS[rol]}
            </button>
          ))}
          {error && <AvisoError>{error}</AvisoError>}
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} className="mt-7 space-y-6" noValidate>
          <div>
            <label className={ETIQUETA} htmlFor="email">
              Usuario
            </label>
            <input
              id="email"
              type="email"
              autoComplete="username"
              placeholder="tu email"
              className={CAMPO}
              aria-invalid={errors.email ? true : undefined}
              aria-describedby={errors.email ? "email-error" : undefined}
              {...register("email")}
            />
            {errors.email && (
              <p id="email-error" className="mt-1.5 text-[12px] text-destructive">
                {errors.email.message}
              </p>
            )}
          </div>

          <div>
            <label className={ETIQUETA} htmlFor="password">
              Contraseña
            </label>
            <div className="relative">
              <input
                id="password"
                type={mostrarPassword ? "text" : "password"}
                autoComplete="current-password"
                className={`${CAMPO} pr-9`}
                aria-invalid={errors.password ? true : undefined}
                aria-describedby={errors.password ? "password-error" : undefined}
                {...register("password")}
              />
              <button
                type="button"
                onClick={() => setMostrarPassword((v) => !v)}
                className="absolute bottom-1.5 right-0 rounded-sm p-1 transition-opacity hover:opacity-70"
                style={{ color: ACCESO.tintaSuave }}
                aria-label={mostrarPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              >
                {mostrarPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            {errors.password && (
              <p id="password-error" className="mt-1.5 text-[12px] text-destructive">
                {errors.password.message}
              </p>
            )}
          </div>

          {error && <AvisoError>{error}</AvisoError>}

          <button
            type="submit"
            disabled={login.isPending}
            className={`${BOTON_PRINCIPAL} mt-2`}
            style={{ background: ACCESO.fondo, color: ACCESO.crema }}
          >
            {login.isPending ? (
              <>
                <Loader2 size={15} strokeWidth={2} className="animate-spin" />
                Verificando…
              </>
            ) : (
              "Ingresar al sistema"
            )}
          </button>
        </form>
      )}

      <p className="mt-7 text-center text-[11.5px] leading-relaxed" style={{ color: ACCESO.tintaSuave }}>
        ¿Olvidaste tu contraseña o no tenés cuenta? Pedísela a la administración del instituto.
      </p>
    </AuthLayout>
  );
}
