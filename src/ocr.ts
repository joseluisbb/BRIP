import { createWorker, type Worker as OCRWorker } from 'tesseract.js';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Rectangle } from './geometry';

declare const BRIP_OCR_WORKER: string;


export function cropGeometry(width: number, height: number, rect: Rectangle) {
  const fractionWidth = (rect[2] - rect[0]) / 100;
  const fractionHeight = (rect[3] - rect[1]) / 100;
  const scale = Math.min(300 / 72, Math.sqrt(16_000_000 / (width * fractionWidth * height * fractionHeight)), 16384 / (width * fractionWidth), 16384 / (height * fractionHeight));
  const left = Math.floor(width * scale * rect[0] / 100), top = Math.floor(height * scale * rect[1] / 100);
  return { scale, left, top, width: Math.max(1, Math.ceil(width * scale * rect[2] / 100) - left), height: Math.max(1, Math.ceil(height * scale * rect[3] / 100) - top) };
}

export async function extractText(pdf: PDFDocumentProxy, rectangle: Rectangle, languages: string[], signal: AbortSignal, report: (page: number, total: number, fraction: number) => void) {
  const url = URL.createObjectURL(new Blob([BRIP_OCR_WORKER], {type: 'text/javascript'}));
  let worker: OCRWorker | undefined;
  let pageNumber = 0;
  let renderTask: ReturnType<Awaited<ReturnType<PDFDocumentProxy['getPage']>>['render']> | undefined;
  const canvas = document.createElement('canvas');
  let rejectAbort: (reason: Error) => void = () => {};
  const aborted = new Promise<never>((_, reject) => { rejectAbort = reject; });
  const onAbort = () => { renderTask?.cancel(); rejectAbort(new DOMException('Operação cancelada.', 'AbortError')); };
  signal.addEventListener('abort', onAbort, {once: true});
  const work = async () => {
    worker = await createWorker(languages, 1, {
      workerPath: url, workerBlobURL: false, cacheMethod: 'none', langPath: 'brip-local:',
      errorHandler: error => rejectAbort(new Error(String(error))),
      logger: message => report(pageNumber, pdf.numPages, message.status === 'recognizing text' ? message.progress : 0),
    });
    if (signal.aborted) { await worker.terminate(); throw new DOMException('Operação cancelada.', 'AbortError'); }
    await worker.setParameters({user_defined_dpi: '300'});
    const pages: string[] = [];
    for (pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      signal.throwIfAborted(); report(pageNumber, pdf.numPages, 0);
      const page = await pdf.getPage(pageNumber);
      const view = page.getViewport({scale: 1});
      const crop = cropGeometry(view.width, view.height, rectangle);
      canvas.width = crop.width; canvas.height = crop.height;
      renderTask = page.render({canvas, viewport: page.getViewport({scale: crop.scale}), transform: [1,0,0,1,-crop.left,-crop.top], background: '#ffffff'});
      await renderTask.promise; renderTask = undefined;
      signal.throwIfAborted();
      const {data} = await worker.recognize(canvas);
      pages.push(`--- Página ${pageNumber} ---\r\n${data.text.trim().replace(/\r?\n/g, '\r\n')}`);
    }
    return pages.join('\r\n\r\n') + '\r\n';
  };
  try {
    signal.throwIfAborted();
    return await Promise.race([work(), aborted]);
  } finally {
    signal.removeEventListener('abort', onAbort);
    renderTask?.cancel();
    if (renderTask) await renderTask.promise.catch(() => {});
    await worker?.terminate();
    canvas.width = canvas.height = 1;
    URL.revokeObjectURL(url);
  }
}
