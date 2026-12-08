import { Injectable, computed, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, tap } from 'rxjs';

export interface UsuarioAuth {
    email: string;
    nombre: string;
}

interface AuthResponse {
    token: string;
    usuario: UsuarioAuth;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
    private http = inject(HttpClient);
    private authUrl = window.location.hostname === 'localhost' ? 'http://localhost:3000/api/auth' : 'http://52.200.215.119:3000/api/auth';
    private tokenSignal = signal<string | null>(this.leerStorage('auth_token'));
    private usuarioSignal = signal<UsuarioAuth | null>(this.leerUsuario());

    usuarioActual = this.usuarioSignal.asReadonly();
    estaAutenticado = computed(() => !!this.tokenSignal());

    obtenerToken(): string | null {
        return this.tokenSignal();
    }

    login(email: string, password: string): Observable<AuthResponse> {
        return this.http.post<AuthResponse>(`${this.authUrl}/login`, { email, password }).pipe(tap((res) => this.guardarSesion(res)));
    }

    register(nombre: string, email: string, password: string): Observable<AuthResponse> {
        return this.http.post<AuthResponse>(`${this.authUrl}/register`, { nombre, email, password }).pipe(tap((res) => this.guardarSesion(res)));
    }

    cerrarSesion() {
        localStorage.removeItem('auth_token');
        localStorage.removeItem('auth_user');
        this.tokenSignal.set(null);
        this.usuarioSignal.set(null);
    }

    private guardarSesion(res: AuthResponse) {
        localStorage.setItem('auth_token', res.token);
        localStorage.setItem('auth_user', JSON.stringify(res.usuario));
        this.tokenSignal.set(res.token);
        this.usuarioSignal.set(res.usuario);
    }

    private leerStorage(clave: string): string | null {
        try {
            return localStorage.getItem(clave);
        } catch {
            return null;
        }
    }

    private leerUsuario(): UsuarioAuth | null {
        try {
            const raw = localStorage.getItem('auth_user');
            return raw ? JSON.parse(raw) : null;
        } catch {
            return null;
        }
    }
}