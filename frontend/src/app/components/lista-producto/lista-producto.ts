import { Component, computed, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Producto } from '../../models/producto.model';
import { decodificarTexto, extraerDominio } from '../../utils/texto';

@Component({
  selector: 'app-lista-producto',
  imports: [FormsModule],
  templateUrl: './lista-producto.html',
  styleUrl: './lista-producto.scss',
})
export class ListaProducto {
  productos = input.required<Producto[]>();
  cargando = input<boolean>(false);
  activoId = input<string | null>(null);

  actualizar = output<void>();
  seleccionar = output<Producto>();

  busqueda = signal('');

  productosFiltrados = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    if (!q) return this.productos();
    return this.productos().filter((p) => {
      const titulo = decodificarTexto(p.titulo).toLowerCase();
      const dominio = extraerDominio(p.url).toLowerCase();
      return titulo.includes(q) || dominio.includes(q);
    });
  });

  tituloLimpio(prod: Producto): string {
    return decodificarTexto(prod.titulo) || 'Pendiente de primera revisión';
  }

  dominio(prod: Producto): string {
    return extraerDominio(prod.url);
  }

  esOferta(prod: Producto): boolean {
    return prod.precio_actual !== null && prod.precio_actual > 0 && prod.precio_actual <= prod.precio_objetivo;
  }
}
