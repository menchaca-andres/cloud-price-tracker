import { Component, computed, effect, input, output, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Producto, PuntoHistorial } from '../../models/producto.model';
import { decodificarTexto, extraerDominio } from '../../utils/texto';

type RangoTemporal = '24h' | '7d' | '30d' | 'todo';

interface PuntoGrafica {
  x: number;
  y: number;
  precio: number;
  moneda: string;
  timestamp: string;
  captura_ruta?: string;
}

interface FilaHistorial extends PuntoHistorial {
  delta: number | null;
  etiqueta: 'Inicial' | 'Última' | null;
}

@Component({
  selector: 'app-historial-precio',
  imports: [DatePipe],
  templateUrl: './historial-precio.html',
  styleUrl: './historial-precio.scss',
})
export class HistorialPrecio {
  producto = input.required<Producto>();
  historial = input.required<PuntoHistorial[]>();

  alternarEstado = output<Producto>();
  eliminar = output<Producto>();

  rango = signal<RangoTemporal>('todo');
  soloCambios = signal(true);
  paginaActual = signal(1);
  readonly tamanoPagina = 8;
  indiceActivo = signal<number | null>(null);
  confirmandoEliminar = signal(false);

  readonly rangos: { id: RangoTemporal; label: string }[] = [
    { id: '24h', label: '24H' },
    { id: '7d', label: '7D' },
    { id: '30d', label: '30D' },
    { id: 'todo', label: 'Todo' },
  ];

  constructor() {
    effect(() => {
      this.producto();
      this.indiceActivo.set(null);
      this.paginaActual.set(1);
      this.confirmandoEliminar.set(false);
    });
  }

  tituloLimpio = computed(() => decodificarTexto(this.producto().titulo) || this.producto().id_producto);
  dominio = computed(() => extraerDominio(this.producto().url));

  historialOrdenado = computed(() =>
    [...this.historial()].sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
  );

  puntosValidos = computed(() =>
    this.historialOrdenado().filter((h) => typeof h.precio === 'number' && h.precio > 0)
  );

  puntosEnRango = computed(() => {
    const validos = this.puntosValidos();
    const r = this.rango();
    if (r === 'todo' || validos.length === 0) return validos;

    const horas = r === '24h' ? 24 : r === '7d' ? 24 * 7 : 24 * 30;
    const corte = Date.now() - horas * 3600 * 1000;
    return validos.filter((p) => Date.parse(p.timestamp) >= corte);
  });

  estadisticas = computed(() => {
    const fuente = this.puntosEnRango().length > 0 ? this.puntosEnRango() : this.puntosValidos();
    if (fuente.length === 0) return null;

    const precios = fuente.map((p) => p.precio);
    const minimo = Math.min(...precios);
    const maximo = Math.max(...precios);
    const primero = precios[0];
    const ultimo = precios[precios.length - 1];
    const variacionPct = fuente.length >= 2 && primero > 0 ? ((ultimo - primero) / primero) * 100 : null;
    const actual = this.producto().precio_actual ?? ultimo;
    const objetivo = this.producto().precio_objetivo;
    const enMinimoHistorico = actual > 0 && actual <= Math.min(...this.puntosValidos().map((p) => p.precio));
    const diferenciaObjetivo = actual - objetivo;

    let tendencia: 'down' | 'up' | 'flat' = 'flat';
    if (actual <= objetivo || (variacionPct !== null && variacionPct < -0.05)) tendencia = 'down';
    else if (variacionPct !== null && variacionPct > 0.05) tendencia = 'up';

    return {
      minimo,
      maximo,
      ultimo,
      actual,
      moneda: fuente[fuente.length - 1].moneda || this.producto().moneda,
      variacionPct,
      enMinimoHistorico,
      diferenciaObjetivo,
      tendencia,
      totalLecturas: this.puntosValidos().length,
    };
  });

