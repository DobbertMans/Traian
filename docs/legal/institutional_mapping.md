# OrbWeaver Institutional, Legal and Procurement Mapping (Gate 2)

> **Owner:** `P5` (Denisa) · **Status:** Gate 2, 2026-11-29.
> **Not legal advice.** This is an engineering-side map of the Romanian and EU rules OrbWeaver has to fit, written for the pitch, the jury and a future pilot buyer. Every figure comes from `docs/research/` (read-only). **(estimate)** marks the research team's or our own reasoning; **(gap)** marks something the research could not verify.
> **Ground truth:** `docs/research/Urechea cercetare aprofundată.md` (section "Fezabilitate pentru primării, IGSU și operatori") and `docs/research/notes/fezabilitate_institutionala_legala.md` §1–§8.
> **Companion files:** `docs/legal/gdpr_dpia_outline.md` (GDPR), `docs/security/threat_model.md`, `docs/security/jury_qa.md`.

---

## 1. Position in one paragraph

OrbWeaver is an **information source for ISU/CJSU**, not an alert issuer. Romanian law already has a slot for it: Law 481/2004 art. 40 says ISU notifies the population "on the basis of information received from the population or from the structures that monitor risk sources". The decision to notify stays with IGSU/ISU (with MApN for air threats), the decision to warn stays with public administration, and RO-ALERT stays with DSU/IGSU under OUG 46/2019. A 30–60 node pilot fits under the **270,120 lei (excl. VAT, ~€54k)** direct-award ceiling, so a county council can buy it for ISU the way CJ Galați bought the SONIA siren unit. The EU co-funding route is **UCPM KAPP** (90 %, up to €1m), with a realistic 2027 round. Inside the Danube Delta, siting needs **ARBDD** compliance. Port operators have a reason, but no obligation, to buy under **Law 294/2024 (CER)**.

---

## 2. The warning chain and where OrbWeaver stops

### 2.1 Who does what (research §1)

| Step | Legal basis | Who decides | OrbWeaver's role |
| :--- | :--- | :--- | :--- |
| **Information** about a risk source | Law 481/2004 art. 40(1): input "de la populaţie sau de la structurile care monitorizează sursele de risc" | Monitoring structures (for air threats in practice: MApN, i.e. the National Military Command Centre and the Air Force Staff, SMFA) | **This is OrbWeaver's slot**: a sensor feed into ISU/CJSU dispatch and the MApN liaison officer. |
| **Notification** (*înștiințare*) | Law 481/2004 art. 40(1) | IGSU or the professional emergency services (ISU) | None. Humans at ISU decide. |
| **Warning** (*avertizare*) | Law 481/2004 art. 40(2): by central or local public administration "în baza înştiinţării primite de la structurile abilitate" | Central or local public administration | None. |
| **Alarm** (sirens, incl. "air attack") | Law 481/2004; detailed norms in OMAI 1259/2006, amended by OMAI 2/2020 | Public administration, on notice from the competent structures; county ISUs command the sirens | None. No siren interface exists in the codebase. |
| **RO-ALERT** | OUG 72/2017 (approval) and **OUG 46/2019** (operating conditions); procedure endorsed by DSU, approved by CNSU (now CNSSU) | DSU/IGSU, in practice on MApN's information ("MApN ne dă zona și noi dăm alertă", Raed Arafat, 13 Sep 2023) | None. `RO_ALERT` fails schema and Rust validation (`D-04`). |

Law 481/2004 was republished in Monitorul Oficial no. 192 of 7 Mar 2023; arts. 40–44 are titled "Înştiinţarea, avertizarea şi alarmarea".

### 2.2 How the law maps onto the code

| Legal constraint | Enforcement in the repo |
| :--- | :--- |
| OrbWeaver only informs; others notify, warn and alarm | Recipient enum restricted to `ISU_DISPATCH | CJSU | MAPN_LIAISON` in `contracts/schemas/` and Rust types; invalid fixture `alert_ro_alert_recipient.json` fails CI. |
| A human at the authority decides | `T3` only after `POST /api/alerts/{id}/decision` with `decision: "CONFIRM"`; invalid fixture `alert_t3_without_decision.json` fails CI. |
| Decision support must be explainable | No opaque fused score: f0, harmonic count, f0 stability / Doppler, node count, timestamps and provenance shown separately (`AGENTS.md` §4.3). |
| Accountability | Pseudonymous `operator_id` on every decision (threat model TM-12). |

