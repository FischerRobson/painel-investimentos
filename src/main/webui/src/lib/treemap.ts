// Squarified treemap: each item gets an area proportional to its value, with rectangles as close to square as possible.
export type Rectangle = { x: number; y: number; w: number; h: number };

export function treemap<T>(items: T[], amount: (i: T) => number, width: number, height: number): (Rectangle & { item: T })[] {
  const sortedItems = items.filter(i => amount(i) > 0).sort((a, b) => amount(b) - amount(a));
  const total = sortedItems.reduce((s, i) => s + amount(i), 0);
  if (!total || !(width > 0) || !(height > 0)) return [];
  const areas = sortedItems.map(i => ({ item: i, area: amount(i) / total * width * height }));
  const out: (Rectangle & { item: T })[] = [];
  const free = { x: 0, y: 0, w: width, h: height };
  // the worst aspect ratio (long side ÷ short side) of a strip laid along a side of length `side`
  const worst = (band: { area: number }[], side: number) => {
    const total = band.reduce((s, a) => s + a.area, 0), thickness = total / side;
    return Math.max(...band.map(a => { const composition = a.area / thickness; return Math.max(composition / thickness, thickness / composition); }));
  };
  let i = 0;
  while (i < areas.length) {
    const side = Math.min(free.w, free.h);
    let end = i + 1;
    while (end < areas.length && worst(areas.slice(i, end + 1), side) <= worst(areas.slice(i, end), side)) end++;
    const band = areas.slice(i, end);
    const thickness = band.reduce((s, a) => s + a.area, 0) / side;
    let position = 0;
    const asColumn = free.w >= free.h; // vertical strip on the left when there is more width than height left
    for (const a of band) {
      const composition = a.area / thickness;
      out.push(asColumn ? { item: a.item, x: free.x, y: free.y + position, w: thickness, h: composition } : { item: a.item, x: free.x + position, y: free.y, w: composition, h: thickness });
      position += composition;
    }
    if (asColumn) { free.x += thickness; free.w -= thickness; } else { free.y += thickness; free.h -= thickness; }
    i = end;
  }
  return out;
}
