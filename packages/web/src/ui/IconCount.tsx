import { Icon, type IconName } from "../Icon.tsx";

/** A count and an icon for what's counted ("3" + a box); `label` is what screen readers get ("3 boxes"). */
export function IconCount(props: { n: number; icon: IconName; label: string }) {
  return (
    <span className="ui-icon-count" role="img" aria-label={props.label}>
      {props.n}
      <Icon name={props.icon} size={16} />
    </span>
  );
}
