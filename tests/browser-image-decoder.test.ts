import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {PDFPageProxy} from 'pdfjs-dist';
import {readImagePixels} from '../src/browser-image-decoder.ts';

test('canvas preserves stencil transparency even when PDF.js would otherwise default to an opaque context',async()=>{
  // Browser canvas attributes are fixed by its first getContext call. Emulate
  // that platform behavior, including PDF.js's opaque fallback, which Node's
  // native canvas does not reproduce.
  const previous=Object.getOwnPropertyDescriptor(globalThis,'document');
  let alpha:boolean|undefined,pixels=new Uint8ClampedArray();
  const context={getImageData:()=>({data:pixels})};
  const canvas={width:0,height:0,getContext:(_type:string,options?:{alpha?:boolean})=>{alpha??=options?.alpha??true;return context;}};
  Object.defineProperty(globalThis,'document',{value:{createElement:()=>canvas},configurable:true});
  const page={getViewport:()=>({width:2,height:1}),render:(options:{canvasContext?:unknown;canvas:typeof canvas})=>{
    if(!options.canvasContext)options.canvas.getContext('2d',{alpha:false});
    pixels=new Uint8ClampedArray([0,0,0,255,0,0,0,alpha?0:255]);
    return {promise:Promise.resolve()};
  }} as unknown as PDFPageProxy;
  try{
    const decoded=await readImagePixels(page,2,1,2,1);
    assert.deepEqual([...decoded],[0,0,0,255,0,0,0,0]);
    assert.equal(canvas.width,1);assert.equal(canvas.height,1);
  }finally{
    if(previous)Object.defineProperty(globalThis,'document',previous);else Reflect.deleteProperty(globalThis,'document');
  }
});
