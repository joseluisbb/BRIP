export type Matrix = [number,number,number,number,number,number];
export const identity = (): Matrix => [1,0,0,1,0,0];
export function multiply(a: Matrix, b: number[]): Matrix {
  return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
}
export function inverse(m: Matrix): Matrix {
  const d=m[0]*m[3]-m[1]*m[2];
  if(Math.abs(d)<1e-12) throw new Error('A imagem tem uma transformação degenerada.');
  return [m[3]/d,-m[1]/d,-m[2]/d,m[0]/d,(m[2]*m[5]-m[3]*m[4])/d,(m[1]*m[4]-m[0]*m[5])/d];
}
export function point(m: Matrix, x: number,y: number): [number,number] { return [m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]]; }
export function binary(bytes: Uint8Array) { let value=''; for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192));return value; }
export function bytes(text: string) { return Uint8Array.from(text,c=>c.charCodeAt(0)); }
export type Command = { op:string; args:string[] };
// PDF content syntax, with balanced strings/arrays/dictionaries and opaque operands.
// Inline image byte boundaries are ambiguous; refuse these PDFs instead of corrupting them.
export function commands(text:string): Command[] {
  let i=0;
  const whitespace=(c:string)=>!c||/[\0\t\n\f\r ]/.test(c);
  const delimiter=(c:string)=>whitespace(c)||'()<>[]{}/%'.includes(c);
  function skip(){ while(i<text.length){if(whitespace(text[i]))i++;else if(text[i]==='%'){while(i<text.length&&!/[\r\n]/.test(text[i]))i++;}else break;} }
  function token():string {
    skip();const start=i;const c=text[i++];
    if(c==='('){let depth=1;while(i<text.length&&depth){const q=text[i++];if(q==='\\'){if(text[i]==='\r'&&text[i+1]==='\n')i+=2;else i++;}else if(q==='(')depth++;else if(q===')')depth--;}if(depth)throw new Error('String PDF incompleta.');}
    else if(c==='['||(c==='<'&&text[i]==='<')){const dict=c==='<';if(dict)i++;while(true){skip();if(i>=text.length)throw new Error('Estrutura PDF incompleta.');if(dict?text.slice(i,i+2)==='>>':text[i]===']'){i+=dict?2:1;break;}token();}}
    else if(c==='<'){while(i<text.length&&text[i]!=='>')i++;if(i>=text.length)throw new Error('String hexadecimal incompleta.');i++;}
    else if(c==='/'){while(i<text.length&&!delimiter(text[i]))i++;}
    else {if(']>'.includes(c))throw new Error('Delimitador PDF inesperado.');while(i<text.length&&!delimiter(text[i]))i++;}
    return text.slice(start,i);
  }
  const result:Command[]=[];let args:string[]=[];
  while(true){skip();if(i>=text.length)break;const value=token();if(value==='BI')throw new Error('Este PDF contém imagens inline, ainda não suportadas no modo de preservação. Não foi gerado nenhum PDF.');if(/^[\/(<[]/.test(value)||/^[+\-.\d]/.test(value)||['true','false','null'].includes(value))args.push(value);else{result.push({op:value,args});args=[];}}
  if(args.length)throw new Error('Conteúdo PDF sem operador final.');return result;
}
export function serialize(list:Command[]){return list.map(c=>[...c.args,c.op].join(' ')).join('\n')+'\n';}
