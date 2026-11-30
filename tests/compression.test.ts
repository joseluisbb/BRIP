import {test} from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument, PDFRawStream, decodePDFRawStream} from 'pdf-lib';
import {createCanvas, DOMMatrix, ImageData, Path2D} from '@napi-rs/canvas';
import {editPdf, type ImageDecoder, type PageView} from '../src/pdf-engine.ts';
import {embedCompactImage, type JpegEncoder} from '../src/image-compression.ts';
import {inventory, key, reachable, valueText} from '../src/inventory.ts';
Object.assign(globalThis,{DOMMatrix,ImageData,Path2D});
const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
const decode:ImageDecoder=async(data,width,height,outWidth,outHeight)=>{
  const doc=await pdfjs.getDocument({data,isEvalSupported:false}).promise;
  try{const canvas=createCanvas(outWidth,outHeight);const page=await doc.getPage(1);await page.render({canvas:canvas as unknown as HTMLCanvasElement,viewport:page.getViewport({scale:1}),transform:[outWidth/width,0,0,outHeight/height,0,0],background:'rgba(0,0,0,0)'}).promise;return new Uint8Array(canvas.getContext('2d').getImageData(0,0,outWidth,outHeight).data);}finally{await doc.destroy();}
};
const jpegEncoder:JpegEncoder=async(rgba,width,height)=>{
  const canvas=createCanvas(width,height);canvas.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba),width,height),0,0);
  return canvas.toBuffer('image/jpeg',92);
};
async function render(bytes:Uint8Array){
  const reader=await pdfjs.getDocument({data:bytes.slice(),isEvalSupported:false}).promise;
  try{const page=await reader.getPage(1),view=page.getViewport({scale:1});const canvas=createCanvas(view.width,view.height);await page.render({canvas:canvas as unknown as HTMLCanvasElement,viewport:view}).promise;return {view,pixels:canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data,width:canvas.width,height:canvas.height};}finally{await reader.destroy();}
}
function images(doc:PDFDocument){return reachable(doc).objects.filter(o=>o instanceof PDFRawStream&&valueText(o.dict.get(key('Subtype')))==='/Image') as PDFRawStream[];}

test('digitalização de 1 bit com Decode invertido e largura ímpar continua a 1 bit, sem alterar os píxeis exteriores',async()=>{
  const width=513,height=129,stride=Math.ceil(width/8),bits=new Uint8Array(stride*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)if((x*17+y*23)%7<3)bits[y*stride+(x>>3)]|=128>>(x&7);
  const doc=await PDFDocument.create(),page=doc.addPage([width,height]);
  const stream=doc.context.flateStream(bits,{Type:'XObject',Subtype:'Image',Width:width,Height:height,BitsPerComponent:1,ColorSpace:'DeviceGray',Decode:[1,0]});
  const ref=doc.context.register(stream);page.node.set(key('Resources'),doc.context.obj({XObject:{Scan:ref}}));page.node.set(key('Contents'),doc.context.register(doc.context.flateStream(`q ${width} 0 0 ${height} 0 0 cm /Scan Do Q`)));
  const input=await doc.save(),before=await render(input);
  const rectangles:[number,number,number,number][]=[[0,0,25,25],[60,60,85,90]];
  const out=await editPdf(input,{kept:new Set(inventory(doc).map(c=>c.id)),rectangles,views:[before.view],decode});
  const result=await PDFDocument.load(out.bytes);const image=images(result)[0];
  assert.equal(images(result).length,1);assert.equal(valueText(image.dict.get(key('ColorSpace'))),'/DeviceGray');assert.equal(image.dict.get(key('BitsPerComponent'))!.toString(),'1');
  assert.equal(decodePDFRawStream(image).decode().length,stride*height);assert.equal(image.dict.get(key('Width'))!.toString(),String(width));
  const after=await render(out.bytes);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const index=(y*width+x)*4,inside=rectangles.some(([l,t,r,b])=>x>=Math.floor(l*width/100)&&x<Math.ceil(r*width/100)&&y>=Math.floor(t*height/100)&&y<Math.ceil(b*height/100));
    assert.deepEqual(after.pixels.subarray(index,index+4),inside?new Uint8ClampedArray([255,255,255,255]):before.pixels.subarray(index,index+4));
  }
});

