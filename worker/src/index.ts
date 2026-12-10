import { ProductoExtraido } from "./extraer";
import { docClient } from "./config/dynamo";
import { PutCommand, ScanCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";

const snsClient = new SNSClient({ region: process.env.AWS_REGION });

type TipoAlerta = "OFERTA" | "BAJA" | "SUBA";

interface Producto {
    id_producto: string;
    url: string;
    precio_objetivo: number;
    precio_actual?: number | null;
    ultimo_precio_alertado?: number;
    usuario_email?: string;
}

async function enviarAlertaSNS(producto: Producto, titulo: string, precio: number, moneda: string, tipo: TipoAlerta, precioAnterior: number | null) {
    const topicArn = process.env.SNS_TOPIC_ARN;
    const tituloCorto = titulo.replace(/\s+/g, " ").trim().slice(0, 55);

    const encabezados: Record<TipoAlerta, { asunto: string; tituloMsg: string }> = {
        OFERTA: { asunto: `Oferta detectada: ${tituloCorto}`, tituloMsg: "OFERTA DETECTADA" },
        BAJA: { asunto: `Baja de precio: ${tituloCorto}`, tituloMsg: "BAJA DE PRECIO DETECTADA" },
        SUBA: { asunto: `Aumento de precio: ${tituloCorto}`, tituloMsg: "AUMENTO DE PRECIO DETECTADO" },
    };

    const lineas = [
        encabezados[tipo].tituloMsg,
        "",
        `Producto: ${titulo}`,
        ...(precioAnterior !== null ? [`Precio anterior: ${precioAnterior} ${moneda}`, `Precio actual: ${precio} ${moneda} (${precio > precioAnterior ? "+" : ""}${Number((precio - precioAnterior).toFixed(2))} ${moneda})`,] : [`Precio actual: ${precio} ${moneda}`]),
        `Precio objetivo: ${producto.precio_objetivo} ${moneda}`,
        `Enlace: ${producto.url}`,
    ];
    const mensaje = lineas.join("\n");

    if (!topicArn) {
        console.log(`Alerta SIMULADA [${tipo}] para ${producto.usuario_email}\n${mensaje}`);
        return;
    }

    const destinatario = (producto.usuario_email || "").trim().toLowerCase();

    await snsClient.send(new PublishCommand({
        TopicArn: topicArn,
        Subject: encabezados[tipo].asunto,
        Message: mensaje,
        ...(destinatario && {
            MessageAttributes: {
                usuario_email: {
                    DataType: "String",
                    StringValue: destinatario
                }
            }
        })
    }));

    console.log(`Alerta REAL [${tipo}] enviada por Amazon SNS`);
}

function evaluarTipoAlerta(precioNuevo: number, precioAnterior: number | null, precioObjetivo: number): TipoAlerta | null {
    if (precioNuevo <= 0) return null;

    // Primera lectura: alertar solo si ya está dentro del precio objetivo
    if (precioAnterior === null) {
        return precioNuevo <= precioObjetivo ? "OFERTA" : null;
    }

    // Lecturas siguientes: alertar únicamente si el precio cambió
    if (precioNuevo === precioAnterior) return null;
    if (precioNuevo < precioAnterior) {
        return precioNuevo <= precioObjetivo ? "OFERTA" : "BAJA";
    }
    return "SUBA";
}

async function procesarProducto(producto: Producto) {
    console.log(`Procesando producto ID: ${producto.id_producto}`);

    try {
        const precioAnterior = typeof producto.precio_actual === "number" && producto.precio_actual > 0 ? producto.precio_actual : null;

        // extraer datos con playwright
        const datos = await ProductoExtraido(producto.url);
        const timestamp = new Date().toISOString();

        console.log(`${datos.titulo}, | ${datos.precio} | ${datos.moneda}`);

        // guardar en la tabla HISTORIAL_PRECIOS
        await docClient.send(new PutCommand({
            TableName: "HISTORIAL_PRECIOS",
            Item: {
                id_historial: producto.id_producto,
                timestamp,
                precio: datos.precio,
                moneda: datos.moneda,
                titulo: datos.titulo,
                captura_ruta: datos.captura_ruta
            }
        }));

        await docClient.send(new UpdateCommand({
            TableName: "PRODUCTOS",
            Key: { id_producto: producto.id_producto },
            UpdateExpression: "SET precio_actual = :precio, titulo = :titulo, moneda = :moneda, ultima_revision = :fecha",
            ExpressionAttributeValues: {
                ":precio": datos.precio,
                ":titulo": datos.titulo,
                ":moneda": datos.moneda,
                ":fecha": timestamp
            }
        }));
        console.log("Historial guardado y producto actualizado en DynamoDB");

        // regla híbrida de notificaciones
        const tipoAlerta = evaluarTipoAlerta(datos.precio, precioAnterior, producto.precio_objetivo);

        if (tipoAlerta) {
            await enviarAlertaSNS(producto, datos.titulo, datos.precio, datos.moneda, tipoAlerta, precioAnterior);
            await docClient.send(new UpdateCommand({
                TableName: "PRODUCTOS",
                Key: { id_producto: producto.id_producto },
                UpdateExpression: "SET ultimo_precio_alertado = :alertado",
                ExpressionAttributeValues: { ":alertado": datos.precio }
            }));
        } else if (precioAnterior !== null && datos.precio === precioAnterior) {
            console.log(`Sin cambios de precio (${datos.precio} ${datos.moneda}). Sin correo.`);
        } else {
            console.log(`Primera lectura sin oferta (${datos.precio} > ${producto.precio_objetivo}).`);
        }
    } catch (error) {
        console.log(`Error al procesar el producto ${producto.id_producto}:`, error);
    }
}

async function main() {
    console.log("Iniciando barrido de productos activos");

    try {
        const respuesta = await docClient.send(new ScanCommand({
            TableName: "PRODUCTOS",
            FilterExpression: "estado = :activo",
            ExpressionAttributeValues: {
                ":activo": "ACTIVO"
            }
        }));

        const productos = (respuesta.Items as Producto[]) || [];

        for (const producto of productos) {
            await procesarProducto(producto);
        }

        console.log("Barrido de productos finalizado");
    } catch (error) {
        console.log("Error al consultar la tabla PRODUCTOS:", error);
    }
}

main();