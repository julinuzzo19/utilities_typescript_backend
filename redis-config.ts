// @ts-nocheck

import Redis from "ioredis";
import { REDIS_HOST, REDIS_PASSWORD, REDIS_PORT } from "./envs";

const redis = new Redis({
  host: REDIS_HOST || "localhost",
  port: Number(REDIS_PORT) || 6379,
  password: REDIS_PASSWORD || undefined,
  lazyConnect: true,
});

export async function connectRedis() {
  if (redis.status === "connecting" || redis.status === "ready") return;
  try {
    await redis.connect();
    console.info("Redis connected");
  } catch (err) {
    console.warn("No se pudo conectar a Redis; la aplicación continuará sin Redis", err);
  }
}

export default redis;
