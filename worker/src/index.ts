import { ProductoExtraido } from "./extraer";
import { docClient } from "./config/dynamo";
import { PutCommand, ScanCommand, UpdateCommand } from "@aws-sdk/lib-dynamodb";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";

const snsClient = new SNSClient({ region: process.env.AWS_REGION });

interface Producto {
    id_producto: string;
    url: string;
    precio_objetivo: number;
    ultimo_precio_alertado: number;
    usuario_email?: string;
}

async function enviarAlertaSNS(producto: Producto, titulo: string, precio: number, moneda: string) {
    const topicArn = process.env.SNS_TOPIC_ARN;
    const mensaje = `OFERTA DETECTADA! \n\nProducto: ${titulo}\nPrecio actual: ${precio} ${moneda}\nTu precio objetivo: ${producto.precio_objetivo} ${moneda}\nLink: ${producto.url}`;

    if (!topicArn) {
        console.log(`Alerta SIMULADA para ${producto.usuario_email} \n${mensaje}`);
        return;
    }

    const destinatario = (producto.usuario_email || "").trim().toLowerCase();

    await snsClient.send(new PublishCommand({
        TopicArn: topicArn,
        Subject: `Baja de precio: ${titulo.slice(0, 50)}`,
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

    console.log("Alerta REAL enviada por Amazon SNS");
}

async function procesarProducto(producto: Producto) {
    console.log(`Procesando producto ID: ${producto.id_producto}`);

    try {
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

        // reglas de negocio
        const alertar = producto.ultimo_precio_alertado !== undefined ? datos.precio < producto.ultimo_precio_alertado : datos.precio <= producto.precio_objetivo;

        if (datos.precio > 0 && alertar) {
            await enviarAlertaSNS(producto, datos.titulo, datos.precio, datos.moneda);
            await docClient.send(new UpdateCommand({
                TableName: "PRODUCTOS",
                Key: { id_producto: producto.id_producto },
                UpdateExpression: "SET ultimo_precio_alertado = :alertado",
                ExpressionAttributeValues: { ":alertado": datos.precio }
            }));
        } else if (datos.precio > 0 && datos.precio <= producto.precio_objetivo) {
            console.log(`Oferta ya notificada a ${producto.ultimo_precio_alertado}. Sin nueva baja.`);
        } else {
            console.log(`Sin oferta! Precio actual (${datos.precio}) > Precio objetivo (${producto.precio_objetivo})`);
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