import { useEffect, useState } from "react";
import { ActionRow, Button, FileButton, Hint, Sheet, Stack, Subheading, TextField, Tile, TileGrid } from "./ui/index.ts";
import "./open-window.css";
import { Icon } from "./Icon.tsx";
import { ago, IMPORT_ACCEPT, IMPORT_USES, importUses, type ImportUse } from "./formats/imports.ts";
import { markSavedAs, openSavedState, readSaved, removeSaved, saveInBrowser } from "./formats/project.ts";
import { MAX_DRAFTS, readDrafts, recentAt, recentItems, recentName, removeDraft, type RecentItem } from "./drafts.ts";
import { decodeStateAny, type AppState } from "./state.ts";

/** Recent projects shown before "All". */
const RECENT = 3;
const itemKey = (r: RecentItem) => (r.kind === "draft" ? `d:${r.draft.id}` : `s:${r.saved.name}`);

/**
 * Open / Import: the projects saved in this browser, and one drop zone for every file the
 * app reads. A measurement file can be used more than one way, so it asks (`pending`).
 */
export function OpenWindow(props: {
  open: boolean;
  onClose: () => void;
  /** `draft`: a kept draft's id, to carry on in it. */
  onOpen: (s: AppState, name: string, draft?: string) => void;
  /** A picked or dropped file: the app opens it, or hands it back as `pending` to ask how to use it. */
  onFile: (f: File) => void;
  /** A measurement waiting for "use as…". */
  pending: File | null;
  onUse: (f: File, use: ImportUse) => void;
  /** A file that couldn't be opened: shown under Choose a file (a toast would sit behind this window). */
  error: string | null;
  setError: (m: string | null) => void;
  /** False when every box is an open baffle: no "Put the driver on my baffle". */
  baffle?: boolean;
}) {
  const [recent, setRecent] = useState<RecentItem[]>([]);
  const reload = () => setRecent(recentItems(readDrafts(), readSaved()));
  const [all, setAll] = useState(false);
  /** The draft being named ("Keep…"), and the name typed so far. */
  const [keeping, setKeeping] = useState<{ id: string; name: string } | null>(null);
  const [over, setOver] = useState(false);

  useEffect(() => {
    if (!props.open) return;
    reload();
    setAll(false);
    setKeeping(null);
  }, [props.open]);

  const shown = all ? recent : recent.slice(0, RECENT);
  const anyDraft = recent.some((r) => r.kind === "draft");
  const open = async (r: RecentItem) => {
    const name = recentName(r);
    const s = r.kind === "draft" ? await decodeStateAny(r.draft.hash).catch(() => null) : openSavedState(r.saved);
    if (!s) return props.setError(`“${name}” couldn't be read.`);
    props.onOpen(s, name, r.kind === "draft" ? r.draft.id : undefined);
    // Opened from a save: saving it again under its name is no replacement (#1152).
    if (r.kind === "saved") markSavedAs(r.saved.name);
  };
  const remove = (r: RecentItem) => {
    if (r.kind === "draft") removeDraft(r.draft.id);
    else removeSaved(r.saved.name);
    reload();
  };
  /** A draft kept under a name: it becomes a save, and leaves the drafts. */
  const keep = async () => {
    if (!keeping) return;
    const d = readDrafts().find((x) => x.id === keeping.id);
    const s = d ? await decodeStateAny(d.hash).catch(() => null) : null;
    if (!d || !s) return props.setError("That project couldn't be read.");
    const r = saveInBrowser(s, keeping.name);
    if (!r.ok) return props.setError(r.message);
    removeDraft(d.id);
    setKeeping(null);
    reload();
  };

  return (
    <Sheet
      open={props.open}
      onClose={props.onClose}
      title="Open / Import"
      className="open-window"
      footer={
        props.pending ? undefined : (
          <FileButton variant="primary" accept={IMPORT_ACCEPT} onFile={props.onFile}>
            <Icon name="upload" size={18} />
            Choose a file
          </FileButton>
        )
      }
    >
      {props.pending ? (
        <Stack gap="2">
          <Subheading level={4}>Use {props.pending.name} to…</Subheading>
          <TileGrid>
            {importUses(props.pending.name, props.baffle ?? true).map((u) => (
              <Tile key={u} title={IMPORT_USES[u].label} onClick={() => props.onUse(props.pending!, u)}>
                {IMPORT_USES[u].help}
              </Tile>
            ))}
          </TileGrid>
        </Stack>
      ) : (
        <Stack gap="6">
          <Stack gap="2">
            <Subheading level={4}>Recent</Subheading>
            {recent.length === 0 ? (
              <Hint>Nothing here yet. The projects you work on are kept here automatically.</Hint>
            ) : (
              <ul className="saved-list">
                {shown.map((r) =>
                  keeping && r.kind === "draft" && r.draft.id === keeping.id ? (
                    <li key={itemKey(r)}>
                      <form
                        className="saved-keep"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void keep();
                        }}
                      >
                        <TextField
                          aria-label="Name"
                          value={keeping.name}
                          autoFocus
                          onFocus={(e) => e.currentTarget.select()}
                          onChange={(e) => setKeeping({ ...keeping, name: e.currentTarget.value })}
                        />
                        <Button type="submit" size="sm" disabled={!keeping.name.trim()}>
                          Keep
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => setKeeping(null)}>
                          Cancel
                        </Button>
                      </form>
                    </li>
                  ) : (
                    <li key={itemKey(r)}>
                      <Button variant="ghost" className="saved-open" onClick={() => void open(r)} title={new Date(recentAt(r)).toLocaleString()}>
                        <span className="saved-name">{recentName(r)}</span>
                        <span className="saved-when">
                          {r.kind === "draft" ? "autosaved" : "saved"} · {ago(r.kind === "draft" ? r.draft.savedAt : r.saved.savedAt)}
                        </span>
                      </Button>
                      {r.kind === "draft" && (
                        <Button
                          variant="ghost"
                          size="sm"
                          title="Name it and keep it: autosaved projects make way for newer ones"
                          onClick={() => setKeeping({ id: r.draft.id, name: r.draft.name })}
                        >
                          Keep…
                        </Button>
                      )}
                      <Button variant="ghost" size="sm" icon="trash" label={`Delete ${recentName(r)}`} title="Delete" onClick={() => remove(r)} />
                    </li>
                  ),
                )}
              </ul>
            )}
            {!all && recent.length > RECENT && (
              <ActionRow>
                <Button variant="ghost" size="sm" onClick={() => setAll(true)}>
                  All ({recent.length})
                </Button>
              </ActionRow>
            )}
            {anyDraft && (
              <Hint>
                Your last {MAX_DRAFTS} projects are kept automatically. <b>Keep…</b> names one so it isn&apos;t replaced.
              </Hint>
            )}
          </Stack>

          <Stack gap="2">
            <Subheading level={4}>From a file</Subheading>
            <div
              className="drop-zone"
              data-over={over || undefined}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              // The page-wide drop handler (App) opens the file.
              onDrop={() => setOver(false)}
            >
              <span className="drop-zone-title">
                Choose a file below<span className="drop-only">, or drop it here (anywhere on the page works too)</span>.
              </span>
              <Hint>Project (.sbgenius) · WinISD (.wpr, .wdr) · OpenISD (.owpr, .owdr) · Hornresp record (.txt) · impedance (.zma) · response (.frd)</Hint>
              {props.error && (
                <p className="open-error" role="alert">
                  {props.error}
                </p>
              )}
            </div>
          </Stack>
        </Stack>
      )}
    </Sheet>
  );
}
