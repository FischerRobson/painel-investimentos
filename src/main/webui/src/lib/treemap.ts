// Mapa em retângulos (treemap "squarified"): cada item ocupa uma área proporcional ao valor, com retângulos o mais perto
// possível de um quadrado.
export type Rectangle = { x: number; y: number; w: number; h: number };

export function treemap<T>(items: T[], amount: (i: T) => number, width: number, height: number): (Rectangle & { item: T })[] {
  const sortedItems = items.filter(i => amount(i) > 0).sort((a, b) => amount(b) - amount(a));
  const total = sortedItems.reduce((s, i) => s + amount(i), 0);
  if (!total || !(width > 0) || !(height > 0)) return [];
  const areas = sortedItems.map(i => ({ item: i, area: amount(i) / total * width * height }));
  const out: (Rectangle & { item: T })[] = [];
  const free = { x: 0, y: 0, w: width, h: height };
  // a pior proporção (maior lado ÷ menor) de uma faixa encostada num lado de comprimento `lado`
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
    const asColumn = free.w >= free.h; // faixa vertical à esquerda quando sobra mais largura que altura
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
