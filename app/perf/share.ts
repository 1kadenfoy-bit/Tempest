// Hands a file of numbers to the phone's share sheet, or downloads it where there is none.

/** What the button says afterwards; null when the person closed the share sheet. */
export async function shareFile(file: File, title: string): Promise<string | null> {
  const nav = navigator as Navigator & { canShare?: (d: { files: File[] }) => boolean };
  if (nav.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title }); return 'Saved'; } catch (err) { if ((err as Error).name === 'AbortError') return null; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return 'Downloaded';
}
