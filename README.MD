# WithRetry: Reintenta una operación async aplicando backoff exponencial + jitter, con máximo de reintentos y timeout total.

<!-- Estrategias de jitter: -->

none: sin jitter (exponencial puro).
full: aleatorio entre 0 y delay.
equal: mitad fijo + mitad aleatorio (balanceado).

<!--  -->

- Qué se considera reintentable: errores de red (sin respuesta), timeouts, y respuestas del servidor temporales (status >= 500, 429, 425).
- No reintentar: errores 4xx (fallos de petición/autorización) y errores no-Axios que no indiquen transitoriedad.

<!-- Cuándo usar: -->

Llamadas idempotentes (GET, PUT con idempotencia) o operaciones diseñadas para ser reintentables.
Entornos con redes inestables o APIs que aplican rate limiting.
Operaciones que fallan temporalmente en el servidor (mantenimiento, picos).
Cuándo evitar / precauciones:
Operaciones no idempotentes (crear pagos, órdenes) salvo que haya control de duplicados.
Sin jitter se corre riesgo de “thundering herd”; ajustar maxRetries y timeout total para no bloquear recursos.

Recomendación práctica: combinar jitter (preferible "equal" o "full"), límite razonable de reintentos y timeout global, y loguear intentos/errores para diagnóstico.

<!-- Example -->

    const safeCreditRequest = withRetry(creditSapRequest, {
      maxRetries: 2,
      initialDelay: 500,
      timeout: 10000,
      jitter: "equal",
    });

    const data = await safeCreditRequest({ facturaId: parseInt(localInvoiceNumber), token: TOKEN_SAP });

#

# withCache: Envuelve una función async y usa Redis para devolver resultados en caché o almacenar el resultado tras la primera ejecución

Opciones: getCacheKey(args) para generar la clave única; ttl en segundos para expiración.
Serialización: guarda/lee usando JSON.stringify/JSON.parse.
Comportamiento ante errores de Redis: captura errores de lectura/escritura y continúa ejecutando la función (fallover seguro).

- Qué se debe cachear: respuestas deterministas y relativamente caras de calcular (consultas read-heavy, resultados idempotentes).
- Cuándo NO cachear: datos sensibles sin cifrar, valores muy volátiles, o operaciones que deben reflejar siempre el estado más reciente (escrituras).
  <!-- Precauciones: -->
  Evitar cachear objetos no serializables (funciones, referencias circulares).
  Definir TTL razonable para evitar staleness.
  Mitigar cache stampede (picos) con strategies adicionales: cache locking, jitter en expiraciones, o “singleflight”.
  Recomendación práctica: clave única y estable (incluyendo versión del payload), TTL adecuada y logs para errores de caché.

#

# Idempotency middleware: Evita ejecuciones duplicadas de un mismo request usando una Idempotency-Key; devuelve respuesta cacheada si ya existe, o bloquea y cachea la respuesta de la primera ejecución.

<!-- Flujo: -->

Lee header "Idempotency-Key" y lo valida.
Busca resultado cacheado en Redis (clave: idemp:{userId}:{key}) → si existe, devuelve status+body.
Intenta adquirir lock Redis (lock:{userId}:{key}, NX + EX). Si no lo obtiene devuelve 425 Too Early.
Intercepta res.send para guardar status+body en Redis con TTL y liberar el lock.
Si hay error, libera lock y responde 500.

Configuración actual: RESULT_TTL_SECONDS = 15 min; LOCK_TTL_SECONDS = 30 s.

Qué se considera seguro cachear: respuestas deterministas de operaciones idempotentes (ej. evitar duplicar cargos, crear registros únicos con control de duplicados).

<!-- Cuándo usar: -->

- Endpoints que realizan efectos (POST/PUT) donde el cliente puede reintentar y se requiere evitar duplicados.
- Integraciones con proveedores externos con reintentos del cliente.

<!-- Precauciones: -->

- Asegurar aislamiento por usuario (hoy usa req.user?.id; requerir auth si necesario).
- Guardar sólo respuestas serializables (res.send puede recibir Buffer/string/objeto — manejar parsing con cuidado).
- LOCK_TTL_SECONDS debe cubrir tiempo máximo de procesamiento o implementar renovación del lock si la operación es larga.
- Manejar posibles race conditions/locks huérfanos (liberar lock en errores y considerar mecanismo de expiración seguro).
- Recomendación práctica: usar keys determinísticas (incluir versión y partes relevantes del body), TTL entero, logs para auditoría y renovar lock si la operación excede LOCK_TTL_SECONDS.

# assignIfPresent: Permite setear valores solamente si existen (no son null/undefined/""). Útil para actualizar objetos parcialmente sin sobreescribir con valores vacíos o actualizar valores de base de datos sin sentido.
