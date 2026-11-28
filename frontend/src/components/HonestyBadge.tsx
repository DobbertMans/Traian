import type { Provenance } from "../../../contracts/ts";

interface HonestyBadgeProps {
  provenance: Provenance;
  label?: string | null;
}

export function HonestyBadge({ provenance, label }: HonestyBadgeProps) {
  return (
    <span className={`badge badge-${provenance}`} data-testid={`provenance-${provenance}`}>
      <span>{provenance}</span>
      {label ? <span>· {label}</span> : null}
    </span>
  );
}
