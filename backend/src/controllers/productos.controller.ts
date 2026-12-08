import { Request, Response } from "express";
import { docClient } from "../config/dynamo";
import { PutCommand, ScanCommand, QueryCommand, UpdateCommand, DeleteCommand, GetCommand } from "@aws-sdk/lib-dynamodb";
import { randomUUID } from "crypto";
import { AuthRequest } from "../middlewares/auth.middleware";

// post /api/productos - registrar nuevo producto
export async function crearProducto(req: AuthRequest, res: Response) {
    try {
        const { url, precio_objetivo, moneda = "BOB" } = req.body || {};

        if (!url || !precio_objetivo) {
            return res.status(400).json({ error: "URL y precio objetivo son obligatorios" });
        }

        const nuevoProducto = {
            id_producto: randomUUID(),
            url,
            precio_objetivo: Number(precio_objetivo),
            precio_actual: null,
            moneda,
            usuario_email: req.usuario!.email,
            estado: "ACTIVO",
            creado_en: new Date().toISOString()
        };

        await docClient.send(new PutCommand({
            TableName: "PRODUCTOS",
            Item: nuevoProducto
        }));

        res.status(201).json({ mensaje: "Producto registrado con éxito", producto: nuevoProducto });
    } catch (error) {
        console.error("Error al registrar producto:", error);
        res.status(500).json({ error: "Error interno del backend" });
    }
}

// get /api/productos - listar productos
export async function listarProductos(req: AuthRequest, res: Response) {
    try {
        const respuesta = await docClient.send(new ScanCommand({
            TableName: "PRODUCTOS",
            FilterExpression: "usuario_email = :email",
            ExpressionAttributeValues: { ":email": req.usuario!.email }
        }));

        res.json({
            total: respuesta.Items?.length || 0,
            productos: respuesta.Items || []
        });
    } catch (error) {
        console.error("Error al listar productos:", error);
        res.status(500).json({ error: "Error interno del backend" });
    }
}

// get /api/productos/:id/historial
export async function obtenerHistorial(req: AuthRequest, res: Response) {
    try {
        const { id_historial } = req.params;

        const prod = await docClient.send(
            new GetCommand({
                TableName: "PRODUCTOS",
                Key: { id_producto: id_historial }
            })
        );

        if (!prod.Item || prod.Item.usuario_email !== req.usuario!.email) {
            return res.status(404).json({ error: "Producto no encontrado" });
        }

        const respuesta = await docClient.send(new QueryCommand({
            TableName: "HISTORIAL_PRECIOS",
            KeyConditionExpression: "id_historial = :id_historial",
            ExpressionAttributeValues: { ":id_historial": id_historial },
            ScanIndexForward: true
        }));

        res.json({
            id_historial,
            total_puntos: respuesta.Items?.length || 0,
            historial: respuesta.Items || []
        });
    } catch (error) {
        console.error("Error al obtener historial:", error);
        res.status(500).json({ error: "Error interno del backend" });
    }
}

// patch /api/productos/:id/estado - pausar o reanudar monitoreo
export async function cambiarEstadoProducto(req: AuthRequest, res: Response) {
    try {
        const { id } = req.params;
        const { estado } = req.body || {};

        if (estado !== "ACTIVO" && estado !== "PAUSADO") {
            return res.status(400).json({ error: "El estado debe ser ACTIVO o PAUSADO" });
        }

        const respuesta = await docClient.send(new UpdateCommand({
            TableName: "PRODUCTOS",
            Key: { id_producto: id },
            UpdateExpression: "SET estado = :estado",
            ConditionExpression: "usuario_email = :email",
            ExpressionAttributeValues: { ":estado": estado, ":email": req.usuario!.email },
            ReturnValues: "ALL_NEW"
        }));

        res.json({
            mensaje: `Estado actualizado a ${estado}`,
            producto: respuesta.Attributes
        });
    } catch (error: any) {
        if (error.name === "ConditionalCheckFailedException") {
            return res.status(404).json({ error: "Producto no encontrado" });
        }
        console.error("Error al cambiar estado del producto:", error);
        res.status(500).json({ error: "Error interno del backend" });
    }
}

// delete /api/productos/:id - eliminar producto y su historial
export async function eliminarProducto(req: AuthRequest, res: Response) {
    try {
        const { id } = req.params;

        await docClient.send(new DeleteCommand({
            TableName: "PRODUCTOS",
            Key: { id_producto: id },
            ConditionExpression: "usuario_email = :email",
            ExpressionAttributeValues: { ":email": req.usuario!.email }
        }));

        const historial = await docClient.send(new QueryCommand({
            TableName: "HISTORIAL_PRECIOS",
            KeyConditionExpression: "id_historial = :id",
            ExpressionAttributeValues: { ":id": id }
        }));

        for (const item of historial.Items || []) {
            await docClient.send(new DeleteCommand({
                TableName: "HISTORIAL_PRECIOS",
                Key: {
                    id_historial: item.id_historial,
                    timestamp: item.timestamp
                }
            }));
        }

        res.json({ mensaje: "Producto eliminado con éxito", id_producto: id });
    } catch (error: any) {
        if (error.name === "ConditionalCheckFailedException") {
            return res.status(404).json({ error: "Producto no encontrado" });
        }
        console.error("Error al eliminar producto:", error);
        res.status(500).json({ error: "Error interno del backend" });
    }
}