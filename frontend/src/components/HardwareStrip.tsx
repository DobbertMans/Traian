import { useInView } from "../hooks";

const CARDS = [
  {
    id: "mic",
    title: "Acoustic MEMS Microphone",
    body: "Captures 80–3,500 Hz harmonic signatures. Edge DSP extracts features on the pole, so raw audio is never stored or transmitted.",
    spec: "80–3,500 Hz · on-device FFT",
    demo: "Demo kit on stage: Grove analog mic (LM358)",
    icon: (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <rect x="24" y="8" width="16" height="30" rx="8" />
        <path d="M16 30a16 16 0 0 0 32 0M32 46v10M22 56h20" fill="none" />
        <path className="hw-wave" d="M6 26c3 3 3 9 0 12M58 26c-3 3-3 9 0 12" fill="none" />
      </svg>
    ),
  },
  {
    id: "solar",
    title: "Solar Panel & Autonomous Power",
    body: "An off-grid solar panel and a cold-weather LiFePO4 battery keep each pole running year-round on remote Danube embankments.",
    spec: "Off-grid · LiFePO4 · winter-rated",
    demo: "Demo kit on stage: powered over USB",
    icon: (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <path d="M10 40l8-20h28l8 20z" fill="none" />
        <path d="M14 30h36M22 20l-4 20M32 20v20M42 20l4 20M32 40v14M24 56h16" fill="none" />
        <circle className="hw-sun" cx="50" cy="10" r="4" />
      </svg>
    ),
  },
  {
    id: "gnss",
    title: "Galileo GNSS & Edge Compute",
    body: "Sub-millisecond timing (≤ 1 ms, target 100 µs) for acoustic TDoA. Anchor gateways add Galileo OSNMA authentication; telemetry is signed and low-power.",
    spec: "≤ 1 ms sync · OSNMA on anchors · HMAC-signed",
    demo: "Demo kit on stage: no GNSS receiver · laptop clock",
    icon: (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <rect x="16" y="24" width="32" height="28" rx="4" fill="none" />
        <path d="M22 24v-4M32 24v-4M42 24v-4M22 52v4M32 52v4M42 52v4M24 32h16v12H24z" fill="none" />
        <path className="hw-orbit" d="M8 14a30 10 -20 0 1 48 -6" fill="none" />
        <circle className="hw-sat" cx="54" cy="8" r="3" />
      </svg>
    ),
  },
];

/** Horizontal hardware showcase (no pricing, no budget talk). */
export function HardwareStrip() {
  const [ref, inView] = useInView<HTMLUListElement>(0.2);
  return (
    <ul ref={ref} className={`hw-strip ${inView ? "is-in" : ""}`}>
      {CARDS.map((c, i) => (
        <li key={c.id} className="hw-card" style={{ transitionDelay: `${i * 120}ms` }}>
          <div className="hw-head">
            <h3 className="hw-title">{c.title}</h3>
            <span className="hw-icon">{c.icon}</span>
          </div>
          <p className="hw-body">{c.body}</p>
          <span className="hw-spec mono">{c.spec}</span>
          <span className="hw-demo">
            <strong>Production design</strong> · {c.demo}
          </span>
        </li>
      ))}
    </ul>
  );
}
