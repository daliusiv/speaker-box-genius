import type { AnchorHTMLAttributes, ButtonHTMLAttributes, ReactNode, Ref } from "react";
import { Icon, type IconName } from "../Icon.tsx";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
  /** One primary per screen; secondary is the default; ghost for quiet actions in a row. */
  variant?: ButtonVariant;
  size?: "sm" | "md";
  icon?: IconName;
  /** A ghost icon-only button whose icon is a limit's colour (over a limit, a warning). */
  tone?: "over" | "warn";
  /** A ghost icon-only button that stays on (a part's lock): on, its icon is in the accent on the soft well. */
  toggled?: boolean;
  ref?: Ref<HTMLButtonElement>;
} & (
    | { children: ReactNode; label?: string }
    /** Icon-only: `label` is required and becomes the accessible name and the tooltip. */
    | { children?: undefined; icon: IconName; label: string }
  );

/** The one button. Variants are data attributes so styles.css never needs a new class. */
export function Button({ variant = "secondary", size = "md", icon, tone, toggled, label, children, type = "button", ...rest }: ButtonProps) {
  const iconOnly = children === undefined;
  return (
    <button
      {...rest}
      type={type}
      className={["ui-button", rest.className].filter(Boolean).join(" ")}
      data-variant={variant}
      data-size={size}
      data-icon-only={iconOnly || undefined}
      data-tone={tone}
      data-toggle={toggled !== undefined || undefined}
      aria-pressed={toggled ?? rest["aria-pressed"]}
      aria-label={iconOnly ? label : rest["aria-label"]}
      title={rest.title ?? (iconOnly ? label : undefined)}
    >
      {icon && <Icon name={icon} />}
      {children}
    </button>
  );
}

/** A link that looks like a button (opens a page: datasheet, form). Ghost by default. */
export function ButtonLink({
  variant = "ghost",
  size = "md",
  icon,
  label,
  children,
  ...rest
}: Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "children"> & { variant?: ButtonVariant; size?: "sm" | "md" } & (
    | { children: ReactNode; icon?: IconName; label?: undefined }
    /** Icon-only: `label` is required and becomes the accessible name and the tooltip. */
    | { children?: undefined; icon: IconName; label: string }
  )) {
  const iconOnly = children === undefined;
  return (
    <a
      {...rest}
      className={["ui-button", rest.className].filter(Boolean).join(" ")}
      data-variant={variant}
      data-size={size}
      data-icon-only={iconOnly || undefined}
      aria-label={iconOnly ? label : rest["aria-label"]}
      title={rest.title ?? (iconOnly ? label : undefined)}
      rel={rest.rel ?? (rest.target === "_blank" ? "noopener" : undefined)}
    >
      {children}
      {icon && <Icon name={icon} />}
    </a>
  );
}

/**
 * A button that looks like a field: the well, the input edge, the value, and a chevron (or a
 * count). Opens a picker (a database browser, a window), never acts by itself. The value
 * ellipsises and carries its full text as a tooltip; `detail` is a muted second part beside it.
 * `busy`: what was picked is still loading: a turning ring in place of the chevron (it turns even
 * while the page is busy working out the new choice), and `aria-busy` for screen readers.
 */
export function FieldButton({
  value,
  detail,
  icon,
  count,
  busy,
  className,
  title,
  select,
  ...rest
}: Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "value"> & {
  value: string;
  detail?: ReactNode;
  icon?: IconName;
  count?: ReactNode;
  busy?: boolean;
  /** A pick-one field's look (a `MenuSelect` box: regular weight) for a field that opens a window, not a picker list (Response, #1345 item 5). */
  select?: boolean;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button {...rest} type="button" className={["ui-button", "ui-field-button", className].filter(Boolean).join(" ")} data-variant="field" data-size="md" data-select={select ? "" : undefined} title={title ?? value} aria-busy={busy || undefined}>
      {icon && <Icon name={icon} />}
      <span className="ui-field-button-value">{value}</span>
      {detail && <span className="ui-field-button-detail">{detail}</span>}
      {busy ? <span className="ui-field-button-busy" aria-hidden="true" /> : count !== undefined ? <span className="ui-field-button-count">{count}</span> : <Icon name="chevronDown" />}
    </button>
  );
}
