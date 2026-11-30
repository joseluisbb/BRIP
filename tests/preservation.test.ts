import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument,PDFDict,PDFRawStream,PDFHexString,PDFString,degrees,decodePDFRawStream } from 'pdf-lib';
import { createCanvas,DOMMatrix,ImageData,Path2D } from '@napi-rs/canvas';
import { editPdf,type PageView,type ImageDecoder } from '../src/pdf-engine.ts';
import { inventory,key,dict,array,fields,lookup,valueText,reachable } from '../src/inventory.ts';
import { commands } from '../src/content.ts';
Object.assign(globalThis,{DOMMatrix,ImageData,Path2D});
const pdfjs=await import('pdfjs-dist/legacy/build/pdf.mjs');
const decode:ImageDecoder=async(data,width,height,outWidth,outHeight)=>{
  const doc=await pdfjs.getDocument({data,isEvalSupported:false,useSystemFonts:true}).promise;
  const canvas=createCanvas(outWidth,outHeight);try{const page=await doc.getPage(1);await page.render({canvas:canvas as unknown as HTMLCanvasElement,viewport:page.getViewport({scale:1}),transform:[outWidth/width,0,0,outHeight/height,0,0],background:'rgba(0,0,0,0)'}).promise;return new Uint8Array(canvas.getContext('2d').getImageData(0,0,outWidth,outHeight).data);}finally{await doc.destroy();}
};

