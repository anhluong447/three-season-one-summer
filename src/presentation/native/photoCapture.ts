/**
 * Native hand-drawn thumbnail capture.
 *
 * The domain owns photo metadata, ids, the 30-photo cap and the once-per-day
 * affection rule; this adapter only produces the image the engine stores. It
 * renders the current native snapshot to an offscreen canvas (the same authored
 * map rows the player sees), so a capture is a real generated thumbnail rather
 * than a fake data URL.
 */

import type { NativeModel } from './nativeModel';

export interface PhotoCaptureOptions {
  readonly window: Window;
  /** Current rendered model; called once per capture. */
  readonly read: () => NativeModel;
}

const WIDTH = 480;
const HEIGHT = 270;
const TILE = 12;

export function createPhotoCapture(options: PhotoCaptureOptions): () => string | null {
  const doc = options.window.document;

  return () => {
    const model = options.read();
    if (model.phase !== 'exploration' || model.mapId === null || model.mapRows.length === 0) {
      return null;
    }
    const canvas = doc.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const context = canvas.getContext('2d');
    if (context === null) return null;

    const rainy = model.weather === 'rain';
    const night = model.timeLabel === 'Night';
    const gradient = context.createLinearGradient(0, 0, 0, HEIGHT);
    if (night) {
      gradient.addColorStop(0, '#101a33');
      gradient.addColorStop(1, '#060a14');
    } else if (rainy) {
      gradient.addColorStop(0, '#33404f');
      gradient.addColorStop(1, '#171f2a');
    } else {
      gradient.addColorStop(0, '#2b4a63');
      gradient.addColorStop(1, '#12202f');
    }
    context.fillStyle = gradient;
    context.fillRect(0, 0, WIDTH, HEIGHT);

    const columns = model.mapRows[0]?.length ?? 0;
    const rows = model.mapRows.length;
    const originX = Math.max(12, Math.round((WIDTH - columns * TILE) / 2));
    const originY = Math.max(48, Math.round((HEIGHT - rows * TILE) / 2) + 12);

    for (let y = 0; y < rows; y += 1) {
      const row = model.mapRows[y] ?? '';
      for (let x = 0; x < row.length; x += 1) {
        const tile = row.charAt(x);
        context.fillStyle =
          tile === 'b'
            ? '#0b111c'
            : tile === 'd'
              ? '#d8ad55'
              : tile === 'R'
                ? '#5a4034'
                : tile === 'T'
                  ? '#39452f'
                  : '#2f4358';
        context.fillRect(originX + x * TILE, originY + y * TILE, TILE - 1, TILE - 1);
      }
    }

    for (const collectible of model.collectibles) {
      context.fillStyle = '#ffe08a';
      context.beginPath();
      context.arc(
        originX + collectible.x * TILE + TILE / 2,
        originY + collectible.y * TILE + TILE / 2,
        3,
        0,
        Math.PI * 2,
      );
      context.fill();
    }
    for (const actor of model.actors) {
      context.fillStyle = actor.kind === 'heroine' ? '#f7a1c4' : '#9ad7ff';
      context.fillRect(
        originX + actor.x * TILE + 2,
        originY + actor.y * TILE + 2,
        TILE - 4,
        TILE - 4,
      );
    }
    if (model.x !== null && model.y !== null) {
      context.fillStyle = '#4fd1c5';
      context.fillRect(originX + model.x * TILE, originY + model.y * TILE, TILE - 1, TILE - 1);
      context.strokeStyle = '#c8fff5';
      context.lineWidth = 2;
      context.strokeRect(originX + model.x * TILE, originY + model.y * TILE, TILE - 1, TILE - 1);
    }

    context.fillStyle = 'rgba(8, 12, 20, 0.72)';
    context.fillRect(0, 0, WIDTH, 38);
    context.fillStyle = '#f4efe6';
    context.font = '600 16px "Segoe UI", system-ui, sans-serif';
    context.fillText(model.mapName ?? model.mapId, 14, 25);
    context.fillStyle = '#b8c4d6';
    context.font = '12px "Segoe UI", system-ui, sans-serif';
    const who = model.actors
      .filter((actor) => actor.kind === 'heroine')
      .map((actor) => actor.name)
      .join(', ');
    context.fillText(
      `Day ${model.day ?? '?'} · ${model.timeLabel ?? ''} · ${model.weather ?? ''}${who.length > 0 ? ' · ' + who : ''}`,
      14,
      HEIGHT - 14,
    );

    try {
      return canvas.toDataURL('image/jpeg', 0.6);
    } catch {
      return null;
    }
  };
}
