import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseRectangles, rectangleLines, writeRectangleLine} from '../src/geometry.ts';
import {moveRectangle} from '../src/rectangle-interaction.ts';

test('multiple lines preserve physical line numbers and report invalid rows', () => {
  const text='10,10,20,20\r\n\r\n60,60,90,90';
  assert.deepEqual(parseRectangles(text),[[10,10,20,20],[60,60,90,90]]);
  assert.deepEqual(rectangleLines(text).rectangles.map(item=>item.line),[0,2]);
  assert.throws(()=>parseRectangles(text+'\ninvalid'),/Linha 4/);
  assert.throws(()=>parseRectangles('\n\n'),/pelo menos um/);
});
test('drawing appends; moving replaces only its own row; deleting a row removes its rectangle', () => {
  const text='10,10,20,20\n\n60,60,90,90';
  const appended=writeRectangleLine(text,[30,30,40,40],null);
  assert.equal(appended,text+'\n30,30,40,40');
  const moved=writeRectangleLine(appended,moveRectangle([60,60,90,90],20,-10),2);
  assert.equal(moved,'10,10,20,20\n\n70,50,100,80\n30,30,40,40');
  assert.equal(parseRectangles(moved.split('\n').filter((_,line)=>line!==2).join('\n')).length,2);
  assert.equal(parseRectangles(writeRectangleLine('0,0,10,10\n',[20,20,30,30],null)).length,2);
});
test('moving very thin rectangles never collapses or removes them through rounding', () => {
  const tiny=moveRectangle([45,45,45.00000001,46],1,1);
  const moved=writeRectangleLine('0,0,10,10\n45,45,45.00000001,46',tiny,1);
  assert.equal(parseRectangles(moved).length,2);
});
