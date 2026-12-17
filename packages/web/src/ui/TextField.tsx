import type { InputHTMLAttributes, Ref, TextareaHTMLAttributes } from "react";
import { Icon, type IconName } from "../Icon.tsx";

/**
 * A boxed text field, left-aligned (a name, a search), the same height as a number field.
 * An optional icon sits inside the box before the text.
 */
export function TextField({ icon, ref, type = "text", className, ...rest }: InputHTMLAttributes<HTMLInputElement> & { icon?: IconName; ref?: Ref<HTMLInputElement> }) {
  return (
    <span className={["ui-text", className].filter(Boolean).join(" ")}>
      {icon && <Icon name={icon} />}
      <input {...rest} ref={ref} type={type} />
    </span>
  );
}

/** Several lines of text (a pasted record, a note): the text field's box, full width, monospace with `code`. */
export function TextArea({ code, className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement> & { code?: boolean }) {
  return (
    <span className={["ui-text", "ui-textarea", className].filter(Boolean).join(" ")} data-code={code || undefined}>
      <textarea {...rest} />
    </span>
  );
}
