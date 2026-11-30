import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cropGeometry} from '../src/ocr.ts';

test('OCR crops percentage coordinates at 300 dpi, including rotated viewport dimensions', () => {
  const crop=cropGeometry(720,360,[25,10,75,30]);
  assert.deepEqual(crop,{scale:300/72,left:750,top:150,width:1500,height:300});
  const portrait=cropGeometry(360,720,[0,0,100,25]);
  assert.equal(portrait.width,1500);assert.equal(portrait.height,750);
});
test('OCR caps large crops and keeps very small regions non-empty', () => {
  const large=cropGeometry(20000,20000,[0,0,100,100]);
  assert.ok(large.width*large.height<=16_010_000);
  const tiny=cropGeometry(72,72,[45,45,45.001,45.001]);
  assert.ok(tiny.width>=1&&tiny.height>=1);
});
