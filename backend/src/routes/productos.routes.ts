import { Router } from "express";
import { crearProducto, listarProductos, obtenerHistorial, cambiarEstadoProducto, eliminarProducto } from "../controllers/productos.controller";
import { verificarToken } from "../middlewares/auth.middleware";

const router = Router();

router.use(verificarToken);

router.post("/", crearProducto);
router.get("/", listarProductos);
router.get("/:id_historial/historial", obtenerHistorial);
router.patch("/:id/estado", cambiarEstadoProducto);
router.delete("/:id", eliminarProducto);

export default router;