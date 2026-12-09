// Dynamic import is not a loophole.
export async function loadEngine(): Promise<unknown> {
  return import('@application/game/headlessGame');
}
