import { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { AuthService } from '../services/auth.service';

export const authInterceptor: HttpInterceptorFn = (req, next) => {
    const auth = inject(AuthService);
    const token = auth.obtenerToken();

    const peticion = token ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : req;

    return next(peticion).pipe(
        catchError((err) => {
            if (err.status === 401 && !req.url.includes('/api/auth/')) {
                auth.cerrarSesion();
            }
            return throwError(() => err);
        })
    );
};