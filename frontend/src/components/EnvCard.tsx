import type { EnvReading } from "../../../contracts/ts";
import { HONESTY_LABELS } from "../../../contracts/ts";
import { HonestyBadge } from "./HonestyBadge";

interface EnvCardProps {
  reading: EnvReading;
}

export function EnvCard({ reading }: EnvCardProps) {
  return (
    <section className="card" aria-label="Mediu și propagare acustică">
      <div className="card-header">
        <h3 style={{ margin: 0 }}>Propagare acustică & mediu</h3>
        <HonestyBadge
          provenance={reading.provenance}
          label={reading.ui_label ?? HONESTY_LABELS.range}
        />
      </div>

      <div className="metrics-grid">
        <div className="metric-box">
          <span className="metric-label">Rază estimată</span>
          <strong className="metric-value">{reading.est_range_km.toFixed(1)} km</strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">Viteză sunet c(T, RH)</span>
          <strong className="metric-value">{reading.speed_of_sound_mps.toFixed(1)} m/s</strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">Temperatură / RH</span>
          <strong className="metric-value">
            {reading.temp_c.toFixed(1)} °C · {reading.rh_pct.toFixed(0)}%
          </strong>
        </div>
        <div className="metric-box">
          <span className="metric-label">Presiune / Condiție</span>
          <strong className="metric-value">
            {reading.pressure_hpa ? `${reading.pressure_hpa.toFixed(0)} hPa` : "—"} ·{" "}
            {reading.condition}
          </strong>
        </div>
      </div>

      <p className="honesty-note">
        Nivel sursă presupus: {reading.assumed_source_level_db.toFixed(0)} dB @ 1 m ·{" "}
        {HONESTY_LABELS.second_node}
      </p>
    </section>
  );
}
