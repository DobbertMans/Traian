# OrbWeaver GDPR & DPIA Outline (Gate 2)

> **Owner:** `P5` (Denisa) · **Status:** Gate 2 outline, 2026-11-29 (Gate 1 draft 2026-11-28).
> **Not legal advice.** This is an engineering-side outline of the Data Protection Impact Assessment (DPIA, Art. 35 GDPR) a future controller would complete before any field deployment. Statements marked **(estimate)** are the team's reasoning, not verified legal positions.
> **Ground truth:** `docs/research/notes/fezabilitate_institutionala_legala.md` §1, §6–§8 (read-only).

---

## 1. Why a DPIA is needed

OrbWeaver places always-on microphones in public space. Even with no recording, EU regulators treat public-space sound capture as personal-data processing:

- It is **systematic monitoring of a publicly accessible area**, one of the cases where Art. 35(3)(c) GDPR requires a DPIA.
- Voice is personal data, and voice samples can be biometric data (Art. 4(14)).
- No ANSPDCP (Romanian DPA) guidance on acoustic sensors was found, so the EU precedents below are the reference.

## 2. EU precedents and how OrbWeaver responds

### 2.1 Saint-Étienne, France (2019): CNIL warning, project dropped
- About 50 sensors were planned to detect "abnormal" sounds (breaking glass, screeching tyres).
- CNIL's letter of 25 Oct 2019: without a specific legal framework, capturing and analysing sound in public space breaches data-protection rules; a voice is personal data.
- The city said sensors would not record or transmit sound. It still dropped the project on 29 Oct 2019 and asked for legislation.

### 2.2 Antwerp, Belgium (2025): Belgian DPA decision 29/2025 (18 Feb 2025)
- Noise sensors in the student district (installed 2022) recorded continuously.
- Findings: voice samples are biometric data under Art. 4(14); raw audio may reveal Art. 9 special-category data.
- The Art. 6(1)(e) public-interest basis **failed** because high-quality audio with comprehensible conversations went beyond what was necessary. The Art. 9(2)(g) argument was rejected.
- The city had promised not to record conversations; analysis showed it did. Deletion was ordered and a reprimand issued.

### 2.3 Lessons → design response

| What went wrong in the precedents | OrbWeaver design response |
| :--- | :--- |
| No legal basis specific to the purpose | Life-safety purpose under civil-protection law (Law 481/2004 art. 40), with ISU or the county council as controller (§4). |
| Security or nuisance purpose, not life-safety | Single purpose: early detection of low-flying attack drones for civil protection. No crime, noise or behaviour monitoring. |
| Hardware could capture comprehensible speech | FFT on the node. In production only a signed message of ≤ 16 payload bytes (features, timing, status) leaves it; the 512-bin spectrum (~7.8 Hz/bin, 0–4 kHz) is shown only on the prototype console (`D-27`). No raw audio in any DTO (schemas reject `raw_audio`). |
| Promises were not verifiable | Firmware that **cannot** store or transmit audio, with an auditable, signed build (§7, threat model TM-13). |
| Regulators judged what the hardware *could* do | DPIA includes a speech-reconstruction test on the transmitted stream (§6.2). |

On-device processing is a strong mitigation but does **not** by itself take OrbWeaver outside the GDPR: the device still captures audio in public space. Hence this DPIA.

## 3. Description of the processing (Art. 35(7)(a))

### 3.1 Purpose
Detect and localise low-flying piston-engine attack drones (Shahed-136 / Geran-2 class) and give tiered decision support (`T0`–`T3`) to ISU/CJSU dispatch and the MApN liaison officer.

### 3.2 Data inventory

