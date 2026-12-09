/*
 * consoleLogger.ts — the shell's only diagnostics sink in R01.
 * Routes are plain prefixes so browser evidence can classify messages without
 * parsing them, and every call is best-effort.
 */

export interface Logger {
  info(message: string): void;
  warn(message: string, error?: unknown): void;
  error(message: string, error?: unknown): void;
}

function detail(error: unknown): string {
  if (error === undefined) return '';
  if (error instanceof Error) return ` ${error.message}`;
  return ` ${String(error)}`;
}

export function createConsoleLogger(scope = 'shell'): Logger {
  return {
    info(message) {
      console.info(`[${scope}] ${message}`);
    },
    warn(message, error) {
      console.warn(`[${scope}] ${message}${detail(error)}`);
    },
    error(message, error) {
      console.error(`[${scope}] ${message}${detail(error)}`);
    },
  };
}
