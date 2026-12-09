// Direct storage adapter import (already a layer violation).
import { localStorageAdapter } from '@infrastructure/browser/storage';

export const storage = localStorageAdapter;