  grafica = computed(() => {
    const validos = this.puntosEnRango();
    if (validos.length === 0) return null;

    const width = 760;
    const height = 256;
    const pad = { top: 28, right: 64, bottom: 26, left: 10 };
    const plotW = width - pad.left - pad.right;
    const plotH = height - pad.top - pad.bottom;

    const objetivo = this.producto().precio_objetivo;
    const valores = [...validos.map((v) => v.precio), objetivo];
    let minVal = Math.min(...valores);
    let maxVal = Math.max(...valores);

    if (minVal === maxVal) {
      const margen = Math.max(minVal * 0.1, 1);
      minVal = Math.max(0, minVal - margen);
      maxVal = maxVal + margen;
    } else {
      const rango = maxVal - minVal;
      minVal = Math.max(0, minVal - rango * 0.12);
      maxVal = maxVal + rango * 0.14;
    }

    const scaleY = (val: number) => pad.top + plotH - ((val - minVal) / (maxVal - minVal)) * plotH;

    const tiempos = validos.map((v) => Date.parse(v.timestamp));
    const tMin = tiempos[0];
    const tMax = tiempos[tiempos.length - 1];
    const usarTiempo = validos.length > 1 && tMax > tMin;

    const puntos: PuntoGrafica[] = validos.map((item, idx) => {
      const ratio = validos.length === 1 ? 0.5 : usarTiempo ? (tiempos[idx] - tMin) / (tMax - tMin) : idx / (validos.length - 1);
      return {
        x: Number((pad.left + ratio * plotW).toFixed(1)),
        y: Number(scaleY(item.precio).toFixed(1)),
        precio: item.precio,
        moneda: item.moneda,
        timestamp: item.timestamp,
        captura_ruta: item.captura_ruta,
      };
    });

    const linePath = puntos.map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`).join(' ');
    const baseY = pad.top + plotH;
    const areaPath =
      puntos.length > 1 ? `${linePath} L ${puntos[puntos.length - 1].x} ${baseY} L ${puntos[0].x} ${baseY} Z` : '';

    const yTicks = [0, 1, 2, 3].map((i) => {
      const frac = i / 3;
      const val = maxVal - frac * (maxVal - minVal);
      return { y: Number((pad.top + frac * plotH).toFixed(1)), label: this.formatearCompacto(val) };
    });

    const spanHoras = (tMax - tMin) / 3600000;
    const totalX = Math.min(5, validos.length);
    const xTicks: { x: number; label: string }[] = [];
    for (let i = 0; i < totalX; i++) {
      const frac = totalX === 1 ? 0.5 : i / (totalX - 1);
      const t = usarTiempo ? tMin + frac * (tMax - tMin) : tiempos[Math.round(frac * (validos.length - 1))];
      xTicks.push({
        x: Number((pad.left + frac * plotW).toFixed(1)),
        label: this.formatearEjeX(t, spanHoras),
      });
    }

    return {
      width,
      height,
      pad,
      baseY,
      puntos,
      linePath,
      areaPath,
      objetivoY: Number(scaleY(objetivo).toFixed(1)),
      yTicks,
      xTicks,
    };
  });

  puntoEnfocado = computed(() => {
    const g = this.grafica();
    const idx = this.indiceActivo();
    if (!g || idx === null || idx < 0 || idx >= g.puntos.length) return null;
    return g.puntos[idx];
  });

  calloutX = computed(() => {
    const g = this.grafica();
    const pt = this.puntoEnfocado();
    if (!g || !pt) return 0;
    return Math.min(Math.max(pt.x, g.pad.left + 48), g.width - g.pad.right - 48);
  });

  filasHistorial = computed<FilaHistorial[]>(() => {
    const ordenado = this.historialOrdenado();
    if (ordenado.length === 0) return [];

    const todas: FilaHistorial[] = ordenado.map((item, idx) => {
      const prev = idx > 0 ? ordenado[idx - 1] : null;
      const delta = prev && item.precio !== prev.precio ? item.precio - prev.precio : null;
      const etiqueta = idx === 0 ? 'Inicial' : idx === ordenado.length - 1 ? 'Última' : null;
      return { ...item, delta, etiqueta };
    });

    const filtradas = this.soloCambios()
      ? todas.filter((f, idx) => idx === 0 || idx === todas.length - 1 || f.delta !== null)
      : todas;

    return [...filtradas].reverse();
  });

  totalPaginas = computed(() => Math.max(1, Math.ceil(this.filasHistorial().length / this.tamanoPagina)));

  paginaSegura = computed(() => Math.min(this.paginaActual(), this.totalPaginas()));

  filasPaginadas = computed(() => {
    const inicio = (this.paginaSegura() - 1) * this.tamanoPagina;
    return this.filasHistorial().slice(inicio, inicio + this.tamanoPagina);
  });

  rangoPaginacion = computed(() => {
    const total = this.filasHistorial().length;
    if (total === 0) return null;
    const inicio = (this.paginaSegura() - 1) * this.tamanoPagina + 1;
    const fin = Math.min(inicio + this.tamanoPagina - 1, total);
    return { inicio, fin, total };
  });

  totalCambios = computed(() => {
    const ordenado = this.historialOrdenado();
    let count = 0;
    for (let i = 1; i < ordenado.length; i++) {
      if (ordenado[i].precio !== ordenado[i - 1].precio) count++;
    }
    return count;
  });

  cambiarFiltroCambios(solo: boolean) {
    this.soloCambios.set(solo);
    this.paginaActual.set(1);
  }

  irAPagina(pagina: number) {
    const segura = Math.min(Math.max(1, pagina), this.totalPaginas());
    this.paginaActual.set(segura);
  }

  cambiarRango(r: RangoTemporal) {
    this.rango.set(r);
    this.indiceActivo.set(null);
  }

  onScrub(event: PointerEvent) {
    const g = this.grafica();
    if (!g || g.puntos.length === 0) return;

    const svg = event.currentTarget as SVGSVGElement;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;

    const svgX = ((event.clientX - rect.left) / rect.width) * g.width;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < g.puntos.length; i++) {
      const dist = Math.abs(g.puntos[i].x - svgX);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    this.indiceActivo.set(bestIdx);
  }

  onKeyScrub(event: KeyboardEvent) {
    const g = this.grafica();
    if (!g || g.puntos.length === 0) return;

    const actual = this.indiceActivo();
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      this.indiceActivo.set(actual === null ? 0 : Math.min(g.puntos.length - 1, actual + 1));
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      this.indiceActivo.set(actual === null ? g.puntos.length - 1 : Math.max(0, actual - 1));
    } else if (event.key === 'Escape') {
      this.indiceActivo.set(null);
    }
  }

  confirmarEliminar() {
    this.confirmandoEliminar.set(false);
    this.eliminar.emit(this.producto());
  }

  formatearVariacion(pct: number | null): string {
    if (pct === null) return '0.0%';
    if (Math.abs(pct) < 0.05) return '0.0%';
    return `${pct > 0 ? '+' : ''}${pct.toFixed(1)}%`;
  }

  private formatearCompacto(val: number): string {
    if (val >= 10000) return `${(val / 1000).toFixed(1)}k`;
    return Number.isInteger(val) ? String(val) : val.toFixed(0);
  }

  private formatearEjeX(ms: number, spanHoras: number): string {
    const d = new Date(ms);
    if (spanHoras <= 28) {
      return d.toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', hour12: false });
    }
    return d.toLocaleDateString('es-BO', { day: 'numeric', month: 'short' });
  }
}
