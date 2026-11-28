# Urechea: acoustic classification of Shahed/Geran-2 and small drones on edge devices, and false-alarm risk in Tulcea – Danube Delta – Galați

Research date: 28 Nov 2026. Each source carries its own date where known. "(snippet)" means the claim came only from a search-result summary and the page itself was not read. "Estimate" means my own calculation or background knowledge with no source fetched in this session. This file extends and checks `Evaluare SatProof Proof of Place Urechea/urechea.md` (section 4) and `galileo_tech_feasibility.md` (section 5). Items already sourced there (Zvook 1.6%, Sky Fortress 20% / −3%, INMP441 + ESP32 + Edge Impulse minimum) are cited again here and not re-fetched.

**Demo claims under test:**
1. It works "without hardcoding".
2. A car engine has "low energy, no harmonics".
3. A Shahed shows "multiple sustained harmonics in 120–900 Hz".

---

## 1. What acoustic features actually distinguish a Shahed-136/Geran-2 (and small drones) from confusers

### Takeaway
A Shahed is a harmonic source: a two-stroke flat-four piston engine driving a propeller. Its harmonic comb plausibly starts at a shaft frequency of about 80–110 Hz and runs up to 2–4 kHz. Its distinguishing features are not "harmonics in 120–900 Hz" on their own. They are a **very steady fundamental** (constant cruise RPM), **a slow Doppler down-sweep of the whole comb as it passes**, **long duration (minutes)**, and **a fast, straight track across several nodes**. Every road, river and garden engine in the region also makes harmonics in 120–900 Hz. Claim 2 ("car = no harmonics") is wrong, and a classifier built on it will raise false alarms on boats, chainsaws, mopeds and tractors.

