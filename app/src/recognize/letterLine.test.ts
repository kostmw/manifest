import { describe, expect, it } from 'vitest';
import { createGray, type GrayImage } from '../vision/image';
import { findLetterLine } from './letterLine';

const WIDTH = 640;
const HEIGHT = 170;
const CAPITAL = 40;

/** A strip as under a Yu-Gi-Oh! card's picture: the frame's shadow at the top, a rule at the bottom, paper of `paper` grey. */
function strip(paper: number): GrayImage {
  const image = createGray(WIDTH, HEIGHT);
  for (let y = 0; y < HEIGHT; y++) {
    const shadow = Math.max(0, 1 - y / 70);
    for (let x = 0; x < WIDTH; x++) image.data[y * WIDTH + x] = paper * (1 - 0.75 * shadow) + ((x * 7 + y * 13) % 5);
  }
  for (let y = 140; y < 145; y++) image.data.fill(20, y * WIDTH, (y + 1) * WIDTH);
  return image;
}

/** An "H" of thin strokes with its top left corner at x, y. */
function letter(image: GrayImage, x: number, y: number, ink: number, height = CAPITAL): void {
  const put = (px: number, py: number) => (image.data[py * WIDTH + px] = ink);
  for (let dy = 0; dy < height; dy++) for (let dx = 0; dx < 5; dx++) for (const left of [x, x + 20]) put(left + dx, y + dy);
  for (let dx = 0; dx < 25; dx++) for (let dy = 0; dy < 5; dy++) put(x + dx, y + Math.floor(height / 2) + dy);
}

const inkShare = (image: GrayImage) => image.data.filter((value) => value < 128).length / image.data.length;

describe('findLetterLine', () => {
  it('finds the letters between a shadow above and a rule below, and nothing else', () => {
    const image = strip(150);
    for (let i = 0; i < 9; i++) letter(image, 300 + i * 34, 70, 60);
    const line = findLetterLine(image, CAPITAL)!;
    expect(line.letters).toBe(9);
    expect(line.top).toBeGreaterThan(55);
    expect(line.top + line.image.height).toBeLessThan(125);
    // Nothing left of the letters is ink: the shadow is gone.
    const left = createGray(280, line.image.height);
    for (let y = 0; y < left.height; y++) for (let x = 0; x < 280; x++) left.data[y * 280 + x] = line.image.data[y * WIDTH + x]!;
    expect(inkShare(left)).toBe(0);
    expect(inkShare(line.image)).toBeGreaterThan(0.05);
  });

  it('finds light letters on a dark strip', () => {
    const image = strip(40);
    for (let i = 0; i < 9; i++) letter(image, 300 + i * 34, 80, 200);
    expect(findLetterLine(image, CAPITAL)?.letters).toBe(9);
  });

  it('keeps a hyphen between the letters', () => {
    const image = strip(150);
    for (const x of [300, 334, 368, 424, 458, 492]) letter(image, x, 80, 60);
    for (let y = 98; y < 103; y++) for (let x = 401; x < 415; x++) image.data[y * WIDTH + x] = 60;
    const line = findLetterLine(image, CAPITAL)!;
    expect(line.letters).toBe(6);
    expect(line.image.data[(100 - line.top) * WIDTH + 408]).toBe(0);
  });

  it('is nothing on a strip without letters, and not a line of text that runs on', () => {
    expect(findLetterLine(strip(150), CAPITAL)).toBeNull();
    const text = strip(150);
    for (let i = 0; i < 18; i++) letter(text, 10 + i * 34, 80, 60);
    expect(findLetterLine(text, CAPITAL)?.letters ?? 0).toBeLessThan(17);
  });
});
