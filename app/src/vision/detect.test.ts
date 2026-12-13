import { describe, expect, it } from 'vitest';
import { detectCards } from './detect';
import { createRgba } from './image';
import { cardQuad, cornerError, makeCard, placeCard, tiltedCardQuad } from './testScene';

const ASPECT = 488 / 680;
const FRAME = { width: 720, height: 960 };

describe('detectCards', () => {
  it('finds a tilted card on a plain background, corners within a few pixels', () => {
    const truth = cardQuad({ x: 360, y: 480 }, 600, 0.12);
    const frame = placeCard(makeCard(), FRAME, truth, [120, 140, 160]);
    const [card] = detectCards(frame, { aspect: ASPECT });
    expect(card).toBeDefined();
    expect(cornerError(card!.corners, truth)).toBeLessThan(4);
    expect(card!.aspect).toBeCloseTo(ASPECT, 1);
  });

  it.each([0, 30, 50])('finds a card seen %i° off straight above, and says how far', (tilt) => {
    // At 50° the outline is almost square: only the perspective shows it is a card.
    const truth = tiltedCardQuad(FRAME, 440, tilt);
    const frame = placeCard(makeCard(), FRAME, truth, [120, 140, 160]);
    const [card] = detectCards(frame, { aspect: ASPECT });
    expect(card).toBeDefined();
    expect(cornerError(card!.corners, truth)).toBeLessThan(5);
    expect(card!.aspect).toBeCloseTo(ASPECT, 1);
    expect(Math.abs(card!.tilt - tilt)).toBeLessThan(5);
  });

  it('puts the short side on top, also for a card lying sideways', () => {
    const truth = cardQuad({ x: 480, y: 360 }, 560, Math.PI / 2 + 0.05);
    const frame = placeCard(makeCard(), { width: 960, height: 720 }, truth, [200, 190, 170]);
    const [card] = detectCards(frame, { aspect: ASPECT });
    const top = Math.hypot(card!.corners[1].x - card!.corners[0].x, card!.corners[1].y - card!.corners[0].y);
    const side = Math.hypot(card!.corners[2].x - card!.corners[1].x, card!.corners[2].y - card!.corners[1].y);
    expect(top).toBeLessThan(side);
  });

  it('offers the card before the boxes printed inside it', () => {
    const truth = cardQuad({ x: 360, y: 480 }, 640, -0.05);
    const frame = placeCard(makeCard(), FRAME, truth, [90, 110, 90]);
    const found = detectCards(frame, { aspect: ASPECT });
    expect(cornerError(found[0]!.corners, truth)).toBeLessThan(4);
  });

  it('finds nothing in an empty frame', () => {
    const frame = createRgba(640, 480);
    for (let i = 0; i < frame.data.length; i += 4) {
      const noise = 100 + ((i * 7919) % 13);
      frame.data[i] = noise;
      frame.data[i + 1] = noise;
      frame.data[i + 2] = noise;
      frame.data[i + 3] = 255;
    }
    expect(detectCards(frame, { aspect: ASPECT })).toEqual([]);
  });

  it('pushes out to the card edge when a black border meets a dark mat', () => {
    const truth = cardQuad({ x: 360, y: 480 }, 640, 0.04);
    // The border is only slightly darker than the mat: Canny sees the frame's edge, not the card's.
    const frame = placeCard(makeCard({ border: [14, 14, 14] }), FRAME, truth, [22, 22, 22]);
    const withoutHelp = detectCards(frame, { aspect: ASPECT })[0]!;
    const withBorder = detectCards(frame, { aspect: ASPECT, border: 20 / 488 })[0]!;
    expect(cornerError(withoutHelp.corners, truth)).toBeGreaterThan(15);
    expect(cornerError(withBorder.corners, truth)).toBeLessThan(cornerError(withoutHelp.corners, truth) / 2);
  });

  it('pushes out to the card edge beyond a light border on a busy background', () => {
    const truth = cardQuad({ x: 360, y: 480 }, 640, 0.04);
    // A Pokémon-like card: a silver border 19 px of 488 wide on every side around a dark body.
    const card = createRgba(488, 680);
    for (let y = 0; y < 680; y++) {
      for (let x = 0; x < 488; x++) {
        const body = x >= 19 && x < 469 && y >= 19 && y < 661;
        card.data.set(body ? [70, 90, 120, 255] : [200, 200, 205, 255], (y * 488 + x) * 4);
      }
    }
    // Diagonal stripes around it, as light as the border at their lightest: their edges run into
    // the card's, so the outline Canny closes is the border's inner edge.
    const frame = placeCard(card, FRAME, truth, [1, 2, 3]);
    for (let p = 0; p < frame.width * frame.height; p++) {
      if (frame.data[p * 4] !== 1 || frame.data[p * 4 + 1] !== 2) continue;
      const x = p % frame.width;
      const y = Math.floor(p / frame.width);
      frame.data.fill((x + y) % 18 < 9 ? 205 : 110, p * 4, p * 4 + 3);
    }
    const withoutHelp = detectCards(frame, { aspect: ASPECT, border: 19 / 488 })[0]!;
    const withBorder = detectCards(frame, { aspect: ASPECT, border: 19 / 488, lightBorder: true })[0]!;
    expect(cornerError(withoutHelp.corners, truth)).toBeGreaterThan(15);
    expect(cornerError(withBorder.corners, truth)).toBeLessThan(5);
  });

  it('leaves a card with a light border alone when its edge was found', () => {
    const truth = cardQuad({ x: 360, y: 480 }, 640, 0.04);
    const frame = placeCard(makeCard({ border: [200, 200, 205] }), FRAME, truth, [60, 60, 60]);
    const [card] = detectCards(frame, { aspect: ASPECT, border: 19 / 488, lightBorder: true });
    expect(cornerError(card!.corners, truth)).toBeLessThan(4);
  });
});
