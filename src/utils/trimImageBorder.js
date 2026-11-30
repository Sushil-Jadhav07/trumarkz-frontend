// Template designs are often saved with a flat grey band around the card. Showing the band makes the
// template look bigger than it is, so the band is measured here and left out of the preview.
// Only a plain, non-white colour is trimmed: a white margin may be part of the design, and the
// design itself is never cut (a side is only trimmed while its whole row or column is one colour).
const TOLERANCE = 18;        // per colour channel, so JPEG noise does not count as a change
const OUTLIERS = 0.01;       // share of a line that may differ before it is no longer flat
const MIN_KEPT = 0.5;        // never trim away more than half of either dimension

const near = (data, at, ref) => (
  Math.abs(data[at] - ref[0]) <= TOLERANCE && Math.abs(data[at + 1] - ref[1]) <= TOLERANCE && Math.abs(data[at + 2] - ref[2]) <= TOLERANCE
);

const isTrimColour = (data, at) => data[at + 3] === 255 && Math.min(data[at], data[at + 1], data[at + 2]) < 240;

// Pixels are RGBA, as from canvas getImageData. Returns how many pixels to leave out on each side.
export const flatBorder = (data, width, height) => {
  const result = { left: 0, top: 0, right: 0, bottom: 0 };
  if (!width || !height) return result;

  const flatLine = (count, pixelAt, ref) => {
    let off = 0;
    for (let i = 0; i < count; i += 1) if (!near(data, pixelAt(i), ref)) off += 1;
    return off <= count * OUTLIERS;
  };
  const measure = (lines, count, lineStart, pixelAt) => {
    const first = lineStart(0);
    if (!isTrimColour(data, pixelAt(first, 0))) return 0;
    const ref = [data[pixelAt(first, 0)], data[pixelAt(first, 0) + 1], data[pixelAt(first, 0) + 2]];
    let trimmed = 0;
    while (trimmed < lines && flatLine(count, (i) => pixelAt(lineStart(trimmed), i), ref)) trimmed += 1;
    return trimmed;
  };

  result.left = measure(width, height, (n) => n, (column, i) => (i * width + column) * 4);
  result.right = measure(width, height, (n) => width - 1 - n, (column, i) => (i * width + column) * 4);
  result.top = measure(height, width, (n) => n, (row, i) => (row * width + i) * 4);
  result.bottom = measure(height, width, (n) => height - 1 - n, (row, i) => (row * width + i) * 4);

  if (width - result.left - result.right < width * MIN_KEPT || height - result.top - result.bottom < height * MIN_KEPT) {
    return { left: 0, top: 0, right: 0, bottom: 0 };
  }
  return result;
};

export const hasBorder = (border) => border.left + border.top + border.right + border.bottom > 0;
