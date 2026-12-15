import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { LogOut, Menu, Moon, Sparkles, Sun, X } from "lucide-react";
import { Avatar } from "@/core/components/ui/avatar";
import { useAuth } from "@/features/auth/hooks/useAuth";
import { ROL_LABELS } from "@/features/auth/types";
import { useThemeStore } from "@/core/store/themeStore";
import { AREA_POR_ROL, navPorRol } from "./nav";
import { obtenerTituloPagina } from "./pageTitles";
import { useEtiquetasDelPanel } from "@/features/alumnos/hooks/useModoDelPanel";
import { AsistentePanel } from "@/features/agente/components/AsistentePanel";
import { GlobalSearch } from "./GlobalSearch";
import { MenuDeUsuario } from "./MenuDeUsuario";
import { NotificationBell } from "./NotificationBell";
import { ContadorChats } from "./ContadorChats";
import { ContadorNotificaciones } from "./ContadorNotificaciones";
import { TiempoReal } from "@/core/tiempoReal/TiempoReal";
import { ProteccionSinGuardar } from "@/core/sinGuardar/ProteccionSinGuardar";
import { VersionNueva } from "@/core/version/VersionNueva";
import { CambiosEnVivo } from "@/features/cambios/CambiosEnVivo";
import { MensajesDeCambios } from "@/features/cambios/MensajesDeCambios";
import { AyudaMenu } from "@/features/tutoriales/AyudaMenu";
import { TutorialesProvider } from "@/features/tutoriales/TutorialesProvider";
import { useTutoriales } from "@/features/tutoriales/useTutoriales";
import { Escudo } from "./Escudo";
import { Logotipo } from "./Logotipo";

function BabylonLogo({ dark = false }: { dark?: boolean }) {
  return (
    <div className={`flex items-center gap-2.5 ${dark ? "text-white" : "text-foreground"}`}>
      <Escudo ancho={30} />
      <Logotipo ancho={92} />
    </div>
  );
}

