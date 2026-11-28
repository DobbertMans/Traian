# OrbWeaver Jury Q&A: Security, Space Resilience and GDPR (Gate 2)

> **Owner:** `P5` (Denisa) · **Status:** Gate 2, 2026-11-29 · **For:** whoever answers jury questions (`P6` Ionuț leads the pitch; `P5` backs up security/legal).
> **Rules:** every answer stays inside `AGENTS.md` §4.8 (Forbidden Claims). Figures come from `docs/research/` or from merged decisions (`D-17`, `D-18`, `D-25`). **(estimate)** marks the team's own reasoning.
> **Format:** each question has a **30-second Romanian answer** you can say out loud, then the English detail and evidence in case the jury pushes.

---

## Answering rules (read once)

1. **Say the limit first, then the mitigation.** Juries trust a team that names its weak spot.
2. **Separate demo from production.** In the demo, LoRa, GNSS/PPS and the second node are simulated (`HYPOTHETICAL`). The cryptography, tamper sensors and FFT are real.
3. **Never** use any of the eight phrasings in `AGENTS.md` §4.8, even to deny them. Use the "say instead" wording given there.
4. If you do not know: «Nu avem încă o măsurătoare pentru asta; e prima campanie de teren după hackathon.»

---

## A. Radio and physical attacks

### Q1. A Russian EW drone or a cheap SDR does reactive jamming on EU868. Your network goes deaf. What then?

**Răspuns (RO, 30 s):** «Bruiajul radio nu ne face orbi, ne face muți, iar muțenia e ea însăși o alarmă. Senzorul acustic e pasiv: nu emite nimic, deci nu poate fi găsit sau bruiat ca un radar. Dacă legătura cade, consola ridică «zonă mută» în două secunde și dispecerul vede exact zona afectată. Avem mai multe gateway-uri înalte în stea, nu o plasă fragilă. O zonă care tace brusc în timpul unui raid e o informație utilă pentru ISU.»

**Detail:**
- A reactive jammer can block LoRa uplinks locally. We do not claim otherwise. The honest residual risk is **High** during a determined local jam (threat model TM-01): alerts are delayed, but the outage is **visible**, not silent.
- Detection: no valid frame for ≥ 2 s → `ZONE_MUTE` (`D-18`), shown live in the demo by unplugging USB.
- Mitigations: star topology with 1–2 high gateways per cluster (water towers, church towers, ISU masts), several gateways in reach of each node, low SF (SF7–SF9) on the 10 % P sub-band (869.4–869.65 MHz) to keep airtime short, and Kinéis for health/tamper telemetry from isolated nodes.
- Radio horizon (research, own calc): a 2 m antenna sees a jammer only within ~29 km, so jamming from Crimea does not reach ground nodes. The real threat is **local** (airborne EW, a vessel, or an emitter across the Danube at Reni/Izmail, 1–10 km away).
- NATO JALLC (Jan 2026): acoustic networks are passive, hard to detect or jam, and degrade gracefully as nodes are lost.

### Q2. I steal a node from a pole and dump its flash. Do I now own your whole network?

**Răspuns (RO):** «Nu. Fiecare nod are cheia lui, derivată dintr-o cheie-mamă care stă doar pe server și nu ajunge niciodată pe nod. Dacă furi un nod, poți falsifica doar acel nod, iar el s-a semnalat deja: accelerometrul a detectat smulgerea și apoi legătura a căzut. Revocăm cheia lui și îl scoatem din corelare.»

**Detail:**
- `D-17`: node key = `HMAC(master, "orbweaver/node-key/v1" ‖ node_id)`. HMAC is one-way, so a node key does not reveal the master or any other node's key. In production the node is provisioned with **only its own derived key** (`D-26`).
- The tamper path fires first (`D-18`): a jolt `> 350 mg` above the accelerometer baseline (one event per tap, 3 s hold-off), the A6 light sensor for an opened box, then `ZONE_MUTE` once the node is off the pole.
- Production plans (estimates): MCU flash readout protection or secure key storage, key revocation, `NODE_EXCLUDED` from TDoA. Prefer siren masts or municipal poles to isolated masts. 10–15 % annual hardware loss (theft, lightning, water) is already in the cost model.
- Even with a stolen key, one node cannot push a tier above `T1`: `T2` needs 2–3 nodes with a consistent airborne track, and `T3` needs a human.

