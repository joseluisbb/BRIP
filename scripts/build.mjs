import { build } from 'esbuild';
import { readFile, mkdir, writeFile, readdir, cp } from 'node:fs/promises';
const worker = await readFile('node_modules/pdfjs-dist/build/pdf.worker.mjs', 'utf8');
const { PDFDocument, StandardFonts, PDFString, PDFHexString, PDFName, degrees } = await import('pdf-lib');
const upngModule = await import('@pdf-lib/upng');
const pngCodec = upngModule.default.default ?? upngModule.default;
const {createCanvas, ImageData} = await import('@napi-rs/canvas');
const demo = await PDFDocument.create();
demo.setTitle('Exemplo BRIP');demo.setAuthor('BRIP');
const font = await demo.embedFont(StandardFonts.Helvetica);
for (const [index, dimensions] of [[0, [420,594]], [1,[594,420]], [2,[420,594]]]) {
  const page = demo.addPage(dimensions);
  const width=dimensions[0]*2,height=dimensions[1]*2;const pixels=new Uint8Array(width*height*4);
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const center=x>=width*.45&&x<width*.55&&y>=height*.45&&y<height*.55;
    const line=y%60>=28&&y%60<33&&x>=30&&x<width-35;
    const color=center?[217,51,38]:line?[32,60,77]:[242,232,209];
    const offset=(y*width+x)*4;pixels.set([...color,255],offset);
  }
  const textCanvas=createCanvas(width,height), textContext=textCanvas.getContext('2d');
  textContext.putImageData(new ImageData(new Uint8ClampedArray(pixels),width,height),0,0);
  textContext.fillStyle='#f2e8d1';textContext.fillRect(20,10,width-40,115);
  textContext.fillStyle='#203c4d';textContext.font='bold 38px sans-serif';
  textContext.fillText(`BRIP OCR - PAGINA ${index+1}`,35,65);
  pixels.set(textContext.getImageData(0,0,width,height).data);
  if(index===1){
    const stride=Math.ceil(width/8),bits=new Uint8Array(stride*height);
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      const offset=(y*width+x)*4;
      if(pixels[offset]===242)bits[y*stride+(x>>3)]|=128>>(x&7);
    }
    const mask=demo.context.register(demo.context.flateStream(bits,{Type:'XObject',Subtype:'Image',ImageMask:true,BitsPerComponent:1,Width:width,Height:height}));
    page.node.set(PDFName.of('Resources'),demo.context.obj({XObject:{Stencil:mask}}));
    page.node.set(PDFName.of('Contents'),demo.context.register(demo.context.flateStream(`q 0.949 0.91 0.82 rg 0 0 ${dimensions[0]} ${dimensions[1]} re f Q q 0.125 0.235 0.302 rg ${dimensions[0]} 0 0 ${dimensions[1]} 0 0 cm /Stencil Do Q`)));
  }else{
    const image=await demo.embedPng(new Uint8Array(pngCodec.encode([pixels.buffer],width,height,0)));
    page.drawImage(image,{x:0,y:0,width:dimensions[0],height:dimensions[1]});
  }
  page.drawText(`OCR EXEMPLO PAGINA ${index+1}`,{x:15,y:30,font,size:12,opacity:0});
  if(index===2) page.setRotation(degrees(90));
}
const demoPage=demo.getPage(0);
const signature=demo.context.register(demo.context.obj({Type:'Sig',Filter:'Adobe.PPKLite',SubFilter:'adbe.pkcs7.detached',ByteRange:[0,1,2,3],Contents:PDFHexString.of('DEADBEEF'),Name:PDFString.of('Exemplo fictício, sem certificado válido')}));
const signatureField=demo.context.register(demo.context.obj({Type:'Annot',Subtype:'Widget',FT:'Sig',T:PDFString.of('Assinatura histórica de demonstração'),V:signature,Rect:[0,0,1,1],P:demoPage.ref,F:4}));
demo.catalog.set(PDFName.of('AcroForm'),demo.context.obj({Fields:[signatureField]}));demoPage.node.addAnnot(signatureField);
const demoBase64 = Buffer.from(await demo.save({updateFieldAppearances:false})).toString('base64');
const assets = {};
for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
  for (const file of await readdir(`node_modules/pdfjs-dist/${directory}`)) {
    if (file.startsWith('LICENSE') || file.endsWith('.js')) continue;
    assets[file] = (await readFile(`node_modules/pdfjs-dist/${directory}/${file}`)).toString('base64');
  }
}
// The portable core embeds WASM; preloading it avoids all worker/CDN fetches.
let ocrWorker = await readFile('node_modules/tesseract.js-core/tesseract-core-lstm.wasm.js', 'utf8') + '\n;self.TesseractCore=TesseractCore;\n' + await readFile('node_modules/tesseract.js/dist/worker.min.js', 'utf8');
const ocrLanguages = {};
for (const code of ['por', 'eng']) ocrLanguages[code] = (await readFile('node_modules/@tesseract.js-data/'+code+'/4.0.0_best_int/'+code+'.traineddata.gz')).toString('base64');
// Serve only the two embedded language files within the isolated OCR worker.
// String language names avoid the upstream v7 Lang-object initialization bug.
ocrWorker += '\n;{ const languages = '+JSON.stringify(ocrLanguages)+'; self.fetch = async input => { const code = String(input).match(/^brip-local:\\/([a-z]+)\\.traineddata\\.gz$/)?.[1]; if (!code || !languages[code]) throw Error("Recurso OCR não incluído"); return new Response(Uint8Array.from(atob(languages[code]), c => c.charCodeAt(0))); }; }';
const bundle = await build({ entryPoints: ['src/app.ts'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, define: { BRIP_OCR_WORKER: JSON.stringify(ocrWorker), BRIP_WORKER: JSON.stringify(worker), BRIP_ASSETS: JSON.stringify(assets), BRIP_DEMO: JSON.stringify(demoBase64) }, legalComments: 'inline' });
const template = await readFile('src/template.html', 'utf8');
const css = await readFile('src/style.css', 'utf8');
const script = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = template.replace('/*STYLE*/', () => css).replace('/*APP*/', () => script);
await mkdir('dist', { recursive: true });
await writeFile('dist/index.html', html);
await writeFile('dist/BRIP.html', html);
await writeFile('dist/.nojekyll', '');
let notices = 'BRIP - Bibliotecas de terceiros\n\n';
for (const name of ['pdfjs-dist', 'pdf-lib', '@pdf-lib/standard-fonts', '@pdf-lib/upng', 'pako', 'tslib','@xmldom/xmldom', 'tesseract.js', 'tesseract.js-core']) {
  let license;
  for (const file of ['LICENSE', 'LICENSE.txt', 'LICENSE.md']) {
    try { license = await readFile(`node_modules/${name}/${file}`, 'utf8'); break; } catch {}
  }
  if (!license) throw new Error(`Licença não encontrada: ${name}`);
  notices += `\n===== ${name} =====\n${license}\n`;
}
for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
  for (const file of await readdir(`node_modules/pdfjs-dist/${directory}`)) {
    if (file.startsWith('LICENSE')) notices += `\n===== PDF.js ${directory}/${file} =====\n${await readFile(`node_modules/pdfjs-dist/${directory}/${file}`, 'utf8')}\n`;
  }
}
notices += '\n===== Portuguese and English trained data =====\nTesseract tessdata models: Apache License 2.0. https://github.com/tesseract-ocr/tessdata_best/blob/main/LICENSE\nPackages @tesseract.js-data/por and /eng: MIT. https://github.com/naptha/tessdata\n';
await writeFile('dist/THIRD-PARTY-LICENSES.txt', notices);
await cp('dist', 'docs', { recursive: true });
console.log(`BRIP compilado: ${(Buffer.byteLength(html) / 1024 / 1024).toFixed(1)} MB por HTML, sem recursos externos.`);
