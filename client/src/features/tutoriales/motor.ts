import { driver, type Driver, type DriveStep } from "driver.js";
import "driver.js/dist/driver.css";
import type { PasoDeTutorial } from "./catalogo";

// El motor de los tutoriales guiados. Usa driver.js solo para dibujar (recorte, globo y botones) con un paso a la vez
// (`highlight`): el orden, la navegación y los casos raros los maneja este archivo, así no dependemos de cómo reacciona la
// librería ante un elemento que falta.
//
// Reglas que cumple (pedidas por el instituto):
// - Nunca guarda nada: los pasos que "guardarían" solo lo explican (ver catalogo.ts).
// - No le saca el foco a la pantalla, a una ventana (modal) ni al campo donde se está escribiendo.
// - Todo se maneja con teclado: Esc cierra el tutorial (solo el tutorial: el siguiente Esc cierra la ventana como siempre),
//   Alt + flechas avanzan y retroceden, y los botones del globo son botones normales.
// - Si la ventana de un paso se cierra, el tutorial termina solo.
// - En el celular, un paso que señala el menú abre el cajón y, al seguir o terminar, lo deja como estaba.
// - El recorte se vuelve a calcular cuando cambia la pantalla (se escribe, aparece una lista, cambia el tamaño).

export type MotivoDeFin = "completo" | "cerrado" | "escape" | "modal-cerrado" | "bloqueado" | "reemplazado";

export interface BotonExtra {
  texto: string;
  alApretar: () => void;
}

export interface EntornoDelTutorial {
  rutaActual: () => string;
  // Pide ir a una pantalla (puede ser frenado por la protección de cambios sin guardar: no llega y el tutorial termina).
  navegar: (ruta: string) => void;
  alTerminar?: (motivo: MotivoDeFin) => void;
  // Botones sumados al globo (la bienvenida: «Saltar» y «No volver a mostrar»).
  botonesExtra?: BotonExtra[];
}

const ESPERA_NAVEGACION_MS = 4000;
// Un elemento que depende de datos del servidor (las notas, el botón Publicar) tarda más en un celular o con la red lenta: si no llega, el paso se explica sin señalarlo.
const ESPERA_ELEMENTO_MS = 3500;
const PAUSA_TRAS_CLIC_MS = 350;
// Una ventana que se está abriendo (en un equipo lento tarda más de 1,5 s): se le da el margen de un cambio de pantalla.
const ESPERA_VENTANA_MS = ESPERA_NAVEGACION_MS;
const NODOS_DEL_TUTORIAL = ".driver-popover, .driver-overlay, #driver-dummy-element, .driver-active-element";

const dormir = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms));

const visible = (el: Element) => el.getClientRects().length > 0;

// El primer elemento marcado con ese `data-tour` que se ve (en el celular y en la compu a veces hay dos, uno oculto por CSS).
export function buscarElemento(tour: string): HTMLElement | null {
  const candidatos = document.querySelectorAll<HTMLElement>(`[data-tour="${tour}"]`);
  for (const el of candidatos) if (visible(el)) return el;
  return null;
}

async function esperar<T>(buscar: () => T | null | undefined | false, ms: number): Promise<T | null> {
  const limite = Date.now() + ms;
  for (;;) {
    const hallado = buscar();
    if (hallado) return hallado;
    if (Date.now() >= limite) return null;
    await dormir(50);
  }
}

const hayModal = () => document.querySelector("[data-modal]") !== null;

export class SesionDeTutorial {
  private pasos: PasoDeTutorial[];
  private entorno: EntornoDelTutorial;
  private ruta: string;
  private motor: Driver | null = null;
  private indice = 0;
  private activa = true;
  // Cada paso nuevo invalida lo que quedó esperando del anterior.
  private ficha = 0;
  private cajonAbiertoPorNosotros = false;
  private oyentesDelPaso: (() => void)[] = [];
  private observador: MutationObserver | null = null;
  private refrescoPendiente = 0;
  // Qué pasos con `siNoEsta: "saltear"` se van a mostrar (true) o se saltean (false). Se decide una vez, al empezar, para que el contador
  // («2 de 5») no cambie mientras la persona avanza (por ejemplo, porque la pantalla cambió y el elemento ya no está).
  private decididos = new Map<number, boolean>();

