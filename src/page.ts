export type Page = {
  songId: string;
  arrangementId: string | undefined;
  editor: boolean;
};

// The song page, the arrangement page and its lyrics & chords editor; other pages get no button.
export function pageFromUrl(url: string): Page | null {
  const m = new URL(url).pathname.match(
    /^\/songs\/(\d+)(?:\/arrangements\/(\d+)(\/chord_chart\/edit)?)?\/?$/,
  );
  return m
    ? { songId: m[1]!, arrangementId: m[2], editor: m[3] !== undefined }
    : null;
}

// The service plan page, where the ProPresenter export button goes.
export function planIdFromUrl(url: string): string | null {
  return new URL(url).pathname.match(/^\/plans\/(\d+)\/?$/)?.[1] ?? null;
}
