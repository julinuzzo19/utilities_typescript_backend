// @ts-nocheck
import { NextFunction, Request, Response } from "express";
import z from "zod";
import redis from "../config/redis";

const IdempotencyKeySchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[a-zA-Z0-9\-_]+$/);

const RESULT_TTL_SECONDS = 0.25 * 60 * 60; // 15 minutos
const LOCK_TTL_SECONDS = 30; // 30 segundos (ajusta según operación crítica)

export const IdempotencyMiddleware = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const idempotencyKey = req.header("Idempotency-Key");

  // Sin clave de idempotencia, continuar con la solicitud
  if (!idempotencyKey) {
    return next();
  }

  // Validar el formato de la clave de idempotencia
  const parsed = IdempotencyKeySchema.safeParse(idempotencyKey);
  if (!parsed.success) {
    return res.status(400).json({ error: "Invalid Idempotency-Key format" });
  }

  const userId = req.user?.id || "anon";
  const resultKey = `idemp:${userId}:${idempotencyKey}`; // Asegura aislamiento por usuario
  const lockKey = `lock:${userId}:${idempotencyKey}`;

  try {
    // 1. Verificar si ya hay un resultado cacheado (respuesta final)
    const cached = await redis.get(resultKey);

    if (cached) {
      const { statusCode, body } = JSON.parse(cached);
      return res.status(statusCode).json(body);
    }

    // 2. Intentar adquirir el lock atómicamente
    // SET NX significa "solo establece si no existe"
    // Esto es atómico - solo una instancia ganará este lock
    const acquired = await redis.set(
      lockKey,
      "1",
      "EX",
      LOCK_TTL_SECONDS,
      "NX",
    );

    if (!acquired) {
      // Otra solicitud está procesando → rechazamos inmediatamente
      return res.status(425).json({
        error:
          "Too Early: Another request with this Idempotency-Key is being processed",
      });
    }

    // 3. Interceptamos res.send para guardar la respuesta y liberar recursos
    const originalSend = res.send.bind(res);

    res.send = function (body?: unknown) {
      if (res.statusCode >= 200 && res.statusCode < 500) {
        const responseBody = typeof body === "string" ? JSON.parse(body) : body;
        redis
          .setex(
            resultKey,
            RESULT_TTL_SECONDS,
            JSON.stringify({
              statusCode: res.statusCode,
              body: responseBody,
            }),
          )
          .catch((err) =>
            console.error("Failed to cache idempotency result:", err),
          );
      }

      // Liberar el lock (opcional, pero buena práctica)
      redis
        .del(lockKey)
        .catch((err) => console.error("Failed to release lock:", err));

      return originalSend(body);
    };

    // 4. Continuar con el handler
    next();
  } catch (error) {
    console.error("Idempotency middleware error:", error);
    // Aseguramos liberar el lock incluso en error
    await redis.del(lockKey).catch(() => {});
    return res.status(500).json({ error: "Internal server error" });
  }
};
