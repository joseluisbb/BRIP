import * as pdfjs from 'pdfjs-dist';
import { PDFDocument } from 'pdf-lib';
import { parseRectangle, pixelRectangle, renderScale, type Rectangle } from './geometry';

declare const BRIP_WORKER: string;
declare const BRIP_DEMO: string;
declare const BRIP_ASSETS: Record<string, string>;
function assetBytes(filename: string) {
  if (!Object.hasOwn(BRIP_ASSETS, filename)) throw new Error(`Recurso PDF não incluído: ${filename}`);
  return Uint8Array.from(atob(BRIP_ASSETS[filename]), char => char.charCodeAt(0));
}
class LocalCMaps {
  async fetch({ name }: { name: string }) { return { cMapData: assetBytes(`${name}.bcmap`), compressionType: 1 }; }
}
class LocalFonts {
  async fetch({ filename }: { filename: string }) { return assetBytes(filename); }
}
class LocalWasm {
  async fetch({ filename }: { filename: string }) { return assetBytes(filename); }
}
const workerUrl = URL.createObjectURL(new Blob([BRIP_WORKER], { type: 'text/javascript' }));
pdfjs.GlobalWorkerOptions.workerPort = new Worker(workerUrl, { type: 'module' });
const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const fileInput = el<HTMLInputElement>('file');
const coords = el<HTMLInputElement>('coords');
const generate = el<HTMLButtonElement>('generate');
const preview = el<HTMLCanvasElement>('preview');
const sheet = el<HTMLDivElement>('sheet');
const selection = el<HTMLDivElement>('selection');
const mask = el<HTMLInputElement>('show-mask');
const prev = el<HTMLButtonElement>('prev');
const next = el<HTMLButtonElement>('next');
const result = el<HTMLAnchorElement>('result');
const progress = el<HTMLProgressElement>('progress');
const cancel = el<HTMLButtonElement>('cancel');
let pdf: pdfjs.PDFDocumentProxy | null = null;
let currentPage = 1;
let name = 'documento';
let busy = false;
let rendering = false;
let cancelled = false;
let outputUrl: string | null = null;
let loadId = 0;
let previewId = 0;

function status(message: string, error = false) {
  el('status').textContent = message;
  el('status').classList.toggle('error', error);
}
function clearOutput() {
  result.hidden = true;
  result.removeAttribute('href');
  if (outputUrl) URL.revokeObjectURL(outputUrl);
  outputUrl = null;
}
function updateButtons() {
  let valid = true;
  try { parseRectangle(coords.value); } catch { valid = false; }
  generate.disabled = !pdf || busy || rendering || !valid;
  prev.disabled = !pdf || busy || rendering || currentPage <= 1;
  next.disabled = !pdf || busy || rendering || currentPage >= pdf.numPages;
  fileInput.disabled = busy;
  el<HTMLButtonElement>('demo').disabled = busy;
  el<HTMLFieldSetElement>('settings').disabled = busy;
}
function updateSelection() {
  try {
    const rect = parseRectangle(coords.value);
    el('validation').textContent = '';
    coords.setAttribute('aria-invalid', 'false');
    selection.style.left = `${rect[0]}%`;
    selection.style.top = `${rect[1]}%`;
    selection.style.width = `${rect[2] - rect[0]}%`;
    selection.style.height = `${rect[3] - rect[1]}%`;
    selection.hidden = !mask.checked;
  } catch (error) {
    el('validation').textContent = (error as Error).message;
    coords.setAttribute('aria-invalid', 'true');
    selection.hidden = true;
  }
  updateButtons();
}
async function showPage() {
  if (!pdf) return;
  const source = pdf;
  const token = ++previewId;
  rendering = true;
  updateButtons();
  try {
    const page = await source.getPage(currentPage);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(1.7, 1200 / Math.max(base.width, base.height)) });
    const staging = document.createElement('canvas');
    staging.width = Math.ceil(viewport.width);
    staging.height = Math.ceil(viewport.height);
    await page.render({ canvas: staging, viewport, background: '#ffffff' }).promise;
    if (token !== previewId || source !== pdf) return;
    preview.width = staging.width;
    preview.height = staging.height;
    preview.getContext('2d')!.drawImage(staging, 0, 0);
    sheet.style.width = `${Math.min(640, viewport.width)}px`;
    sheet.hidden = false;
    el('empty').hidden = true;
    el('page-label').textContent = `${currentPage} / ${source.numPages}`;
    updateSelection();
  } catch {
    if (token === previewId) status('Não foi possível mostrar esta página. Experimenta outro PDF.', true);
  } finally {
    if (token === previewId) { rendering = false; updateButtons(); }
  }
}
async function openFile(file?: File) {
  if (!file || busy) return;
  const token = ++loadId;
  ++previewId;
  clearOutput();
  const previous = pdf;
  pdf = null;
  rendering = false;
  sheet.hidden = true;
  el('empty').hidden = false;
  el('page-label').textContent = 'Sem página';
  el('file-info').textContent = file.name;
  updateButtons();
  status('A abrir o documento…');
  try {
    await previous?.destroy();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const task = pdfjs.getDocument({ data: bytes, isEvalSupported: false, useSystemFonts: true, stopAtErrors: true, useWorkerFetch: false, CMapReaderFactory: LocalCMaps, StandardFontDataFactory: LocalFonts, WasmFactory: LocalWasm });
    // Passwords are not retained, requested or sent anywhere.
    task.onPassword = () => { void task.destroy(); };
    const document = await task.promise;
    if (token !== loadId) { await document.destroy(); return; }
    pdf = document;
    currentPage = 1;
    name = file.name.replace(/\.pdf$/i, '') || 'documento';
    el('file-info').textContent = `${file.name} · ${pdf.numPages} página${pdf.numPages === 1 ? '' : 's'}`;
    status('Confirma a área e gera o PDF. Será aplicada a todas as páginas.');
    await showPage();
  } catch {
    if (token === loadId) status('Não foi possível abrir o PDF. Verifica se está válido e sem palavra-passe.', true);
  } finally { if (token === loadId) updateButtons(); }
}
fileInput.addEventListener('change', () => void openFile(fileInput.files?.[0]));
el('demo').addEventListener('click', () => {
  const bytes = Uint8Array.from(atob(BRIP_DEMO), char => char.charCodeAt(0));
  void openFile(new File([bytes], 'exemplo-BRIP.pdf', { type: 'application/pdf' }));
});
const drop = el('drop');
drop.addEventListener('dragover', event => { event.preventDefault(); drop.classList.add('dragover'); });
drop.addEventListener('dragleave', () => drop.classList.remove('dragover'));
drop.addEventListener('drop', event => { event.preventDefault(); drop.classList.remove('dragover'); void openFile(event.dataTransfer?.files[0]); });
coords.addEventListener('input', () => { clearOutput(); updateSelection(); });
mask.addEventListener('change', updateSelection);
el('dpi').addEventListener('change', clearOutput);
document.querySelectorAll<HTMLButtonElement>('[data-rect]').forEach(button => button.addEventListener('click', () => {
  coords.value = button.dataset.rect!; clearOutput(); updateSelection();
}));
prev.addEventListener('click', () => { --currentPage; void showPage(); });
next.addEventListener('click', () => { ++currentPage; void showPage(); });
let dragStart: [number, number] | null = null;
let previousCoords = '';
function position(event: PointerEvent): [number, number] {
  const box = sheet.getBoundingClientRect();
  return [Math.max(0, Math.min(100, (event.clientX - box.left) / box.width * 100)), Math.max(0, Math.min(100, (event.clientY - box.top) / box.height * 100))];
}
sheet.addEventListener('pointerdown', event => {
  if (busy || rendering || event.button !== 0) return;
  previousCoords = coords.value;
  dragStart = position(event);
  sheet.setPointerCapture(event.pointerId);
  clearOutput();
});
sheet.addEventListener('pointermove', event => {
  if (!dragStart) return;
  const point = position(event);
  const rect = [Math.min(dragStart[0], point[0]), Math.min(dragStart[1], point[1]), Math.max(dragStart[0], point[0]), Math.max(dragStart[1], point[1])];
  coords.value = rect.map(value => Number(value.toFixed(2))).join(',');
  mask.checked = true;
  updateSelection();
});
function finishDrag() {
  if (!dragStart) return;
  dragStart = null;
  try { parseRectangle(coords.value); } catch { coords.value = previousCoords; }
  updateSelection();
}
sheet.addEventListener('pointerup', finishDrag);
sheet.addEventListener('pointercancel', finishDrag);
cancel.addEventListener('click', () => { cancelled = true; cancel.disabled = true; status('A cancelar…'); });