### Q3. I record a valid "drone detected" message and replay it at 3 a.m. Or I just forge one.

**Răspuns (RO):** «Ambele sunt respinse, și o arătăm live. Un mesaj falsificat pică la semnătură. Un mesaj reluat are semnătură validă, dar contorul lui e vechi, deci serverul îl refuză. Verificăm întâi semnătura și abia apoi contorul, așa că un atacator nu poate nici măcar să ne strice contoarele cu mesaje false.»

**Detail:**
- MAC = HMAC-SHA256, truncated to 8 bytes, over `node_id ‖ 0x00 ‖ frame_counter (u32 LE) ‖ payload`, constant-time verify (`D-17`). The payload cannot be moved to another node or counter.
- Counter must strictly increase per node, and it is checked **after** the MAC, so forgeries cannot burn counters.
- In the demo, `FORGED_MESSAGE` and `REPLAY` from `/api/demo/inject` go through the **real** verifier. Only the radio transport is simulated.
- Honest gap (threat model TM-03): counters are in memory. Production must persist them across backend restarts.

### Q4. I put a speaker on a roof and play a Shahed recording. You just raised a false alarm, right?

**Răspuns (RO):** «Un difuzor stă pe loc. O dronă reală trece prin mai multe noduri, în linie dreaptă, cu 40–55 m/s, iar tot pieptenele de armonici coboară prin Doppler. Un singur nod nu poate urca peste T1. Pentru T2 ne trebuie două-trei noduri cu o traiectorie aeriană consistentă, iar T3 îl decide doar un om.»

**Detail:**
- Tier rules (research): `T0` single node, log only; `T1` persistent on one node, ISU dashboard; `T2` 2–3 nodes with a consistent airborne track and no ADS-B/AIS match, then a human is notified; `T3` human confirmation (`POST /api/alerts/{id}/decision` with `CONFIRM`).
- Real discriminators, not "harmonics or not": f0 stability over minutes, the whole comb shifting by Doppler in the same ratio, multi-node track speed (30–70 m/s check), and Copernicus water/road masks.
- NATO JALLC flags decoys as a real weakness of acoustic networks. We say it openly. The classifier is `lab_only: true`: laboratory separation of team-recorded clips, unvalidated in the field.
- False-alarm arithmetic we put on the table ourselves: 1 % false positives per 1 s window = 36 false alarms per node per hour. Hence persistence, multi-node confirmation and a human.

---

## B. Space segment: Galileo, OSNMA, timing, Kinéis

### Q5. Galileo OSNMA is the EU's anti-spoofing service. Why is it only on a few gateways and not on every node?

**Răspuns (RO):** «Din motive de cost și pentru că nodul nu are nevoie de el. Un receptor cu OSNMA confirmat costă mai mult decât toată electronica unui nod. Îl punem pe gateway-urile ancoră, care dau timpul întregului cluster, și verificăm nodurile obișnuite încrucișat cu ele. În demo, verificarea OSNMA rulează pe vectori de test publici, nu pe kit, și o spunem pe ecran.»

**Detail:**
- Research: the u-blox NEO-F10T (OSNMA confirmed) costs €137 one-off at DigiKey EU or $86.98 at 500+, with a 20-week lead time. The whole node electronics core is ~$27–30 at volume. The cheap MAX-M10S has **no confirmed** OSNMA support; Quectel LC29H(AA) information is contradictory and unpriced. Hence `D-08`: OSNMA on gateways / anchor nodes only.
- Anchor gateways in the fixtures: `N01`, `N04`, `N07`, `N10`.
- Demo (`D-25`): `GET /api/osnma/demo` verifies a committed public Galmon / ICD test vector (TESLA key chain + I/NAV MAC) and returns `nav_data_authenticated` and `timestamps_authenticated`. The kit has no GNSS receiver, and the UI says so.

### Q6. So what does OSNMA actually protect against? And when the Russians jam GNSS, how do your nodes keep time?

