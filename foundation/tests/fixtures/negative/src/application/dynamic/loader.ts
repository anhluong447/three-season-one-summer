export async function loadContent(): Promise<unknown> {
  const loaded = await import('@data/content/loader.ts');
  return loaded.secretName;
}