### 2.3 Configurations to avoid
- **A town hall wiring a siren directly to OrbWeaver detections**, bypassing ISU. This skips the art. 40 chain and OMAI 1259/2006 and is the **highest-liability** configuration (estimate). Out of scope.
- **A public app or map of detections.** MApN publicly rebutted dimap.live and similar sites, saying they "nu au acces la date radar militare" and that real risks go only through official channels, with RO-ALERT issued by IGSU. A public OrbWeaver map would draw the same response. The console is internal (`D-10`).

### 2.4 Gaps
- Law 481/2004 arts. 41–44 and 21–31 (exact duties of councils, mayors and operators for alarm means) and OMAI 1259/2006 as amended were not read. **(gap)**
- The CNSU/CNSSU RO-ALERT operational procedure (approved 11 May 2022) is not public; no 2026 drone-specific change was found. **(gap)**
- The primary OUG 46/2019 PDF could not be fetched; it is summarised from secondary sources. **(gap)**

---

## 3. MApN: what is and is not realistic

- **No Romanian precedent** was found of MApN accepting third-party or civilian sensor feeds. Its public stance (the dimap.live rebuttal) is defensive.
- Realistic path (estimate): data goes to ISU/CJSU as decision support, with the MApN **liaison officer** as a console recipient. A one-way export to MApN (for example ASTERIX or a simple JSON feed over a protected channel) can be offered, but should not be expected within the hackathon horizon.
- A connection to classified Air Force C2 would need **ORNISS** accreditation and usually an integrator (estimate).
- Abroad, volunteer acoustic networks feed Ukraine's national C2, and Lithuania bought Sky Fortress as a state contract. Both are state pipelines, not municipal ones.
- The EU Action Plan on Drone and Counter-Drone Security (COM(2026) 81, 11 Feb 2026) focuses on the **civilian internal-security** dimension. That hook leads to MAI/IGSU and critical-infrastructure operators, not to MApN.

---

## 4. Procurement: the pilot fits under the direct-award ceiling

### 4.1 The ceiling
- **270,120 lei excluding VAT (~€54,024)** for goods and services; 900,400 lei excl. VAT (~€180,080) for works. Raised from 135,060 / 450,200 lei; in force since 2022. Legal basis: **Law 98/2016, art. 7(5)**.
- Caveat: a Ministry of Finance draft ordinance from autumn 2026 proposes to reset the thresholds; its figures and adoption status are unclear **(gap)**. Re-check before any offer.

### 4.2 Pilot sizing against the ceiling (estimate)

| Item | Research figure |
| :--- | :--- |
| Pilot size | 30–60 nodes, plus server, dashboard and one year of service |
| Per-node cost used for the pilot | €300–800 (all-in, with network share) |
| Pilot total | **~€30,000–60,000** → at or below the 270,120 lei ceiling |
| Realistic installed node | ≈ €215; 3-year TCO ≈ €493 (realistic tier) |

Two things the buyer needs: a **budget line** (a county-council decision or budget rectification) and **ISU's technical agreement**.

### 4.3 Who buys: CJ Tulcea for ISU Delta, on the CJ Galați model
- **Precedent, CJ Galați (7 Oct 2026):** the county council bought, from its own budget, a new **SONIA** central unit for notification, warning and alarm (~70,000 lei incl. VAT) and handed it to ISU Galați. It is the central node from which sirens in all Galați localities can be commanded, including for "pericol de atac aerian".
- **Precedent, Primăria Galați (Feb 2026):** a 267,720 lei (excl. VAT) siren maintenance contract (5 control units, 72 sirens), just under the ceiling.
- **Target buyer (estimate):** **Consiliul Județean Tulcea**, buying for **ISU Delta Tulcea**, which covers the Isaccea → Tulcea anchor corridor. CJ Galați for ISU Galați is the second candidate.
- No county council or town hall purchase of drone **detection** was found in 2026. Being first is both an opportunity and a barrier: no template, no budget line, no ISU procedure for third-party sensor input.

### 4.4 Above the ceiling
- Simplified procedure or open tender under Law 98/2016.
- **Innovation partnership** under Law 98/2016 (estimate: transposes art. 31 of Directive 2014/24). No Romanian municipal example found.
- Pre-commercial procurement (PCP), exempt from Law 98 as R&D services (estimate); rarely if ever used by Romanian municipalities.
- If the buyer is IGSU, MAI or MApN and the contract is security-related: defence and security procurement under **OUG 114/2011** and classification rules (estimate).
- Sectoral operators (ports, CNAB, Nuclearelectrica) buy under **Law 99/2016** or their own security exemptions (estimate).
- **Entry door for a startup:** market consultations and technical demonstrations. 2026 examples: CNAB (C-UAS for Otopeni and Băneasa, consultation Aug–Sep 2026, minimum 5 km detection range) and the Coast Guard (marine-drone detection, Black Sea demonstration, Jun 2026).