  constructor(pasos: PasoDeTutorial[], ruta: string, entorno: EntornoDelTutorial) {
    this.pasos = pasos;
    this.ruta = ruta;
    this.entorno = entorno;
  }

  get estaActiva() {
    return this.activa;
  }

  async iniciar() {
    window.addEventListener("keydown", this.alApretarTecla, true);
    window.addEventListener("resize", this.pedirRefresco);
    document.addEventListener("input", this.pedirRefresco, true);
    document.addEventListener("change", this.pedirRefresco, true);
    this.observador = new MutationObserver(this.alCambiarLaPantalla);
    this.observador.observe(document.body, { childList: true, subtree: true });

    if (this.ruta && this.entorno.rutaActual() !== this.ruta) {
      this.entorno.navegar(this.ruta);
      const llego = await esperar(() => this.entorno.rutaActual() === this.ruta, ESPERA_NAVEGACION_MS);
      if (!this.activa) return;
      // No llegó: la protección de cambios sin guardar la frenó (o la ruta no existe). No se deja el tutorial colgado.
      if (!llego) return this.terminar("bloqueado");
    }
    await this.decidirSalteados();
    if (!this.activa) return;
    await this.mostrar(0, 1);
  }

  // Los pasos que se saltean si su elemento no está se deciden al empezar (esperando un momento a que la pantalla termine de cargar).
  private async decidirSalteados() {
    const candidatos = this.pasos.map((paso, k) => ({ paso, k })).filter(({ paso }) => paso.siNoEsta === "saltear" && paso.tour && !paso.pantalla && !paso.enModal);
    if (!candidatos.length) return;
    await esperar(() => candidatos.every(({ paso }) => buscarElemento(paso.tour!)), ESPERA_ELEMENTO_MS);
    for (const { paso, k } of candidatos) this.decididos.set(k, buscarElemento(paso.tour!) !== null);
  }

  siguiente = () => {
    if (!this.activa) return;
    if (this.indice >= this.pasos.length - 1) return this.terminar("completo");
    void this.mostrar(this.indice + 1, 1);
  };

  anterior = () => {
    if (!this.activa || this.indice === 0) return;
    void this.mostrar(this.indice - 1, -1);
  };

  terminar(motivo: MotivoDeFin) {
    if (!this.activa) return;
    this.activa = false;
    this.ficha++;
    window.removeEventListener("keydown", this.alApretarTecla, true);
    window.removeEventListener("resize", this.pedirRefresco);
    document.removeEventListener("input", this.pedirRefresco, true);
    document.removeEventListener("change", this.pedirRefresco, true);
    this.observador?.disconnect();
    cancelAnimationFrame(this.refrescoPendiente);
    this.limpiarOyentesDelPaso();
    // `destroy` también dispara los avisos de la librería: ya está desactivada la sesión, así que no hacen nada.
    this.motor?.destroy();
    this.motor = null;
    this.cerrarCajon();
    this.entorno.alTerminar?.(motivo);
  }

  private limpiarOyentesDelPaso() {
    for (const quitar of this.oyentesDelPaso) quitar();
    this.oyentesDelPaso = [];
  }

