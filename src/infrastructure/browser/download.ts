/**
 * Portable-save download for the native UI.
 *
 * The bytes come from the session's read-only `exportSave` query; this adapter
 * only hands them to the browser as a JSON file. It never writes storage.
 */

import type { SaveSlot } from '../../domain/session/contracts';

export function downloadSaveJson(window: Window, slot: SaveSlot, payload: string): void {
  const document = window.document;
  const blob = new Blob([payload], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `three-seasons-save-${String(slot)}.json`;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}
