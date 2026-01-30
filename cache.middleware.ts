// @ts-nocheck

import { Request, Response, NextFunction } from "express";
import redis from "../config/redis";

/**
 * Middleware de caché usando Redis
 * @param ttlSeconds Tiempo de vida del caché en segundos
 * @param keyGenerator Función opcional para generar la clave de caché
 */
export const cacheMiddleware = (
  ttlSeconds: number = 300, // 5 minutos por defecto
  keyGenerator?: (req: Request) => string,
) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const keyBase = keyGenerator
        ? keyGenerator(req)
        : `${req.method}:${req.originalUrl}:${JSON.stringify(req.query)}:${JSON.stringify(req.body)}`;
      const cacheKey = `cache:${keyBase}`;

      // Intentar obtener del caché
      try {
        const cached = await redis.get(cacheKey);
        if (cached) {
          res.setHeader("X-Cache", "HIT");
          const parsed = JSON.parse(cached);
          return res.json(parsed);
        }
      } catch (err) {
        console.warn("Redis GET failed, continuing without cache", err);
      }

      // Interceptar el método json para cachear la respuesta (no await para no retrasar la respuesta)
      const originalJson = res.json.bind(res);
      res.json = function (data: any) {
        if (res.statusCode >= 200 && res.statusCode < 300) {
          redis
            .set(cacheKey, JSON.stringify(data), "EX", ttlSeconds)
            .catch((err) => console.warn("Redis SET failed", err));
        }
        return originalJson(data);
      };

      next();
    } catch (err) {
      console.warn("Cache middleware error, skipping cache", err);
      next();
    }
  };
};

/**
 * Invalidar caché por patrón usando SCAN (no bloqueante)
 * @param pattern fragmento a buscar dentro de las claves de caché
 */
export const invalidateCache = async (pattern?: string) => {
  const match = pattern ? `cache:*${pattern}*` : "cache:*";
  let cursor = "0";
  let deleted = 0;

  do {
    // eslint-disable-next-line no-await-in-loop
    const reply = await redis.scan(cursor, "MATCH", match, "COUNT", "1000");
    cursor = reply[0];
    const keys: string[] = reply[1];
    if (keys.length > 0) {
      // eslint-disable-next-line no-await-in-loop
      const res = await redis.del(...keys);
      deleted += res;
    }
  } while (cursor !== "0");

  return deleted;
};
