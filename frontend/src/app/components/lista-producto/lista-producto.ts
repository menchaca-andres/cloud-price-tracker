import { Component, input, output, signal } from '@angular/core';
import { Producto } from '../../models/producto.model';

@Component({
  selector: 'app-lista-producto',
  templateUrl: './lista-producto.html',
  styleUrl: './lista-producto.scss',
})
export class ListaProducto {
  productos = input.required<Producto[]>();
  cargando = input<boolean>(false);
  activoId = input<string | null>(null);

  actualizar = output<void>();
  seleccionar = output<Producto>();
  alternarEstado = output<Producto>();
  eliminar = output<Producto>();

  confirmandoEliminarId = signal<string | null>(null);

  esOferta(prod: Producto): boolean {
    return prod.precio_actual !== null && prod.precio_actual > 0 && prod.precio_actual <= prod.precio_objetivo;
  }

  solicitarEliminar(id: string) {
    this.confirmandoEliminarId.set(id);
  }

  cancelarEliminar() {
    this.confirmandoEliminarId.set(null);
  }

  confirmarEliminar(prod: Producto) {
    this.confirmandoEliminarId.set(null);
    this.eliminar.emit(prod);
  }
}
