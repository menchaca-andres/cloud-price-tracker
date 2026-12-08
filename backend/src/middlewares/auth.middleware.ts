import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

export interface AuthRequest extends Request {
    usuario?: {
        email: string;
        nombre: string;
    };
}

export function verificarToken(req: AuthRequest, res: Response, next: NextFunction) {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith("Bearer ") ? authHeader.slice(7) : null;

    if (!token) {
        return res.status(401).json({ error: "Token de autorización requerido " });
    }

    try {
        const secret = process.env.JWT_SECRET;
        const payload = jwt.verify(token, secret) as { email: string; nombre: string };
        req.usuario = { email: payload.email, nombre: payload.nombre };
        next();
    } catch (error: any) {
        return res.status(401).json({ error: "Token inválido o expirado " });
    }
}