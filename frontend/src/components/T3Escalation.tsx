import { useId, useState } from "react";

export interface EvidenceLine {
  label: string;
  value: string;
}

interface T3EscalationProps {
  /** Independent physical evidence shown at the moment of decision (no fused score). */
  evidence: EvidenceLine[];
  onConfirm: (operatorId: string, reason: string) => void;
  onReject?: (operatorId: string, reason: string) => void;
  /** Show the pseudonymous operator-ID field (live console); the simulation uses a fixed ID. */
  operatorField?: boolean;
  defaultOperatorId?: string;
  /** Disable decisions (e.g. stale data while the backend is disconnected). */
  disabledReason?: string | null;
}

export const RECIPIENTS_LINE = "To ISU/CJSU dispatch and the MApN liaison only · no public alert, no sirens";
const REASONS = ["Visual sighting reported", "Second sensor corroborates", "ISU field report"];
const MIN_REASON = 3;

/**
 * The single T3 pattern used by the Flight Demo and the live console: a deliberate two-step
 * escalation. Step 1 opens a review of the evidence and recipients; step 2 needs a reason the
 * operator gives themselves (nothing pre-written) before "I confirm T3" is enabled.
 */
export function T3Escalation({
  evidence,
  onConfirm,
  onReject,
  operatorField = false,
  defaultOperatorId = "",
  disabledReason = null,
}: T3EscalationProps) {
  const [reviewing, setReviewing] = useState(false);
  const [reason, setReason] = useState("");
  const [operatorId, setOperatorId] = useState(defaultOperatorId);
  const reasonId = useId();
  const validOperator = !operatorField || operatorId.trim().length >= 2;
  const canConfirm = !disabledReason && validOperator && reason.trim().length >= MIN_REASON;

  if (!reviewing) {
    return (
      <div className="esc">
        {disabledReason ? <p className="esc-blocked">{disabledReason}</p> : null}
        <div className="esc-actions">
          <button type="button" className="btn btn-escalate" disabled={Boolean(disabledReason)} onClick={() => setReviewing(true)}>
            Escalate to T3…
          </button>
          {onReject ? (
            <button
              type="button"
              className="btn btn-ghost"
              disabled={Boolean(disabledReason) || !validOperator}
              onClick={() => onReject(operatorId.trim(), reason.trim())}
            >
              Reject
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="esc is-reviewing" role="group" aria-label="Review before escalating to T3">
      <dl className="esc-evidence">
        {evidence.map((e) => (
          <div key={e.label}>
            <dt>{e.label}</dt>
            <dd>{e.value}</dd>
          </div>
        ))}
      </dl>
      <p className="esc-recipients">{RECIPIENTS_LINE}</p>
      {operatorField ? (
        <label className="field">
          <span>Pseudonymous operator ID</span>
          <input
            type="text"
            className="text-input"
            value={operatorId}
            onChange={(e) => setOperatorId(e.target.value)}
            minLength={2}
            maxLength={64}
            placeholder="e.g. ISU-TL-OP-07"
          />
        </label>
      ) : null}
      <div className="field">
        <label htmlFor={reasonId}>What corroborates this? (required)</label>
        <div className="esc-reasons" role="group" aria-label="Quick reasons">
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              className={`chip ${reason === r ? "is-on" : ""}`}
              aria-pressed={reason === r}
              onClick={() => setReason(r)}
            >
              {r}
            </button>
          ))}
        </div>
        <input
          id={reasonId}
          type="text"
          className="text-input"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Your own words — nothing is pre-filled"
          aria-label="Escalation reason"
        />
      </div>
      <div className="esc-actions">
        <button
          type="button"
          className="btn btn-escalate is-solid"
          disabled={!canConfirm}
          onClick={() => onConfirm(operatorId.trim(), reason.trim())}
        >
          I confirm T3
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setReviewing(false)}>
          Cancel
        </button>
      </div>
    </div>
  );
}
