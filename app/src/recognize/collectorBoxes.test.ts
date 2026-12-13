import { describe, expect, it } from 'vitest';
import { createGray, type GrayImage } from '../vision/image';
import { invertSolidBoxes } from './collectorCrop';

/** A white line with a black box from x0 to x1 (rows 2–17), its corners rounded, and a white bar inside it. */
function lineWithBox(): GrayImage {
  const image = createGray(60, 20);
  image.data.fill(255);
  for (let y = 2; y <= 17; y++) {
    for (let x = 10; x <= 39; x++) {
      const corner = (y === 2 || y === 17) && (x === 10 || x === 39);
      if (!corner) image.data[y * 60 + x] = 0;
    }
  }
  // "Text": a white bar inside the box, and a black dot in it (a letter's counter).
  for (let y = 6; y <= 13; y++) for (let x = 16; x <= 30; x++) image.data[y * 60 + x] = 255;
  image.data[9 * 60 + 22] = 0;
  // A digit-like stroke beside the box.
  for (let y = 5; y <= 15; y++) image.data[y * 60 + 48] = 0;
  return image;
}

const at = (image: GrayImage, x: number, y: number) => image.data[y * image.width + x];

describe('invertSolidBoxes', () => {
  it('turns white text on a dark box into dark text on white', () => {
    const out = invertSolidBoxes(lineWithBox());
    expect(at(out, 12, 4)).toBe(255); // the box
    expect(at(out, 20, 8)).toBe(0); // the text it held
    expect(at(out, 22, 9)).toBe(255); // the text's counter
    expect(at(out, 10, 2)).toBe(255); // paper at a rounded corner stays paper
    expect(at(out, 48, 10)).toBe(0); // a stroke beside it is left alone
  });

  it('leaves bold digits run together alone, however solid', () => {
    const image = createGray(60, 20);
    image.data.fill(255);
    // "078" in bold italic: one blob, as wide as a box, but only half the line's height.
    for (let y = 6; y <= 15; y++) for (let x = 10; x <= 40; x++) if (x % 10 !== 5) image.data[y * 60 + x] = 0;
    expect(invertSolidBoxes(image)).toBe(image);
  });

  it('leaves thin strokes and letters alone', () => {
    const image = createGray(40, 20);
    image.data.fill(255);
    for (let y = 3; y <= 16; y++) for (let x = 5; x <= 8; x++) image.data[y * 40 + x] = 0;
    expect(invertSolidBoxes(image)).toBe(image);
  });
});