test('vários retângulos, incluindo sobrepostos, usam uma só descodificação e mantêm a resolução original',async()=>{
  const f=await fixture();const doc=await PDFDocument.load(f.bytes,{updateMetadata:false});
  const rectangles:[number,number,number,number][]=[[10,10,30,30],[20,20,40,40],[70,70,90,90]];
  let calls=0;
  const output=await editPdf(f.bytes,{kept:new Set(inventory(doc).map(c=>c.id)),rectangles,views:f.views,decode:async(...args)=>{
    calls++;assert.equal(args[1],args[3]);assert.equal(args[2],args[4]);return decode(...args);
  }});
  assert.equal(calls,2);assert.equal(output.changed,2);
  const parsed=await PDFDocument.load(output.bytes,{updateMetadata:false});
  const images=reachable(parsed).objects.filter(o=>o instanceof PDFRawStream&&valueText(o.dict.get(key('Subtype')))==='/Image') as PDFRawStream[];
  for(const image of images){assert.equal(image.dict.lookup(key('Width'))!.toString(),'120');assert.equal(image.dict.lookup(key('Height'))!.toString(),'180');}
  const reader=await pdfjs.getDocument({data:output.bytes.slice(),isEvalSupported:false,useSystemFonts:true}).promise;
  try{for(let n=1;n<=2;n++){
    const page=await reader.getPage(n);const view=page.getViewport({scale:1});const canvas=createCanvas(view.width,view.height);
    await page.render({canvas:canvas as unknown as HTMLCanvasElement,viewport:view}).promise;
    const ctx=canvas.getContext('2d');
    for(const [x,y]of [[15,15],[25,25],[35,35],[80,80]])assert.deepEqual([...ctx.getImageData(view.width*x/100,view.height*y/100,1,1).data],[255,255,255,255]);
    assert.deepEqual([...ctx.getImageData(view.width*.55,view.height*.55,1,1).data],[176,34,51,255]);
  }}finally{await reader.destroy();}
});
async function fixture(){
  const doc=await PDFDocument.create();doc.setTitle('Historical title');doc.setAuthor('Original author');
  const info=dict(doc,doc.context.trailerInfo.Info)!;info.set(key('ArchiveId'),PDFString.of('A-123'));
  const canvas=createCanvas(120,180);const ctx=canvas.getContext('2d');ctx.fillStyle='#b02233';ctx.fillRect(0,0,120,180);
  const image=await doc.embedPng(canvas.toBuffer('image/png'));
  const page=doc.addPage([120,180]);page.drawImage(image,{x:0,y:0,width:120,height:180});page.drawText('OCR_KEEP_ME',{x:5,y:80,size:8,opacity:0});
  const second=doc.addPage([120,180]);second.drawImage(image,{x:0,y:0,width:120,height:180});second.setRotation(degrees(90));
  const layer=doc.context.register(doc.context.obj({Type:'OCG',Name:PDFString.of('Historical layer')}));
  doc.catalog.set(key('OCProperties'),doc.context.obj({OCGs:[layer],D:{Order:[layer],ON:[layer]}}));
  page.node.Resources()!.set(key('Properties'),doc.context.obj({History:layer}));
  page.node.addContentStream(doc.context.register(doc.context.flateStream('/OC /History BDC q 0 1 0 rg 0 0 10 10 re f Q EMC')));
  const signature=doc.context.register(doc.context.obj({Type:'Sig',Filter:'Adobe.PPKLite',SubFilter:'adbe.pkcs7.detached',ByteRange:[0,10,20,30],Contents:PDFHexString.of('DEADBEEF'),Name:PDFString.of('Historical signer')}));
  const field=doc.context.register(doc.context.obj({Type:'Annot',Subtype:'Widget',FT:'Sig',T:PDFString.of('Historical signature'),V:signature,Rect:[0,0,1,1],P:page.ref,F:4}));
  const field2=doc.context.register(doc.context.obj({Type:'Annot',Subtype:'Widget',FT:'Tx',T:PDFString.of('Notes'),V:PDFString.of('Form text'),Rect:[1,1,2,2],P:page.ref,F:4}));
  doc.catalog.set(key('AcroForm'),doc.context.obj({Fields:[field,field2]}));doc.catalog.set(key('Perms'),doc.context.obj({DocMDP:signature}));
  page.node.addAnnot(field);page.node.addAnnot(field2);
  page.node.addAnnot(doc.context.register(doc.context.obj({Type:'Annot',Subtype:'Text',Rect:[2,2,3,3],Contents:PDFString.of('Historical comment')})));
  const xml='<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:a="urn:archive" a:Id="XMP-ID"><a:Note>Keep this note</a:Note></rdf:Description></rdf:RDF></x:xmpmeta>';
  doc.catalog.set(key('Metadata'),doc.context.register(doc.context.flateStream(new TextEncoder().encode(xml),{Type:'Metadata',Subtype:'XML'})));
  await doc.attach(new TextEncoder().encode('Historical attachment'),'history.txt');
  doc.context.register(doc.context.stream('UNREACHABLE_OLD_REVISION_IMAGE'));
  const bytes=await doc.save({updateFieldAppearances:false,useObjectStreams:false});
  const source=await pdfjs.getDocument({data:bytes.slice(),isEvalSupported:false,useSystemFonts:true}).promise;
  const views:PageView[]=[];for(let i=1;i<=source.numPages;i++)views.push((await source.getPage(i)).getViewport({scale:1}));await source.destroy();
  return {bytes,views,imageRef:image.ref};
}
test('branqueia imagens partilhadas e rodadas, preservando metadados, OCR e assinatura histórica',async()=>{
  const f=await fixture();const original=await PDFDocument.load(f.bytes,{updateMetadata:false});const choices=inventory(original);const kept=new Set(choices.map(c=>c.id));
  assert.ok(choices.some(c=>c.group==='Assinaturas'));assert.ok(choices.some(c=>c.group==='Metadados XMP'));assert.ok(choices.some(c=>c.group==='Anexos'));
  const output=await editPdf(f.bytes,{kept,rectangles:[[45,45,55,55]],views:f.views,decode});assert.equal(output.changed,2);
  const parsed=await PDFDocument.load(output.bytes,{updateMetadata:false});assert.equal(parsed.getTitle(),'Historical title');assert.equal(parsed.getAuthor(),'Original author');
  const signature=fields(parsed).find(f=>f.type==='/Sig')!;assert.ok(signature);const signatureValue=dict(parsed,signature.node.get(key('V')))!;
  assert.deepEqual([...(signatureValue.lookup(key('Contents')) as PDFHexString).asBytes()],[0xDE,0xAD,0xBE,0xEF]);assert.deepEqual(array(parsed,signatureValue.get(key('ByteRange'))).map(v=>v.toString()),['0','10','20','30']);
  assert.ok(inventory(parsed).some(c=>c.group==='Anexos'));assert.equal(parsed.context.lookup(f.imageRef),undefined,'imagem original já não está no ficheiro');
  assert.ok(!new TextDecoder().decode(output.bytes).includes('UNREACHABLE_OLD_REVISION_IMAGE'));
  const rendered=await pdfjs.getDocument({data:output.bytes.slice(),isEvalSupported:false,useSystemFonts:true}).promise;
  try{for(let i=1;i<=2;i++){const page=await rendered.getPage(i);const view=page.getViewport({scale:1});const canvas=createCanvas(view.width,view.height);await page.render({canvas:canvas as unknown as HTMLCanvasElement,viewport:view}).promise;const center=canvas.getContext('2d').getImageData(Math.floor(view.width/2),Math.floor(view.height/2),1,1).data;assert.deepEqual([...center],[255,255,255,255]);const corner=canvas.getContext('2d').getImageData(20,20,1,1).data;assert.equal(corner[0],176);assert.equal(corner[1],34);assert.equal(corner[2],51);}const text=await(await rendered.getPage(1)).getTextContent();assert.ok(text.items.some(item=>'str'in item&&item.str==='OCR_KEEP_ME'));}finally{await rendered.destroy();}
  const images=reachable(parsed).objects.filter(o=>o instanceof PDFRawStream&&valueText(o.dict.get(key('Subtype')))==='/Image') as PDFRawStream[];
  assert.equal(images.length,2);for(const image of images){assert.equal(image.dict.lookup(key('Width'))!.toString(),'120');assert.equal(image.dict.lookup(key('Height'))!.toString(),'180');}
});
test('remove elementos desmarcados e permite conservar só a assinatura histórica',async()=>{
  const f=await fixture();const source=await PDFDocument.load(f.bytes,{updateMetadata:false});const choices=inventory(source);
  const signature=choices.find(c=>c.group==='Assinaturas'&&c.id.startsWith('field:'))!;
  const xmp=choices.find(c=>c.group==='Metadados XMP'&&c.label==='a:Note')!;
  const output=await editPdf(f.bytes,{kept:new Set([signature.id,xmp.id]),rectangles:[[0,0,25,50]],views:f.views,decode});
  const doc=await PDFDocument.load(output.bytes,{updateMetadata:false});assert.equal(doc.context.trailerInfo.Info,undefined);assert.equal(fields(doc).length,1);assert.equal(fields(doc)[0].type,'/Sig');assert.ok(!doc.catalog.has(key('Perms')));assert.ok(!doc.catalog.has(key('OCProperties')));
  const found=inventory(doc);assert.ok(found.some(c=>c.label==='a:Note'));assert.ok(!found.some(c=>c.label==='a:Id'));assert.ok(!found.some(c=>c.group==='Anexos'));assert.ok(!found.some(c=>c.group==='Anotações e ligações'));
  const reader=await pdfjs.getDocument({data:output.bytes.slice(),isEvalSupported:false,useSystemFonts:true}).promise;try{assert.equal((await(await reader.getPage(1)).getTextContent()).items.length,0);for(let i=1;i<=2;i++){const page=await reader.getPage(i);const viewport=page.getViewport({scale:1});const canvas=createCanvas(viewport.width,viewport.height);await page.render({canvas:canvas as unknown as HTMLCanvasElement,viewport}).promise;assert.deepEqual([...canvas.getContext('2d').getImageData(10,10,1,1).data],[255,255,255,255]);assert.deepEqual([...canvas.getContext('2d').getImageData(Math.floor(viewport.width*.8),Math.floor(viewport.height*.8),1,1).data],[176,34,51,255]);}}finally{await reader.destroy();}
});
test('parser respeita strings e recusa imagens inline em vez de as corromper',()=>{
  assert.deepEqual(commands('BT (text ) Tj [(a\\)b) 5 <4142>] TJ ET').map(c=>c.op),['BT','Tj','TJ','ET']);
  assert.throws(()=>commands('BI /W 1 /H 1 ID xx EI'),/inline/);
});
test('imagens em formulários gráficos são editadas sem alterar outra ocorrência fora da área',async()=>{
  const source=await PDFDocument.create();const canvas=createCanvas(24,24);const ctx=canvas.getContext('2d');ctx.fillStyle='#b02233';ctx.fillRect(0,0,24,24);const png=canvas.toBuffer('image/png');const image=await source.embedPng(png);source.addPage([24,24]).drawImage(image,{x:0,y:0,width:24,height:24});
  const doc=await PDFDocument.create();const form=(await doc.embedPdf(await source.save()))[0];const direct=await doc.embedPng(png);const page=doc.addPage([96,48]);page.drawPage(form,{x:0,y:0,width:48,height:48});page.drawImage(direct,{x:48,y:0,width:48,height:48});
  const input=await doc.save();const reader=await pdfjs.getDocument({data:input.slice(),isEvalSupported:false}).promise;const view=(await reader.getPage(1)).getViewport({scale:1});await reader.destroy();
  const editable=await PDFDocument.load(input,{updateMetadata:false});const output=await editPdf(input,{kept:new Set(inventory(editable).map(c=>c.id)),rectangles:[[0,0,25,100]],views:[view],decode});assert.equal(output.changed,1);
  const result=await pdfjs.getDocument({data:output.bytes.slice(),isEvalSupported:false}).promise;try{const page=await result.getPage(1);const canvas=createCanvas(96,48);await page.render({canvas:canvas as unknown as HTMLCanvasElement,viewport:page.getViewport({scale:1})}).promise;assert.deepEqual([...canvas.getContext('2d').getImageData(10,10,1,1).data],[255,255,255,255]);for(const x of [30,70])assert.deepEqual([...canvas.getContext('2d').getImageData(x,10,1,1).data],[176,34,51,255]);}finally{await result.destroy();}
});
