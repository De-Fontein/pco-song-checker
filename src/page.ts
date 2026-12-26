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

// Opens the translation screen in the lyrics & chords editor, for a link from another page.
const translationHash = "#pcsc-translation";
export const translationUrl = (songId: string, arrangementId: string) =>
  `/songs/${songId}/arrangements/${arrangementId}/chord_chart/edit${translationHash}`;
export const asksForTranslation = (url: string) =>
  !!pageFromUrl(url)?.editor && new URL(url).hash === translationHash;

// The service plan page, where the ProPresenter export button goes.
export function planIdFromUrl(url: string): string | null {
  return new URL(url).pathname.match(/^\/plans\/(\d+)\/?$/)?.[1] ?? null;
}
