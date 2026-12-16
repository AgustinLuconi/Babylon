import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { telegramService } from "../telegramService";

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
