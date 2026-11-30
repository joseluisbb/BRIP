export type Rectangle = [number, number, number, number];

export function parseRectangle(value: string): Rectangle {
  const parts = value.trim().split(/[,;\s]+/);
  const values = parts.map(Number);
  if (parts.length !== 4 || values.some(v => !Number.isFinite(v) || v < 0 || v > 100)) {
    throw new Error('Indica quatro valores entre 0 e 100, separados por vírgulas. Usa ponto nas casas decimais.');
  }
  const [left, top, right, bottom] = values;
  if (left >= right || top >= bottom) throw new Error('A direita deve ser maior que a esquerda e o fundo maior que o topo.');
  return [left, top, right, bottom];
}

export function rectangleLines(value: string) {
  const rectangles: {line: number; rectangle: Rectangle}[] = [];
  const errors: string[] = [];
  value.split(/\r?\n/).forEach((text, line) => {
    if (!text.trim()) return;
    try { rectangles.push({line, rectangle: parseRectangle(text)}); }
    catch (error) { errors.push(`Linha ${line + 1}: ${(error as Error).message}`); }
  });
  return {rectangles, errors};
}

export function parseRectangles(value: string): Rectangle[] {
  const {rectangles, errors} = rectangleLines(value);
  if (errors.length) throw new Error(errors.join('\n'));
  if (!rectangles.length) throw new Error('Indica pelo menos um retângulo, um por linha.');
  return rectangles.map(item => item.rectangle);
}

export function writeRectangleLine(text: string, rectangle: Rectangle, line: number | null) {
  const rounded = rectangle.map(v => Number(v.toFixed(6)));
  const value = (rounded[0] < rounded[2] && rounded[1] < rounded[3] ? rounded : rectangle).join(',');
  if (line === null) return text + (text && !text.endsWith('\n') ? '\n' : '') + value;
  const lines = text.split(/\r?\n/);
  lines[line] = value;
  return lines.join('\n');
}

// Round outwards so every pixel touched by the rectangle is replaced.
export function pixelRectangle(rect: Rectangle, width: number, height: number) {
  const x = Math.floor(rect[0] * width / 100);
  const y = Math.floor(rect[1] * height / 100);
  return { x, y, width: Math.ceil(rect[2] * width / 100) - x, height: Math.ceil(rect[3] * height / 100) - y };
}

export function renderScale(width: number, height: number, dpi: number) {
  return Math.min(dpi / 72, Math.sqrt(24_000_000 / (width * height)), 8192 / Math.max(width, height));
}
