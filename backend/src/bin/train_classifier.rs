//! Train the lab nearest-centroid classifier from P3's session-split clip feature CSV.
//!
//! ```text
//! cargo run -p orbweaver-backend --bin train_classifier -- \
//!     --csv audio_lab/features.csv --out backend/models/lab_centroid.json
//! ```
//!
//! CSV header (one row per team-recorded clip, features from `audio_lab/feature_extractor.py`):
//! `clip_id,session,label,f0_hz,harmonic_count,harmonicity,spectral_flatness,f0_stability_hz,band_ratio`
//! (`label` ∈ CLEAR | GROUND_TRAFFIC | DRONE; empty `f0_hz` = no fundamental).
//!
//! Evaluation is **leave-one-session-out**: clips from a recording session are never in both train
//! and test. The confusion matrix is printed and stored in the model JSON (honesty: lab only).

use std::collections::BTreeSet;
use std::path::PathBuf;

use clap::Parser;
use orbweaver_backend::classifier::{feature_vector, CentroidModel, FEATURE_NAMES};
use orbweaver_contracts::{ClassificationFeatures, ClassificationLabel};

#[derive(Parser)]
#[command(about = "Train the OrbWeaver lab classifier (session-split, lab_only)")]
struct Args {
    #[arg(long)]
    csv: PathBuf,
    #[arg(long)]
    out: PathBuf,
    #[arg(long, default_value = "lab-centroid-v1")]
    model_version: String,
}

const LABELS: [ClassificationLabel; 3] = [
    ClassificationLabel::Clear,
    ClassificationLabel::GroundTraffic,
    ClassificationLabel::Drone,
];

struct Row {
    session: String,
    label: ClassificationLabel,
    x: [f64; 6],
}

fn label_index(l: ClassificationLabel) -> usize {
    LABELS.iter().position(|&x| x == l).expect("known label")
}

fn parse(csv: &str) -> Result<Vec<Row>, String> {
    let mut lines = csv.lines().filter(|l| !l.trim().is_empty());
    let header: Vec<&str> = lines
        .next()
        .ok_or("empty CSV")?
        .split(',')
        .map(str::trim)
        .collect();
    let col = |name: &str| {
        header
            .iter()
            .position(|h| *h == name)
            .ok_or(format!("missing column {name}"))
    };
    // P3's `features_session_split.csv` names it `session_id`.
    let ci_session = col("session").or_else(|_| col("session_id"))?;
    let ci_label = col("label")?;
    let ci: Vec<usize> = FEATURE_NAMES
        .iter()
        .map(|n| col(n))
        .collect::<Result<_, _>>()?;
    lines
        .enumerate()
        .map(|(i, line)| {
            let cells: Vec<&str> = line.split(',').map(str::trim).collect();
            let num = |j: usize| -> Result<f64, String> {
                cells
                    .get(ci[j])
                    .ok_or(format!("row {}: short row", i + 2))?
                    .parse::<f64>()
                    .map_err(|e| format!("row {}: {}: {e}", i + 2, FEATURE_NAMES[j]))
            };
            let label: ClassificationLabel =
                serde_json::from_value(serde_json::Value::String(cells[ci_label].to_string()))
                    .map_err(|_| format!("row {}: bad label {}", i + 2, cells[ci_label]))?;
            let f0 = cells.get(ci[0]).filter(|s| !s.is_empty() && **s != "None");
            let features = ClassificationFeatures {
                f0_hz: f0
                    .map(|s| s.parse())
                    .transpose()
                    .map_err(|e| format!("row {}: f0: {e}", i + 2))?,
                harmonic_count: num(1)? as u32,
                harmonicity: num(2)?,
                spectral_flatness: num(3)?,
                f0_stability_hz: num(4)?,
                band_ratio: num(5)?,
            };
            Ok(Row {
                session: cells[ci_session].to_string(),
                label,
                x: feature_vector(&features),
            })
        })
        .collect()
}

