export function loggerFormat(level, message, meta = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...meta,
  };
  return JSON.stringify(entry);
}

export const logger = {
  info: (msg, meta) => console.log(loggerFormat('info', msg, meta)),
  warn: (msg, meta) => console.warn(loggerFormat('warn', msg, meta)),
  error: (msg, meta) => console.error(loggerFormat('error', msg, meta)),
};
