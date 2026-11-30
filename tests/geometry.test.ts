import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseRectangle, pixelRectangle, renderScale } from '../src/geometry.ts';
test('coordenadas dos exemplos e decimais', () => {
  assert.deepEqual(parseRectangle('0,0,100,100'), [0,0,100,100]);
  assert.deepEqual(pixelRectangle(parseRectangle('0,0,25,50'), 1000, 2000), { x:0,y:0,width:250,height:1000 });
  assert.deepEqual(pixelRectangle(parseRectangle('45,45,55,55'), 1000, 1000), { x:450,y:450,width:100,height:100 });
  assert.deepEqual(parseRectangle('1.5; 2; 99; 100'), [1.5,2,99,100]);
});
test('rejeita coordenadas inválidas e áreas vazias', () => {
  for (const value of ['', '0,0,100', '0,0,101,100', '-1,0,10,10', '50,0,20,100', '0,5,100,5', 'a,0,100,100', '0,0,NaN,100']) assert.throws(() => parseRectangle(value));
});
test('substitui todos os píxeis tocados incluindo limites fracionários', () => {
  assert.deepEqual(pixelRectangle([45,45,55,55], 101, 101), { x:45,y:45,width:11,height:11 });
  assert.deepEqual(pixelRectangle([0,0,100,100], 101, 201), { x:0,y:0,width:101,height:201 });
});
test('limita memória de páginas grandes e preserva resolução normal', () => {
  assert.equal(renderScale(595,842,200),200/72);
  const scale = renderScale(20000,10000,300);
  assert.ok(20000*10000*scale*scale <= 24_000_001);
  assert.ok(20000*scale <= 8192);
});