**Răspuns (RO):** «OSNMA autentifică datele de navigație și marcajele de timp și semnalează falsificarea grosieră. Nu oprește bruiajul și nici reluarea semnalului, așa-numitul meaconing. De aceea reziliența noastră nu stă în OSNMA. Acustica are nevoie de cel mult o milisecundă între noduri, iar Galileo ne dă de zeci de mii de ori mai mult. Marja asta ne lasă să trecem prin bruiaj pe un oscilator ieftin și pe balize de timp LoRa de la gateway.»

**Detail:**
- What OSNMA is (research, GSC FAQ, EUSPA): an initial service since 24 Jul 2025 that authenticates Galileo I/NAV navigation and timing data (ADKD 0/12/4), not the ranging signal. GSC says it "does not protect against jamming". Meaconing and receiver-time manipulation have passed OSNMA checks (arXiv 2501.09246). The frozen contract encodes this: `protects_against_jamming: false`, `protects_against_meaconing: false` (`D-25`).
- Timing need: ≤ 1 ms between nodes, target 100 µs. A €10 M10 module gives 30 ns RMS PPS, ~30,000× better than needed. Monte Carlo (research): 1 ms of clock error adds 0.35 m in the network centre, 2–4 orders of magnitude below wind and sound-speed errors.
- Holdover: a 1 ppm TCXO drifts 1 ms in ~17 min; disciplined to 0.1 ppm, ~2.8 h. LoRa time beacons or reference broadcast from the gateway hold the rest (literature ~15 µs). The gateway, with a better oscillator or wired backhaul, becomes the cluster's time anchor.
- Spoofing that hits all nodes the same way is common-mode and barely changes time **differences** (TDoA). A fixed node that "moves" is flagged (`GNSS_ANOMALY`).
- Bonus: nodes log AGC and C/N0, so the network doubles as a ground-level GNSS interference monitor for Tulcea and Galați. Research found **no** published ground-level timing-outage data for the area, only aircraft, ships and a balloon (Spire: ≥ 10 % of aircraft without valid position at Tulcea–Babadag on 8 Oct 2024).

### Q7. Why not send the drone alert over the Kinéis satellite when LoRa is jammed?

**Răspuns (RO):** «Pentru că ar ajunge prea târziu. Kinéis livrează de obicei în câteva minute, cu un maxim de circa 15 minute, și duce doar 19 octeți. Un Shahed traversează zona de detecție a unui nod în unu-două minute. Folosim Kinéis pentru ce face bine: starea zilnică a nodului, alarma de sabotaj și jurnalul de evenimente ca probă, de la noduri izolate. Alerta în timp real merge pe LoRa, iar pentru un nod izolat soluția e un repetor LoRa solar.»

**Detail:**
- Kinéis (research): 25 satellites, 20 ground stations, "typically a few minutes", maximum ~15 min, up to 96 messages/day of 19 bytes; KIM2 module 19 B up / 16 B down; price not public. `D-09`.
- A piston Shahed flies at 150–185 km/h (≈ 51 m/s); from detection at 3 km to overhead is ~59 s.
- Roadmap only: GOVSATCOM (operational 14 Jan 2026, government users) and IRIS² (services expected from 2029) for C2 backhaul, not as node radios.

---

## C. Public alerting and system abuse

### Q8. Could a hacker, or a bug, make OrbWeaver send an RO-ALERT or sound the sirens?

**Răspuns (RO):** «Nu există drumul tehnic. În cod nu există nicio interfață spre RO-ALERT sau spre sirene, iar schema de date respinge «RO_ALERT» ca destinatar. Destinatarii permiși sunt doar dispeceratul ISU, CJSU și ofițerul de legătură MApN. Nivelul T3 cere confirmarea unui om. Asta e și legea: ISU face înștiințarea, iar RO-ALERT rămâne la DSU/IGSU, pe baza informațiilor MApN.»

