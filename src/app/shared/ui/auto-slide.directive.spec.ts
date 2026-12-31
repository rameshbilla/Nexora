import { nextStop } from './auto-slide.directive';

describe('nextStop', () => {
  const stops = [0, 180, 360, 540];

  it('moves on by one card', () => {
    expect(nextStop(stops, 0, 400)).toBe(180);
    expect(nextStop(stops, 180, 400)).toBe(360);
  });

  it('goes to the next card from a part-scrolled position', () => {
    expect(nextStop(stops, 100, 400)).toBe(180);
  });

  it('stops at the end of the row, then returns to the start', () => {
    expect(nextStop(stops, 360, 400)).toBe(400);
    expect(nextStop(stops, 400, 400)).toBe(0);
  });
});
