import { PDFArray,PDFDict,PDFDocument,PDFName,PDFNumber,PDFObject,PDFObjectCopier,PDFRawStream,PDFStream,decodePDFRawStream } from 'pdf-lib';
import {embedCompactImage, type JpegEncoder} from './image-compression.ts';
import { commands,serialize,binary,bytes,identity,multiply,inverse,point,type Matrix,type Command } from './content.ts';
import { applyChoices,collectGarbage,dict,array,key,lookup,objectId,valueText,reachable } from './inventory.ts';
import type { Rectangle } from './geometry.ts';

export type PageView={width:number;height:number;transform:number[]};
export type ImageDecoder=(pdf:Uint8Array,width:number,height:number,outputWidth:number,outputHeight:number)=>Promise<Uint8Array>;
export type EditOptions={kept:Set<string>;rectangles:Rectangle[];views:PageView[];decode:ImageDecoder;encodeJpeg?:JpegEncoder;progress?:(page:number,total:number)=>void;cancelled?:()=>boolean};
export class Cancelled extends Error {}
function decoded(stream:PDFObject|undefined){if(!(stream instanceof PDFRawStream))throw new Error('Fluxo de conteúdo PDF não suportado.');return binary(decodePDFRawStream(stream).decode());}
function content(doc:PDFDocument,obj?:PDFObject):string {const resolved=lookup(doc,obj);if(!resolved)return '';if(resolved instanceof PDFArray)return resolved.asArray().map(ref=>content(doc,ref)).join('\n');return decoded(resolved);}
function pdfName(token:string){return key(token.slice(1).replace(/#([0-9a-f]{2})/gi,(_,s)=>String.fromCharCode(parseInt(s,16))));}
function intersects(poly:[number,number][],x:number,y:number){const corners:[[number,number],[number,number],[number,number],[number,number]]=[[x,y],[x+1,y],[x+1,y+1],[x,y+1]];for(let i=0;i<4;i++){const a=poly[i],b=poly[(i+1)%4];const nx=-(b[1]-a[1]),ny=b[0]-a[0];const ps=poly.map(p=>p[0]*nx+p[1]*ny);const cs=corners.map(p=>p[0]*nx+p[1]*ny);if(Math.max(...ps)<=Math.min(...cs)||Math.max(...cs)<=Math.min(...ps))return false;}return true;}
export function whitenPixels(rgba:Uint8Array,width:number,height:number,polygon:[number,number][]){
  const x0=Math.max(0,Math.floor(Math.min(...polygon.map(p=>p[0]))+1e-7));const x1=Math.min(width,Math.ceil(Math.max(...polygon.map(p=>p[0]))-1e-7));
  const y0=Math.max(0,Math.floor(Math.min(...polygon.map(p=>p[1]))+1e-7));const y1=Math.min(height,Math.ceil(Math.max(...polygon.map(p=>p[1]))-1e-7));
  const aligned=polygon.every((p,i)=>Math.abs(p[0]-polygon[(i+1)%4][0])<1e-6||Math.abs(p[1]-polygon[(i+1)%4][1])<1e-6);
  for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++)if(aligned||intersects(polygon,x,y)){const index=(y*width+x)*4;rgba[index]=rgba[index+1]=rgba[index+2]=rgba[index+3]=255;}
}
export async function editPdf(input:Uint8Array,options:EditOptions){
  if(!options.rectangles.length)throw new Error('Indica pelo menos um retângulo.');
  const doc=await PDFDocument.load(input,{updateMetadata:false});
  if(doc.isEncrypted)throw new Error('PDFs encriptados não são suportados.');
  applyChoices(doc,options.kept);
  let changed=0;let skippedPages=0;
  const context=doc.context;
  const removedLayers=new Set<PDFObject>();
  const oc=dict(doc,doc.catalog.get(key('OCProperties')));for(const ref of array(doc,oc?.get(key('OCGs')))){const layer=lookup(doc,ref);if(layer&&!options.kept.has('layer:'+objectId(doc,ref)))removedLayers.add(layer);}
  function excluded(obj?:PDFObject):boolean {const layer=dict(doc,obj);if(!layer)return false;if(removedLayers.has(layer))return true;if(valueText(layer.get(key('Type')))==='/OCMD'){if(layer.has(key('VE'))&&removedLayers.size)throw new Error('Uma camada usa condições de visibilidade não separáveis. Conserva todas as camadas para continuar.');const members=array(doc,layer.get(key('OCGs')));const single=layer.get(key('OCGs'));if(members.length){const flags=members.map(ref=>excluded(ref));if(flags.some(Boolean)&&!flags.every(Boolean))throw new Error('Há conteúdo partilhado por camadas selecionadas e desmarcadas. Conserva todas essas camadas para continuar.');return flags.every(Boolean);}if(single)return excluded(single);}return false;}
  async function process(text:string,resources:PDFDict,matrix:Matrix,view:PageView,pageIndex:number,depth=0):Promise<{text:string;resources:PDFDict;images:number}>{
    if(depth>30)throw new Error('O PDF contém formulários gráficos recursivos ou demasiado aninhados.');
    const result:Command[]=[];let current=matrix.slice() as Matrix;const stack:Matrix[]=[];const layers:boolean[]=[];let hidden=false;let images=0;
    const local=resources.clone(context);const xobjects=dict(doc,resources.get(key('XObject')))?.clone(context)??PDFDict.withContext(context);local.set(key('XObject'),xobjects);const used=new Set<PDFName>();
    const properties=dict(doc,resources.get(key('Properties')))?.clone(context);if(properties)local.set(key('Properties'),properties);
    for(const command of commands(text)){
      if(options.cancelled?.())throw new Cancelled();
      const {op,args}=command;
      if(op==='q')stack.push(current.slice() as Matrix);
      else if(op==='Q'){const saved=stack.pop();if(!saved)throw new Error('Estado gráfico PDF desequilibrado.');current=saved;}
      else if(op==='cm'){if(args.length!==6||args.map(Number).some(v=>!Number.isFinite(v)))throw new Error('Transformação PDF inválida.');current=multiply(current,args.map(Number));}
      if(op==='BDC'||op==='BMC'){
        let drop=false;
        if(op==='BDC'&&args[0]==='/OC'){
          if(args[1]?.startsWith('/'))drop=excluded(properties?.get(pdfName(args[1])));
          else if(removedLayers.size)throw new Error('Uma camada usa marcação direta não separável. Conserva todas as camadas para continuar.');
        }
        layers.push(hidden);hidden=hidden||drop;
        if(!hidden)result.push(command);continue;
      }
      if(op==='EMC'){if(!layers.length)throw new Error('Marcação de camadas PDF desequilibrada.');if(!hidden)result.push(command);hidden=layers.pop()!;continue;}
      if(hidden){if(['W','W*'].includes(op))throw new Error('Uma camada desmarcada contém recortes gráficos não separáveis. Conserva essa camada para continuar.');if(['q','Q','cm','gs','CS','cs','SC','SCN','sc','scn','RG','rg','G','g','K','k','Tf','Tm','Td','TD','T*','TL','Tc','Tw','Tz','Tr','Ts','BT','ET','w','J','j','M','d','ri','i'].includes(op))result.push(command);continue;}
      if(!options.kept.has('text')&&['Tj','TJ',"'",'"'].includes(op)){
        // These text operators also set spacing/line position. Preserve the state effects.
        if(op==='"'){result.push({op:'Tw',args:[args[0]]},{op:'Tc',args:[args[1]]},{op:'T*',args:[]});}
        else if(op==="'")result.push({op:'T*',args:[]});
        continue;
      }
      if(op!=='Do'){result.push(command);continue;}
      if(args.length!==1||!args[0].startsWith('/'))throw new Error('Referência gráfica PDF inválida.');
      const sourceName=pdfName(args[0]);const source=lookup(doc,xobjects.get(sourceName));
      if(!(source instanceof PDFRawStream))throw new Error('Objeto gráfico PDF não suportado.');
      if(excluded(source.dict.get(key('OC'))))continue;
      const subtype=valueText(source.dict.get(key('Subtype')));
      if(subtype==='/Form'){
        const formMatrix=array(doc,source.dict.get(key('Matrix'))).map(v=>(lookup(doc,v) as PDFNumber).asNumber());
        const child=await process(decoded(source),dict(doc,source.dict.get(key('Resources')))??resources,formMatrix.length?multiply(current,formMatrix):current,view,pageIndex,depth+1);
        const stream=context.flateStream(bytes(child.text));
        for(const [k,v]of source.dict.entries())if(!['Length','Filter','DecodeParms','Resources'].includes(k.decodeText()))stream.dict.set(k,v);
        stream.dict.set(key('Resources'),child.resources);const name=xobjects.uniqueKey('BRIPForm');xobjects.set(name,context.register(stream));used.add(name);result.push({op:'Do',args:[name.toString()]});images+=child.images;continue;
      }
      if(subtype!=='/Image'){used.add(sourceName);result.push(command);continue;}
      const display=multiply(view.transform as Matrix,current);
      const corners=[[0,0],[1,0],[1,1],[0,1]].map(p=>point(display,p[0],p[1]));
      const regions=options.rectangles.map(rect=>({left:view.width*rect[0]/100,top:view.height*rect[1]/100,right:view.width*rect[2]/100,bottom:view.height*rect[3]/100})).filter(({left,top,right,bottom})=>Math.max(...corners.map(p=>p[0]))>left&&Math.min(...corners.map(p=>p[0]))<right&&Math.max(...corners.map(p=>p[1]))>top&&Math.min(...corners.map(p=>p[1]))<bottom);
      if(!regions.length){used.add(sourceName);result.push(command);continue;}
      const isStencil=valueText(source.dict.get(key('ImageMask')))==='true';
      const width=(source.dict.lookup(key('Width')) as PDFNumber).asNumber(),height=(source.dict.lookup(key('Height')) as PDFNumber).asNumber();
      const outputWidth=width,outputHeight=height;
      if(outputWidth*outputHeight>24_000_000||Math.max(outputWidth,outputHeight)>8192)throw new Error('A imagem da página '+(pageIndex+1)+' excede o limite de 24 milhões de píxeis ou 8192 píxeis por lado. Não é possível processá-la neste navegador mantendo a resolução original.');
      const mini=await PDFDocument.create();const miniPage=mini.addPage([width,height]);const copier=PDFObjectCopier.for(context,mini.context);
      const copied=copier.copy(source);copied.dict.delete(key('OC'));miniPage.node.set(key('Resources'),mini.context.obj({XObject:{Scan:mini.context.register(copied)}}));
      const colorSpaces=resources.get(key('ColorSpace'));if(colorSpaces)miniPage.node.Resources()!.set(key('ColorSpace'),copier.copy(colorSpaces));
      miniPage.node.set(key('Contents'),mini.context.register(mini.context.flateStream(`q ${width} 0 0 ${height} 0 0 cm /Scan Do Q`)));
      const rgba=await options.decode(await mini.save({updateFieldAppearances:false}),width,height,outputWidth,outputHeight);
      if(rgba.length!==outputWidth*outputHeight*4)throw new Error('A imagem não foi descodificada por completo.');
      const inv=inverse(display);
      const polygons=regions.map(({left,top,right,bottom})=>[[left,top],[right,top],[right,bottom],[left,bottom]].map(p=>{const uv=point(inv,p[0],p[1]);return [uv[0]*outputWidth,(1-uv[1])*outputHeight] as [number,number];}));
      if(isStencil){
        // A stencil has paint/transparent bits, not white pixels. Permanently clear
        // its covered bits, retaining inherited colours/patterns for all other bits.
        // A separate pixel mask supplies opaque white only where bits were erased.
        const white=new Uint8Array(rgba.length);
        for(const polygon of polygons)whitenPixels(white,outputWidth,outputHeight,polygon);
        const stride=Math.ceil(outputWidth/8);const bits=new Uint8Array(stride*outputHeight);
        for(let y=0;y<outputHeight;y++)for(let x=0;x<outputWidth;x++){
          const offset=(y*outputWidth+x)*4;
          if(white[offset+3]||rgba[offset+3]<128)bits[y*stride+(x>>3)]|=128>>(x&7);
        }
        const editedMask=context.flateStream(bits,{Type:'XObject',Subtype:'Image',Width:outputWidth,Height:outputHeight,ImageMask:true,BitsPerComponent:1,Decode:[0,1]});
        for(const k of ['OC','Metadata','Intent','Interpolate']){const v=source.dict.get(key(k));if(v)editedMask.dict.set(key(k),v);}
        // A 1-bit white paint mask replaces the old full-size RGBA image.
        const coverage=new Uint8Array(stride*outputHeight);
        for(let y=0;y<outputHeight;y++)for(let x=0;x<outputWidth;x++)if(white[(y*outputWidth+x)*4+3])coverage[y*stride+(x>>3)]|=128>>(x&7);
        const whiteStream=context.flateStream(coverage,{Type:'XObject',Subtype:'Image',Width:outputWidth,Height:outputHeight,ImageMask:true,BitsPerComponent:1,Decode:[1,0]});
        const oc=source.dict.get(key('OC'));if(oc)whiteStream.dict.set(key('OC'),oc);
        const whiteRef=context.register(whiteStream);
        const maskName=xobjects.uniqueKey('BRIPStencil');xobjects.set(maskName,context.register(editedMask));used.add(maskName);
        const whiteName=xobjects.uniqueKey('BRIPWhite');xobjects.set(whiteName,whiteRef);used.add(whiteName);
        const states=dict(doc,local.get(key('ExtGState')))?.clone(context)??PDFDict.withContext(context);
        const stateName=states.uniqueKey('BRIPWhiteState');states.set(stateName,context.obj({Type:'ExtGState',ca:1,CA:1,BM:'Normal',SMask:'None',OP:false,op:false}));local.set(key('ExtGState'),states);
        // Keep the stencil in its original graphics context: nesting a pattern-
        // coloured mask in a new Form would change the pattern's base transform.
        result.push({op:'Do',args:[maskName.toString()]},{op:'q',args:[]},{op:'gs',args:[stateName.toString()]},{op:'rg',args:['1','1','1']},{op:'Do',args:[whiteName.toString()]},{op:'Q',args:[]});images++;changed++;continue;
      }
      for(const polygon of polygons)whitenPixels(rgba,outputWidth,outputHeight,polygon);
      const wasJpeg=source.dict.get(key('Filter'))?.toString().includes('/DCTDecode')??false;
      const image=await embedCompactImage(doc,rgba,outputWidth,outputHeight,wasJpeg,options.encodeJpeg);
      const replacement=lookup(doc,image.ref) as PDFStream;
      for(const k of ['OC','Metadata','Intent','Interpolate']){const v=source.dict.get(key(k));if(v)replacement.dict.set(key(k),v);}
      const newName=xobjects.uniqueKey('BRIPImage');xobjects.set(newName,image.ref);used.add(newName);result.push({op:'Do',args:[newName.toString()]});
      if(image.jpeg){
        const white=new Uint8Array(rgba.length);for(const polygon of polygons)whitenPixels(white,outputWidth,outputHeight,polygon);
        const stride=Math.ceil(outputWidth/8),coverage=new Uint8Array(stride*outputHeight);
        for(let y=0;y<outputHeight;y++)for(let x=0;x<outputWidth;x++)if(white[(y*outputWidth+x)*4+3])coverage[y*stride+(x>>3)]|=128>>(x&7);
        const cover=context.flateStream(coverage,{Type:'XObject',Subtype:'Image',Width:outputWidth,Height:outputHeight,ImageMask:true,BitsPerComponent:1,Decode:[1,0]});
        const oc=source.dict.get(key('OC'));if(oc)cover.dict.set(key('OC'),oc);
        const coverName=xobjects.uniqueKey('BRIPWhite');xobjects.set(coverName,context.register(cover));used.add(coverName);
        const states=dict(doc,local.get(key('ExtGState')))?.clone(context)??PDFDict.withContext(context);
        const stateName=states.uniqueKey('BRIPWhiteState');states.set(stateName,context.obj({Type:'ExtGState',ca:1,CA:1,BM:'Normal',SMask:'None',OP:false,op:false}));local.set(key('ExtGState'),states);
        result.push({op:'q',args:[]},{op:'gs',args:[stateName.toString()]},{op:'rg',args:['1','1','1']},{op:'Do',args:[coverName.toString()]},{op:'Q',args:[]});
      }
      images++;changed++;
    }
    if(stack.length||layers.length)throw new Error('Estado gráfico ou camadas PDF incompletos.');
    for(const name of xobjects.keys())if(!used.has(name))xobjects.delete(name);
    for(const [name,obj]of properties?.entries()??[])if(excluded(obj))properties!.delete(name);
    return {text:serialize(result),resources:local,images};
  }
  const pages=doc.getPages();
  for(let index=0;index<pages.length;index++){
    options.progress?.(index+1,pages.length);await new Promise(r=>setTimeout(r,0));if(options.cancelled?.())throw new Cancelled();
    const page=pages[index];const view=options.views[index];if(!view)throw new Error('Dimensões da página em falta.');
    const processed=await process(content(doc,page.node.get(key('Contents'))),page.node.Resources()??PDFDict.withContext(context),identity(),view,index);
    page.node.set(key('Contents'),context.register(context.flateStream(bytes(processed.text))));page.node.set(key('Resources'),processed.resources);
    if(!processed.images)skippedPages++;
  }
  // Every leaf now owns its resources. Remove obsolete inherited image dictionaries.
  for(const obj of reachable(doc).objects)if(obj instanceof PDFDict&&valueText(obj.get(key('Type')))==='/Pages')obj.delete(key('Resources'));
  if(oc){const seen=new Set<PDFObject>();function prune(obj:PDFObject):PDFObject|undefined{if(excluded(obj))return undefined;const resolved=lookup(doc,obj);if(!resolved||seen.has(resolved))return obj;seen.add(resolved);if(resolved instanceof PDFArray){const values=resolved.asArray().map(prune).filter((v):v is PDFObject=>!!v);return context.obj(values);}if(resolved instanceof PDFDict&&valueText(resolved.get(key('Type')))!=='/OCG')for(const [k,v]of resolved.entries()){const next=prune(v);if(next)resolved.set(k,next);else resolved.delete(k);}return obj;}prune(oc);if(!array(doc,oc.get(key('OCGs'))).length)doc.catalog.delete(key('OCProperties'));}
  await doc.flush();collectGarbage(doc);
  return {bytes:await doc.save({useObjectStreams:true,updateFieldAppearances:false}),changed,skippedPages};
}
