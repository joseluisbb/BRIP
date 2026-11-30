import {PDFDocument} from 'pdf-lib';
import UPNG from '@pdf-lib/upng';
const pngCodec = (UPNG as typeof UPNG & {default?: typeof UPNG}).default ?? UPNG;

export type JpegEncoder = (rgba: Uint8Array, width: number, height: number) => Promise<Uint8Array>;

// No thresholding: reducing bit depth must never change an existing pixel.
export function packOpaquePixels(rgba: Uint8Array, width: number, height: number) {
  let gray = true, binary = true;
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i+3] !== 255) return null;
    if (rgba[i] !== rgba[i+1] || rgba[i] !== rgba[i+2]) gray = binary = false;
    if (rgba[i] !== 0 && rgba[i] !== 255) binary = false;
  }
  if (binary) {
    const stride = Math.ceil(width / 8), data = new Uint8Array(stride * height);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      if (rgba[(y*width+x)*4] === 255) data[y*stride+(x>>3)] |= 128 >> (x&7);
    }
    return {data, bits: 1, colorSpace: 'DeviceGray'};
  }
  const channels = gray ? 1 : 3, data = new Uint8Array(width * height * channels);
  for (let pixel = 0; pixel < width*height; pixel++) {
    for (let channel = 0; channel < channels; channel++) data[pixel*channels+channel] = rgba[pixel*4+channel];
  }
  return {data, bits: 8, colorSpace: gray ? 'DeviceGray' : 'DeviceRGB'};
}

export async function embedCompactImage(doc: PDFDocument, rgba: Uint8Array, width: number, height: number, wasJpeg: boolean, encodeJpeg?: JpegEncoder) {
  const packed = packOpaquePixels(rgba, width, height);
  if (!packed) {
    // Preserve partial transparency and colour without lossy recompression.
    const png = new Uint8Array(pngCodec.encode([rgba.buffer.slice(rgba.byteOffset,rgba.byteOffset+rgba.byteLength) as ArrayBuffer],width,height,0));
    const image = await doc.embedPng(png); await image.embed();
    return {ref: image.ref, jpeg: false};
  }
  const lossless = doc.context.flateStream(packed.data, {Type:'XObject',Subtype:'Image',Width:width,Height:height,BitsPerComponent:packed.bits,ColorSpace:packed.colorSpace});
  if (wasJpeg && packed.bits !== 1 && encodeJpeg) {
    try {
      const jpeg = await encodeJpeg(rgba,width,height);
      // Keep lossless compression if it is smaller (common for flat colours).
      if (jpeg.length < lossless.getContentsSize()) {
        const image = await doc.embedJpg(jpeg);
        if (image.width !== width || image.height !== height) throw new Error('Dimensões JPEG alteradas.');
        await image.embed(); return {ref:image.ref,jpeg:true};
      }
    } catch {
      // A browser without a working JPEG encoder can still export losslessly.
    }
  }
  return {ref:doc.context.register(lossless),jpeg:false};
}

export const encodeBrowserJpeg: JpegEncoder = async (rgba,width,height) => {
  const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height;
  try {
    canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba),width,height),0,0);
    const blob = await new Promise<Blob>((resolve,reject) => canvas.toBlob(value => value?.type === 'image/jpeg' ? resolve(value) : reject(new Error('JPEG indisponível.')),'image/jpeg',0.92));
    return new Uint8Array(await blob.arrayBuffer());
  } finally {canvas.width = canvas.height = 1;}
};
