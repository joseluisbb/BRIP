import type { Rectangle } from './geometry.ts';

export type Edge = 'left' | 'top' | 'right' | 'bottom';
export const clamp = (value: number, min = 0, max = 100) => Math.max(min, Math.min(max, value));

export function drawRectangle(start: [number, number], end: [number, number]): Rectangle {
  const [x1, y1] = start.map(value => clamp(value));
  const [x2, y2] = end.map(value => clamp(value));
  return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)];
}

export function moveRectangle(rect: Rectangle, dx: number, dy: number): Rectangle {
  const x = clamp(dx, -rect[0], 100 - rect[2]);
  const y = clamp(dy, -rect[1], 100 - rect[3]);
  return [rect[0] + x, rect[1] + y, rect[2] + x, rect[3] + y];
}

export function resizeRectangle(rect: Rectangle, edge: Edge, delta: number, minimum = 0.1): Rectangle {
  const result: Rectangle = [...rect];
  // Never let a side pass its opposite side or collapse the selection.
  if (edge === 'left') result[0] = clamp(rect[0] + delta, 0, rect[2] - Math.min(minimum, rect[2] - rect[0]));
  if (edge === 'top') result[1] = clamp(rect[1] + delta, 0, rect[3] - Math.min(minimum, rect[3] - rect[1]));
  if (edge === 'right') result[2] = clamp(rect[2] + delta, rect[0] + Math.min(minimum, rect[2] - rect[0]), 100);
  if (edge === 'bottom') result[3] = clamp(rect[3] + delta, rect[1] + Math.min(minimum, rect[3] - rect[1]), 100);
  return result;
}
