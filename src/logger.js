/**
 * A pino-shaped logger that writes to stderr only: stdout carries the proof.
 */
const LEVELS = { trace: 10, debug: 20, info: 30, warn: 40, error: 50, fatal: 60 };

export function createLogger(level = process.env.PROVER_LOG_LEVEL || 'warn', bindings = {}) {
  const threshold = LEVELS[level] ?? LEVELS.warn;
  const logger = { level };
  for (const [name, value] of Object.entries(LEVELS)) {
    logger[name] = (objOrMsg, msg) => {
      if (value < threshold) return;
      const entry = typeof objOrMsg === 'string' ? { msg: objOrMsg } : { ...objOrMsg, msg };
      process.stderr.write(`${JSON.stringify({ level: name, time: new Date().toISOString(), ...bindings, ...entry }, errorReplacer)}\n`);
    };
  }
  logger.child = (more) => createLogger(level, { ...bindings, ...more });
  return logger;
}

function errorReplacer(key, value) {
  if (value instanceof Error) return { message: value.message, code: value.code };
  if (value instanceof Uint8Array) return `<${value.length} bytes>`;
  return value;
}
