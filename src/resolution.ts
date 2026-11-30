import type { PDFPageProxy } from 'pdfjs-dist';

type Matrix = number[];
export type OriginalResolution = { x: number; y: number; images: number } | null;
const identity = (): Matrix => [1, 0, 0, 1, 0, 0];
function multiply(a: Matrix, b: Matrix): Matrix {
  return [a[0]*b[0]+a[2]*b[1], a[1]*b[0]+a[3]*b[1], a[0]*b[2]+a[2]*b[3], a[1]*b[2]+a[3]*b[3], a[0]*b[4]+a[2]*b[5]+a[4], a[1]*b[4]+a[3]*b[5]+a[5]];
}

// Effective sampling density, derived from image pixels and their physical placement.
// The viewport includes page rotation and UserUnit; file metadata DPI is not reliable.
export function imageResolution(width: number, height: number, matrix: Matrix) {
  const [a,b,c,d] = matrix;
  const determinant = Math.abs(a*d-b*c);
  if (!(width > 0 && height > 0 && determinant > 1e-12)) return null;
  const x = 72 * Math.hypot(width*d, height*b) / determinant;
  const y = 72 * Math.hypot(width*c, height*a) / determinant;
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

export async function originalResolution(page: PDFPageProxy, ops: typeof import('pdfjs-dist').OPS): Promise<OriginalResolution> {
  const list = await page.getOperatorList();
  const viewport = page.getViewport({ scale: 1 });
  const stack: Matrix[] = [];
  let matrix = identity();
  let result: OriginalResolution = null;
  const record = (width: number, height: number, placement = matrix) => {
    const resolution = imageResolution(width, height, multiply(viewport.transform, placement));
    if (!resolution) return;
    result = { x: Math.max(result?.x ?? 0, resolution.x), y: Math.max(result?.y ?? 0, resolution.y), images: (result?.images ?? 0) + 1 };
  };
  for (let i = 0; i < list.fnArray.length; i++) {
    const op = list.fnArray[i];
    const args = list.argsArray[i];
    if (op === ops.save) stack.push(matrix.slice());
    else if (op === ops.restore) matrix = stack.pop() ?? identity();
    else if (op === ops.transform) matrix = multiply(matrix, args);
    else if (op === ops.paintFormXObjectBegin) {
      stack.push(matrix.slice());
      if (args[0]) matrix = multiply(matrix, args[0]);
    } else if (op === ops.paintFormXObjectEnd) matrix = stack.pop() ?? identity();
    else if (op === ops.paintImageXObject) record(args[1], args[2]);
    else if (op === ops.paintInlineImageXObject) record(args[0].width, args[0].height);
    else if (op === ops.paintImageMaskXObject) record(args[0].width, args[0].height);
    else if (op === ops.paintSolidColorImageMask) record(1,1);
    else if (op === ops.paintImageMaskXObjectGroup) {
      for(const entry of args[0])record(entry.width,entry.height,multiply(matrix,entry.transform));
    } else if (op === ops.paintImageMaskXObjectRepeat) {
      for(let j=0;j<args[5].length;j+=2)record(args[0].width,args[0].height,multiply(matrix,[args[1],args[2],args[3],args[4],args[5][j],args[5][j+1]]));
    }
    else if (op === ops.paintInlineImageXObjectGroup) {
      for (const entry of args[1]) record(entry.w, entry.h, multiply(matrix, entry.transform));
    } else if (op === ops.paintImageXObjectRepeat) {
      const objects = args[0].startsWith('g_') ? page.commonObjs : page.objs;
      const image = await new Promise<{width: number; height: number}>(resolve => objects.get(args[0], resolve));
      if (image) for (let j = 0; j < args[3].length; j += 2) record(image.width, image.height, multiply(matrix, [args[1],0,0,args[2],args[3][j],args[3][j+1]]));
    }
  }
  return result;
}

export function rasterSize(width: number, height: number, dpiX: number, dpiY = dpiX) {
  const requestedWidth = Math.max(1, Math.ceil(width * dpiX / 72 - 1e-7));
  const requestedHeight = Math.max(1, Math.ceil(height * dpiY / 72 - 1e-7));
  const ratio = Math.min(1, Math.sqrt(24_000_000 / (requestedWidth * requestedHeight)), 8192 / Math.max(requestedWidth, requestedHeight));
  return { width: Math.max(1, Math.floor(requestedWidth * ratio)), height: Math.max(1, Math.floor(requestedHeight * ratio)), limited: ratio < 1 };
}

export function describeResolution(resolution: OriginalResolution) {
  if (!resolution) return 'Resolução original desta página: não determinada (sem imagem raster identificável). O branqueamento atua apenas sobre imagens.';
  const format = (n: number) => new Intl.NumberFormat('pt-PT', { maximumFractionDigits: 1 }).format(n);
  const density = Math.abs(resolution.x - resolution.y) < .1 ? `${format(resolution.x)} ppp` : `${format(resolution.x)} × ${format(resolution.y)} ppp (horizontal × vertical)`;
  return `Resolução original desta página: ${density}.${resolution.images > 1 ? ' Várias imagens: será usada a maior resolução em cada eixo.' : ''}`;
}
