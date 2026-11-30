import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawRectangle, moveRectangle, resizeRectangle, type Edge } from '../src/rectangle-interaction.ts';

test('mover conserva dimensões e limita cada eixo aos limites da página', () => {
  const original: [number,number,number,number] = [20,30,60,80];
  assert.deepEqual(moveRectangle(original,10,-20),[30,10,70,60]);
  assert.deepEqual(moveRectangle(original,500,-500),[60,0,100,50]);
  assert.deepEqual(moveRectangle([0,0,100,100],50,50),[0,0,100,100]);
  assert.deepEqual(original,[20,30,60,80]);
});
test('cada lado pode crescer e encolher sem alterar os outros três', () => {
  const original: [number,number,number,number] = [20,30,60,80];
  assert.deepEqual(resizeRectangle(original,'left',-10),[10,30,60,80]);
  assert.deepEqual(resizeRectangle(original,'left',10),[30,30,60,80]);
  assert.deepEqual(resizeRectangle(original,'right',10),[20,30,70,80]);
  assert.deepEqual(resizeRectangle(original,'right',-10),[20,30,50,80]);
  assert.deepEqual(resizeRectangle(original,'top',-10),[20,20,60,80]);
  assert.deepEqual(resizeRectangle(original,'top',10),[20,40,60,80]);
  assert.deepEqual(resizeRectangle(original,'bottom',10),[20,30,60,90]);
  assert.deepEqual(resizeRectangle(original,'bottom',-10),[20,30,60,70]);
});
test('lados não atravessam o lado oposto nem os limites, mesmo em retângulos muito pequenos', () => {
  for (const edge of ['left','right','top','bottom'] as Edge[]) for (const delta of [-1000,1000]) {
    const rect=resizeRectangle([20,30,60,80],edge,delta,1);
    assert.ok(rect[0]>=0&&rect[1]>=0&&rect[2]<=100&&rect[3]<=100);
    assert.ok(rect[2]-rect[0]>=1&&rect[3]-rect[1]>=1);
  }
  assert.deepEqual(resizeRectangle([45,45,45.01,45.01],'left',100,1),[45,45,45.01,45.01]);
});
test('desenhar funciona nas quatro direções e com o ponteiro fora da página', () => {
  assert.deepEqual(drawRectangle([80,70],[20,10]),[20,10,80,70]);
  assert.deepEqual(drawRectangle([20,70],[80,10]),[20,10,80,70]);
  assert.deepEqual(drawRectangle([20,10],[80,70]),[20,10,80,70]);
  assert.deepEqual(drawRectangle([80,10],[20,70]),[20,10,80,70]);
  assert.deepEqual(drawRectangle([20,30],[-10,130]),[0,30,20,100]);
});
