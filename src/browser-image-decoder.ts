import type {PDFPageProxy} from 'pdfjs-dist';

export async function readImagePixels(page: PDFPageProxy, width: number, height: number, outputWidth: number, outputHeight: number) {
  const canvas=document.createElement('canvas');canvas.width=outputWidth;canvas.height=outputHeight;
  // PDF.js defaults to alpha:false if it creates the context itself. Explicitly
  // retain alpha so transparent stencil/soft-mask pixels never turn opaque.
  const context=canvas.getContext('2d',{alpha:true,willReadFrequently:true});
  if(!context)throw new Error('Não foi possível criar a superfície de descodificação.');
  try{
    await page.render({canvas,canvasContext:context,viewport:page.getViewport({scale:1}),transform:[outputWidth/width,0,0,outputHeight/height,0,0],background:'rgba(0,0,0,0)'}).promise;
    return new Uint8Array(context.getImageData(0,0,outputWidth,outputHeight).data);
  }finally{canvas.width=canvas.height=1;}
}
