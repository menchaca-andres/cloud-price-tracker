import { Component, input, output } from '@angular/core';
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

  esOferta(prod: Producto): boolean {
    return prod.precio_actual !== null && prod.precio_actual > 0 && prod.precio_actual <= prod.precio_objetivo;
  }
}
