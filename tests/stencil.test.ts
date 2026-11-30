import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, PDFRawStream, PDFString, PDFHexString, degrees, decodePDFRawStream } from 'pdf-lib';
import { createCanvas, DOMMatrix, ImageData, Path2D } from '@napi-rs/canvas';
import { editPdf, type ImageDecoder, type PageView } from '../src/pdf-engine.ts';
import { inventory, key, fields, dict, reachable, valueText } from '../src/inventory.ts';
import { originalResolution } from '../src/resolution.ts';

Object.assign(globalThis,{DOMMatrix,ImageData,Path2D});
const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
const decode:ImageDecoder=async(data,width,height,outWidth,outHeight)=>{
  const doc=await pdfjs.getDocument({data,isEvalSupported:false}).promise;
  try{const canvas=createCanvas(outWidth,outHeight);const page=await doc.getPage(1);await page.render({canvas:canvas as unknown as HTMLCanvasElement,viewport:page.getViewport({scale:1}),transform:[outWidth/width,0,0,outHeight/height,0,0],background:'rgba(0,0,0,0)'}).promise;return new Uint8Array(canvas.getContext('2d').getImageData(0,0,outWidth,outHeight).data);}finally{await doc.destroy();}
};

async function fixture(inverted:boolean,pattern:boolean,opacity:boolean){
  const doc=await PDFDocument.create();doc.setTitle('Stencil archive');
  const width=37,height=29,stride=Math.ceil(width/8);const bits=new Uint8Array(stride*height);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const painted=(x+y)%3!==0;const bit=inverted?painted:!painted;
    if(bit)bits[y*stride+(x>>3)]|=128>>(x&7);
  }
  const mask=doc.context.register(doc.context.flateStream(bits,{Type:'XObject',Subtype:'Image',ImageMask:true,Width:width,Height:height,BitsPerComponent:1,Decode:inverted?[1,0]:[0,1]}));
  const tile=doc.context.register(doc.context.flateStream('1 0 0 rg 0 0 2 4 re f 0 0 1 rg 2 0 2 4 re f',{Type:'Pattern',PatternType:1,PaintType:1,TilingType:1,BBox:[0,0,4,4],XStep:4,YStep:4,Resources:{}}));
  for(let index=0;index<2;index++){
    const page=doc.addPage([74,58]);
    page.node.set(key('Resources'),doc.context.obj({XObject:{Stencil:mask},Pattern:{Tile:tile},ExtGState:{Faint:{Type:'ExtGState',ca:0.3,BM:'Multiply'}}}));
    const colour=pattern?'/Pattern cs /Tile scn':index===0?'1 0 0 rg':'0 0 1 rg';
    page.node.set(key('Contents'),doc.context.register(doc.context.flateStream(`q 0.9 0.8 0.2 rg 0 0 74 58 re f Q q ${opacity?'/Faint gs':''} ${colour} 74 0 0 58 0 0 cm /Stencil Do Q`)));
    if(index===1)page.setRotation(degrees(90));
  }
  const page=doc.getPage(0);
  const sig=doc.context.register(doc.context.obj({Type:'Sig',Contents:PDFHexString.of('ABCD'),ByteRange:[0,1,2,3],Name:PDFString.of('Historical signature')}));
  const field=doc.context.register(doc.context.obj({Type:'Annot',Subtype:'Widget',FT:'Sig',T:PDFString.of('Historical signature'),V:sig,Rect:[0,0,1,1],P:page.ref,F:4}));
  doc.catalog.set(key('AcroForm'),doc.context.obj({Fields:[field]}));page.node.addAnnot(field);
  return {bytes:await doc.save({updateFieldAppearances:false}),mask,width,height};
}

async function render(data:Uint8Array){
  const doc=await pdfjs.getDocument({data:data.slice(),isEvalSupported:false}).promise;
  const pages:{view:PageView;width:number;height:number;pixels:Uint8ClampedArray}[]=[];
  try{for(let i=1;i<=doc.numPages;i++){const page=await doc.getPage(i);const view=page.getViewport({scale:1});const canvas=createCanvas(view.width,view.height);await page.render({canvas:canvas as unknown as HTMLCanvasElement,viewport:view}).promise;pages.push({view,width:canvas.width,height:canvas.height,pixels:canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data});}return pages;}finally{await doc.destroy();}
}

