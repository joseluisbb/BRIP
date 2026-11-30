import * as pdfjs from 'pdfjs-dist';
import { PDFDocument } from 'pdf-lib';
import { parseRectangle, type Rectangle } from './geometry';
import { originalResolution, describeResolution, type OriginalResolution } from './resolution';
import { inventory, type Choice } from './inventory';
import { editPdf, Cancelled, type PageView } from './pdf-engine';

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
const sharedWorker = pdfjs.PDFWorker.create({port:pdfjs.GlobalWorkerOptions.workerPort});
const readerOptions = {worker:sharedWorker,isEvalSupported:false,useSystemFonts:true,stopAtErrors:true,useWorkerFetch:false,CMapReaderFactory:LocalCMaps,StandardFontDataFactory:LocalFonts,WasmFactory:LocalWasm};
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
let resolutions = new Map<number, Promise<OriginalResolution>>();
let originalBytes: Uint8Array | null = null;
let choices: Choice[] = [];
function showChoices(items:Choice[]) {
  const container=el('choices');container.replaceChildren();
  for(const group of [...new Set(items.map(item=>item.group))]){
    const heading=document.createElement('h3');heading.textContent=group;container.append(heading);
    for(const item of items.filter(i=>i.group===group)){
      const label=document.createElement('label');label.className='choice';
      const input=document.createElement('input');input.type='checkbox';input.checked=true;input.dataset.choice=item.id;
      const text=document.createElement('span');const title=document.createElement('strong');title.textContent=item.label;text.append(title);
      if(item.detail){const detail=document.createElement('small');detail.textContent=item.detail;text.append(detail);}
      label.append(input,text);container.append(label);
    }
  }
  el('preserve').hidden=false;
}
el('choices').addEventListener('change',clearOutput);
for(const [id,checked]of [['select-all',true],['select-none',false]] as const)el(id).addEventListener('click',()=>{el('choices').querySelectorAll<HTMLInputElement>('input').forEach(input=>input.checked=checked);clearOutput();});
function getResolution(page: pdfjs.PDFPageProxy) {
  let resolution = resolutions.get(page.pageNumber);
  if (!resolution) {
    resolution = originalResolution(page, pdfjs.OPS);
    resolutions.set(page.pageNumber, resolution);
  }
  return resolution;
}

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
  el<HTMLFieldSetElement>('preserve').disabled = busy;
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
    if (token !== previewId || source !== pdf) return;
    const resolution = await getResolution(page);
    if (token !== previewId || source !== pdf) return;
    el('original-resolution').textContent = describeResolution(resolution);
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
  originalBytes=null;choices=[];el('preserve').hidden=true;
  resolutions = new Map();
  rendering = false;
  sheet.hidden = true;
  el('empty').hidden = false;
  el('page-label').textContent = 'Sem página';
  el('original-resolution').textContent = 'Resolução original: seleciona um PDF para a consultar.';
  el('file-info').textContent = file.name;
  updateButtons();
  status('A abrir o documento…');
  try {
    await previous?.destroy();
    const bytes = new Uint8Array(await file.arrayBuffer());
    const editable=await PDFDocument.load(bytes,{updateMetadata:false});
    const detected=inventory(editable);
    const task = pdfjs.getDocument({ data: bytes.slice(), ...readerOptions });
    // Passwords are not retained, requested or sent anywhere.
    task.onPassword = () => { void task.destroy(); };
    const document = await task.promise;
    if (token !== loadId) { await document.destroy(); return; }
    pdf = document;
    originalBytes=bytes;choices=detected;showChoices(choices);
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

async function decodeImage(data:Uint8Array,width:number,height:number,outputWidth:number,outputHeight:number) {
  const imageDoc=await pdfjs.getDocument({data,...readerOptions}).promise;
  const canvas=document.createElement('canvas');canvas.width=outputWidth;canvas.height=outputHeight;
  try {
    const page=await imageDoc.getPage(1);
    await page.render({canvas,viewport:page.getViewport({scale:1}),transform:[outputWidth/width,0,0,outputHeight/height,0,0],background:'rgba(0,0,0,0)'}).promise;
    return new Uint8Array(canvas.getContext('2d')!.getImageData(0,0,outputWidth,outputHeight).data);
  }finally{canvas.width=canvas.height=1;await imageDoc.destroy();}
}
generate.addEventListener('click', async () => {
  if (!pdf || !originalBytes || busy) return;
  let rect: Rectangle;
  try { rect = parseRectangle(coords.value); } catch { updateSelection(); return; }
  const source = pdf;
  const resolutionOption = el<HTMLSelectElement>('dpi').value;
  busy = true;
  cancelled = false;
  clearOutput();
  updateButtons();
  cancel.hidden = false;
  cancel.disabled = false;
  progress.hidden = false;
  progress.value = 0;
  try {
    const views:PageView[]=[];for(let index=1;index<=source.numPages;index++)views.push((await source.getPage(index)).getViewport({scale:1}));
    // This PDF.js version shares page mapping between documents. Decode image PDFs
    // sequentially, then reopen the original before re-enabling preview or export.
    await source.destroy();pdf=null;
    const kept=new Set([...el('choices').querySelectorAll<HTMLInputElement>('input:checked')].map(input=>input.dataset.choice!));
    const output=await editPdf(originalBytes,{kept,rectangle:rect,views,dpi:resolutionOption==='original'?null:Number(resolutionOption),decode:decodeImage,cancelled:()=>cancelled,progress:(page,total)=>{status(`A processar página ${page} de ${total}…`);progress.value=(page-1)/total*100;}});
    const bytes = output.bytes;
    if (cancelled) { status('Operação cancelada.'); return; }
    outputUrl = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }));
    result.href = outputUrl;
    result.download = `${name}-BRIP.pdf`;
    result.hidden = false;
    status(`PDF pronto. ${output.changed} imagem(ns) branqueada(s).${output.skippedPages ? ` ${output.skippedPages} página(s) sem imagem intersectada: o conteúdo conservado não foi branqueado nessas páginas.` : ''} Usa «Guardar PDF».`);
  } catch (error) {
    console.error(error);
    status(error instanceof Cancelled?'Operação cancelada.':(error as Error).message||'Não foi possível gerar o PDF.', !(error instanceof Cancelled));
  } finally {
    if(originalBytes){try{pdf=await pdfjs.getDocument({data:originalBytes.slice(),...readerOptions}).promise;await showPage();}catch{pdf=null;status('Não foi possível reabrir a pré-visualização. Seleciona novamente o PDF.',true);}}
    busy = false;
    cancel.hidden = true;
    progress.hidden = true;
    updateButtons();
  }
});
updateSelection();