// `onClose` solo lo pasa el cajón del celular: pone la X de cerrar junto al único logo del menú.
function SidebarContent({ onNavigate, onClose }: { onNavigate?: () => void; onClose?: () => void }) {
  const { usuario, logout } = useAuth();
  const { tema, alternarTema } = useThemeStore();
  const etiquetasDelPanel = useEtiquetasDelPanel();
  if (!usuario) return null;
  const grupos = navPorRol(usuario.rol, etiquetasDelPanel);
  const todosLosItems = grupos.flatMap((g) => g.items);

  return (
    <div className="flex h-full w-full flex-col" style={{ background: "var(--sidebar-bg)" }}>
      <div className="flex items-center justify-between px-5 pt-5 pb-4">
        <BabylonLogo dark />
        {onClose && (
          <button onClick={onClose} aria-label="Cerrar menú" className="rounded p-1.5 text-white/70">
            <X size={18} />
          </button>
        )}
      </div>
      <div style={{ height: 1, background: "var(--sidebar-border)", margin: "0 20px" }} />

      <div className="px-5 pt-4 pb-1">
        <div className="flex items-center gap-2 text-[11px] font-medium" style={{ color: "var(--sidebar-text-muted)" }}>
          <span className="h-1 w-1 rounded-full" style={{ background: "#FFFFFF", opacity: 0.7 }} />
          <span style={{ letterSpacing: "0.02em" }}>{AREA_POR_ROL[usuario.rol]}</span>
        </div>
      </div>

      {/* min-h-0: sin esto la lista crece al alto de su contenido y nunca se desplaza por dentro. overscroll-contain: al llegar al
          final no le pasa el gesto a la pantalla de atrás. */}
      <nav data-tour="layout.menu" className="min-h-0 flex-1 overflow-y-auto overscroll-contain py-1">
        {grupos.map((grupo) => (
          <div key={grupo.group}>
            <div className="nav-group">{grupo.group}</div>
            {grupo.items.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                // Un ítem que es prefijo de otro (ej. /mis-hijos y /mis-hijos/cuotas)
                // solo se marca activo en su ruta exacta; el resto sigue activo en
                // sus subpáginas (ej. /alumnos y el legajo /alumnos/:id).
                end={todosLosItems.some((otro) => otro.to.startsWith(`${item.to}/`))}
                onClick={onNavigate}
                data-tour={`menu.${item.to.slice(1).replace(/\//g, "-")}`}
                className={({ isActive }) => `nav-link ${isActive ? "active" : ""}`}
              >
                <item.icon size={15} strokeWidth={1.6} />
                <span className="flex-1">{item.label}</span>
                {item.contador === "chats" && <ContadorChats />}
                {item.contador === "notificaciones" && <ContadorNotificaciones />}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

      <div className="px-3 py-3" style={{ borderTop: "1px solid var(--sidebar-border)" }}>
        <div className="flex items-center gap-2.5 px-2 py-1.5">
          <Link
            to="/mi-cuenta"
            onClick={onNavigate}
            title="Mi cuenta"
            className="-m-1 flex min-w-0 flex-1 items-center gap-2.5 rounded p-1 transition-colors hover:bg-white/5"
          >
            <Avatar name={usuario.nombre} tone="brand" className="bg-white/10! text-white! border-white/20!" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12.5px] font-medium text-white">{usuario.nombre}</div>
              <div className="truncate text-[11px]" style={{ color: "var(--sidebar-text-muted)" }}>
                {ROL_LABELS[usuario.rol]}
              </div>
            </div>
          </Link>
          <button
            onClick={alternarTema}
            className="rounded p-1.5 transition-colors"
            style={{ color: "var(--sidebar-text-muted)" }}
            title={tema === "dark" ? "Cambiar a modo claro" : "Cambiar a modo oscuro"}
          >
            {tema === "dark" ? <Sun size={14} /> : <Moon size={14} />}
          </button>
          <button
            onClick={logout}
            className="rounded p-1.5 transition-colors"
            style={{ color: "var(--sidebar-text-muted)" }}
            title="Cerrar sesión"
          >
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

export function AppLayout() {
  return (
    <TutorialesProvider>
      <ArmazonConTutoriales />
    </TutorialesProvider>
  );
}

function ArmazonConTutoriales() {
  const { iniciar: iniciarTutorial } = useTutoriales();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [asistenteAbierto, setAsistenteAbierto] = useState(false);
  const { usuario } = useAuth();
  const { pathname } = useLocation();
  const etiquetasDelPanel = useEtiquetasDelPanel();
  const encabezado = obtenerTituloPagina(pathname, etiquetasDelPanel);
  const puedeBuscar = usuario?.rol === "admin" || usuario?.rol === "secretario";

  // Si con el menú abierto la pantalla pasa a ancho de escritorio (una tablet que se gira, una ventana que se agranda), el cajón
  // deja de verse pero seguiría "abierto" bloqueando el desplazamiento de la página sin forma de cerrarlo: se cierra solo.
  useEffect(() => {
    const escritorio = window.matchMedia("(min-width: 768px)");
    const alCambiar = () => {
      if (escritorio.matches) setDrawerOpen(false);
    };
    escritorio.addEventListener("change", alCambiar);
    return () => escritorio.removeEventListener("change", alCambiar);
  }, []);

  // Con el menú del celular abierto, la pantalla de atrás no se desplaza (si no, el gesto sobre el menú la movía a ella).
  useEffect(() => {
    if (!drawerOpen) return;
    const anterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = anterior;
    };
  }, [drawerOpen]);

  return (
    <div className="flex min-h-screen" style={{ background: "var(--bg-subtle)" }}>
      <TiempoReal />
      <ProteccionSinGuardar />
      <CambiosEnVivo />
      <MensajesDeCambios />
      <AsistentePanel
        abierto={asistenteAbierto}
        onCerrar={() => setAsistenteAbierto(false)}
        alMostrarTutorial={(id) => {
          setAsistenteAbierto(false);
          // Un instante para que el panel termine de cerrarse antes de que el tutorial busque los elementos.
          setTimeout(() => iniciarTutorial(id), 100);
        }}
      />
      <aside className="fixed left-0 top-0 z-30 hidden h-screen w-[244px] shrink-0 md:flex">
        <SidebarContent />
      </aside>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 touch-none bg-black/40" onClick={() => setDrawerOpen(false)} />
          {/* h-dvh: el alto que de verdad se ve en el celular (descuenta la barra del navegador). */}
          <aside className="absolute left-0 top-0 flex h-dvh w-[280px]">
            <SidebarContent onNavigate={() => setDrawerOpen(false)} onClose={() => setDrawerOpen(false)} />
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col md:ml-[244px]">
        <header
          className="sticky top-0 z-20 flex h-[60px] items-center gap-2 px-4 sm:gap-4 sm:px-7"
          style={{ background: "var(--bg)", borderBottom: "1px solid var(--border-hex)" }}
        >
          <button
            onClick={() => setDrawerOpen(true)}
            aria-label="Abrir menú"
            className="-ml-1.5 shrink-0 rounded p-1.5 text-muted-foreground md:hidden"
          >
            <Menu size={20} />
          </button>
          <Link to="/dashboard" className="md:hidden">
            <BabylonLogo />
          </Link>

          {encabezado && (
            <div className="hidden shrink-0 flex-col md:flex">
              <h1 className="text-[15.5px] font-semibold leading-none tracking-tight">{encabezado.titulo}</h1>
              {encabezado.subtitulo && (
                <p className="mt-1.5 text-[11.5px] text-muted-foreground">{encabezado.subtitulo}</p>
              )}
            </div>
          )}

          {puedeBuscar && <GlobalSearch />}

          <div className={`${puedeBuscar ? "md:ml-auto" : "ml-auto"} flex shrink-0 items-center gap-2`}>
            <button
              type="button"
              onClick={() => setAsistenteAbierto((abierto) => !abierto)}
              aria-label="Asistente"
              aria-expanded={asistenteAbierto}
              data-asistente="abrir"
              data-tour="layout.asistente"
              className="flex items-center gap-1.5 rounded px-2 py-1.5 text-[12.5px] text-muted-foreground hover:bg-muted"
            >
              <Sparkles size={16} />
              <span className="hidden sm:inline">Asistente</span>
            </button>
            <AyudaMenu />
            <NotificationBell />
            <MenuDeUsuario />
          </div>
        </header>

        <VersionNueva />
        <main className="flex-1 overflow-x-hidden overflow-y-auto" style={{ background: "var(--bg-subtle)" }}>
          <div className="px-4 py-5 md:px-7 md:py-7">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
