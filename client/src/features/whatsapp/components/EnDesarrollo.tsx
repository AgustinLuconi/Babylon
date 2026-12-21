// Cartel de algo que todavía no se puede usar (hoy: WhatsApp, en pausa mientras Meta no aprueba la cuenta).
export function EnDesarrollo() {
  return (
    <span className="status" style={{ color: "var(--warning)", background: "var(--warning-soft)" }} data-cartel="en-desarrollo">
      En desarrollo
    </span>
  );
}