| Data item (contract) | Content | Personal data? | Retention (proposal) |
| :--- | :--- | :--- | :--- |
| Raw microphone samples (node RAM only) | 8 kHz audio, ~0.25 s FFT window | **Yes, potentially** (voice) | Overwritten in a ring buffer; never stored or transmitted in production. |
| `spectrum_frame` | 512 decimated magnitude bins, noise floor, threshold. **Prototype console only**; it does not fit the ≤ 16-byte production uplink (`D-27`). | Unlikely after minimisation, pending §6.2 test | In memory for live display; not persisted by default. |
| `signed_node_message` (production uplink) | ≤ 16 B payload (node ID, event ID, onset time, dominant frequency, level, status) + 8 B HMAC | No (aircraft features, device status) | As `detection_event`. |
| `classification`, `detection_event`, `track` | `CLEAR / GROUND_TRAFFIC / DRONE`, f0, harmonic count, TDoA estimates | No (aircraft features) | Incident record, per controller policy (TBD). |
| `node_status`, `env_reading` | Battery, tamper flags, temperature/RH/pressure, link status | No | Operational logs, e.g. 90 days **(estimate)**. |
| `security_event` | Tamper, mute, jamming, signature/replay rejections | No | Security log, per controller policy. |
| `alert` + operator decision | Tier, recipients, pseudonymous `operator_id`, note | **Yes** (operator, pseudonymised) | Audit trail, per ISU records policy. |

### 3.3 What is never processed
- No raw audio leaves a production node; the backend never persists audio by default.
- No PII about residents, no voice content, no identification of people.
- No public map of sensor locations (OPSEC, `D-10`).

### 3.4 Demo-specific note (honest scope)
In the hackathon prototype, the Grove kit streams 8-bit audio over USB to the laptop, where the Rust backend runs the FFT. The demo "node" is therefore kit + laptop. Raw samples exist only in laptop RAM, are never written to disk, and are never sent on `/ws/live`. Demo audio is team-recorded lab clips played through a speaker, not recordings of the public.

## 4. Roles and legal basis

### 4.1 Roles (proposal)
- **Controller:** the public authority that deploys the network: ISU (e.g. ISU Delta Tulcea) or a county council acting for ISU **(estimate; to be agreed)**.
- **Processor:** the OrbWeaver operator/vendor, under an Art. 28 contract.
- **Recipients:** only `ISU_DISPATCH`, `CJSU`, `MAPN_LIAISON` (enforced in schema and Rust types, `D-04`).

### 4.2 Lawful basis: Art. 6(1)(e) GDPR (public task)
Grounded in **Law 481/2004 on civil protection, art. 40** (republished MO 192, 7 Mar 2023):
- **Art. 40(1):** notification (*înștiințare*) is done by IGSU or the professional emergency services, based on information from the population or from **structures that monitor risk sources**. A civil sensor network fits as such an information source to ISU.
- **Art. 40(2):** warning (*avertizare*) of the population is done by central or local public administration, through specific warning means, on notification from the authorised structures.

OrbWeaver is the information source. It is **not** the notifier, warner or alarm issuer.

### 4.3 Special categories: Art. 9
OrbWeaver aims to process **no** Art. 9 data: no voice content, no biometric templates. Antwerp shows that Art. 9(2)(g) is a weak fallback, so the design relies on not capturing such data at all, verified by §6.2.

## 5. Romanian institutional framing

| Instrument | What it says (from research) | OrbWeaver consequence |
| :--- | :--- | :--- |
| **Law 481/2004 art. 40** | Notification by IGSU/ISU on information from risk-monitoring structures; warning by public administration. | OrbWeaver feeds ISU/CJSU dispatch; humans decide. |
| **OUG 46/2019** (RO-ALERT; system approved by OUG 72/2017) | Messages are entered under a procedure endorsed by DSU and approved by CNSU (now CNSSU). For drones, MApN informs and IGSU issues the alert. | OrbWeaver never sends, automates or simulates RO-ALERT. `RO_ALERT` fails validation. |
| **OMAI 1259/2006** (amended by OMAI 2/2020) | Detailed norms for notification, warning, pre-alarm and alarm (sirens). | No siren interface. Municipal sirens stay under ISU command. |
| MApN public stance (dimap.live rebuttal) | Real air risks are communicated only through official channels. | Internal console only; no public tracker. |

Liability follows the same split: OrbWeaver is a decision-support information service with stated detection and false-alarm rates and no warranty of detection; the authority issues any alert under its own mandate. A municipality wiring a siren directly to OrbWeaver detections without ISU would be the highest-risk configuration and is out of scope **(estimate)**.

