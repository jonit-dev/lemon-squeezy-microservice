import pino from 'pino';

/**
 * Create a logger instance
 */
export function createLogger(name?: string) {
  const isDevelopment = process.env.NODE_ENV !== 'production';

  return pino({
    name: name || 'lemonpay',
    level: process.env.LOG_LEVEL || 'info',
    formatters: {
      level: (label) => {
        return { level: label };
      },
    },
    serializers: {
      err: pino.stdSerializers.err,
      error: pino.stdSerializers.err,
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    transport: isDevelopment
      ? {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'HH:MM:ss Z',
            ignore: 'pid,hostname',
          },
        }
      : undefined,
  });
}

/**
 * Default logger instance
 */
export const logger = createLogger();
