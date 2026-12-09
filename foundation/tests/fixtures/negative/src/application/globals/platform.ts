export function readTitle(): string {
  return document.title;
}

export function roll(): number {
  return Math.random();
}

export function schedule(run: () => void): void {
  setTimeout(run, 0);
}

export function compile(body: string): unknown {
  return new Function(body);
}

export function legacyNamespace(): unknown {
  return window.TS;
}
