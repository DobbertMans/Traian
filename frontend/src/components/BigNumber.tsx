import { useCountUp, useInView } from "../hooks";

export interface BigNumberBar {
  label: string;
  /** Bar length relative to the largest value of the set. */
  value: number;
  display: string;
  tone?: "accent" | "alert" | "muted";
}

interface BigNumberProps {
  kicker: string;
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  headline: string;
  body: string;
  bars?: BigNumberBar[];
  note?: string;
  /** `band` = full-width section; default sits inside a narrative column. */
  variant?: "inline" | "band";
}

/** Editorial "big-number moment": animated counter + simple animated bars. */
export function BigNumber({
  kicker,
  value,
  prefix = "",
  suffix = "",
  decimals = 0,
  headline,
  body,
  bars = [],
  note,
  variant = "inline",
}: BigNumberProps) {
  const [ref, inView] = useInView<HTMLElement>(0.3);
  const shown = useCountUp(value, inView);
  const max = Math.max(1e-9, ...bars.map((b) => b.value));
  const formatted = shown.toLocaleString("ro-RO", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

  return (
    <section
      ref={ref}
      className={`bignum bignum-${variant} reveal ${inView ? "is-in" : ""}`}
      aria-label={`${prefix}${value}${suffix} — ${headline}`}
    >
      <span className="kicker">{kicker}</span>
      <div className="bignum-figure" aria-hidden="true">
        {prefix}
        {formatted}
        {suffix}
      </div>
      <h3 className="bignum-headline">{headline}</h3>
      <p className="bignum-body">{body}</p>
      {bars.length > 0 ? (
        <ul className="bignum-bars">
          {bars.map((b, i) => (
            <li key={b.label} className={`bar-row bar-${b.tone ?? "accent"}`}>
              <span className="bar-label">{b.label}</span>
              <span className="bar-track">
                <span
                  className="bar-fill"
                  style={{
                    width: inView ? `${Math.max(1.5, (b.value / max) * 100)}%` : "0%",
                    transitionDelay: `${120 + i * 110}ms`,
                  }}
                />
              </span>
              <span className="bar-value">{b.display}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {note ? <p className="bignum-note">{note}</p> : null}
    </section>
  );
}