  // Esc cierra solo el tutorial: se atrapa antes de que llegue a la ventana o a la pantalla. Alt + flechas = siguiente/anterior.
  private alApretarTecla = (e: KeyboardEvent) => {
    if (!this.activa || e.isComposing) return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopImmediatePropagation();
      this.terminar("escape");
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "ArrowRight") {
        if (!this.pasoPideClicSinCumplir()) this.siguiente();
      } else this.anterior();
    }
  };

  private clicPendiente = false;
  private pasoPideClicSinCumplir() {
    return this.clicPendiente;
  }

  private pedirRefresco = () => {
    if (!this.activa || !this.motor) return;
    cancelAnimationFrame(this.refrescoPendiente);
    this.refrescoPendiente = requestAnimationFrame(() => {
      if (this.activa && this.motor?.isActive()) this.motor.refresh();
    });
  };

  private alCambiarLaPantalla = (cambios: MutationRecord[]) => {
    if (!this.activa) return;
    // Lo que dibuja la propia librería no cuenta (si no, cada refresco dispararía otro).
    const propios = (nodo: Node) => nodo instanceof Element && (nodo.matches(NODOS_DEL_TUTORIAL) || nodo.closest(NODOS_DEL_TUTORIAL) !== null);
    const ajenos = cambios.some((c) => !propios(c.target) && ![...c.addedNodes, ...c.removedNodes].every(propios));
    if (!ajenos) return;
    // La ventana del paso se cerró: el tutorial no puede seguir señalando algo que ya no está.
    if (this.pasos[this.indice]?.enModal && !hayModal()) return this.terminar("modal-cerrado");
    this.pedirRefresco();
  };

  private cerrarCajon() {
    if (!this.cajonAbiertoPorNosotros) return;
    this.cajonAbiertoPorNosotros = false;
    document.querySelector<HTMLButtonElement>('button[aria-label="Cerrar menú"]')?.click();
  }

  private async abrirCajonSiHaceFalta(tour: string): Promise<HTMLElement | null> {
    const abrir = document.querySelector<HTMLButtonElement>('button[aria-label="Abrir menú"]');
    if (!abrir || !visible(abrir)) return null;
    abrir.click();
    this.cajonAbiertoPorNosotros = true;
    return esperar(() => buscarElemento(tour), ESPERA_ELEMENTO_MS);
  }

  // Muestra el paso `i`. `sentido` dice hacia dónde seguir si el paso se saltea.
  private async mostrar(i: number, sentido: 1 | -1): Promise<void> {
    try {
      await this.mostrarPaso(i, sentido);
    } catch (error) {
      // Nunca se deja el tutorial cortado por un error inesperado: el paso se explica sin señalar nada.
      console.warn("[tutorial] el paso", i, "falló; se muestra sin señalar un elemento:", error);
      if (this.activa && i >= 0 && i < this.pasos.length) {
        try {
          this.indice = i;
          this.dibujar(i, this.pasos[i]!, null);
        } catch (segundo) {
          console.warn("[tutorial] no se pudo mostrar el paso", i, segundo);
          this.terminar("cerrado");
        }
      }
    }
  }

  private async mostrarPaso(i: number, sentido: 1 | -1): Promise<void> {
    const ficha = ++this.ficha;
    const vigente = () => this.activa && ficha === this.ficha;
    this.limpiarOyentesDelPaso();
    this.clicPendiente = false;

    if (i < 0) return this.mostrarPaso(0, 1);
    if (i >= this.pasos.length) return this.terminar("completo");
    this.indice = i;
    const paso = this.pasos[i]!;

    // El cajón del menú del celular: se cierra al pasar a un paso que no lo necesita.
    if (!paso.enMenu && this.cajonAbiertoPorNosotros) {
      this.cerrarCajon();
      await dormir(250);
      if (!vigente()) return;
    }

    // La ventana (modal) de este paso: si se cerró, el tutorial termina; si recién se está abriendo, se espera un momento.
    if (paso.enModal && !(await esperar(hayModal, ESPERA_VENTANA_MS))) return vigente() ? this.terminar("modal-cerrado") : undefined;
    if (!vigente()) return;

    // Un paso que sigue a un clic que navega: esperar la pantalla nueva.
    if (paso.pantalla) await esperar(() => this.entorno.rutaActual().startsWith(paso.pantalla!), ESPERA_NAVEGACION_MS);
    if (!vigente()) return;

    let el: HTMLElement | null = null;
    if (paso.tour) {
      el = buscarElemento(paso.tour);
      if (!el && paso.enMenu) el = await this.abrirCajonSiHaceFalta(paso.tour);
      if (!el) el = await esperar(() => buscarElemento(paso.tour!), ESPERA_ELEMENTO_MS);
      if (!vigente()) return;
      if (!el) console.warn(`[tutorial] no está en pantalla «${paso.tour}»: el paso se ${paso.siNoEsta === "saltear" ? "saltea" : "explica sin señalarlo"}`);
      if (!el && paso.siNoEsta === "saltear") {
        this.decididos.set(i, false);
        return this.mostrarPaso(i + sentido, sentido);
      }
    }

    this.dibujar(i, paso, el);
  }

  private dibujar(i: number, paso: PasoDeTutorial, el: HTMLElement | null) {
    this.motor?.destroy();
    // El contador cuenta solo los pasos que se muestran: uno que se saltea (por ejemplo el selector de hijo con un solo hijo) no
    // existe para quien mira, así que el primero siempre es «1 de N» y el último dice «Listo».
    this.decididos.set(i, true);
    const seMuestra = (k: number) => this.decididos.get(k) ?? true;
    const vigentes = this.pasos.map((_, k) => k).filter(seMuestra);
    const total = vigentes.length;
    const posicion = vigentes.indexOf(i) + 1;
    const esUltimo = i === vigentes[vigentes.length - 1];
    const esPrimero = i === vigentes[0];
    const pideClic = !!paso.pideClic && !!el;
    this.clicPendiente = pideClic;

    const paraDriver: DriveStep = {
      popover: {
        title: paso.titulo,
        description: paso.texto,
        showProgress: total > 1,
        progressText: `${posicion} de ${total}`,
        showButtons: ["previous", "next", "close"],
        disableButtons: [...(esPrimero ? (["previous"] as const) : []), ...(pideClic ? (["next"] as const) : [])],
        nextBtnText: esUltimo ? "Listo" : "Siguiente",
        prevBtnText: "Anterior",
        closeBtnLabel: "Cerrar el tutorial",
        ...(pideClic ? { instruction: "Apretá el botón resaltado para seguir." } : {}),
        onNextClick: () => this.siguiente(),
        onPrevClick: () => this.anterior(),
        onCloseClick: () => this.terminar("cerrado"),
        onPopoverRender: (globo) => this.agregarBotonesExtra(globo.footer),
      },
    };
    if (el) {
      const sujeto = el;
      // Se vuelve a buscar en cada refresco: si la pantalla reemplazó el elemento, el recorte lo sigue.
      paraDriver.element = () => (paso.tour ? buscarElemento(paso.tour) : null) ?? sujeto;
    }

    this.motor = driver({
      animate: true,
      smoothScroll: true,
      // El tutorial no toma el foco: la ventana y el campo donde se escribe lo conservan.
      focus: "none",
      allowKeyboardControl: false,
      allowClose: false,
      overlayClickBehavior: "none",
      stagePadding: 6,
      stageRadius: 4,
      popoverClass: "tutorial-babylon",
    });
    this.motor.highlight(paraDriver);

    if (pideClic && el) {
      const alHacerClic = () => {
        const ficha = this.ficha;
        void dormir(PAUSA_TRAS_CLIC_MS).then(() => {
          if (this.activa && ficha === this.ficha) this.siguiente();
        });
      };
      el.addEventListener("click", alHacerClic, { once: true });
      this.oyentesDelPaso.push(() => el.removeEventListener("click", alHacerClic));
    }
  }

  private agregarBotonesExtra(pie: HTMLElement) {
    const extra = this.entorno.botonesExtra;
    if (!extra?.length) return;
    pie.style.flexWrap = "wrap";
    const fila = document.createElement("div");
    fila.className = "tutorial-extra";
    for (const boton of extra) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tutorial-extra-boton";
      b.textContent = boton.texto;
      b.addEventListener("click", () => boton.alApretar());
      fila.appendChild(b);
    }
    pie.appendChild(fila);
  }
}
