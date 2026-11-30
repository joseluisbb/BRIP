import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { createCanvas } from '@napi-rs/canvas';
import { mkdir, writeFile } from 'node:fs/promises';
await mkdir('tmp', { recursive: true });
const document = await PDFDocument.create();
document.setTitle('ORIGINAL_METADATA_SECRET');
const font = await document.embedFont(StandardFonts.Helvetica);
for (const [index, size] of [[0,[420,594]], [1,[594,420]], [2,[420,594]]]) {
  const canvas = createCanvas(size[0] * 2, size[1] * 2);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f6e7ce'; ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.fillStyle = '#193a50'; ctx.font = '24px sans-serif';
  for (let y = 50; y < canvas.height; y += 50) ctx.fillText(`BRIP - TEXTO DA IMAGEM - LINHA ${y} - PAGINA ${index + 1}`, 20, y);
  ctx.fillStyle = '#df4338'; ctx.fillRect(canvas.width * .45, canvas.height * .45,canvas.width * .1,canvas.height * .1);
  const image = await document.embedPng(canvas.toBuffer('image/png'));
  const page = document.addPage(size);
  page.drawImage(image, { x:0,y:0,width:size[0],height:size[1] });
  page.drawText('OCR_SECRET_TEXT', { x:10,y:10,size:8,font });
  if (index === 2) page.setRotation(degrees(90));
}
await writeFile('tmp/fixture.pdf', await document.save());
console.log('tmp/fixture.pdf criado: 3 páginas com imagens, tamanhos e rotação diferentes, camada de texto e metadados.');
