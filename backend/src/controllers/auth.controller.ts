import { Request, Response } from "express";
import jwt from "jsonwebtoken";
import { GetCommand, PutCommand } from "@aws-sdk/lib-dynamodb";
import { SNSClient, PublishCommand, SubscribeCommand } from "@aws-sdk/client-sns";
import { docClient } from "../config/dynamo";

const JWT_SECRET = () => process.env.JWT_SECRET;
const snsClient = new SNSClient({ region: process.env.AWS_REGION });

export async function registrarUsuario(req: Request, res: Response) {
    try {
        const { email, password, nombre } = req.body || {};
        const emailLimpio = typeof email === "string" ? email.trim().toLowerCase() : "";

        if (!emailLimpio || !password || !nombre) {
            return res.status(400).json({ error: "Nombre, correo y contraseña son obligatorios" });
        }

        if (String(password).length < 6) {
            return res.status(400).json({ error: "La contraseña debe tener al menos 6 caracteres" });
        }

        const existente = await docClient.send(
            new GetCommand({ TableName: "USUARIOS", Key: { email: emailLimpio } })
        );

        if (existente.Item) {
            return res.status(409).json({ error: "Este correo ya está registrado" });
        }

        const password_hash = await Bun.password.hash(String(password));
        const nuevoUsuario = {
            email: emailLimpio,
            nombre: String(nombre).trim(),
            password_hash,
            creado_en: new Date().toISOString(),
        };

        await docClient.send(new PutCommand({
            TableName: "USUARIOS", Item: nuevoUsuario
        }));

        const token = jwt.sign({
            email: nuevoUsuario.email, nombre: nuevoUsuario.nombre
        }, JWT_SECRET(), {
            expiresIn: "7d",
        });

        const topicArn = process.env.SNS_TOPIC_ARN;
        if (topicArn) {
            try {
                await snsClient.send(new SubscribeCommand({
                    TopicArn: topicArn,
                    Protocol: "email",
                    Endpoint: nuevoUsuario.email,
                    Attributes: {
                        FilterPolicy: JSON.stringify({ usuario_email: [nuevoUsuario.email] })
                    }
                }));
            } catch (snsError) {
                console.log("No se pudo suscribir a SNS:", snsError);
            }
        }

        res.status(201).json({ token, usuario: { email: nuevoUsuario.email, nombre: nuevoUsuario.nombre } });

    } catch (error) {
        console.error("Error al registrar usuario:", error);
        res.status(500).json({ error: "Error interno del backend" });
    }
}

export async function iniciarSesion(req: Request, res: Response) {
    try {
        const { email, password } = req.body || {};
        const emailLimpio = typeof email === "string" ? email.trim().toLowerCase() : "";

        if (!emailLimpio || !password) {
            return res.status(400).json({ error: "Correo y contraseña son obligatorios" });
        }

        const respuesta = await docClient.send(
            new GetCommand({ TableName: "USUARIOS", Key: { email: emailLimpio } })
        );
        const usuario = respuesta.Item;

        if (!usuario || !(await Bun.password.verify(String(password), usuario.password_hash))) {
            return res.status(401).json({ error: "Credenciales inválidas" });
        }

        const token = jwt.sign({ email: usuario.email, nombre: usuario.nombre },
            JWT_SECRET(), {
            expiresIn: "7d",
        });

        res.json({ token, usuario: { email: usuario.email, nombre: usuario.nombre } });
    } catch (error) {
        console.error("Error al iniciar sesión:", error);
        res.status(500).json({ error: "Error interno del backend" });
    }
}