## 6. Necessity, proportionality and minimisation (Art. 35(7)(b))

### 6.1 Measures
- Single purpose (§3.1); no secondary uses (noise enforcement, crime, crowd monitoring).
- Spectral resolution and band limited to what drone detection needs (0–4 kHz, 512 bins).
- Siting away from homes where possible; preference for existing siren masts and municipal poles.
- Public signage and an information notice (Art. 13/14) at controller level.
- Pseudonymous operator IDs in `T3` decisions.
- Default-off for any audio storage; no "send a snippet for human review" feature, since it would break the minimisation argument.

### 6.2 Required test: can speech be reconstructed?
Magnitude-only spectra at high frame rates can sometimes be partially inverted to audio (phase-reconstruction methods such as Griffin–Lim) **(estimate)**. Before field use, the DPIA must include a documented test:
1. Feed team-recorded speech (consenting team members only) through the production pipeline.
2. Attempt reconstruction from the transmitted `spectrum_frame` stream.
3. Score intelligibility (listener test or an objective metric).
4. If intelligible: lower frame rate, coarsen bins, or send features only, and re-test.

## 7. Risks to rights and freedoms and mitigations (Art. 35(7)(c)–(d))

| Risk | Likelihood / severity (initial) | Mitigation | Residual |
| :--- | :--- | :--- | :--- |
| Capture of private conversations | Medium / high | On-node FFT, no raw audio in DTOs, §6.2 test | Low after test |
| Function creep (noise or crime monitoring) | Medium / high | Purpose limitation in contract and DPIA; single-purpose firmware | Low–medium |
| Chilling effect near nodes | Low / medium | Signage, public information on what is not captured | Low |
| Breach of operator data | Low / medium | Pseudonymous IDs, internal network, access control | Low |
| Firmware modified to record | Low / high | Signed, auditable builds; hardware cannot store audio | Low–medium |
| Sensor map leak (OPSEC, indirect harm to residents) | Medium / high | No public map; restricted access | Low |

If residual risk stays high after mitigation, the controller must do **prior consultation with ANSPDCP under Art. 36**.

## 8. Other regulatory touchpoints (full detail in `institutional_mapping.md`)
- **Radio:** LoRa EU868 is licence-exempt under ANCOM Decision 311/2016 and RO-IR SRD-01; duty-cycle and ERP limits apply.
- **Poles:** Law 159/2016 access rights belong to public electronic-communications providers, so a sensor operator needs a contract; siren masts are the strongest option.
- **Danube Delta:** Law 82/1993 binds activities in the reserve to the ARBDD management plan; expect an ARBDD *aviz* **(estimate)**.
- **Critical entities:** Law 294/2024 (CER transposition) gives operators a reason to assess drone risk.
- **Product rules:** RED 2014/53/EU, EN 18031 cybersecurity, and the EU Product Liability Directive 2024/2853 **(estimates, not verified this session)**.

## 9. Open items for Gate 2
1. `[P5]` `docs/legal/institutional_mapping.md`: **done** (Gate 2).
2. `[P5]` Romanian privacy copy in `content/security/security.json`: **done** (step `sec-privacy-by-design`, diagram `diag-privacy-pipeline`, v0.3.0).
3. `[P2]` Confirm the backend writes no audio to disk in any `--source` mode, and log that in `DECISIONS.md`.
4. Controller identity and retention periods: needs ISU input (outside hackathon scope).

## 10. Sources
From `docs/research/notes/fezabilitate_institutionala_legala.md` (read-only):
- CNIL / Saint-Étienne: Seban & Associés (21 Nov 2019); Maire-info; Banque des Territoires.
- Belgian DPA decision 29/2025: PwC Legal Belgium; Cybernews; decision copy.
- Law 481/2004 art. 40: legeaz.net consolidated text.
- OUG 46/2019: ANCOM copy (primary PDF not fetched in research; summarised from secondary sources).
- ANCOM Decision 311/2016, RO-IR SRD-01; Law 159/2016; Law 82/1993; Law 294/2024 (DLA Piper, Jul 2026).
