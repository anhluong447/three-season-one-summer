import { value } from '@domain/shared/value.ts';
import type { ViewState } from '@presentation/view.ts';

export const deep: number = value.n;

export type LeakedView = ViewState;
