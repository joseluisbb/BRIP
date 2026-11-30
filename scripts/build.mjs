import { build } from 'esbuild';
import { readFile, mkdir, writeFile, readdir, cp } from 'node:fs/promises';
const worker = await readFile('node_modules/pdfjs-dist/build/pdf.worker.mjs', 'utf8');
const { PDFDocument, StandardFonts, rgb, degrees } = await import('pdf-lib');
const demo = await PDFDocument.create();
const font = await demo.embedFont(StandardFonts.Helvetica);
for (const [index, dimensions] of [[0, [420,594]], [1,[594,420]], [2,[420,594]]]) {
  const page = demo.addPage(dimensions);
  page.drawRectangle({x:0,y:0,width:dimensions[0],height:dimensions[1],color:rgb(.95,.91,.82)});
  for (let y=30;y<dimensions[1];y+=30) page.drawText(`BRIP - EXEMPLO - PAGINA ${index+1} - TEXTO`,{x:15,y,font,size:12,color:rgb(.1,.2,.3)});
  page.drawRectangle({x:dimensions[0]*.45,y:dimensions[1]*.45,width:dimensions[0]*.1,height:dimensions[1]*.1,color:rgb(.85,.2,.15)});
  if(index===2) page.setRotation(degrees(90));
}
const demoBase64 = Buffer.from(await demo.save()).toString('base64');
const assets = {};
for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
  for (const file of await readdir(`node_modules/pdfjs-dist/${directory}`)) {
    if (file.startsWith('LICENSE') || file.endsWith('.js')) continue;
    assets[file] = (await readFile(`node_modules/pdfjs-dist/${directory}/${file}`)).toString('base64');
  }
}
const bundle = await build({ entryPoints: ['src/app.ts'], bundle: true, minify: true, format: 'iife', target: 'es2022', write: false, define: { BRIP_WORKER: JSON.stringify(worker), BRIP_ASSETS: JSON.stringify(assets), BRIP_DEMO: JSON.stringify(demoBase64) }, legalComments: 'inline' });
const template = await readFile('src/template.html', 'utf8');
const css = await readFile('src/style.css', 'utf8');
const script = bundle.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = template.replace('/*STYLE*/', () => css).replace('/*APP*/', () => script);
await mkdir('dist', { recursive: true });
await writeFile('dist/index.html', html);
await writeFile('dist/BRIP.html', html);
await writeFile('dist/.nojekyll', '');
let notices = 'BRIP - Bibliotecas de terceiros\n\n';
for (const name of ['pdfjs-dist', 'pdf-lib', '@pdf-lib/standard-fonts', '@pdf-lib/upng', 'pako', 'tslib']) {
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
await writeFile('dist/THIRD-PARTY-LICENSES.txt', notices);
await cp('dist', 'docs', { recursive: true });
console.log(`BRIP compilado: ${(Buffer.byteLength(html) / 1024 / 1024).toFixed(1)} MB por HTML, sem recursos externos.`);
