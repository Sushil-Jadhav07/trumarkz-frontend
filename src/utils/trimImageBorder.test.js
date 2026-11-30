import test from 'node:test';
import assert from 'node:assert/strict';
import { flatBorder, hasBorder } from './trimImageBorder.js';

// Builds RGBA pixels: `paint(x, y)` returns [r, g, b].
const image = (width, height, paint) => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    const [r, g, b] = paint(x, y);
    data.set([r, g, b, 255], (y * width + x) * 4);
  }
  return data;
};
const GREY = [226, 226, 226];
const BLUE = [20, 60, 160];
const WHITE = [255, 255, 255];

test('a grey band on the sides and bottom is measured, a card flush with the top is not trimmed there', () => {
  const data = image(100, 100, (x, y) => (x >= 20 && x < 80 && y < 90 ? BLUE : GREY));
  assert.deepEqual(flatBorder(data, 100, 100), { left: 20, top: 0, right: 20, bottom: 10 });
});

test('a white margin is part of the design and stays', () => {
  const data = image(100, 100, (x, y) => (x >= 20 && x < 80 && y >= 10 && y < 90 ? BLUE : WHITE));
  assert.equal(hasBorder(flatBorder(data, 100, 100)), false);
});

test('a design that fills the image is left alone', () => {
  const data = image(60, 60, (x, y) => [x * 4, y * 4, 120]);
  assert.equal(hasBorder(flatBorder(data, 60, 60)), false);
});

test('small noise in the band does not stop the trim', () => {
  const data = image(100, 100, (x, y) => (x >= 20 && x < 80 ? BLUE : [226 + ((x + y) % 5), 226, 224]));
  assert.deepEqual(flatBorder(data, 100, 100), { left: 20, top: 0, right: 20, bottom: 0 });
});

test('a one-colour image is never trimmed away', () => {
  const data = image(50, 50, () => GREY);
  assert.equal(hasBorder(flatBorder(data, 50, 50)), false);
});