for(const scenario of [
  {name:'cores herdadas',inverted:false,pattern:false,opacity:false},
  {name:'Decode invertido',inverted:true,pattern:false,opacity:false},
  {name:'padrão herdado',inverted:false,pattern:true,opacity:false},
  {name:'opacidade e mistura herdadas',inverted:false,pattern:false,opacity:true}
])test(`stencil: branco opaco, transparência exterior e rotação com ${scenario.name}`,async()=>{
  const f=await fixture(scenario.inverted,scenario.pattern,scenario.opacity);
  const before=await render(f.bytes);const source=await PDFDocument.load(f.bytes,{updateMetadata:false});
  const out=await editPdf(f.bytes,{kept:new Set(inventory(source).map(c=>c.id)),rectangles:[[0,0,50,50]],views:before.map(p=>p.view),decode});
  assert.equal(out.changed,2);const after=await render(out.bytes);
  for(let page=0;page<2;page++){
    const old=before[page],next=after[page];
    for(let y=0;y<next.height;y++)for(let x=0;x<next.width;x++){
      const i=(y*next.width+x)*4;
      if(x<Math.floor(next.width*.5)&&y<Math.floor(next.height*.5))assert.deepEqual([...next.pixels.subarray(i,i+4)],[255,255,255,255],`branco opaco em ${page}:${x},${y}`);
      if(x>Math.ceil(next.width*.5)+2||y>Math.ceil(next.height*.5)+2)assert.deepEqual(next.pixels.subarray(i,i+4),old.pixels.subarray(i,i+4),`exterior conservado em ${page}:${x},${y}`);
    }
  }
  const parsed=await PDFDocument.load(out.bytes,{updateMetadata:false});
  assert.equal(parsed.getTitle(),'Stencil archive');assert.equal(parsed.context.lookup(f.mask),undefined,'a máscara original não é retida');
  const sig=fields(parsed).find(field=>field.type==='/Sig')!;assert.ok(sig);assert.deepEqual([...(dict(parsed,sig.node.get(key('V')))!.lookup(key('Contents')) as PDFHexString).asBytes()],[0xAB,0xCD]);
  const masks=reachable(parsed).objects.filter(o=>o instanceof PDFRawStream&&valueText(o.dict.get(key('ImageMask')))==='true'&&o.dict.get(key('Decode'))?.toString()==='[ 0 1 ]') as PDFRawStream[];
  assert.equal(masks.length,2);const stride=Math.ceil(f.width/8);
  for(const mask of masks){assert.equal(mask.dict.lookup(key('Width'))!.toString(),String(f.width));assert.equal(mask.dict.lookup(key('Height'))!.toString(),String(f.height));}
  const first=decodePDFRawStream(masks[0]).decode();for(let y=0;y<Math.ceil(f.height/2);y++)for(let x=0;x<Math.ceil(f.width/2);x++)assert.ok(first[y*stride+(x>>3)]&(128>>(x&7)),'píxeis originais eliminados mesmo sem a imagem branca');
});

test('resolução original também é identificada em stencil',async()=>{
  const f=await fixture(false,false,false);const doc=await pdfjs.getDocument({data:f.bytes,isEvalSupported:false}).promise;
  try{for(let i=1;i<=2;i++){const resolution=await originalResolution(await doc.getPage(i),pdfjs.OPS);assert.ok(resolution);assert.ok(Math.abs(resolution.x-36)<1e-6);assert.ok(Math.abs(resolution.y-36)<1e-6);}}finally{await doc.destroy();}
});

test('stencil aceita vários retângulos, elimina todos os bits abrangidos e conserva o exterior',async()=>{
  const f=await fixture(true,true,true);const before=await render(f.bytes);const source=await PDFDocument.load(f.bytes,{updateMetadata:false});
  const rectangles:[number,number,number,number][]=[[0,0,25,25],[15,15,40,40],[65,65,90,90]];
  const out=await editPdf(f.bytes,{kept:new Set(inventory(source).map(c=>c.id)),rectangles,views:before.map(p=>p.view),decode});
  assert.equal(out.changed,2);const after=await render(out.bytes);
  for(let page=0;page<2;page++){
    const old=before[page],next=after[page];
    for(let y=0;y<next.height;y++)for(let x=0;x<next.width;x++){
      const i=(y*next.width+x)*4;
      const inside=rectangles.some(([l,t,r,b])=>x>next.width*l/100+2&&x<next.width*r/100-2&&y>next.height*t/100+2&&y<next.height*b/100-2);
      const outside=rectangles.every(([l,t,r,b])=>x<next.width*l/100-3||x>next.width*r/100+3||y<next.height*t/100-3||y>next.height*b/100+3);
      if(inside)assert.deepEqual([...next.pixels.subarray(i,i+4)],[255,255,255,255]);
      if(outside)assert.deepEqual(next.pixels.subarray(i,i+4),old.pixels.subarray(i,i+4));
    }
  }
  const parsed=await PDFDocument.load(out.bytes,{updateMetadata:false});
  assert.equal(parsed.context.lookup(f.mask),undefined);
  const masks=reachable(parsed).objects.filter(o=>o instanceof PDFRawStream&&valueText(o.dict.get(key('ImageMask')))==='true'&&o.dict.get(key('Decode'))?.toString()==='[ 0 1 ]') as PDFRawStream[];
  const bits=decodePDFRawStream(masks[0]).decode(),stride=Math.ceil(f.width/8);
  for(const [l,t,r,b] of rectangles)for(let y=Math.ceil(f.height*t/100);y<Math.floor(f.height*b/100);y++)for(let x=Math.ceil(f.width*l/100);x<Math.floor(f.width*r/100);x++)assert.ok(bits[y*stride+(x>>3)]&(128>>(x&7)));
});