test('JPEG mantém resolução, é mais compacto que a alternativa sem perdas e tem branco exato nos limites',async t=>{
  const width=512,height=384,canvas=createCanvas(width,height),ctx=canvas.getContext('2d'),image=ctx.createImageData(width,height);
  let seed=1234;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;const noise=(seed>>>24)%19-9,index=(y*width+x)*4;
    image.data.set([40+x*.3+noise,55+y*.35+noise,70+(x+y)*.16+noise,255],index);
  }
  ctx.putImageData(image,0,0);ctx.fillStyle='#111';ctx.font='bold 32px sans-serif';ctx.fillText('DOCUMENTO BRIP 123',30,170);
  const doc=await PDFDocument.create(),jpg=await doc.embedJpg(canvas.toBuffer('image/jpeg',85)),page=doc.addPage([width,height]);page.drawImage(jpg,{x:0,y:0,width,height});
  const input=await doc.save(),before=await render(input),rectangles:[number,number,number,number][]=[[20,20,40,45]];
  const options={kept:new Set(inventory(doc).map(c=>c.id)),rectangles,views:[before.view] as PageView[],decode};
  let encoded=0;
  const out=await editPdf(input,{...options,encodeJpeg:async(rgba,w,h)=>{
    encoded++;assert.equal(w,width);assert.equal(h,height);
    for(let y=Math.floor(height*.2);y<Math.ceil(height*.45);y++)for(let x=Math.floor(width*.2);x<Math.ceil(width*.4);x++)assert.deepEqual([...rgba.subarray((y*w+x)*4,(y*w+x)*4+4)],[255,255,255,255]);
    return jpegEncoder(rgba,w,h);
  }});
  const lossless=await editPdf(input,options);assert.equal(encoded,1);assert.ok(out.bytes.length<lossless.bytes.length*.6);
  t.diagnostic(`JPEG: original ${input.length} bytes; anterior sem perdas ${lossless.bytes.length}; otimizado ${out.bytes.length}.`);
  const parsed=await PDFDocument.load(out.bytes),jpeg=images(parsed).find(i=>valueText(i.dict.get(key('Filter')))==='/DCTDecode')!;assert.ok(jpeg);
  assert.equal(jpeg.dict.get(key('Width'))!.toString(),String(width));assert.equal(jpeg.dict.get(key('Height'))!.toString(),String(height));
  assert.ok(!images(parsed).some(i=>Buffer.from(i.getContents()).equals(Buffer.from((doc.context.lookup(jpg.ref) as PDFRawStream).getContents()))));
  const after=await render(out.bytes);
  for(let y=Math.floor(height*.2);y<Math.ceil(height*.45);y++)for(let x=Math.floor(width*.2);x<Math.ceil(width*.4);x++)assert.deepEqual([...after.pixels.subarray((y*width+x)*4,(y*width+x)*4+4)],[255,255,255,255]);
});

test('tons de cinzento não são convertidos em preto e branco e a transparência é conservada',async()=>{
  for(const alpha of [255,128]){
    const width=31,height=21,rgba=new Uint8Array(width*height*4);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++)rgba.set([x*8,x*8,x*8,alpha],(y*width+x)*4);
    const doc=await PDFDocument.create(),embedded=await embedCompactImage(doc,rgba,width,height,false,jpegEncoder),page=doc.addPage([width,height]);
    page.node.set(key('Resources'),doc.context.obj({XObject:{Scan:embedded.ref}}));page.node.set(key('Contents'),doc.context.register(doc.context.flateStream(`q ${width} 0 0 ${height} 0 0 cm /Scan Do Q`)));
    const input=await doc.save(),before=await render(input),out=await editPdf(input,{kept:new Set(inventory(doc).map(c=>c.id)),rectangles:[[40,40,60,60]],views:[before.view],decode,encodeJpeg:async()=>{throw Error('Não deve recomprimir imagens que não eram JPEG.');}});
    const parsed=await PDFDocument.load(out.bytes),primary=images(parsed).find(i=>i.dict.get(key('Width'))?.toString()===String(width))!;
    assert.equal(primary.dict.get(key('BitsPerComponent'))!.toString(),'8');if(alpha===255)assert.equal(valueText(primary.dict.get(key('ColorSpace'))),'/DeviceGray');else assert.ok(primary.dict.has(key('SMask')));
    const after=await render(out.bytes);
    for(const [x,y] of [[2,2],[28,18]])assert.deepEqual(after.pixels.subarray((y*width+x)*4,(y*width+x)*4+4),before.pixels.subarray((y*width+x)*4,(y*width+x)*4+4));
  }
});
