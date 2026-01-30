// @ts-nocheck

import redis from "../config/redis";

/**
 * Opciones para configurar el caché.
 * La función getCacheKey te permite definir cómo se genera la clave única.
 */
interface CacheOptions<TArgs> {
  getCacheKey: (args: TArgs) => string; // Función que genera la clave única
  ttl: number; // Time-to-live en segundos
}

//  Esta función envuelve cualquier función asíncrona y le añade caché en Redis.
//  Antes de ejecutar la función original, verifica si el resultado ya está en caché.
//  Si está, lo retorna directamente. Si no está, ejecuta la función y guarda el resultado.

export const withCache = <TArgs, TResult>(
  fn: (args: TArgs) => Promise<TResult>,
  options: CacheOptions<TArgs>,
) => {
  return async (args: TArgs): Promise<TResult> => {
    const cacheKey = options.getCacheKey(args);

    // PASO 1: Intentar leer del caché
    try {
      const cached = await redis.get(cacheKey);
      if (cached) {
        return JSON.parse(cached) as TResult;
      }
    } catch (error) {
      console.error("Error al acceder al caché de Redis:", error);
    }

    // PASO 2: Si no está en caché, ejecutar la función original
    const result = await fn(args);

    try {
      await redis.setex(cacheKey, options.ttl, JSON.stringify(result));
    } catch (error) {
      console.error("[Cache] Error al escribir:", error);
    }

    return result;
  };
};
