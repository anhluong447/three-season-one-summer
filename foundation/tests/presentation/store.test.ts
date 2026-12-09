import { describe, expect, it } from 'vitest';
import { createStore } from '@presentation/ui/store.ts';

interface Counter {
  readonly value: number;
}

describe('typed view store', () => {
  it('returns the initial state and applies reducers', () => {
    const store = createStore<Counter>({ value: 0 });
    expect(store.get()).toEqual({ value: 0 });
    const next = store.set((state) => ({ value: state.value + 1 }));
    expect(next).toEqual({ value: 1 });
    expect(store.get()).toEqual({ value: 1 });
  });

  it('does not notify when the reducer returns the same instance', () => {
    const store = createStore<Counter>({ value: 0 });
    const seen: Counter[] = [];
    store.subscribe((state) => seen.push(state));
    store.set((state) => state);
    expect(seen).toEqual([]);
  });

  it('notifies listeners in subscription order with the new state', () => {
    const store = createStore<Counter>({ value: 0 });
    const order: string[] = [];
    store.subscribe(() => order.push('first'));
    store.subscribe(() => order.push('second'));
    store.set(() => ({ value: 7 }));
    expect(order).toEqual(['first', 'second']);
  });

  it('does not skip a listener that unsubscribes during the update', () => {
    const store = createStore<Counter>({ value: 0 });
    const calls: string[] = [];
    let unsubscribeSecond = (): void => {};
    store.subscribe(() => {
      calls.push('first');
      unsubscribeSecond();
    });
    unsubscribeSecond = store.subscribe(() => calls.push('second'));
    store.set((state) => ({ value: state.value + 1 }));
    expect(calls).toEqual(['first', 'second']);
    store.set((state) => ({ value: state.value + 1 }));
    expect(calls).toEqual(['first', 'second', 'first']);
  });

  it('keeps other listeners alive when one throws', () => {
    const errors: unknown[] = [];
    const store = createStore<Counter>({ value: 0 }, { onListenerError: (error) => errors.push(error) });
    const calls: string[] = [];
    store.subscribe(() => {
      throw new Error('listener failed');
    });
    store.subscribe(() => calls.push('survivor'));
    expect(() => store.set(() => ({ value: 1 }))).not.toThrow();
    expect(errors).toHaveLength(1);
    expect(calls).toEqual(['survivor']);
  });

  it('rejects updates and clears listeners after dispose', () => {
    const store = createStore<Counter>({ value: 0 });
    const calls: number[] = [];
    store.subscribe(() => calls.push(1));
    store.dispose();
    expect(store.set(() => ({ value: 2 }))).toEqual({ value: 0 });
    expect(store.get()).toEqual({ value: 0 });
    const unsubscribe = store.subscribe(() => calls.push(2));
    unsubscribe();
    expect(calls).toEqual([]);
  });
});
