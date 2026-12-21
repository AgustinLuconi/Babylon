// Sin imports: lo prueba server/tests/telegram-enlaces.test.ts por ruta relativa.

// El enlace de conexión que da el servidor es https://t.me/<bot>?start=<código> (formato documentado por Telegram: core.telegram.org/api/links).
// En la compu sin la app de escritorio, t.me no abre nada: este devuelve el mismo enlace para Telegram Web K. Telegram no documenta la
// dirección de la web; sale del código de Web K (github.com/morethanwords/tweb): el hash `#?tgaddr=` lleva un enlace tg:// codificado con
// encodeURIComponent, que abre como cualquier enlace del chat (`tg://resolve?domain=<bot>&start=<código>` abre el bot con el parámetro start).
export function enlaceParaTelegramWeb(enlace: string): string | null {
  let url: URL;
  try {
    url = new URL(enlace);
  } catch {
    return null;
  }
  const bot = url.pathname.replace(/^\/+/, "");
  const codigo = url.searchParams.get("start");
  if (!bot || !codigo || !/^[A-Za-z0-9_]+$/.test(bot) || !/^[A-Za-z0-9_-]+$/.test(codigo)) return null;
  return `https://web.telegram.org/k/#?tgaddr=${encodeURIComponent(`tg://resolve?domain=${bot}&start=${codigo}`)}`;
}