---

## 5. EU funding: UCPM KAPP, 2027 round

### 5.1 The call (research, UCPM-2026-KAPP-PVPP)

| Parameter | Value |
| :--- | :--- |
| EU contribution | **90 %**, maximum **€1,000,000** per project |
| Consortium | at least **3 beneficiaries from 3 eligible states**; at least **one civil-protection or disaster-risk-management public body** as beneficiary or associated partner |
| Eligible | for-profit companies and SMEs included |
| Duration | 24 months |
| Fitting priority | **Priority 2, "Early warning to early action"**: explicitly covers critical-infrastructure managers and AI/ML. Priority 3 covers institutional capacity, incl. AI tools. |
| 2026 round | €10.6m budget; opened 18 Feb 2026, **closed 19 May 2026** |
| 2027 round | **expected on a similar cycle (estimate)**. Whether the 2027 work programme repeats KAPP, and its dates, is a **(gap)**. |

### 5.2 Example consortium (estimate)
ISU Delta Tulcea or IGSU (civil-protection body) + a Moldovan or Bulgarian civil-protection partner + a university + the OrbWeaver SME. IGSU already leads Interreg NEXT RO–MD projects (FLOOD RESCUE, ~€1.66m to 2027) with Moldova's IGSU, which makes the partnership plausible.

### 5.3 Other routes (lower fit or later)
- Interreg NEXT RO–MD or Black Sea Basin, when a new call opens (none found for 2026).
- Calls under the EU counter-drone Action Plan COM(2026) 81: a **€250m** land and maritime border-surveillance call, a counter-drone deployment initiative for critical infrastructure, and the EU Counter-Drone Centre of Excellence (first testing edition on critical infrastructure), useful as a test-and-validation route.
- NATO DIANA (the 2027 call closed 3 Jul 2026) and EUDIS for the dual-use side.

### 5.4 Timeline reality
None of these routes pays out before **mid-to-late 2027** (estimate). The near-term money is a county-council or operator budget under the direct-award ceiling.

---

## 6. Critical-infrastructure operators: Law 294/2024 (CER)

| Point | Research finding |
| :--- | :--- |
| Transposition | **Law 294/2024 on the resilience of critical entities** transposes the CER Directive. |
| Identification | CNCPIC, with sectoral authorities, had to identify critical entities by **17 Jul 2026**. 11 sectors, incl. energy, transport, digital infrastructure, public administration and space. |
| Obligations | risk assessment, technical, security and organisational measures, resilience plan, liaison officer, incident notification; background checks possible. |
| Fines | only **10,000–30,000 lei** (5,000–10,000 lei for lesser failures). |
| Drone hook | COM(2026) 81 promised non-binding CER guidelines with drone-specific guidance (Q2 2026). |
| Related | NIS2: OUG 155/2024 approved by Law 124/2025, cross-referencing critical-entity rules. |

**Consequence for OrbWeaver (estimate):** CER gives Danube port operators a **motivation, not a mandate**. Operators usually want perimeter RF, radar and optics around one site, so OrbWeaver fits as a cheap **outer acoustic ring** around the ports of **Galați, Tulcea, Brăila and Sulina**. Research found **no** drone-detection tender from APDM Galați, AFDJ Galați, Transelectrica, Nuclearelectrica, OMV Petrom or Liberty Galați. Critical-entity designations are usually confidential, so a startup cannot easily verify its target list.

---

## 7. Siting: poles, siren masts and the Danube Delta (ARBDD)

### 7.1 Poles
- **Law 159/2016** gives pole-access rights only to **providers of public electronic-communications networks**, so a sensor operator does not benefit automatically and must negotiate a contract.
- Indicative rents: ANCOM Decision 156/2022, **2.05 lei/pole/month** (low voltage) and 3.51 lei (medium voltage); Rețele Electrice 2026 list, **6.55 lei/pole/month**.
- Routes (estimate): municipal lighting poles (needs a local council decision or agreement with the lighting concessionaire); a contract with the distributor (Rețele Electrice Dobrogea for Tulcea) plus electrical-safety approvals; or **existing siren masts** owned by the town hall or ISU, the strongest option because they already have power and civil-protection status.
- Small devices on existing poles generally need no building permit under Law 50/1991 **(estimate, unverified)**.

