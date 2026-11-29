import type { EnvReading } from "../../../contracts/ts";
import { EN_LABELS } from "../labels";

interface EnvCardProps {
  reading: EnvReading;
}

export function EnvCard({ reading }: EnvCardProps) {
  return (
    <section className="audit-block" aria-label="Environment and acoustic propagation">
      <h4>Acoustic propagation & environment</h4>
      <div className="metrics-grid">
        <div className="metric-box">
          <span className="metric-label">Estimated range</span>
          <strong className="metric-value">{reading.est_range_km.toFixed(1)} km</strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">Speed of sound c(T, RH)</span>
          <strong className="metric-value">{reading.speed_of_sound_mps.toFixed(1)} m/s</strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">Temperature / RH</span>
          <strong className="metric-value">
            {reading.temp_c.toFixed(1)} °C · {reading.rh_pct.toFixed(0)}%
          </strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">Pressure / condition</span>
          <strong className="metric-value">
            {reading.pressure_hpa ? `${reading.pressure_hpa.toFixed(0)} hPa` : "—"} · {reading.condition}
          </strong>
        </div>
      </div>
      <p className="fine">
        {EN_LABELS.range} · [{reading.provenance}] · {EN_LABELS.second_node}
      </p>
    </section>
  );
}
