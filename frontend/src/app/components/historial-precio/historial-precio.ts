import { Component, computed, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { Producto, PuntoHistorial } from '../../models/producto.model';

interface PuntoGrafica {
  x: number;
  y: number;
  precio: number;
  moneda: string;
  timestamp: string;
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

  puntoEnfocado = signal<PuntoGrafica | null>(null);

  puntosValidos = computed(() =>
    this.historial().filter((h) => typeof h.precio === 'number' && h.precio > 0)
  );

  estadisticas = computed(() => {
    const validos = this.puntosValidos();
    if (validos.length === 0) {
      return null;
    }

    const precios = validos.map((p) => p.precio);
    const minimo = Math.min(...precios);
    const maximo = Math.max(...precios);
    const primero = precios[0];
    const ultimo = precios[precios.length - 1];
    const variacionPct =
      validos.length >= 2 && primero > 0
        ? ((ultimo - primero) / primero) * 100
        : null;

    const actual = this.producto().precio_actual;
    const enMinimoHistorico =
      actual !== null && actual > 0 && actual <= minimo;

    return {
      minimo,
      maximo,
      ultimo,
      moneda: validos[validos.length - 1].moneda || this.producto().moneda,
      variacionPct,
      enMinimoHistorico,
    };
  });

  grafica = computed(() => {
    const validos = this.puntosValidos();
    if (validos.length === 0) {
      return null;
    }

    const width = 420;
    const height = 168;
    const pad = { top: 20, right: 16, bottom: 22, left: 52 };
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
      minVal = Math.max(0, minVal - rango * 0.15);
      maxVal = maxVal + rango * 0.15;
    }

    const scaleY = (val: number) =>
      pad.top + plotH - ((val - minVal) / (maxVal - minVal)) * plotH;

    const puntos: PuntoGrafica[] = validos.map((item, idx) => {
      const x =
        validos.length === 1
          ? pad.left + plotW / 2
          : pad.left + (idx / (validos.length - 1)) * plotW;
      return {
        x: Number(x.toFixed(1)),
        y: Number(scaleY(item.precio).toFixed(1)),
        precio: item.precio,
        moneda: item.moneda,
        timestamp: item.timestamp,
      };
    });

    const linePath = puntos
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
      .join(' ');

    const baseY = pad.top + plotH;
    const areaPath =
      puntos.length > 1
        ? `${linePath} L ${puntos[puntos.length - 1].x} ${baseY} L ${puntos[0].x} ${baseY} Z`
        : '';

    const objetivoY = Number(scaleY(objetivo).toFixed(1));
    const midVal = (minVal + maxVal) / 2;

    const yTicks = [
      { y: pad.top, label: this.formatearCompacto(maxVal) },
      { y: pad.top + plotH / 2, label: this.formatearCompacto(midVal) },
      { y: baseY, label: this.formatearCompacto(minVal) },
    ];

    return {
      width,
      height,
      pad,
      baseY,
      puntos,
      linePath,
      areaPath,
      objetivoY,
      yTicks,
    };
  });

  formatearVariacion(pct: number | null): string {
    if (pct === null) return 'Sin cambios';
    if (Math.abs(pct) < 0.05) return '0.0%';
    const signo = pct > 0 ? '+' : '';
    return `${signo}${pct.toFixed(1)}%`;
  }

  private formatearCompacto(val: number): string {
    if (val >= 10000) return `${(val / 1000).toFixed(1)}k`;
    return Number.isInteger(val) ? String(val) : val.toFixed(0);
  }
}
