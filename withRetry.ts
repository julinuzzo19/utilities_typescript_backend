// @ts-nocheck

// import axios, { AxiosError } from "axios";
// import { sleep } from "./sleep";

//  Opciones para configurar el comportamiento de reintentos.
interface RetryOptions {
  maxRetries: number; // Cuántas veces reintentar (además del intento original)
  initialDelay: number; // Delay inicial en milisegundos
  timeout?: number; // Timeout opcional para la operación completa
  jitter?: JitterStrategy; // Estrategia de jitter a usar (por defecto: 'equal')
}

/**
 * Estrategias de jitter disponibles para los reintentos.
 *
 * - 'none': No aplica jitter, usa backoff exponencial puro
 * - 'full': Elige un valor aleatorio entre 0 y el delay calculado (más agresivo)
 * - 'equal': Mitad del delay fijo + mitad aleatorio (balanceado)
 */
type JitterStrategy = "none" | "full" | "equal";

const calculateDelayWithJitter = (
  baseDelay: number,
  attempt: number,
  strategy: JitterStrategy = "full",
): number => {
  // Calcular el delay exponencial base: initialDelay * 2^attempt
  const exponentialDelay = baseDelay * Math.pow(2, attempt);

  switch (strategy) {
    case "none":
      // Sin jitter, retornar el delay exponencial puro
      return exponentialDelay;

    case "full":
      // Full jitter: valor aleatorio entre 0 y el delay exponencial
      // Esto proporciona la máxima distribución de peticiones
      return Math.random() * exponentialDelay;

    case "equal":
      // Equal jitter: mitad fijo + mitad aleatorio
      // Esto mantiene cierta previsibilidad mientras añade variación
      const halfDelay = exponentialDelay / 2;
      return halfDelay + Math.random() * halfDelay;

    default:
      return exponentialDelay;
  }
};

/**
 * Determina si vale la pena reintentar después de un error de Axios.
 * Los errores de red y errores 5xx del servidor suelen ser temporales.
 * Los errores 4xx indican problemas con la petición que no se solucionarán reintentando.
 */
const isRetryableError = (error: AxiosError): boolean => {
  if (!error.response) return true; // Error de red o timeout
  const status = error.response.status;
  return status >= 500 || status === 429 || status === 425; // Server errors o rate limiting
};

export const withRetry = <TArgs, TResult>(
  fn: (args: TArgs) => Promise<TResult>,
  options: RetryOptions,
) => {
  return async (args: TArgs): Promise<TResult> => {
    let lastError: Error | null = null;
    const jitterStrategy = options.jitter ?? "equal";
    // Si hay un timeout configurado, guardamos el momento de inicio
    const startTime = options.timeout ? Date.now() : null;

    // Intentamos maxRetries + 1 veces (el intento original + los reintentos)
    for (let attempt = 0; attempt <= options.maxRetries; attempt++) {
      try {
        // VERIFICAR TIMEOUT TOTAL antes de cada intento
        if (startTime && options.timeout) {
          const elapsedTime = Date.now() - startTime;
          if (elapsedTime >= options.timeout) {
            throw new Error(
              `Timeout total alcanzado (${options.timeout}ms) después de ${attempt} intentos. ` +
                `Tiempo transcurrido: ${elapsedTime}ms`,
            );
          }
        }

        // Si no es el primer intento, esperamos con backoff exponencial + jitter
        if (attempt > 0) {
          const delay = calculateDelayWithJitter(
            options.initialDelay,
            attempt + 1,
            jitterStrategy,
          );

          // VERIFICAR si el delay nos haría exceder el timeout total
          if (startTime && options.timeout) {
            const elapsedTime = Date.now() - startTime;
            const remainingTime = options.timeout - elapsedTime;

            if (delay >= remainingTime) {
              //   console.log(
              //     `[Retry] No hay tiempo suficiente para esperar ${Math.round(delay)}ms. ` +
              //       `Tiempo restante: ${remainingTime}ms. Abortando reintentos.`,
              //   );
              throw new Error(
                `Timeout total alcanzado. No hay tiempo para más reintentos. ` +
                  `Tiempo transcurrido: ${elapsedTime}ms de ${options.timeout}ms`,
              );
            }
          }

          //   console.log(
          //     `[Retry] Intento ${attempt}/${options.maxRetries}, ` +
          //       `esperando ${Math.round(delay)}ms (jitter: ${jitterStrategy})`,
          //   );
          await sleep(delay);
        }

        return await fn(args);
      } catch (error) {
        lastError = error as Error;

        if (axios.isAxiosError(error)) {
          const shouldRetry = isRetryableError(error);

          if (!shouldRetry) {
            // Si no debemos reintentar, lanzamos el error inmediatamente
            throw error;
          }

          //   console.log(`[Retry] Error recuperable, reintentando...`, {
          //     attempt: attempt + 1,
          //     status: error.response?.status,
          //     message: error.message,
          //   });
        } else {
          // Si no es un error de Axios, no reintentamos
          throw error;
        }
      }
    }
    // Si agotamos todos los intentos, lanzamos el último error
    throw lastError;
  };
};
