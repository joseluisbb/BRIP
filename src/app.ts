import { encodeBrowserJpeg } from './image-compression';
import * as pdfjs from 'pdfjs-dist';
import { PDFDocument } from 'pdf-lib';
import { parseRectangles, rectangleLines, writeRectangleLine, type Rectangle } from './geometry';
import { originalResolution, describeResolution, type OriginalResolution } from './resolution';
import { inventory, type Choice } from './inventory';
import { editPdf, Cancelled, type PageView } from './pdf-engine';
import { drawRectangle, moveRectangle, resizeRectangle, type Edge } from './rectangle-interaction';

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
const coords = el<HTMLTextAreaElement>('coords');
const generate = el<HTMLButtonElement>('generate');
const preview = el<HTMLCanvasElement>('preview');
const sheet = el<HTMLDivElement>('sheet');
const selections = el<HTMLDivElement>('selections');
const mask = el<HTMLInputElement>('show-mask');
const prev = el<HTMLButtonElement>('prev');
const next = el<HTMLButtonElement>('next');
const result = el<HTMLAnchorElement>('result');
const progress = el<HTMLProgressElement>('progress');
const cancel = el<HTMLButtonElement>('cancel');
const newRectangle = el<HTMLButtonElement>('new-rectangle');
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
type Interaction = { pointer: number; mode: 'draw' | 'move' | Edge; previousSelected: number | null; line: number | null; start: [number, number]; original: Rectangle | null; previous: string; moved: boolean; clientStart: [number, number] };
let interaction: Interaction | null = null;
let drawMode = false;
let selectedLine: number | null = null;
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
  try { parseRectangles(coords.value); } catch { valid = false; }
  generate.disabled = !pdf || busy || rendering || !!interaction || !valid;
  prev.disabled = !pdf || busy || rendering || !!interaction || currentPage <= 1;
  next.disabled = !pdf || busy || rendering || !!interaction || currentPage >= pdf.numPages;
  newRectangle.disabled = !pdf || busy || rendering || !!interaction;
  fileInput.disabled = busy || !!interaction;
  el<HTMLButtonElement>('demo').disabled = busy || !!interaction;
  el<HTMLFieldSetElement>('settings').disabled = busy || !!interaction;
  el<HTMLFieldSetElement>('preserve').disabled = busy;
  selections.setAttribute('aria-disabled', String(busy || rendering));
  selections.querySelectorAll<HTMLButtonElement>('.resize-edge').forEach(handle => handle.disabled = busy || rendering);
}
function updateSelection() {
  const {rectangles, errors} = rectangleLines(coords.value);
  el('validation').textContent = errors.join('\n');
  coords.setAttribute('aria-invalid', String(errors.length > 0));
  el('rectangle-count').textContent = rectangles.length + ' retângulo(s). Apaga a respetiva linha para remover.';
  selections.replaceChildren();
  selections.hidden = !mask.checked;
  for (const {line, rectangle: rect} of rectangles) {
    const box = document.createElement('div');
    box.className = 'selection' + (line === selectedLine ? ' selected' : ''); box.dataset.line = String(line); box.tabIndex = 0;
    box.setAttribute('role', 'group'); box.setAttribute('aria-label', 'Retângulo da linha '+(line+1)+': '+rect.join(', ')+'. Usa as setas para mover.');
    box.setAttribute('aria-describedby', 'rectangle-help');
    box.style.left = rect[0]+'%'; box.style.top = rect[1]+'%';
    box.style.width = (rect[2]-rect[0])+'%'; box.style.height = (rect[3]-rect[1])+'%';
    const label = document.createElement('span'); label.className = 'rectangle-number'; label.textContent = String(line+1); box.append(label);
    if (line === selectedLine) {
      for (const [edge, label] of [['left','esquerdo'],['right','direito'],['top','superior'],['bottom','inferior']] as const) {
        const handle = document.createElement('button'); handle.type = 'button'; handle.className = 'resize-edge'; handle.dataset.edge = edge;
        handle.setAttribute('aria-label', 'Ajustar lado '+label+' do retângulo da linha '+(line+1));
        handle.title = 'Arrasta para alterar o tamanho'; handle.disabled = busy || rendering; box.append(handle);
      }
    }
    selections.append(box);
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
  setDrawMode(false);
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
    status('Confirma os retângulos e gera o PDF. Serão aplicados a todas as páginas.');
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
prev.addEventListener('click', () => { --currentPage; void showPage(); });
next.addEventListener('click', () => { ++currentPage; void showPage(); });
function position(event: PointerEvent): [number, number] {
  const box = sheet.getBoundingClientRect();
  return [(event.clientX - box.left) / box.width * 100, (event.clientY - box.top) / box.height * 100];
}
function setDrawMode(enabled: boolean) {
  drawMode = enabled;
  sheet.dataset.drawMode = String(enabled);
  newRectangle.setAttribute('aria-pressed', String(enabled));
  newRectangle.textContent = enabled ? 'Cancelar desenho' : 'Novo retângulo';
  el('rectangle-help').textContent = enabled
    ? 'Arrasta em qualquer ponto para acrescentar um retângulo, mesmo sobre outro. Esc cancela o desenho.'
    : 'Clica num retângulo para o selecionar. Arrasta o interior para mover ou qualquer lado para alterar o tamanho. Arrasta fora para criar outro. Para remover, apaga a respetiva linha.';
}
newRectangle.addEventListener('click', () => setDrawMode(!drawMode));
function minimumSize(edge: Edge) {
  const box = sheet.getBoundingClientRect();
  return Math.max(0.1,100/(edge==='left'||edge==='right'?box.width:box.height));
}
sheet.addEventListener('pointerdown', event => {
  if (!pdf || busy || rendering || interaction || event.button !== 0 || !event.isPrimary) return;
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>('.selection') : null;
  const line = !drawMode && mask.checked && target ? Number(target.dataset.line) : null;
  const original = rectangleLines(coords.value).rectangles.find(item => item.line === line)?.rectangle ?? null;
  const handle = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-edge]') : null;
  const previousSelected = selectedLine;
  selectedLine = original ? line : null;
  interaction = {pointer:event.pointerId, mode:original?(handle?.dataset.edge as Edge | undefined ?? 'move'):'draw', previousSelected, line, start:position(event), original, previous:coords.value, moved:false, clientStart:[event.clientX,event.clientY]};
  event.preventDefault();
  sheet.setPointerCapture(event.pointerId);
  sheet.dataset.interaction = interaction.mode;
  updateSelection();
});
sheet.addEventListener('pointermove', event => {
  const drag = interaction;
  if (!drag || drag.pointer !== event.pointerId) return;
  event.preventDefault();
  const end = position(event);
  let rect: Rectangle;
  if (drag.mode === 'draw') {
    if (!drag.moved && Math.hypot(event.clientX-drag.clientStart[0],event.clientY-drag.clientStart[1]) < 3) return;
    rect = drawRectangle(drag.start,end);
    if (rect[2]-rect[0]<0.1 || rect[3]-rect[1]<0.1) return;
  } else if (drag.mode === 'move') {
    rect = moveRectangle(drag.original!,end[0]-drag.start[0],end[1]-drag.start[1]);
  } else {
    rect = resizeRectangle(drag.original!,drag.mode,(drag.mode === 'left'||drag.mode === 'right')?end[0]-drag.start[0]:end[1]-drag.start[1],minimumSize(drag.mode));
  }
  coords.value = writeRectangleLine(drag.previous,rect,drag.mode === 'draw' ? null : drag.line);
  drag.moved = true; mask.checked = true; clearOutput(); updateSelection();
});
function finishDrag(cancelled = false) {
  const drag = interaction;
  if (!drag) return;
  interaction = null;
  delete sheet.dataset.interaction;
  if (cancelled) {coords.value = drag.previous; selectedLine = drag.previousSelected; clearOutput();}
  else if (drag.mode === 'draw' && drag.moved) selectedLine = rectangleLines(coords.value).rectangles.at(-1)?.line ?? null;
  if (sheet.hasPointerCapture(drag.pointer)) sheet.releasePointerCapture(drag.pointer);
  setDrawMode(false); updateSelection();
  if (selectedLine !== null) selections.querySelector<HTMLElement>('[data-line="'+selectedLine+'"]')?.focus({preventScroll:true});
}
sheet.addEventListener('pointerup', event => {if (interaction?.pointer === event.pointerId) finishDrag();});
sheet.addEventListener('pointercancel', event => {if (interaction?.pointer === event.pointerId) finishDrag(true);});
sheet.addEventListener('lostpointercapture', event => {if (interaction?.pointer === event.pointerId) finishDrag(true);});
document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || (!interaction && !drawMode)) return;
  event.preventDefault(); finishDrag(true); setDrawMode(false);
});
selections.addEventListener('keydown', event => {
  if (!pdf || busy || rendering || interaction || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
  const target = event.target instanceof Element ? event.target.closest<HTMLElement>('.selection') : null;
  if (!target) return;
  const line = Number(target.dataset.line);
  const rect = rectangleLines(coords.value).rectangles.find(item => item.line === line)?.rectangle;
  if (!rect) return;
  const edge = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-edge]')?.dataset.edge as Edge | undefined : undefined;
  const step = event.shiftKey ? 1 : 0.1;
  const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
  const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
  if (edge && ((edge==='left'||edge==='right') ? !dx : !dy)) return;
  event.preventDefault(); selectedLine = line;
  coords.value = writeRectangleLine(coords.value, edge ? resizeRectangle(rect,edge,edge==='left'||edge==='right'?dx:dy,minimumSize(edge)) : moveRectangle(rect,dx,dy), line);
  clearOutput(); updateSelection();
  const box = selections.querySelector<HTMLElement>('[data-line="'+line+'"]');
  (edge ? box?.querySelector<HTMLElement>('[data-edge="'+edge+'"]') : box)?.focus({preventScroll:true});
});
window.addEventListener('resize', () => {if (interaction) finishDrag(true);});
cancel.addEventListener('click', () => {cancelled = true; cancel.disabled = true; status('A cancelar…');});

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
  let rectangles: Rectangle[];
  try { rectangles = parseRectangles(coords.value); } catch { updateSelection(); return; }
  const source = pdf;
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
    const output=await editPdf(originalBytes,{kept,rectangles,views,decode:decodeImage,encodeJpeg:encodeBrowserJpeg,cancelled:()=>cancelled,progress:(page,total)=>{status(`A processar página ${page} de ${total}…`);progress.value=(page-1)/total*100;}});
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
