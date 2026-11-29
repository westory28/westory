import type { PixelPen } from "./details";

/**
 * Paints hand-placed pixel rows: "." is clear and every other character names
 * a colour in `colors`. Runs of one colour become one rectangle.
 */
export function paintRows(
  pen: PixelPen,
  x: number,
  y: number,
  rows: readonly string[],
  colors: Readonly<Record<string, string>>,
) {
  rows.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; ) {
      const key = row[dx];
      let run = 1;
      while (row[dx + run] === key) run++;
      if (key !== ".") pen.rect(x + dx, y + dy, run, 1, colors[key]);
      dx += run;
    }
  });
}