fn fit(rows: &[&Row], version: &str) -> Option<CentroidModel> {
    if rows.is_empty() {
        return None;
    }
    let n = rows.len() as f64;
    let mean: Vec<f64> = (0..6)
        .map(|i| rows.iter().map(|r| r.x[i]).sum::<f64>() / n)
        .collect();
    let std: Vec<f64> = (0..6)
        .map(|i| {
            let var = rows.iter().map(|r| (r.x[i] - mean[i]).powi(2)).sum::<f64>() / n;
            var.sqrt().max(1e-6)
        })
        .collect();
    let centroids = LABELS
        .iter()
        .filter_map(|&l| {
            let members: Vec<&&Row> = rows.iter().filter(|r| r.label == l).collect();
            (!members.is_empty()).then(|| {
                let c = (0..6)
                    .map(|i| {
                        members
                            .iter()
                            .map(|r| (r.x[i] - mean[i]) / std[i])
                            .sum::<f64>()
                            / members.len() as f64
                    })
                    .collect();
                (l, c)
            })
        })
        .collect();
    Some(CentroidModel {
        model_version: version.to_string(),
        features: FEATURE_NAMES.iter().map(|s| s.to_string()).collect(),
        mean,
        std,
        centroids,
        confusion_matrix: [[0; 3]; 3],
        sessions: Vec::new(),
        n_clips: rows.len(),
    })
}

fn row_features(r: &Row) -> ClassificationFeatures {
    // Inverse of feature_vector for prediction through the public API.
    ClassificationFeatures {
        f0_hz: (r.x[0] > 0.0).then_some(r.x[0]),
        harmonic_count: r.x[1] as u32,
        harmonicity: r.x[2],
        spectral_flatness: r.x[3],
        f0_stability_hz: r.x[4],
        band_ratio: 10f64.powf(r.x[5]),
    }
}

fn main() -> Result<(), String> {
    let args = Args::parse();
    let rows = parse(&std::fs::read_to_string(&args.csv).map_err(|e| e.to_string())?)?;
    let sessions: BTreeSet<String> = rows.iter().map(|r| r.session.clone()).collect();
    if sessions.len() < 2 {
        return Err("need ≥ 2 recording sessions for a session-split evaluation".to_string());
    }

    let mut cm = [[0u32; 3]; 3];
    for held_out in &sessions {
        let train: Vec<&Row> = rows.iter().filter(|r| &r.session != held_out).collect();
        let Some(model) = fit(&train, &args.model_version) else {
            continue;
        };
        for r in rows.iter().filter(|r| &r.session == held_out) {
            let (pred, _) = model.predict(&row_features(r));
            cm[label_index(r.label)][label_index(pred)] += 1;
        }
    }

    let all: Vec<&Row> = rows.iter().collect();
    let mut model = fit(&all, &args.model_version).expect("non-empty");
    model.confusion_matrix = cm;
    model.sessions = sessions.into_iter().collect();

    println!("Leave-one-session-out confusion matrix (rows = true, cols = predicted)");
    println!("{:>16} {:>8} {:>8} {:>8}", "", "CLEAR", "GROUND", "DRONE");
    for (i, name) in ["CLEAR", "GROUND_TRAFFIC", "DRONE"].iter().enumerate() {
        println!("{name:>16} {:>8} {:>8} {:>8}", cm[i][0], cm[i][1], cm[i][2]);
    }
    let correct: u32 = (0..3).map(|i| cm[i][i]).sum();
    let total: u32 = cm.iter().flatten().sum();
    println!(
        "Session-split accuracy: {correct}/{total} — lab only, team-recorded clips, not field-validated."
    );

    if let Some(dir) = args.out.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    std::fs::write(
        &args.out,
        serde_json::to_string_pretty(&model).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    println!("Wrote {}", args.out.display());
    Ok(())
}