### 7.2 Danube Delta Biosphere Reserve (ARBDD)
- **Law 82/1993**: the reserve's management plan and regulation bind everyone who holds land or carries out activities in the reserve; ARBDD is a competent authority for development consents.
- Expect an **ARBDD aviz or acord** for any installation inside the reserve, especially in strictly protected or buffer zones (estimate). ARBDD may add bird-safety conditions.
- Mounting on **existing structures in localities** (Sulina, Chilia Veche, Periprava) is far easier than new masts in the wetland.
- The current Law 82/1993 text, the ARBDD regulation and the exact aviz procedure for small equipment were not read **(gap)**.

---

## 8. Radio

- LoRa EU868 (863–870 MHz) is **licence-exempt** under ANCOM Decision 311/2016 and interface specification RO-IR SRD-01 (incl. 869.4–869.65 MHz). Duty-cycle and ERP limits apply: 1 % on most sub-bands, **10 % on the P sub-band (869.4–869.65 MHz)** used for alerts and time beacons.
- Open ambiguity: a fragment of RO-IR 01 suggests 0.1 % for one category in 868–868.6 MHz, against the EU 1 %; the current PDF could not be read **(gap)**. Verify directly with ANCOM.
- Alarm-system bands (868.6–868.7 MHz at ≤ 1 %, ANCOM SRD-06) are worth checking as a dedicated alert channel (estimate).
- Placing devices on the market: RED 2014/53/EU conformity and CE marking; from 1 Aug 2025 the RED cybersecurity delegated act (EN 18031) for internet-connected radio devices **(author knowledge, not verified)**.

---

## 9. Other touchpoints and open checks

| Topic | Status |
| :--- | :--- |
| **GDPR** | Hardest constraint. See `docs/legal/gdpr_dpia_outline.md`: Saint-Étienne 2019 (CNIL), Antwerp 2025 (Belgian DPA 29/2025), Art. 6(1)(e) via Law 481/2004 art. 40, Art. 35 DPIA, Art. 36 ANSPDCP consultation, speech-reconstruction test (`D-20`). No ANSPDCP guidance on acoustic sensors was found. |
| **Liability** | No Romanian case law found. Contract as a "decision-support information service" with stated detection probability and false-alarm rate, an availability SLA, and no warranty of detection; the authority alerts under its own mandate. Product liability (Law 240/2004; EU Product Liability Directive 2024/2853, covers software, transposition due Dec 2026); professional indemnity insurance advisable; Civil Code arts. 1349, 1357 for authorities (estimates). |
| **Law 333/2003** (guarding of objectives; security-system installers licensed by the Police) | Whether OrbWeaver counts as a "security system" if an operator buys it was **not verified (gap)**. Check before any operator sale. |
| **Training data licences** | DroneAudioDataset forbids military, defence, security or surveillance use; ESC-50 is CC BY-NC 3.0. A pilot needs team recordings or licensed libraries (`AGENTS.md` §4.4). |

---

## 10. What this means for the pitch

Say:
- «OrbWeaver e un flux de sprijin decizional pentru ISU/CJSU. Decizia RO-ALERT rămâne la IGSU și MApN.»
- «Un pilot de 30–60 de noduri încape sub pragul de achiziție directă de 270.120 lei fără TVA, ca centrala SONIA cumpărată de CJ Galați pentru ISU.»
- «Pentru extindere, ținta e apelul european UCPM KAPP: 90 % finanțare, până la 1 milion de euro, cu ISU ca partener de protecție civilă.»
- «În Deltă montăm pe structuri existente din localități, cu avizul ARBDD.»

Do not say: anything in `AGENTS.md` §4.8, in particular forbidden claim #7 (the RO-ALERT one). Do not promise MApN integration, and do not quote a funding date for KAPP 2027 as certain.

---

## 11. Sources

All from `docs/research/` (read-only):
- `Urechea cercetare aprofundată.md`: section "Fezabilitate pentru primării, IGSU și operatori" (Law 481/2004 art. 40, OUG 46/2019, dimap.live, SONIA, 270,120 lei, KAPP, Law 294/2024, GDPR, Law 159/2016, ARBDD), cost table, ANCOM tariffs.
- `notes/fezabilitate_institutionala_legala.md`: §1 roles (Law 481/2004, OUG 72/2017, OUG 46/2019, OMAI 1259/2006, Arafat, SONIA); §2 MApN; §3 procurement (Law 98/2016 art. 7(5), OUG 114/2011, CNAB, Coast Guard); §4 funding (UCPM KAPP, Interreg, COM(2026) 81, DIANA); §5 CER (Law 294/2024, DLA Piper Jul 2026); §6 GDPR, ANCOM, Law 159/2016, ARBDD (Law 82/1993); §7 liability; §8 precedents.
- Repository: `DECISIONS.md` `D-04`, `D-10`, `D-11`, `D-20`; `contracts/schemas/` (recipient enum, T3 decision).