async function pngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(new Error('Não foi possível converter a página.')), 'image/png'));
  return new Uint8Array(await blob.arrayBuffer());
}
generate.addEventListener('click', async () => {
  if (!pdf || busy) return;
  let rect: Rectangle;
  try { rect = parseRectangle(coords.value); } catch { updateSelection(); return; }
  const source = pdf;
  const dpi = Number(el<HTMLSelectElement>('dpi').value);
  busy = true;
  cancelled = false;
  clearOutput();
  updateButtons();
  cancel.hidden = false;
  cancel.disabled = false;
  progress.hidden = false;
  progress.value = 0;
  let limited = false;
  try {
    const output = await PDFDocument.create();
    output.setCreator('BRIP');
    output.setProducer('BRIP');
    for (let index = 1; index <= source.numPages; index++) {
      if (cancelled) break;
      status(`A processar página ${index} de ${source.numPages}…`);
      await new Promise(resolve => setTimeout(resolve, 0));
      const page = await source.getPage(index);
      const base = page.getViewport({ scale: 1 });
      const scale = renderScale(base.width, base.height, dpi);
      if (scale < dpi / 72 - 0.001) limited = true;
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      try {
        await page.render({ canvas, viewport, background: '#ffffff' }).promise;
        if (cancelled) break;
        const area = pixelRectangle(rect, canvas.width, canvas.height);
        const context = canvas.getContext('2d')!;
        context.fillStyle = '#ffffff';
        context.fillRect(area.x, area.y, area.width, area.height);
        // Only the already whitened raster enters a new document. Never copy source objects.
        const image = await output.embedPng(await pngBytes(canvas));
        output.addPage([base.width, base.height]).drawImage(image, { x: 0, y: 0, width: base.width, height: base.height });
        await image.embed();
      } finally {
        canvas.width = canvas.height = 1;
        page.cleanup();
      }
      progress.value = index / source.numPages * 100;
    }
    if (cancelled) { status('Operação cancelada. Podes tentar novamente.'); return; }
    status('A preparar o ficheiro final…');
    const bytes = await output.save();
    if (cancelled) { status('Operação cancelada.'); return; }
    outputUrl = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }));
    result.href = outputUrl;
    result.download = `${name}-BRIP.pdf`;
    result.hidden = false;
    status(`PDF pronto. Usa «Guardar PDF».${limited ? ' A resolução de páginas muito grandes foi reduzida para respeitar o limite de memória.' : ''}`);
  } catch (error) {
    console.error(error);
    status('Não foi possível gerar o PDF. Para documentos grandes, experimenta 150 ppp ou divide o documento.', true);
  } finally {
    busy = false;
    cancel.hidden = true;
    progress.hidden = true;
    updateButtons();
  }
});
updateSelection();
