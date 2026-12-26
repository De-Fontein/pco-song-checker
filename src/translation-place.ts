const EDGE = 16;
const NARROWEST = 320;
const LOWEST = 320;
// Between PCS's two columns.
const COLUMN_GAP = 24;

// In the place of PCS's PDF preview, a column as wide as the lyrics field beside it, without touching PCS's own page.
// Where that leaves too little room, or there is no field, at the right of the window.
function placeBeside(host: HTMLElement, field: HTMLTextAreaElement | null) {
  const r = field?.getBoundingClientRect();
  const beside = r ? r.right + COLUMN_GAP : Infinity;
  const fits = beside + NARROWEST + EDGE <= innerWidth;
  const left = fits ? beside : Math.max(EDGE, innerWidth - 2 * NARROWEST);
  const width = Math.min(
    fits ? Math.max(r!.width, NARROWEST) : Infinity,
    innerWidth - left - EDGE,
  );
  const lowestTop = Math.max(innerHeight - LOWEST, EDGE);
  const top = Math.min(Math.max(r?.top ?? 72, EDGE), lowestTop);
  Object.assign(host.style, {
    left: `${left}px`,
    top: `${top}px`,
    width: `${width}px`,
  });
}

// Keeps the box in its place until the answer is called. dutch: the box's own text field.
export function keepBeside(
  host: HTMLElement,
  dutch: HTMLTextAreaElement,
  lyricsField: () => HTMLTextAreaElement | null,
): () => void {
  const place = () => {
    const field = lyricsField();
    placeBeside(host, field);
    if (field) {
      // The same text beside the same text. PCS sets its font after the page shows.
      const { fontFamily, fontSize, lineHeight } = getComputedStyle(field);
      Object.assign(dutch.style, { fontFamily, fontSize, lineHeight });
    }
  };
  const resized = new ResizeObserver(place);
  const field = lyricsField();
  if (field) {
    resized.observe(field);
  }
  window.addEventListener("resize", place);
  window.addEventListener("scroll", place, true);
  place();
  return () => {
    resized.disconnect();
    window.removeEventListener("resize", place);
    window.removeEventListener("scroll", place, true);
  };
}
