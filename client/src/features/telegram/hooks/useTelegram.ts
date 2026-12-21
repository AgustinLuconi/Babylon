import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { telegramService } from "../telegramService";
import type { TipoDeAviso } from "../types";

// La señal en vivo `telegram` (conectar desde el bot, bloquearlo, desconectar) vuelve a pedir todo lo que empieza con ["telegram"].
export function useEstadoTelegram() {
  return useQuery({ queryKey: ["telegram", "estado"], queryFn: telegramService.estado });
}

export function usePedirEnlaceTelegram() {
  return useMutation({ mutationFn: telegramService.pedirEnlace });
}

export function useDesconectarTelegram() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: telegramService.desconectar,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["telegram"] }),
  });
}

// Solo el administrador (columna «Telegram» de Usuarios).
export function useConexionesTelegram(habilitado: boolean) {
  return useQuery({ queryKey: ["telegram", "conexiones"], queryFn: telegramService.conexiones, enabled: habilitado });
}

export function useDesconectarCuentaTelegram() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: telegramService.desconectarCuenta,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["telegram"] }),
  });
}

export function usePreferenciasTelegram(habilitado: boolean) {
  return useQuery({ queryKey: ["telegram", "preferencias"], queryFn: telegramService.preferencias, enabled: habilitado });
}

export function useFijarPreferenciaTelegram() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ tipo, activa }: { tipo: TipoDeAviso; activa: boolean }) => telegramService.fijarPreferencia(tipo, activa),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["telegram", "preferencias"] }),
  });
}

// Solo el administrador (Configuración → Automatizaciones).
export function useAjustesDeAvisosTelegram() {
  return useQuery({ queryKey: ["telegram", "ajustes"], queryFn: telegramService.ajustesDeAvisos });
}

export function useActualizarAjustesDeAvisosTelegram() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: telegramService.actualizarAjustesDeAvisos,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["telegram", "ajustes"] }),
  });
}
