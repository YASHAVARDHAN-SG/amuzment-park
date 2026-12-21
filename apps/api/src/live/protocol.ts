import type { LiveEventData, LiveEventName } from "./types.js";

export function parseEventCursor(value: string | undefined): bigint | null {
  if (value === undefined) return null;
  if (!/^(0|[1-9]\d*)$/.test(value)) return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
}

export function encodeLiveEvent<K extends LiveEventName>(
  id: string,
  event: K,
  data: LiveEventData[K]
): string {
  return `id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
}

export function encodeEventCursor(id: string): string {
  return `id: ${id}\n\n`;
}
