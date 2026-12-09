import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { AuthService } from './services/auth.service';
import { ProductosService } from './services/productos.service';
import { CrearProductoDto, Producto, PuntoHistorial } from './models/producto.model';
import { FormularioProducto } from './components/formulario-producto/formulario-producto';
import { ListaProducto } from './components/lista-producto/lista-producto';
import { HistorialPrecio } from './components/historial-precio/historial-precio';
import { AuthCard } from './components/auth-card/auth-card';

@Component({
  selector: 'app-root',
  imports: [FormularioProducto, ListaProducto, HistorialPrecio, AuthCard],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  private productosService = inject(ProductosService);
  readonly authService = inject(AuthService);

  productos = signal<Producto[]>([]);
  historialSeleccionado = signal<PuntoHistorial[]>([]);
  productoActivo = signal<Producto | null>(null);
  cargando = signal(false);
  esOscuro = signal(false);

  totalOfertas = computed(
    () =>
      this.productos().filter(
        (p) => p.precio_actual !== null && p.precio_actual > 0 && p.precio_actual <= p.precio_objetivo
      ).length
  );

  totalPendientes = computed(
    () => this.productos().filter((p) => p.precio_actual === null).length
  );

  ngOnInit() {
    this.sincronizarTema();
    window.addEventListener('storage', (e) => {
      if (e.key === 'color-scheme') this.sincronizarTema();
    });
    if (this.authService.estaAutenticado()) {
      this.cargarProductos();
    }
  }

  private obtenerPreferenciaSistema(): 'dark' | 'light' {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  private sincronizarTema() {
    let guardado: string | null = null;
    try {
      guardado = localStorage.getItem('color-scheme');
    } catch { }
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) meta.content = guardado ?? 'light dark';
    const actual = guardado === 'dark' || guardado === 'light' ? guardado : this.obtenerPreferenciaSistema();
    this.esOscuro.set(actual === 'dark');
  }

  establecerTema(objetivo: 'light' | 'dark') {
    const sistema = this.obtenerPreferenciaSistema();
    try {
      if (objetivo === sistema) {
        localStorage.removeItem('color-scheme');
      } else {
        localStorage.setItem('color-scheme', objetivo);
      }
    } catch { }
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
    if (meta) meta.content = objetivo === sistema ? 'light dark' : objetivo;
    this.esOscuro.set(objetivo === 'dark');
  }

  cargarProductos() {
    this.cargando.set(true);
    this.productosService.listar().subscribe({
      next: (res) => {
        this.productos.set(res.productos);
        this.cargando.set(false);
        const activo = this.productoActivo();
        if (activo) {
          const actualizado = res.productos.find((p) => p.id_producto === activo.id_producto);
          if (actualizado) this.productoActivo.set(actualizado);
        } else if (res.productos.length > 0) {
          this.onVerHistorial(res.productos[0]);
        }
      },
      error: () => this.cargando.set(false),
    });
  }

  onCrearProducto(dto: CrearProductoDto) {
    this.productosService.crear(dto).subscribe(() => this.cargarProductos());
  }

  onVerHistorial(producto: Producto) {
    this.productoActivo.set(producto);
    this.productosService.obtenerHistorial(producto.id_producto).subscribe((res) => {
      this.historialSeleccionado.set(res.historial);
    });
  }

  onAlternarEstado(producto: Producto) {
    const nuevoEstado = producto.estado === 'ACTIVO' ? 'PAUSADO' : 'ACTIVO';
    this.productosService.cambiarEstado(producto.id_producto, nuevoEstado).subscribe(() => {
      this.cargarProductos();
    });
  }

  onEliminarProducto(producto: Producto) {
    this.productosService.eliminar(producto.id_producto).subscribe(() => {
      if (this.productoActivo()?.id_producto === producto.id_producto) {
        this.productoActivo.set(null);
        this.historialSeleccionado.set([]);
      }
      this.cargarProductos();
    });
  }

  onCerrarSesion() {
    this.authService.cerrarSesion();
    this.productos.set([]);
    this.productoActivo.set(null);
    this.historialSeleccionado.set([]);
  }
}
