import { Component, inject, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuthService } from '../../services/auth.service';

@Component({
    selector: 'app-auth-card',
    imports: [FormsModule],
    templateUrl: 'auth-card.html',
    styleUrl: 'auth-card.scss',
})
export class AuthCard {
    private auth = inject(AuthService);

    autenticado = output<void>();

    modoRegistro = signal(false);
    cargando = signal(false);
    mostrarPassword = signal(false);
    error = signal('');

    nombre = '';
    email = '';
    password = '';

    cambiarModo(registro: boolean) {
        this.modoRegistro.set(registro);
        this.mostrarPassword.set(false);
        this.error.set('');
    }

    alternarPassword() {
        this.mostrarPassword.update((v) => !v);
    }

    enviar() {
        this.error.set('');
        this.cargando.set(true);

        const peticion$ = this.modoRegistro() ? this.auth.register(this.nombre, this.email, this.password) : this.auth.login(this.email, this.password);

        peticion$.subscribe({
            next: () => {
                this.cargando.set(false);
                this.autenticado.emit();
            },
            error: (err) => {
                this.cargando.set(false);
                this.error.set(err.error?.error || 'No se pudo completar la autenticación');
            },
        });
    }
}