**Detail:**
- `D-04`: recipient enum `ISU_DISPATCH | CJSU | MAPN_LIAISON`; invalid fixtures `alert_ro_alert_recipient.json` and `alert_t3_without_decision.json` fail validation in CI.
- Law 481/2004 art. 40 and OUG 46/2019: see `docs/legal/institutional_mapping.md` §2.
- Why it matters: after the Galați block was hit (May 2026), DSU publicly asked people not to ignore RO-ALERT and to re-enable disabled alerts. A network that adds false public alarms would make that problem worse.

### Q9. Your API has no authentication. Anyone on the network can confirm a T3.

**Răspuns (RO):** «Corect pentru demo, și e intenționat: rulează doar pe laptop, pe 127.0.0.1, fără internet. Contractul API documentează deja varianta de producție: TLS mutual între gateway-uri și dispecerat și autentificare cu doi factori pentru operatori. Consola rulează doar în rețeaua internă ISU. Fiecare decizie T3 are un identificator pseudonim de operator și oră, pentru audit.»

**Detail:**
- `contracts/api.yaml`: `security: []` for localhost; `productionMtlsAndMfa` scheme documented (threat model TM-11, TM-12).
- Production (estimates): OIDC or mTLS, role separation for `T3`, append-only audit log, signed firmware builds (TM-13).

---

## D. GDPR and privacy

### Q10. Saint-Étienne dropped acoustic sensors after a CNIL warning in 2019; Antwerp was reprimanded in 2025. Why won't you end the same way?

**Răspuns (RO):** «Le-am studiat și am construit pe ce au greșit ei. Saint-Étienne nu avea temei legal specific și urmărea zgomote «suspecte». Antwerpen promitea că nu înregistrează conversații, dar le înregistra. Noi avem un singur scop, siguranța vieții, cu temei în Legea 481/2004 și ISU ca operator de date. Nodul nu poate stoca și nu trimite audio, iar asta se poate verifica. Facem DPIA înainte de orice instalare și consultăm ANSPDCP dacă riscul rămâne mare.»

**Detail:**
- **Saint-Étienne 2019:** CNIL letter of 25 Oct 2019 on ~50 sensors for "abnormal" sounds: without a specific legal framework, capturing and analysing public-space sound breaches data protection, and a voice is personal data. The city said it would not record or transmit; it still dropped the project on 29 Oct 2019.
- **Antwerp 2025:** Belgian DPA Litigation Chamber decision **29/2025** (18 Feb 2025): voice samples are biometric data (Art. 4(14)); the Art. 6(1)(e) basis failed because comprehensible conversations exceeded necessity; Art. 9(2)(g) rejected; deletion ordered, reprimand issued. The promise not to record conversations was not kept.
- OrbWeaver response (`docs/legal/gdpr_dpia_outline.md` §2.3): single life-safety purpose; Art. 6(1)(e) via Law 481/2004 art. 40; controller ISU or a county council for ISU; processor under Art. 28; no "send a clip for review" feature (it would destroy the argument); siting away from homes; signage; Art. 35 DPIA (systematic monitoring of a public area, Art. 35(3)(c)); Art. 36 prior consultation with ANSPDCP if residual risk stays high. `D-20`.
- We do **not** claim on-node FFT takes us outside the GDPR. The device still captures sound in public space.

### Q11. Your console streams 512-bin spectra. Can I reconstruct speech from them?

**Răspuns (RO):** «Nu presupunem că nu se poate: am pus asta ca test obligatoriu înainte de teren. Ce știm: în producție, din nod pleacă doar un mesaj de 16 octeți cu trăsături, nu spectre, deci pe radio nu există nimic de reconstruit. Spectrul de 512 benzi apare doar în consola prototipului, pentru demo. Pentru el, testul e simplu: înregistrăm vorbire de la noi, din echipă, încercăm să o reconstruim și măsurăm dacă se înțelege. Dacă se înțelege, reducem rezoluția și repetăm.»

