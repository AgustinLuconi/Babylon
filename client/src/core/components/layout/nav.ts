import type { LucideIcon } from "lucide-react";
import {
  Bell,
  BarChart3,
  BookOpen,
  CalendarCheck,
  CircleUser,
  ClipboardCheck,
  FileText,
  FolderCheck,
  IdCard,
  GraduationCap,
  Home,
  KeyRound,
  Layers,
  LayoutDashboard,
  MessageCircle,
  MessageSquare,
  Receipt,
  Settings,
  Users,
} from "lucide-react";
import type { Rol } from "@/features/auth/types";
import type { EtiquetasDelPanel } from "./etiquetasDelPanel";

export interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  // Número a mostrar al lado (mensajes sin leer).
  contador?: "chats" | "notificaciones";
}

export interface NavGroup {
  group: string;
  items: NavItem[];
}

const NAV_ADMIN: NavGroup[] = [
  { group: "General", items: [{ to: "/dashboard", label: "Resumen", icon: LayoutDashboard }] },
  {
    group: "Académico",
    items: [
      { to: "/alumnos", label: "Alumnos", icon: Users },
      { to: "/profesores", label: "Profesores", icon: GraduationCap },
      { to: "/niveles", label: "Niveles", icon: Layers },
      { to: "/cursos-todos", label: "Cursos", icon: BookOpen },
    ],
  },
  {
    group: "Finanzas",
    items: [
      { to: "/cuotas", label: "Cuotas", icon: Receipt },
      { to: "/reportes", label: "Reportes", icon: BarChart3 },
    ],
  },
  { group: "Comunicación", items: [{ to: "/chats", label: "Chats", icon: MessageCircle, contador: "chats" }] },
  {
    group: "Sistema",
    items: [
      { to: "/usuarios", label: "Usuarios", icon: KeyRound },
      { to: "/configuracion", label: "Configuración", icon: Settings },
    ],
  },
];

const NAV_SECRETARIO: NavGroup[] = [
  { group: "General", items: [{ to: "/dashboard", label: "Resumen", icon: LayoutDashboard }] },
  {
    group: "Gestión",
    items: [
      { to: "/alumnos", label: "Alumnos", icon: Users },
      { to: "/cursos-todos", label: "Cursos", icon: BookOpen },
      { to: "/cuotas", label: "Cuotas", icon: Receipt },
      { to: "/chats", label: "Chats", icon: MessageCircle, contador: "chats" },
    ],
  },
];

const NAV_PROFESOR: NavGroup[] = [
  {
    group: "Docencia",
    items: [
      { to: "/cursos", label: "Mis cursos", icon: BookOpen },
      { to: "/asistencia", label: "Asistencia", icon: ClipboardCheck },
      { to: "/calificaciones", label: "Calificaciones", icon: FileText },
      { to: "/observaciones", label: "Observaciones", icon: MessageSquare },
    ],
  },
];

// El menú del responsable: los mismos destinos para todos, con los textos de su modo (familia, adulto solo o adulto con hijos).
function navDelPadre({ grupo, menu }: EtiquetasDelPanel): NavGroup[] {
  return [
    {
      group: grupo,
      items: [
        { to: "/mis-hijos", label: menu.resumen, icon: Home },
        { to: "/mis-hijos/calificaciones", label: menu.notas, icon: FileText },
        { to: "/mis-hijos/asistencia", label: menu.asistencia, icon: CalendarCheck },
        { to: "/mis-hijos/cuotas", label: menu.cuotas, icon: Receipt },
        { to: "/mis-hijos/documentacion", label: menu.documentacion, icon: FolderCheck },
        { to: "/mis-hijos/datos", label: menu.datos, icon: IdCard },
        { to: "/chat", label: menu.chat, icon: MessageCircle, contador: "chats" },
      ],
    },
  ];
}

// Todos los roles cierran su menú con un grupo propio de la persona: sus avisos (con el número de no leídos) y su cuenta. En el
// de administración queda debajo de Configuración.
function conMiEspacio(grupos: NavGroup[]): NavGroup[] {
  return [
    ...grupos,
    {
      group: "Mi espacio",
      items: [
        { to: "/notificaciones", label: "Notificaciones", icon: Bell, contador: "notificaciones" },
        { to: "/mi-cuenta", label: "Mi cuenta", icon: CircleUser },
      ],
    },
  ];
}

export function navPorRol(rol: Rol, etiquetasDelPadre: EtiquetasDelPanel): NavGroup[] {
  switch (rol) {
    case "admin":
      return conMiEspacio(NAV_ADMIN);
    case "secretario":
      return conMiEspacio(NAV_SECRETARIO);
    case "profesor":
      return conMiEspacio(NAV_PROFESOR);
    case "padre":
      return conMiEspacio(navDelPadre(etiquetasDelPadre));
  }
}

export const AREA_POR_ROL: Record<Rol, string> = {
  admin: "Administración",
  secretario: "Secretaría",
  profesor: "Docente",
  padre: "Familia",
};
