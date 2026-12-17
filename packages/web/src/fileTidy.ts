/**
 * The file store's tidy-up (#1326): which measurement files the drafts and saved projects in this
 * browser still refer to, so the ones nothing has used for a month can go (fileStore.tidyFiles).
 */
import { readDrafts, type Draft } from "./drafts.ts";
import { fileIds, openSavedState, readSaved, type Saved } from "./formats/project.ts";
import { tidyFiles } from "./fileStore.ts";
import { decodeStateAny } from "./state.ts";

/** Every file id the drafts and saved projects refer to; null when one of them can't be read (then nothing is tidied). */
export async function usedFileIds(drafts: readonly Draft[] = readDrafts(), saved: readonly Saved[] = readSaved()): Promise<Set<string> | null> {
  const ids = new Set<string>();
  for (const d of drafts) {
    const s = await decodeStateAny(d.hash).catch(() => null);
    if (!s) return null;
    for (const id of fileIds(s)) ids.add(id);
  }
  for (const x of saved) {
    const s = openSavedState(x);
    if (!s) return null;
    for (const id of fileIds(s)) ids.add(id);
  }
  return ids;
}

/** Tidy the file store once the page has settled. */
export async function tidyFileStore(): Promise<number> {
  const used = await usedFileIds();
  return used ? tidyFiles(used) : 0;
}
