export interface Value {
  readonly n: number;
}

export const value: Value = { n: 1 };

export function double(value: Value): number {
  return value.n * 2;
}