### Cited Findings
**Shahed-136 / Geran-2 engine and signature**
- **Engine.** The Limbach L550E is an air-cooled, horizontally opposed four-cylinder two-stroke petrol engine. It develops 37 kW (50 hp) at 7,500 rpm and can drive a propeller directly or through a gearbox. Iran's Mado sells a copy, the MD550, which is used on the Shahed-136. By 2024 Russia was building the Geran-2 with its own copy of the MD550, without a starter motor or flywheel. — [Wikipedia, Limbach L550E](https://en.wikipedia.org/wiki/Limbach_L550E) (snippet via search, accessed 28 Nov 2026)
- **Measured Shahed-136 spectra (Development of an Advanced System for Identifying Low-Altitude Outdoor Mobile Objects Based on Acoustic Signatures, ResearchGate 387272103, c. Dec 2024).**
  - The paper shows three Shahed-136 passes with discrete engine-rotation harmonics on top of a continuous spectrum, with energy mainly below 2 kHz.
  - The spectral peak is at about 1,070 Hz, and harmonics are spaced about 107 Hz apart. Frequency resolution is 10.767 Hz.
  - The paper also covers helicopters and ground vehicles.
  - Source: [ResearchGate](https://www.researchgate.net/publication/387272103_Development_of_an_Advanced_System_for_Identifying_Low-Altitude_Outdoor_Mobile_Objects_Based_on_Acoustic_Signatures) (snippet only, full text not read). A related IntechOpen chapter is at [IntechOpen profile](https://www.intechopen.com/profiles/615292) (snippet).
- **A second figure (blog, 15 Jun 2026).** An ITOHI write-up gives the Shahed fundamental as about 83 Hz from the two-stroke pusher engine, with harmonics up to about 4 kHz and RPM "consistent under cruise". The same post gives helicopter main rotor at 15–25 Hz and tail rotor at 60–100 Hz. It is not peer-reviewed. Its Shahed audio was recorded by the author and partly re-recorded from conflict footage played through speakers. — [ITOHI, "Training a Neural Network to Detect Shaheds and Quads from Audio"](https://itohi.com/fpv/drone-detector-nn/)
- **An unsourced band.** A Counter-UAS explainer puts Shahed energy at 0.8–1.6 kHz with no measurement source. Treat it as unverified. — [drone-warfare.com](https://drone-warfare.com/counter-uas/acoustic-detection/) (snippet)
- **How people describe the sound.** Popular sources compare the MD-550 to a motorcycle or lawnmower. — [frontierindia.com](https://frontierindia.com/shahed-136-continues-to-wreak-havoc-in-ukraine-why-is-it-so-hard-to-counter-them/) (snippet; low-quality source). Latvian officials said the system "could not instantly tell a drone from a moped or motorcycle". — [Askalon Industries (vendor blog)](https://askalonindustries.com/acoustic-drone-detection-latvia-lessons/) (already in urechea.md)
- **Ukrainian confusers.** The Ukrainian challenge is described as telling a Shahed apart from a tractor or a thunderstorm, and a Telegraph article (2024) mentioned a mooing cow. — search summary of [Wes O'Donnell, Medium](https://wesodonnell.medium.com/sky-fortress-is-ukraines-new-acoustic-air-defense-marvel-fd484c57871d) (snippet; secondary)

**Geran-3 (jet) and decoys**
- **Geran-3 sound.** During the June 2025 attacks, Kyiv residents heard a sharp whistle, unlike the buzz of propeller-driven Shaheds. Army Recognition says the high-pitched jet tone complicates acoustic systems such as Sky Fortress. The jet versions also fly higher. — [TSN, 2025](https://tsn.ua/en/ato/new-high-speed-drones-attack-kyiv-what-is-known-about-the-geranium-3-2847620.html); [Army Recognition](https://armyrecognition.com/focus-analysis-conflicts/army/conflicts-in-the-world/russia-ukraine-war-2022/russias-jet-powered-shahed-238-drones-introduce-new-challenges-to-ukraines-air-defenses); [IEEE Spectrum](https://spectrum.ieee.org/jet-powered-shahed-drone) (snippets)
- **Geran-3 engine (disputed).** IEEE Spectrum says it is a Chinese Telefly JT80 turbojet. Defense Express and HUR say it is an Iranian Tolou-10/13, a copy of the PBS TJ100. — [IEEE Spectrum](https://spectrum.ieee.org/jet-powered-shahed-drone); [charter97 (12 Jun 2025)](https://charter97.org/en/news/2025/6/12/644058) (snippets)

**Physics of the confusers' harmonics (refutes claim 2)**
- **Four-stroke engines.** Firing frequency = RPM × cylinders / 120 Hz, so an inline-four at 1,500 rpm fires at 50 Hz and a V8 at 2,000 rpm at about 133 Hz. Harmonics and sub-harmonics of the firing order are also produced. Four-cylinder "boom" is a known low-frequency problem. — [Borla blog](https://www.borla.com/blog/post/engine-sound-exhaust-drone-physics); [CarNoise substack, "An ode to Engine Orders"](https://carnoise.substack.com/p/an-ode-to-engine-orders); engine-order wording from US patent 9650978 ([USPTO](https://image-ppubs.uspto.gov/dirsearch-public/print/downloadPdf/9650978)) (snippets)
- **Outboards.** A Royal Navy study of a 35 hp Evinrude outboard shows spectrograms with the fundamental firing frequency and its harmonics. It ranks underwater sources as propeller cavitation, then exhaust, gear meshing, then engine firing. — [IMarEST library](https://library.imarest.org/record/8864/files/v27b1p11a.pdf) (snippet). In small vessels, firing-rate lines rise in frequency and level with rpm. — [VLIZ](https://www.vliz.be/imisdocs/publications/ocrd/258140.pdf) (snippet). Tourist-boat spectra peak between 100 and 1,000 Hz, and the peak shifts with speed. — [Archives of Acoustics 2023](https://www.czasopisma.pan.pl//Content/128249/PDF/aoa.2023.145239.pdf) (snippet; underwater-focused)
- **Chainsaws.** Octave-band spectra of five saw types put most energy at 500–1,500 Hz. — [CDC/NIOSH stacks](https://stacks.cdc.gov/view/cdc/183887/cdc_183887_DS1.pdf) (snippet). Petrol chainsaws commonly exceed 100 dB(A) at the operator's ear. — [WorkSafe WA](https://worksafe.wa.gov.au/publications/noise-management-chainsaws) (snippet)
- **Wind turbines.** Amplitude modulation runs at blade-pass frequency, about 0.65–0.8 Hz for modern turbines, with a depth of about 2–3 dB. Some studies find the 250/315/400 Hz third-octave bands modulated by about 8 dB at BPF. — [IOA, Yelland](https://www.ioa.org.uk/system/files/proceedings/jv_yelland_the_fundamentals_of_amplitude_modulation_of_wind_turbine_noise.pdf); [arXiv 1306.2752](https://arxiv.org/pdf/1306.2752) (snippets)

### Inferences
**Shahed numbers derived from the cited figures (estimates)**
- 7,500 rpm is 125 rev/s. A two-stroke fires every cylinder every revolution, so a flat-four fires at 4 × 125 = 500 Hz at full rated power.
- If the propeller is a two-blade direct drive (estimate; the "geared" option exists for the L550E), blade-passage frequency is 2 × shaft frequency.
- The two measured "spacings", 83 Hz (ITOHI) and 107 Hz (ResearchGate), match shaft rotation at about 5,000–6,400 rpm. That gives a firing line at about 330–430 Hz and a BPF at about 165–215 Hz, all within one comb spaced at the shaft rate.
- So the "120–900 Hz" window covers roughly harmonics 2–8. It misses the reported 1,070 Hz peak and the energy up to 2–4 kHz. Widening the analysis band to about 50 Hz – 4 kHz (16 kHz sampling is enough) is cheap and helpful.

**Why claim 2 is wrong (estimates from the formulas above)**
- A four-cylinder car at 2,000–3,000 rpm fires at about 67–100 Hz. Harmonics 2–9 fall squarely inside 120–900 Hz.
- A two-stroke two-cylinder outboard at 5,000 rpm fires at about 167 Hz.
- A single-cylinder two-stroke chainsaw or moped at 9,000–12,000 rpm fires at about 150–200 Hz.
- All of these are "multiple harmonics in 120–900 Hz". The demo's car probably looked harmonic-free because it was idling, far away, masked by tyre and road broadband noise, or because the FFT resolution was too coarse.
- **Fix the wording.** It should not read "car = no harmonics". It should read "the car's harmonics move with throttle and gear, and the car is on a road".

**Features likely to separate a Shahed in practice (estimates, ranked)**
1. **Fundamental stability.** Cruise RPM is held steady for minutes. Chainsaws (throttle bursts), mopeds, cars and tractors (gear changes) and outboards (wave load) swing RPM. A feature such as "standard deviation of the tracked f0 over 10–30 s" is cheap and explainable.
2. **Doppler signature.** At about 50 m/s (roughly 180 km/h, the widely reported Shahed cruise; estimate, not sourced here), v/c ≈ 0.15. The whole comb shifts by about +17% approaching and −13% receding. That is a smooth, monotonic down-sweep of all harmonics by the same ratio over tens of seconds.
   - Boats in Delta channels (about 5–15 m/s) give small Doppler shifts.
   - Stationary sources give none: chainsaws, generators, pumps, wind turbines, frogs.
   - Doppler is a ratio applied to all harmonics, unlike an RPM change, which looks similar on one node. Telling the two apart needs either a pass-by geometry or multiple nodes.
3. **Track consistency across nodes.** A straight track at 40–55 m/s, ignoring roads and water, is very hard for a ground confuser to mimic. Boats stay on channels, which a Copernicus/OSM water mask can exclude. Cars stay on roads.
4. **Duration and envelope.** A Shahed audible for 1–3 minutes per node with a slow rise and fall in level differs from chainsaw bursts, a passing car (tens of seconds), or a steady generator (hours, no rise or fall).
5. **Elevation angle.** This needs a small array per node. Most ground sources sit near 0°. The current single-mic design gives no elevation, so this feature is not available.

**Geran-3 and small drones**
- **Geran-3** is a turbojet. A harmonic-comb piston detector will not match it, so it must be a separate class, or the pitch must say that Urechea targets piston Shahed/Geran-2 only.
- **Small quadcopters.** Motor/BPF harmonics vary per rotor, typically hundreds of Hz to a few kHz. Realistic range for a MEMS node is about 50–100 m (see section 3), so a "border network" cannot meaningfully cover them.

### Gaps
- No peer-reviewed, fully readable Shahed/Geran-2 spectrogram with stated RPM, distance and propeller blade count was found. The ResearchGate paper was snippet-only. Its authors and country are unconfirmed, and its "1,070 Hz peak" and "107 Hz spacing" may be read differently in the full text.
- Shahed propeller blade count and whether it is direct-drive were not confirmed from a source in this session.
- No acoustic data was found on Gerbera or other decoys. Whether they use the same or a cheaper engine was not established.
- Helicopter rotor figures come only from a blog. No primary source on Mi-8 or IAR-330 BPF was found.

---

## 2. Which confusers exist in Tulcea – Danube Delta – Galați, and how similar they are

### Takeaway
The region is unusually rich in piston-engine harmonic sources: outboard boats on every channel, chainsaws and brush-cutters, tractors and irrigation pumps, mopeds, and Galați's port and industry. It also has seasonal biological choruses and the strong winds of northern Dobrogea, where large wind farms stand. The most dangerous confusers for a harmonic-rule detector are, in likely order: (1) two-stroke outboards and chainsaws/brush-cutters, (2) mopeds and motorcycles, (3) tractors, pumps and generators, (4) helicopters and light aircraft (rare but the same "airborne" class), (5) wind noise on the microphone, which is not tonal but blinds the node.

### Cited Findings
- **Similarity is documented in the field.** In a Duke field system (PRIS), a helicopter within about 50 m, a leaf blower and a string trimmer all produced continuous false alarms. Taxiing aircraft produced constant "near" detections. A generator in the background cut detection accuracy from about 80% to 64–65%. — [Mandal, Chen, Alaparthy, Cummings, "Acoustic Detection of Drones through Real-time Audio Attribute Prediction", Duke HAL, AIAA (c. 2020)](https://par.nsf.gov/servlets/purl/10191068) (full text read)
- **Lawnmower is the hardest class.** In the ITOHI model (Jun 2026), lawnmower had the lowest F1 of the real classes (0.887). Lawnmower↔idle caused about 20% of all errors, because both are broadband, low-frequency and steady. The combined false-positive rate for helicopter, jet and motorcycle at the drone threshold was 3.1%. — [ITOHI](https://itohi.com/fpv/drone-detector-nn/)
- **Ground vehicles are the "hard confuser".** The EchoHawk benchmark calls ground vehicles "hard low-frequency harmonic confusers". It calls the real-data negatives (ESC-50 and speech) "easy negatives". — [Shulman, EchoHawk, arXiv 2606.29589v2, Jul 2026](https://arxiv.org/html/2606.29589) (read)
- **Outboard harmonics.** Outboards carry firing-frequency harmonics. Small propellers also produce higher-frequency cavitation noise. — [IMarEST](https://library.imarest.org/record/8864/files/v27b1p11a.pdf); [DOSITS](https://dosits.org/lxhr) (snippets)
- **Chainsaw band.** Chainsaw energy sits at 500–1,500 Hz, overlapping the reported Shahed peak of about 1,070 Hz. — [NIOSH](https://stacks.cdc.gov/view/cdc/183887/cdc_183887_DS1.pdf) (snippet); [ResearchGate Shahed paper](https://www.researchgate.net/publication/387272103_Development_of_an_Advanced_System_for_Identifying_Low-Altitude_Outdoor_Mobile_Objects_Based_on_Acoustic_Signatures) (snippet)
- **Wind turbines.** They give a slow (about 0.7 Hz) amplitude-modulated "swish", with mid-low bands modulated by up to about 8 dB. — [IOA Yelland](https://www.ioa.org.uk/system/files/proceedings/jv_yelland_the_fundamentals_of_amplitude_modulation_of_wind_turbine_noise.pdf) (snippet)
- **Wind on the microphone.** Above 5 m/s, wind severely degrades performance. Upwind detection can drop by 20 dB or more, windshields recover only 2–3 dB, and rain adds 6–9 dB of masking. — [Askalon (vendor)](https://askalonindustries.com/acoustic-drone-detection-latvia-lessons/) (already in urechea.md). Wind and ambient noise make acoustic classification vulnerable outside short range. — [arXiv 2610.23602](https://arxiv.org/pdf/2610.23602) (snippet)
- **Ukrainian experience.** Confusers named in Ukraine include tractors, thunderstorms and cows. — [Medium/O'Donnell](https://wesodonnell.medium.com/sky-fortress-is-ukraines-new-acoustic-air-defense-marvel-fd484c57871d) (snippet)

### Inferences
Similarity table (estimates unless a citation is given):

| Confuser (regional presence) | Harmonic in 120–900 Hz? | Steady f0? | Doppler / moves? | Danger for "harmonics in 120–900 Hz" rule | Best separator |
|---|---|---|---|---|---|
| Outboard / motorboat (very common in Delta channels, Apr–Oct; tourism, fishing) | Yes: two-stroke and four-stroke firing combs ([IMarEST](https://library.imarest.org/record/8864/files/v27b1p11a.pdf)) | Fairly steady at cruise | Moves slowly (5–15 m/s) on water | **Very high** | Track on water mask, low speed, elevation |
| Chainsaw / brush-cutter (forestry, reed and willow cutting, gardens) | Yes, single-cylinder two-stroke, energy 500–1,500 Hz ([NIOSH](https://stacks.cdc.gov/view/cdc/183887/cdc_183887_DS1.pdf)) | **No**, throttle bursts | Stationary | **High** | f0 variance, no Doppler, no track |
| Moped / motorcycle (villages, DN22, Galați) | Yes | No (gears) | Fast but on roads | **High** (the Latvia failure mode, [Askalon](https://askalonindustries.com/acoustic-drone-detection-latvia-lessons/)) | Road constraint, RPM changes, short duration |
| Car / truck / bus | Yes (firing order 2E for an I4, [Borla](https://www.borla.com/blog/post/engine-sound-exhaust-drone-physics)) plus tyre broadband | No | On roads | Medium–high | As above |
| Tractor / combine / irrigation pump / generator (Dobrogea and Brăila plain agriculture) | Yes, low f0 (diesel) | Pump and generator **very** steady | Stationary or slow | **High** for stationary steady ones (steadier than a Shahed) | No Doppler, no multi-node track, hours-long duration |
| Helicopter (SMURD, border police, military; rare) | Rotor BPF 15–25 Hz main, 60–100 Hz tail ([ITOHI](https://itohi.com/fpv/drone-detector-nn/)), plus turbine whine | Steady | Airborne, fast | High (continuous false alarms within 50 m, [Duke](https://par.nsf.gov/servlets/purl/10191068)) | Low-frequency rotor lines below 100 Hz; ADS-B/FlightRadar cross-check |
| Light aircraft / crop-duster (piston) | Yes, piston + propeller: physically the closest analogue | Steady | Airborne, fast | **Very high** (the same physics as a Shahed) | ADS-B / transponder cross-check, altitude, time of day |
| Trains (Galați–Tulcea area lines; estimate) | Diesel harmonics + rail broadband | Medium | Fixed track | Medium | Rail mask |
| Ships on the Danube (Galați port, Sulina channel) | Low-frequency diesel lines (57–129 Hz, [VLIZ](https://www.vliz.be/imisdocs/publications/ocrd/258140.pdf)) | Very steady | Slow, on river | Medium | Water mask, AIS cross-check |
| Wind turbines (Dobrogea) | Mostly broadband with slow AM | n/a | Stationary | Low for tonal rule, medium for an ML model | 0.7 Hz AM, fixed location |
| Wind on mic, thunder, rain | Broadband and transient | n/a | n/a | Low as a false alarm, **high as a miss** (masking) | Wind-noise detector, low-frequency coherence, windscreen |
| Frogs (spring chorus, Pelophylax/Bombina in the Delta), birds, insects | Pulsed and tonal, mostly above about 500 Hz (estimate) | No | Stationary | Low–medium (choruses last hours at night) | Pulsed temporal structure, no harmonic comb at shaft spacing |

- **Light aircraft and piston crop-dusters are the closest physical analogues.** Like a Shahed, they are a propeller driven by a piston engine and flying in a straight line. Only cooperative data (ADS-B, transponder, flight plans) or elevation and speed reliably separate them. Fusing with ADS-B is cheap (an RTL-SDR, or OpenSky/ADS-B Exchange feeds) and highly explainable.
- **The Delta's own mask helps.** Copernicus water layers and OSM roads and rails can down-weight tracks that follow channels or roads. This is a natural CASSINI hook that is both credible and testable.

### Gaps
- No measured airborne (in-air) outboard-motor spectra were found. The available outboard studies are underwater-focused.
- No study of Danube Delta soundscapes (frog choruses, boat traffic density by season) was fetched. Seasonality is estimated.
- No source was found on low-altitude crop-duster or helicopter traffic density in Tulcea County.

---

## 3. Realistic false-alarm and miss rates from deployed and published systems

### Takeaway
Published "accuracy" numbers (96–99%) are almost all per-clip test-set figures with easy negatives and session leakage. Field systems fall to about 60–87% detection at tens of metres for small drones, and they generate continuous false alarms near helicopters, blowers and trimmers. Operational Ukrainian networks do not publish probability of detection or false-alarm rates beyond fragments: Zvook's 1.6% FP after tuning, and Sky Fortress tracking about 20% of targets on acoustics alone. Even "1% false alarms per 1 s window" means about 36 false alarms per node per hour. Alerting is only viable with temporal aggregation, multi-node confirmation and a human in the loop.

### Cited Findings
**Duke PRIS (single mic + Raspberry Pi 3B+, SVM)**
- Lab and test-set results:
  - Validation accuracy was 96.86% on 2,732 points. In real time, though, the SVM labelled everything beyond "near" as "very far".
  - Initial tests scored about 80% (quiet lab or quiet field), falling to 64–65% with a generator.
- Field results at a prison farm:
  - 86.7% detection within 35 m and 62% within 60 m for a Phantom 4 Pro.
  - 75% at 35 m for a Mavic, which was absent from the training set.
  - Reliable detection to about 40 m.
- False alarms:
  - Very few at the rural site.
  - Continuous false alarms from a helicopter within about 50 m, a leaf blower and a string trimmer.
  - Constant detections from taxiing aircraft.
- Prison officials said they would tolerate **1 false alarm in 5 alerts (20%)**. The authors warn that a high-false-alarm system "would effectively be ignored".
- They used a 30 s majority-vote queue (8 predictions, high confidence above 85% agreement) to suppress spurious alerts.
- Source: [Mandal et al., Duke HAL / AIAA (c. 2020)](https://par.nsf.gov/servlets/purl/10191068)

**EchoHawk (arXiv 2606.29589v2, Jul 2026)**
- On DroneAudioDataset with corrected session grouping, a CNN on log-mel features detects 93.8% of drones at a 1% false-alarm rate. A random-forest MFCC baseline detects 72.3%.
- Fixing session leakage lowered the RF's Pd at 5% FA from 0.937 to 0.875.
- Negatives were "easy" (ESC-50 and speech). No false alarms per hour were reported, and nothing was deployed on hardware.
- Source: [arXiv](https://arxiv.org/html/2606.29589)

**ITOHI Shahed/quad classifier (blog, Jun 2026)**
- Macro F1 is 0.94 in FP32. At a 90% precision target, drone precision is 0.901 and recall 0.912.
- The combined false-positive rate for helicopter, jet and motorcycle is 3.1%.
- INT8 quantisation dropped macro F1 to 0.79, then 0.83 after recalibration. The INT8 model was **rejected** for deployment.
- It is a test-set result only, and the Shahed data were partly re-recorded from video.
- Source: [ITOHI](https://itohi.com/fpv/drone-detector-nn/)

**Operational Ukrainian systems**
- **Zvook:** about 1.6% false-alarm rate after tuning. — [Askalon](https://askalonindustries.com/acoustic-drone-detection-latvia-lessons/) (urechea.md); search summary of [Helfrich substack](https://helfrich.substack.com/p/may-baseline-september-model-a-battalion) (snippet)
- **US Army source:** it reportedly did not publish a probability of detection, a false-alarm rate, a range or a unit cost. — Helfrich (snippet)
- **Sky Fortress:** about 20% of targets are tracked on acoustics alone. Accuracy reportedly fell only 3% when Russia altered drone noise. Its false-positive rate is "not disclosed" in comparison tables. — [UNITED24, 1 Jul 2025](https://united24media.com/war-in-ukraine/sky-fortress-ukraines-acoustic-detection-system-that-tracks-drones-cheap-and-fast-9451) (urechea.md); search summary of [Wes O'Donnell](https://wesodonnell.medium.com/sky-fortress-is-ukraines-new-acoustic-air-defense-marvel-fd484c57871d) (snippet)
- **Latvia (May 2026):** the system could not quickly tell a drone from a moped, and the cell-broadcast alert arrived about 1 h late. — [Askalon](https://askalonindustries.com/acoustic-drone-detection-latvia-lessons/) (vendor blog, needs corroboration)

**Other figures**
- **Procurement benchmark:** a USAFE passive-acoustic solicitation required at least 500 m against a Group 1 drone (DJI Mavic class) in low-noise conditions. — Helfrich (snippet)
- **Range:** Ukrainian manufacturers state about 3 km for Shahed-type drones. A vendor states 5–7 km in favourable conditions. — [Defence Blog](https://defence-blog.com/?p=95026); [Askalon](https://askalonindustries.com/acoustic-drone-detection-latvia-lessons/) (urechea.md)

### Inferences
**Arithmetic that should be in the pitch (estimate)**
- A per-window false-positive rate p with 1 s windows gives 3,600 × p false alarms per node per hour.
  - p = 1% gives 36 per hour. p = 0.1% gives 3.6 per hour.
  - 200 nodes at 0.1% gives about 720 raw false alarms per hour.
- Single-node, per-window classification can therefore never trigger civil alerts directly.
- What is needed:
  - (a) persistence, for example at least 20 of the last 30 s positive, as Duke's queue did;
  - (b) confirmation by at least 2–3 nodes, consistent with one track at 40–55 m/s;
  - (c) cooperative-traffic exclusion using ADS-B and AIS;
  - (d) a human operator.
- With (a)–(c), the false alarms that reach an operator could plausibly drop to a few per day per county. This is an estimate, unvalidated.

**The useful metric**
- The pitch should report **false alarms per node-hour and per county-day at a stated probability of detection and range**, not "accuracy".
- Judges who know the Duke and EchoHawk results will discount a single "accuracy %".

**Positioning**
- Sky Fortress's "20% on acoustics alone" suggests acoustics works as a **gap-filler and cueing** layer in a fused picture, not as a standalone trigger. That fits the civil "situational awareness" framing already recommended in urechea.md.

### Gaps
- No field false-alarm-per-hour figure for any Shahed-class acoustic network was found. Sky Fortress and Zvook publish neither Pd nor FAR curves.
- A search summary cited "1,226 false positives over 46,650 observations in a 17-day test, many from lawn equipment". The originating paper was not identified, so the figure is not used as a finding.
- The US Army "Listening to the Sky" paper (Apr 2026) remains unread (site unreachable, per urechea.md).
- The Acta Acustica 2026 INMP441 array paper (>90% detection) and the Romanian ISS/Onest tetrahedral-array DNN paper (Sensors 2026) were not read in full here.

---

## 4. What classifier is feasible on an MCU, and where training data comes from

### Takeaway
Feasible on an ESP32-S3 (or STM32F4/H7):
- 16 kHz I2S capture from an INMP441;
- a 512–1,024-point FFT or log-mel/MFCC front end;
- an explainable **harmonic-comb tracker** (f0, harmonic count, f0 stability, Doppler-ratio slope);
- a small INT8 CNN (tens of kB) through Edge Impulse or TFLite Micro, running in roughly 10–300 ms per window, and sending only metadata.

Not feasible:
- the large pretrained models that score well (17.9M parameters; INT8 loses about 11–15 F1 points);
- anything beyond a crude envelope or FFT trigger on an ATmega328P.

"Without hardcoding" is only half true: a harmonic rule is hand-engineered thresholds, which is fine and explainable, but should be called that. Training data is the binding constraint. There is no public Shahed dataset, and the most-used drone dataset forbids defence and surveillance use.

### Cited Findings
**Edge compute**
- **MFCC on a small MCU.** On an 80 MHz reference MCU, MFCC extraction took about 361 ms and classification about 9 ms per window, with 15.4 KB peak RAM and 52 KB flash. The authors say this fits an ESP32-S3 budget. It is a speech wearable, not drones. — [arXiv 2603.26135](https://arxiv.org/pdf/2603.26135) (snippet)
- **Vendor figure.** A vendor blog quotes 50–60 ms inference and about 350 KB RAM for a compact CNN on an ESP32-S3, with MFCC at 2–3 ms per frame. It is unverified marketing. — [DEV Community / ZedIoT](https://dev.to/zediot/esp32-s3-tensorflow-lite-micro-a-practical-guide-to-local-wake-word-edge-ai-inference-5540) (snippet)
- **Other ESP32 benchmarks (from galileo_tech_feasibility.md, all snippets):**
  - Edge Impulse on ESP32: 87.14% keyword accuracy at 266 ms. — [Springer](https://link.springer.com/chapter/10.1007/978-3-031-97907-1_17)
  - INMP441 + ESP32 motor-fault model: 5 ms inference. — [GitHub smart-ear](https://github.com/ybgdon1o1/smart-ear-for-motor-based-machines)
  - The HF TinyML drone model scores 98.46% test accuracy and is "not field-validated". — [Hugging Face](https://huggingface.co/Umranz/drone-detector-tinyml-v2c1)
- **Large model vs MCU.** A 17.9M-parameter AudioSet-pretrained MobileNetV3 is 13 MB at INT8. It runs in 7.8 ms on a laptop CPU, and INT8 accuracy fell below the deployment bar. That is far beyond MCU flash and RAM. — [ITOHI](https://itohi.com/fpv/drone-detector-nn/)
- **Cheap explainable features.** EchoHawk's random-forest baseline uses MFCC mean/SD, spectral centroid, spread and flatness, plus a **harmonic-product-spectrum blade-passing-frequency estimate**. This is an example of MCU-friendly explainable features, and it scored 72% Pd at 1% FA against 94% for the CNN. — [EchoHawk](https://arxiv.org/html/2606.29589)
- **Kit microphones.** KY-037/038 modules are useless for classification. The INMP441 is flat from 60 Hz to 15 kHz with about 62 dB SNR. — galileo_tech_feasibility.md ([Acta Acustica 2026](https://acta-acustica.edpsciences.org/articles/aacus/full_html/2026/01/aacus250134/aacus250134.html), snippet)

**Training data and licences**
- **DroneAudioDataset (Al-Emadi).** Indoor propeller recordings with "Unknown" clips from ESC-50 and Speech Commands white noise. Licensed "solely for educational and non-commercial academic research". It **explicitly prohibits military, defence, intelligence, security, weapons, surveillance or targeting use**, and commercial use needs written permission. — [GitHub saraalemadi/DroneAudioDataset](https://github.com/saraalemadi/DroneAudioDataset) (read)
- **ESC-50.** 2,000 clips of 5 s at 44.1 kHz, 40 per class. Relevant classes: helicopter, chainsaw, engine, train, airplane, hand saw, wind, thunderstorm, rain, frog, crickets, chirping birds, insects, cow, siren, fireworks. Licensed **CC BY-NC 3.0** (non-commercial). The ESC-10 subset is CC BY. — [GitHub karolpiczak/ESC-50](https://github.com/karolpiczak/ESC-50) (read)
- **Multiclass drone dataset (Wang et al., College of Charleston, arXiv 2509.04715, Sep 2025).** 32 drone categories by brand and model, with raw audio, spectrograms and MFCC plots, plus a web tool. The paper is CC BY 4.0. The dataset licence was not confirmed. — [arXiv](https://arxiv.org/pdf/2509.04715) (read)
- **Other drone sources.**
  - DroneAudioSet (Gupta et al., NeurIPS 2025) for search and rescue, reportedly MIT-licensed on Hugging Face. — [arXiv 2510.15383](https://arxiv.org/abs/2510.15383v1) (snippet)
  - DREGON (UAV ego-noise), DADS on Hugging Face, and Zenodo 15190811 (14 drone models) were used by ITOHI. — [ITOHI](https://itohi.com/fpv/drone-detector-nn/)
- **No public Shahed dataset.** ITOHI says none exists. Its Shahed and "swarm" data were own recordings and re-recorded conflict footage, and the licensing was not discussed. AudioSet clips fetched via yt-dlp had about 30% download failure and up to 15% quality rejection. — [ITOHI](https://itohi.com/fpv/drone-detector-nn/)
- **Lithuania's purchase.** The Sky Fortress contract explicitly buys "libraries of digital acoustic and RF signatures". — [LRT](https://www.lrt.lt/en/news-in-english/19/3070136/lithuania-tests-ukrainian-developed-drone-detection-system-skyfortress) (urechea.md)

### Inferences
**Recommended hackathon architecture (estimate)**
1. **On-node (ESP32-S3):**
   - 16 kHz audio, 1,024-point FFT with 15.6 Hz bins, and a 1 s window with 50% overlap.
   - A harmonic-comb score: the best f0 in 60–150 Hz explaining at least N peaks up to 2–4 kHz.
   - Features: f0, its 10–30 s variance, the f0 slope (Doppler proxy), SNR, and wind-noise flag (low-frequency energy plus inter-frame incoherence).
   - Optionally a tiny INT8 CNN on 40-band log-mel trained in Edge Impulse.
   - Send JSON metadata (time, GNSS position, f0, slope, score) and no audio. That keeps GDPR exposure down.
2. **At the server:**
   - Multi-node association, track fitting (speed, straightness, road/water mask), and ADS-B/AIS exclusion.
   - Tiered output for a human operator.
3. **Honest wording.** Replace "without hardcoding" with "explainable physics features plus a small learned model". Show a confusion matrix on **local confusers recorded by the team**: phone recordings of a boat, chainsaw, moped and car in Tulcea or Galați. That matters more than any public-data accuracy figure.

**ATmega328P (2 KB SRAM, 16 MHz, no FPU or I2S; standard specs, estimate)**
- Can do: 8-bit fixed-point FFT/FHT of 128–256 points at about 8–9 kHz sampling, giving about 35 Hz bins, enough to show a coarse comb on an LED or serial plot.
- Cannot do: hold log-mel histories, run a CNN, or resolve 83–107 Hz harmonic spacing with confidence. Use it only as a demo trigger.

**Data and licensing risks**
- **The DroneAudioDataset ban on defence and surveillance use is directly in conflict with Urechea's purpose.** ESC-50 is non-commercial. A hackathon prototype is likely acceptable as academic or non-commercial, but any pilot with ISU/MApN or a startup needs:
  - its own recordings;
  - commercially licensed sound libraries;
  - data shared from Ukrainian partners, such as Sky Fortress or Zvook signature libraries.
- Re-recorded war-footage Shahed audio has unknown copyright and severe channel distortion (speaker and codec), and should not be used to claim accuracy.
- **Quantisation risk.** A model that looks good in FP32 may lose more than 10 F1 points at INT8 (ITOHI). Test the deployed INT8 model, not the notebook.

### Gaps
- No peer-reviewed paper was found that deploys **Shahed-class** detection on an ESP32/STM32 and reports RAM, latency **and** power together.
- ESP32-S3 active power for continuous I2S plus FFT plus inference was not sourced. It must be measured: likely tens to about 100+ mW active and higher with Wi-Fi (estimate). This drives the solar and battery budget.
- The Edge Impulse ESP32 documentation page returned 404. The supported-board list and ESP-NN acceleration figures were not verified in this session.
- UrbanSound8K classes (engine_idling, jackhammer, drilling and others) and the AudioSet ontology classes ("Chainsaw", "Motorboat, speedboat", "Helicopter", "Outboard motor"?) were not verified from primary pages here.

---

## 5. Consequences of false alarms for civil alerting, and mitigation

### Takeaway
Romanian authorities are already fighting RO-ALERT fatigue. After the Galați strike (May 2026), DSU publicly asked people not to ignore RO-ALERT and to re-enable alerts they had switched off. A network that adds false alerts would make this worse. Literature and practice (Duke PRIS, ShotSpotter) show that a high-false-alarm system gets ignored. Urechea should feed a tiered, human-confirmed picture to ISU and MApN, not trigger RO-ALERT automatically.

### Cited Findings
- **RO-ALERT fatigue.** After the 29 May 2026 Galați drone strike, DSU asked Romanians not to ignore RO-ALERT messages and to reactivate phone alerts. Messages had gone to Tulcea, Galați and Brăila, and officials stressed they were "not a joke". — [Antena 3 CNN, May 2026](https://www.antena3.ro/actualitate/dsu-le-cere-romanilor-sa-nu-ignore-mesajele-ro-alert-si-sa-reactiveze-alertele-pe-telefon-790041.html) (snippet)
- **Preventive alerts.** ISU Tulcea describes drone RO-ALERT messages as preventive. Repeated alerts have gone to northern Tulcea and Galați since 2023, including on 30 Jul 2026. — [G4Media](https://www.g4media.ro/ro-alert-in-nordul-judetului-tulcea-o-drona-a-trecut-pe-langa-granita-cu-ucraina-mesajele-au-rol-preventiv.html); [Observator](https://observatornews.ro/eveniment/alerta-in-judetele-tulcea-si-galati-dupa-detectarea-unei-drone-in-apropierea-granitei-661622.html); [Europa Liberă](https://romania.europalibera.org/a/ro-alert-tulcea-galati/32597228.html) (snippets)
- **Tolerance threshold.** Users said they would tolerate about 1 false alarm in 5 alerts. A system with many false alarms "would effectively be ignored by the population it was meant to serve". Proposed mitigations: multi-fold evaluation, RF fusion, and human-guided labelling of the local soundscape. — [Duke PRIS](https://par.nsf.gov/servlets/purl/10191068)
- **ShotSpotter analogue.** In Chicago, 9.1% of alerts led to evidence of gun crime, and the contract ended in 2024. — [PBS](https://www.pbs.org/newshour/nation/chicago-to-stop-using-controversial-gunshot-detection-technology-this-year) (urechea.md)
- **Latvia.** Detection without fast classification and response did not change outcomes. — [Askalon](https://askalonindustries.com/acoustic-drone-detection-latvia-lessons/) (urechea.md)

### Inferences
**Tiered output (estimate)**

| Tier | Trigger | Who sees it | Action |
|---|---|---|---|
| T0 | Single-node detection | Logged only | None |
| T1 | Persistent detection on one node | Dashboard for ISU operator | Watch |
| T2 | At least 2–3 nodes with a consistent airborne track, and no ADS-B/AIS match | ISU / MApN liaison | Notify a human |
| T3 | Human confirms, or the track is fused with MApN radar | MApN / IGSU | Decide on RO-ALERT, which stays their decision |

**Further mitigation (estimate)**
- **Make false alarms auditable.** Store the metadata for every T2 event so false alarms can be reviewed and retrained against. Duke's "human-guided labelling" is a good model.
- **Local site calibration.** Run each node for 1–2 weeks of passive "soundscape learning" (boats, chainsaws, frogs) before it goes live.
- **Report honestly in the demo:** false alarms per county-day at stated Pd and range, plus miss conditions (wind above 5 m/s, rain, Geran-3 jet).

### Gaps
- No Romanian source was found documenting a RO-ALERT false alarm specifically caused by misidentification, or quantifying how many people have disabled alerts.
- No IGSU/DSU procedure was found on how external sensor feeds could reach RO-ALERT decision-makers.
