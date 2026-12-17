import { useImperativeHandle, useRef, type ReactNode, type Ref } from "react";
import type { ButtonVariant } from "./Button.tsx";
import { Icon, type IconName } from "../Icon.tsx";

/**
 * A button that opens the file picker and hands back the chosen file. Looks like a Button;
 * Enter or Space opens the picker from the keyboard.
 */
export function FileButton(props: {
  accept?: string;
  title?: string;
  variant?: ButtonVariant;
  /** An icon before the words, drawn as a Button draws its icon. */
  icon?: IconName;
  onFile?: (f: File) => void;
  /** Lets several files be picked at once (they come to onFiles). */
  multiple?: boolean;
  onFiles?: (fs: File[]) => void;
  /** Opens the same picker from elsewhere (a menu item). */
  openRef?: Ref<{ open: () => void }>;
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(props.openRef, () => ({ open: () => input.current?.click() }), []);
  return (
    <>
      <button type="button" className="ui-button" data-variant={props.variant ?? "secondary"} data-size="md" title={props.title} onClick={() => input.current?.click()}>
        {props.icon && <Icon name={props.icon} />}
        {props.children}
      </button>
      <input
        ref={input}
        type="file"
        accept={props.accept}
        multiple={props.multiple}
        hidden
        onChange={(e) => {
          const all = [...(e.currentTarget.files ?? [])];
          e.currentTarget.value = "";
          if (!all.length) return;
          if (props.onFiles) props.onFiles(all);
          else props.onFile?.(all[0]!);
        }}
      />
    </>
  );
}

/** Opens a FilePicker; `accept` (optional) sets the file types for this time. */
export type FilePickerHandle = { open: (accept?: string) => void };

/**
 * The file picker alone (no button of its own), opened from elsewhere: a menu item, a drop
 * target, a link in a notice. `openRef.open()` shows it.
 */
export function FilePicker(props: { accept?: string; onFile: (f: File) => void; openRef: Ref<FilePickerHandle> }) {
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(
    props.openRef,
    () => ({
      open: (accept) => {
        const el = input.current;
        if (!el) return;
        if (accept !== undefined) el.accept = accept;
        el.click();
      },
    }),
    [],
  );
  return (
    <input
      ref={input}
      type="file"
      accept={props.accept}
      hidden
      onChange={(e) => {
        const f = e.currentTarget.files?.[0];
        e.currentTarget.value = "";
        if (f) props.onFile(f);
      }}
    />
  );
}