**Detail:**
- Production uplink: `signed_node_message` carries ≤ 16 raw payload bytes + an 8-byte MAC, enforced in schema and Rust (`MAX_LORA_PAYLOAD_BYTES = 16`). A spectrum cannot fit (`D-27`).
- Demo `/ws/live` spectrum (`D-13`): 2,048-pt Hann at 8 kHz (256 ms window), hop 1,024 (≈ 7.8 spectra/s), peak-hold decimation to 512 bins (~7.8 Hz/bin), magnitude only, EMA τ = 0.5 s.
- Why intelligibility is **probably** low (estimate, not measured): phase is discarded, peak-hold decimation and EMA smoothing blur fine structure, and a 128 ms hop is coarse next to speech sounds that last tens of milliseconds. But the 0–4 kHz band covers telephone-band speech, and phase-reconstruction methods (e.g. Griffin–Lim) can partially invert magnitude spectra. So we test rather than assume.
- The required test (DPIA §6.2): consenting team members' speech only, reconstruct from the stream, score intelligibility (listener test or objective metric), then lower frame rate / coarsen bins / send features only, and re-test.

---

## E. OPSEC

### Q12. Isn't a map of your sensors a gift to the enemy? How are you different from dimap.live?

**Răspuns (RO):** «O hartă publică a senzorilor ar arăta exact unde sunt golurile, de aceea nu există. Toate pozițiile din prototip sunt ilustrative și marcate așa pe ecran. Aplicația e o consolă internă pentru ISU și CJSU, nu un tracker public. MApN a respins public hărțile de tip dimap.live, spunând că nu au acces la date radar și pot distrage atenția de la alertele reale. Noi nu publicăm nimic: datele merg doar la dispecerat, care decide.»

**Detail:**
- `D-10`: every node in the repo has `position_provenance: "HYPOTHETICAL"`; the map uses offline tiles only (`D-07`, `D-16`).
- MApN rebuttal (research, Digi24): unofficial platforms "nu au acces la date radar militare" and use "estimări, algoritmi predictivi"; real risks are communicated only through official channels, with RO-ALERT issued by IGSU. Any public detection map would get the same response.
- The exposed-civil-objectives list (OSM, `objectives.geojson`) is public data in the repo, but in a real deployment the combined "objectives + coverage" view is restricted. Expect ISU/MApN to classify it; critical-entity data is protected under Law 294/2024 (estimate).
- No Romanian precedent of MApN accepting civilian sensor feeds was found. Realistic path: decision support to ISU/CJSU, with an optional one-way export to MApN later. A link to classified Air Force C2 would need ORNISS accreditation.

---

## Quick reference card (numbers to remember)

| Topic | Number | Source |
| :--- | :--- | :--- |
| MAC | HMAC-SHA256, 8 B tag, over `node_id ‖ 0x00 ‖ counter ‖ payload` | `D-17` |
| Tamper | jolt > 350 mg vs baseline, 3 s hold-off | `D-18` |
| Zonă mută | no valid frame ≥ 2 s | `D-18` |
| Uplink payload | ≤ 16 B | `signed_node_message` schema |
| Timing need | ≤ 1 ms, target 100 µs | research |
| TCXO holdover | 1 ppm → 1 ms in ~17 min; 0.1 ppm → ~2.8 h | research |
| OSNMA receiver | NEO-F10T €137 (1 pc) / $86.98 (500+) vs node core ~$27–30 | research |
| Kinéis | minutes, max ~15 min, 19 B, ~96 msg/day | research, `D-09` |
| Shahed speed | 150–185 km/h (~51 m/s) | research |
| False-alarm maths | 1 % per 1 s window = 36 per node per hour | research |
| GDPR precedents | Saint-Étienne 2019 (CNIL); Antwerp 2025 (DPA 29/2025) | research |

## Sources

All from `docs/research/` (read-only) and merged repository decisions:
- `Urechea cercetare aprofundată.md`: costs, OSNMA scope, Kinéis, holdover, radio horizon, tiers, false-alarm maths, GDPR precedents, MApN/dimap.live.
- `notes/sincronizare_comunicatii.md` §2–§5; `notes/galileo_tech_feasibility.md` §1; `notes/fezabilitate_institutionala_legala.md` §1–§2, §6–§8; `notes/urechea.md` §6 (NATO JALLC).
- `DECISIONS.md`: `D-04`, `D-08`, `D-09`, `D-10`, `D-13`, `D-17`, `D-18`, `D-20`, `D-25`, `D-26`, `D-27`; `docs/security/threat_model.md`; `docs/legal/gdpr_dpia_outline.md`.
