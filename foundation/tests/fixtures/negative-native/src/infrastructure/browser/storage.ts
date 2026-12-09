// Fixture target: concrete storage adapter; presentation must not reach it.
export const localStorageAdapter = {
  getItem: (_key: string): string | null => null,
};
