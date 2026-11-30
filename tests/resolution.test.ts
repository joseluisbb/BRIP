import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFName, PDFNumber, degrees } from 'pdf-lib';
import { createCanvas, DOMMatrix, ImageData, Path2D } from '@napi-rs/canvas';
import { originalResolution, rasterSize, describeResolution } from '../src/resolution.ts';

Object.assign(globalThis, { DOMMatrix, ImageData, Path2D });
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');

test('deteta resolução em PDFs reais: imagem, rotação, UserUnit, formulário e vetores', async () => {
  const document = await PDFDocument.create();
  const scan = createCanvas(1200, 1800);
  const ctx = scan.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0,0,1200,1800);
  ctx.fillStyle = '#c00'; ctx.fillRect(540,810,120,180);
  const image = await document.embedPng(scan.toBuffer('image/png'));
  const first = document.addPage([288,432]);
  first.drawImage(image,{x:0,y:0,width:288,height:432});
  const rotated = document.addPage([288,216]);
  rotated.drawImage(image,{x:0,y:0,width:288,height:216});
  rotated.setRotation(degrees(90));
  const userUnit = document.addPage([288,432]);
  userUnit.drawImage(image,{x:0,y:0,width:288,height:432});
  userUnit.node.set(PDFName.of('UserUnit'), PDFNumber.of(2));
  const form = await document.embedPage(first);
  document.addPage([144,216]).drawPage(form,{x:0,y:0,width:144,height:216});
  const multiple = document.addPage([288,432]);
  multiple.drawImage(image,{x:0,y:0,width:288,height:432});
  multiple.drawImage(image,{x:0,y:0,width:144,height:216});
  document.addPage([288,432]).drawText('Apenas texto vetorial');
  const source = await pdfjs.getDocument({ data: await document.save(), useSystemFonts:true, isEvalSupported:false }).promise;
  try {
    const expected = [[300,300],[600,300],[150,150],[600,600],[600,600]];
    for (let index = 0; index < expected.length; index++) {
      const page = await source.getPage(index+1);
      const resolution = await originalResolution(page, pdfjs.OPS);
      assert.ok(resolution, `página ${index+1}`);
      assert.ok(Math.abs(resolution.x-expected[index][0]) < .001);
      assert.ok(Math.abs(resolution.y-expected[index][1]) < .001);
      const base = page.getViewport({scale:1});
      const size = rasterSize(base.width,base.height,resolution.x,resolution.y);
      // Each of the first four pages carries the same native 1200 × 1800 scan.
      if(index < 4) assert.deepEqual([size.width,size.height], index===1 ? [1800,1200] : [1200,1800]);
    }
    assert.equal(await originalResolution(await source.getPage(6),pdfjs.OPS),null);
    assert.match(describeResolution(null),/apenas sobre imagens/);
    const multi = await originalResolution(await source.getPage(5),pdfjs.OPS);
    assert.equal(multi?.images,2);
    assert.match(describeResolution(multi),/Várias imagens/);
  } finally { await source.destroy(); }
});

test('novas resoluções e limite de memória mantêm dimensões válidas', () => {
  for(const dpi of [72,96,120,150,200,300]) {
    const size = rasterSize(288,432,dpi);
    assert.deepEqual(size,{width:4*dpi,height:6*dpi,limited:false});
  }
  assert.deepEqual(rasterSize(288,216,300,600),{width:1200,height:1800,limited:false});
  const large = rasterSize(1440,2880,1200,600);
  assert.ok(large.limited);
  assert.ok(large.width*large.height <= 24_000_000);
  assert.ok(Math.max(large.width,large.height) <= 8192);
});
