type Fields = Record<string, string | number | boolean | null | undefined>;

function write(level: 'info' | 'warn' | 'error', message: string, fields: Fields = {}): void {
  const details = Object.entries(fields)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ` ${key}=${value}`)
    .join('');
  console[level](`${new Date().toISOString()} ${level.toUpperCase()} ${message}${details}`);
}

/** Plain one-line logs. Session tokens must never be passed in. */
export const log = {
  info: (message: string, fields?: Fields) => write('info', message, fields),
  warn: (message: string, fields?: Fields) => write('warn', message, fields),
  error: (message: string, error: unknown, fields?: Fields) => {
    write('error', message, fields);
    console.error(error);
  },
};
