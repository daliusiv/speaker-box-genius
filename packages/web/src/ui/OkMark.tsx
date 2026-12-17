import { Icon } from "../Icon.tsx";

/**
 * All good: a green check (`solid`: a white check on a green circle). With `label` it is an image
 * with that name (a table cell's "OK"); without one it is decorative (a button carries the words).
 */
export function OkMark(props: { solid?: boolean; label?: string }) {
  return (
    <span className="ui-ok" data-solid={props.solid ? "" : undefined} role={props.label ? "img" : undefined} aria-label={props.label} aria-hidden={props.label ? undefined : true}>
      <Icon name="check" size={props.solid ? 11 : 16} />
    </span>
  );
}
