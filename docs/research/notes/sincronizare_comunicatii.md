# Urechea: timing/synchronisation and communications architecture (Tulcea – Danube Delta – Galați), status as of 28 Nov 2026

Method note:
- About 20 tool calls (web search and fetch), plus a local Python calculation (Semtech LoRa time-on-air formula and a 2-D TDoA Monte Carlo). Script: `/private/tmp/claude-501/-Users-guritaeduard-adrian-Projects-cassini-hackathon/9d292aeb-2653-455f-8387-8e3443bb3a4b/scratchpad/calc.py`.
- This file builds on, and does not repeat, `Evaluare SatProof Proof of Place Urechea/galileo_tech_feasibility.md` (§1 OSNMA, §4 timing) and `urechea.md` (§4).
- Labels:
  - **[snippet]**: comes only from a search-result summary, without reading the full page.
  - **[calc]**: my own calculation from a stated formula.
  - **[estimate]**: an engineering estimate without a source.
  - **[background]**: general knowledge not fetched in this session.

---

## 1. Timing requirement for acoustic TDoA: how much clock sync is really needed?

### Takeaway
The "nanosecond-level" claim is true but irrelevant: it overshoots the need by about 4–5 orders of magnitude. For 4 nodes spaced 3.5 km apart, per-node clock error has to fall to about 1 ms before it adds roughly 0.35 m (inside the array) to roughly 5 m (3.5 km outside) of position error. Sound-speed and wind errors add tens to hundreds of metres in the same geometry. **The binding constraints are atmospheric propagation, geometry and the precision of acoustic onset picking, not the clock.** A sensible requirement is ≤1 ms node-to-node, with 100 µs as a comfortable target.

### Cited Findings
- **Cheap GNSS modules (u-blox M10 family):** time-pulse (PPS) accuracy is 30 ns RMS and 60 ns at 99%, and the time pulse is available only in full-power mode. — [u-blox MAX-M10N-10B datasheet](https://content.u-blox.com/sites/default/files/documents/MAX-M10N-10B_DataSheet_UBXDOC-304424225-18248.pdf); [MAX-M10M datasheet](https://content.u-blox.com/sites/default/files/documents/MAX-M10M-00B_DataSheet_UBX-22028884.pdf); [SAM-M10Q datasheet](https://cdn.sparkfun.com/assets/1/1/d/f/4/SAM-M10Q_DataSheet_UBX-22013293.pdf) **[snippet]** (datasheets current in 2024–2026)
- **Timing-grade modules (u-blox NEO-F10T, L1/L5 timing):** 10 ns at 1σ, or 5 ns with jitter removed. — [NEO-F10T datasheet](https://content.u-blox.com/sites/default/files/documents/NEO-F10T_DataSheet_UBX-22022576.pdf) **[snippet]**
- **RF TDoA is a different case:** RF systems need clocks synchronised "within a few tens of nanoseconds". GPS sync gives about 30 ns at best and about 100 ns when degraded. — [QuiCheLen, NTU (RF TDoA with SDRs)](https://personal.ntu.edu.sg/wptay/MyPapers/Others/QuiCheLen%20-%20A%20wireless%20TDOA%20estimation%20architecture%20using%20SDRs.pdf) **[snippet]**
  - The ns requirement belongs to RF, where 1 ns ≈ 0.3 m, and was copied into the acoustic case. For sound, 1 ns ≈ 0.34 µm.
- **Geometry and clock bias:**
  - GDOP is a geometry-dependent multiplier of timing error. Sensor placement is optimised with GDOP-type metrics. — [arXiv 2608.00034 (2026)](https://arxiv.org/pdf/2608.00034) **[snippet]**
  - Clock bias and sensor position perturbations "significantly degrade" TDoA accuracy. Calibration sources at known positions can be used to estimate the bias. — [EURASIP J. Adv. Signal Process. 2019, s13634-019-0629-1](https://link.springer.com/10.1186/s13634-019-0629-1) **[snippet]**
- **Bearing-only alternative:** direction-of-arrival methods need only temporally associated measurements, not tight sync. Acoustic systems need much looser sync than RF. — [MASSLOC, arXiv 2508.12024](https://arxiv.org/pdf/2508.12024) **[snippet]** (already cited in urechea.md)
- **[calc] Monte Carlo of clock error:**
  - Setup: 4 nodes on a 3.5 km square, 2-D, c = 343 m/s, Gaussian clock error per node σ, 400 trials, Gauss–Newton TDoA solver. Values are RMS position error.

  | Per-node clock error σ | Source at array centre | 1.75 km outside the array | 3.5 km outside | 7 km outside |
  |---|---|---|---|---|
  | 30 ns (GNSS PPS) | 0.00001 m | 0.00005 m | 0.00015 m | 0.0007 m |
  | 1 µs | 0.0004 m | 0.0016 m | 0.005 m | 0.022 m |
  | 100 µs | 0.04 m | 0.16 m | 0.48 m | 2.4 m |
  | **1 ms** | **0.35 m** | **1.7 m** | **4.9 m** | **25 m** |
  | 5 ms | 1.8 m | 8 m | 24 m | 121 m |
  | 20 ms | 7.3 m | 33 m | 96 m | 484 m |

  - Error grows roughly linearly with σ. Outside the array it grows with the square of distance because of GDOP: radial error rises sharply once the source is about one baseline away.
- **[calc] Propagation-model errors in the same geometry, with zero clock error:**
  - Uniform sound-speed error of 1.5% (≈10 °C temperature mismatch): 0 m at the centre, 175 m at 1.75 km outside, 550 m at 3.5 km outside, about 2 km at 7 km outside.
  - Directional wind of 5 m/s: 36 m at the centre, 65 m, 130 m and 350 m at the same three outside positions.
  - These dominate the clock term by 2–4 orders of magnitude, even with a 1 ms clock.

### Inferences
- **Recommended spec:**
  - Node-to-node sync ≤1 ms (worst case), with a ~100 µs target.
  - Any GNSS PPS, including a €10 M10 module, beats this by ~4 orders of magnitude.
  - "Nanosecond" is a correct statement about GNSS but is the wrong design driver. Rewrite it as "Galileo gives a common sub-microsecond clock with no infrastructure, far beyond the ~1 ms the acoustics need. That margin is what lets nodes ride out GNSS jamming on a cheap oscillator." **[calc + inference]**
- **Sampling floor:** 16 kHz sampling gives 62.5 µs per sample (≈2 cm). Software timestamp jitter on an ESP32 (tens of µs) is also below the 1 ms budget. See galileo_tech_feasibility.md §4.
- **Hidden problem: the payload.** The brief sends only "a few bytes of metadata" over LoRa, so nodes cannot exchange raw audio for GCC-PHAT cross-correlation. TDoA must then use per-node onset or feature timestamps, such as the time the band-limited energy crosses a threshold or the time of a spectral feature.
  - For a slowly approaching, quasi-tonal Shahed (onset ramps over seconds), such timestamps are plausibly uncertain by tens to hundreds of ms. **[estimate]** By the table, that means tens to hundreds of metres of error, and more once wind is included.
  - Mitigations:
    - (a) Send a short compressed feature snippet (e.g. a 1–2 s envelope or narrow-band phase track) and cross-correlate at the server. This needs more airtime, so see §5.
    - (b) Use the Doppler or tonal-frequency track over time at each node for tracking instead of pure TDoA.
    - (c) Use per-node bearing from a 2–4-mic array (DoA) and intersect bearings, which needs only coarse sync.
- **3-D geometry:** a Shahed flying at a few hundred metres to ~2 km altitude makes the problem 3-D. With all nodes in a flat plane (the Delta is near sea level), height is poorly constrained and vertical GDOP is large. **[background/estimate]** The 2-D Monte Carlo above understates errors for a high target.
- **Practical conclusion:** Galileo timing is "necessary and sufficient", not "nanosecond-critical". The accuracy budget should be spent on node geometry (keep targets inside or near the convex hull), meteorological correction (local temperature and wind sensors at each node, which are cheap) and an onset-picking algorithm.

### Gaps
- No NEO-M10-specific datasheet was fetched. The 30 ns figure is from sibling M10 modules (MAX/SAM/MIA).
- No published field measurement of acoustic onset-time precision for Shahed-type signatures at km range.
- No source explains how Sky Fortress or FENEK fuse timestamps (TDoA vs bearing vs track association).

---

## 2. Robust synchronisation under GNSS jamming: holdover and alternative sync methods

### Takeaway
Because the requirement is ~1 ms, holdover is cheap. Free-running MCU crystals are not adequate, but the cost step after that is small:

| Oscillator | Time before 1 ms of drift |
|---|---|
| 20–50 ppm MCU crystal | under 1 minute |
| ~1 ppm TCXO | ~17 minutes |
| ~0.1 ppm (TCXO disciplined by GNSS while it is available) | ~3 hours |

LoRa-based re-sync (beacon, reference broadcast, or the LoRaWAN Class-B beacon) can plausibly hold nodes within tens of µs to ~1 ms with no GNSS. That is enough for acoustic TDoA, so the network can survive jamming that lasts hours.

### Cited Findings
- **[calc] Drift = frequency error × elapsed time (1 ppm = 3.6 ms/h):**

  | Frequency error | Drift per hour | Time to reach 1 ms | Time to reach 10 ms |
  |---|---|---|---|
  | 50 ppm | 180 ms/h | 20 s | 3.6 min |
  | 20 ppm | 72 ms/h | 50 s | 8.3 min |
  | 5 ppm | 18 ms/h | 3.3 min | 33 min |
  | 2 ppm | 7.2 ms/h | 8.3 min | 1.4 h |
  | 1 ppm | 3.6 ms/h | 16.7 min | 2.8 h |
  | 0.5 ppm | 1.8 ms/h | 33 min | 5.6 h |
  | 0.1 ppm | 0.36 ms/h | 2.8 h | 28 h |

  - Temperature swings in an outdoor solar box make the real ppm larger than the datasheet "stability" figure. **[background]**
- **LoRa sync accuracy reported in the literature** (from a 2024 review):
  - Interrupt-based low-layer timestamping with LoRa: ~15 µs.
  - Another LoRa method: ~1 µs at 100 m, with few setup details.
  - Wireless sync in sensor networks generally reaches the µs range.
  - Ranging-based sync with Semtech SX1280 (2.4 GHz LoRa): 30 ps at 1 s averaging and a maximum of 3 ns over a day, on a 170 m link.
  — [Sensors/PMC11991044, "Nanosecond Time Synchronization over a 2.4 GHz Long-Range Wireless Link" (2024)](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC11991044/) **[snippet]**
- **LoRaWAN Class-B beacons** provide network-wide time beacons. A dataset study examines their accuracy and reliability and their susceptibility to interference and misconfiguration. — [PMC10490483](https://pmc.ncbi.nlm.nih.gov/articles/PMC10490483) **[snippet]**
- **Long-range sync methods for LoRaWAN** (GNSS, GPS resampling, LongShoT) are compared in a QUT paper. — [arXiv 2106.12117](https://arxiv.org/pdf/2106.12117) **[snippet]**
- **FM-RDS** gives "limited but usable" sync for time-slotted LoRa. — [arXiv 2012.07480](https://arxiv.org/pdf/2012.07480.pdf) **[snippet]**
- **Out-of-band sync channel (TDMA scheme):** millisecond-level accuracy. — [arXiv 2605.23588 (2026)](https://arxiv.org/html/2605.23588) **[snippet]**
- **An independent time reference, even a less accurate one, improves resilience of authenticated GNSS.** — [Fernandez et al., ION ITM 2020](https://web.stanford.edu/group/scpnt/gpslab/pubs/papers/Fernandez_ION_ITM_2020_time_sync_paper.pdf) **[snippet]** (already cited)

### Inferences
- **Recommended layered timing design:**
  - **L0: Galileo/GPS PPS** disciplines the node oscillator (1PPS → MCU timer capture → servo).
  - **L1: TCXO holdover.** A 0.5–2 ppm TCXO costs ~€1–3 **[estimate]**. Once GNSS-disciplined (residual ~0.1–0.5 ppm), it holds ≤1 ms for ~30 min to ~3 h.
  - **L2: LoRa time beacons.**
    - Use reference-broadcast sync (RBS), where receivers compare their arrival times of the same broadcast, so sender-side jitter cancels.
    - Or use a gateway beacon timestamped at the TX-done interrupt.
    - A gateway beacon at 3–4 km adds ~10–13 µs of propagation delay. That delay is known for fixed nodes and can be subtracted.
    - Expected accuracy is ~10–100 µs. **[estimate, consistent with the 15 µs result above]** Elson/Girod/Estrin's RBS (OSDI 2002) is the classic reference. **[background, not fetched]**
  - **L3: acoustic self-calibration.** Known acoustic events (a scheduled loudspeaker chirp, a passing boat or an aircraft tracked by ADS-B) let the server estimate per-node clock bias jointly with source position, in the calibration-source idea of the 2019 EURASIP paper.
- **The gateway can itself become a time anchor.** Place it out of jamming line of sight, or give it a better oscillator (OCXO) or a wired NTP/PTP backhaul. It then keeps the whole star in sync over LoRa while every node's GNSS is jammed.
  - **This is a stronger "resilience under jamming" story than OSNMA, and it should replace the brief's implication that Galileo alone protects the network.**
- **NTP over LoRa** is technically possible but wasteful. Each round trip costs two airtimes (for example ~2 × 60–1,600 ms), and uplink duty cycle is scarce. One-way beacons or RBS (downlink only, one transmission serving all nodes) are better under the EU duty-cycle rules (§5).
- **Cellular network time** (NITZ, or NTP over LTE/5G) is a further fallback where coverage exists. Orange 5G is listed for Tulcea and Galați, and a 5G project targets 19 Delta localities (§5). Accuracy is typically ms to tens of ms **[background]**, which is acceptable only for bearing-based or coarse fusion.

### Gaps
- No primary measurement of LoRaWAN Class-B beacon timing accuracy was retrieved. The figure cited in the dataset paper was garbled in the snippet.
- No fetched source on TCXO prices or field temperature-induced drift for outdoor enclosures.

---

## 3. OSNMA: what it actually adds to a fixed acoustic node, and cheap spoofing detection

### Takeaway
This section extends galileo_tech_feasibility.md §1.
- **What OSNMA does:** it authenticates Galileo I/NAV navigation and timing data (ADKD 0/12/4). It does not authenticate the ranging signal. It does not stop jamming. Meaconing/replay and receiver-time manipulation have passed OSNMA checks.
- **What that means for Urechea:**
  - OSNMA mostly detects crude synthetic spoofing.
  - It provides a defensible "authenticated time and position" flag on each detection record.
  - It does not keep the network synchronised under attack.
- **The brief's claim is wrong as written:** "OSNMA protects the network against GNSS spoofing" should become "OSNMA plus position-hold consistency checks flag spoofing; holdover and LoRa sync keep the network running."
- **Main threat model:** spoofing is common-mode across nodes 3–4 km apart, so it barely affects TDoA (urechea.md §4). Jamming is the real operational threat, and OSNMA is irrelevant to it.

### Cited Findings
- **Service status:** OSNMA Initial Service was declared on 24 Jul 2025 and is free. It authenticates navigation data (ADKD 0, 12 and 4, the timing parameters), not ranging. — [EUSPA](https://www.euspa.europa.eu/newsroom-events/news/testing-operations-galileo-osnma-service-now-available-users); [GSC FAQ](https://www.gsc-europa.eu/galileo/faq) (both already cited in galileo_tech_feasibility.md)
- **What it does not do:**
  - OSNMA "does not protect against jamming" and "does not prevent the occurrence of all kinds of spoofing". — [GSC FAQ](https://www.gsc-europa.eu/galileo/faq)
  - It "complements" anti-jamming measures but does not counter jamming. — [EC DEFIS, 8 Sep 2025](https://defence-industry-space.ec.europa.eu/observer-how-galileo-osnma-helps-counter-gnss-spoofing-2025-09-08_en)
- **Known bypasses:**
  - With meaconing, OSNMA without an auxiliary time-consistency check gave a "green light". — [Inside GNSS](https://insidegnss.com/osnma-necessary-but-not-sufficient-for-gnss-security/) **[snippet]**
  - Time-sync replay and forgery attacks passed OSNMA on commercial and SDR receivers. — [arXiv 2501.09246](https://arxiv.org/abs/2501.09246)
- **Loose time-sync requirement:** the receiver's clock must be within 30 s of Galileo System Time nominally, or within TL+300 s to use slow MACs. — [GSC FAQ](https://www.gsc-europa.eu/galileo/faq)
- **Low-cost receivers with OSNMA:**
  - u-blox ZED-F9P from firmware 1.51. — [Holybro](https://docs.holybro.com/gps-and-rtk-system/f9p-h-rtk-series/galileo-osnma-support)
  - u-blox NEO-F10T (timing, L1/L5) from 2025. — [u-blox](https://www.u-blox.com/en/latest-update-for-neo-f10t) **[snippet]**
  - u-blox M10: OSNMA support not confirmed (see galileo_tech_feasibility.md §3).
  - OSNMAlib can verify server-side from raw UBX RXM-SFRBX pages. — [OSNMAlib](https://github.com/Algafix/OSNMA)
- **Evaluation in real conditions:** ESA tested OSNMA at Jammertest and "a future Signal Authentication Service will complement OSNMA". — [ESA, 24 Feb 2026](https://www.esa.int/Applications/Satellite_navigation/Galileo_vs._spoofing_ESA_tests_in_real-world_environments)

### Inferences
- **What OSNMA realistically adds per node:**
  - (1) It rejects `gps-sdr-sim`-style synthetic Galileo signals with forged ephemerides.
  - (2) It provides an authenticated GST/UTC parameter set (ADKD 4) for evidence-grade timestamps on detection logs, which is useful for attribution or NATO/MApN reporting.
  - (3) It is a status bit for the fusion server ("node N time source authenticated / not authenticated").
  - It does nothing for (a) jamming, (b) a meaconer re-radiating real Galileo with a delay, or (c) a node whose holdover clock drifted more than 30 s. (c) is unlikely with a TCXO.
- **Position-hold as a cheap spoofing detector (works without OSNMA):**
  - Nodes are fixed. Survey the position once (averaging over hours), then run the receiver in fixed-position timing mode. Timing modules (F10T) support this, and the u-blox M8T/M10 "time mode" is **[background]**.
  - Alarm on any of:
    - an apparent position jump of more than ~10–50 m,
    - a PPS phase step of more than ~1 µs versus the TCXO-predicted phase,
    - a C/N0 jump across all satellites,
    - disagreement between Galileo-only and GPS-only time solutions,
    - an AGC jump (jamming indicator).
  - A spoofer must then move every node's time consistently and slowly to stay undetected. Even if it succeeded, the acoustic effect is millimetres (common-mode cancellation; urechea.md §4). **[background/inference]**
- **OSNMA is circular for timing.** It needs an independent clock within 30 s, and that clock is the TCXO/LoRa layer from §2. That layer, not OSNMA, is the real trust anchor during an attack.
- **Hardware implication:**
  - On-node OSNMA with u-blox currently means F9P (~€150+) or F10T (price not fetched, likely tens of €). **[estimate]**
  - For a "cheap node", a pragmatic split is an M10-class receiver at the node and server-side OSNMA on forwarded nav bits. LoRa bandwidth rules out forwarding nav pages regularly, so this works only for occasional audits.
  - The alternative is to authenticate only at the gateway and use it as the LoRa time anchor.

### Gaps
- No confirmed list of OSNMA-capable receivers under about €30.
- No source on whether ADKD 4 authenticated timing is offered or endorsed for timing users. A Galileo Timing Service is still in development per ESA **[snippet]**.

---

## 4. GNSS interference in the Black Sea / Danube Delta / Tulcea / Galați, 2024–2026

### Takeaway
Interference is documented and recurring: jamming and spoofing near Tulcea, Babadag, Galați, Brăila and Reni, plus the Romanian Chief of Defence's statement that it happens "weekly". **However, almost all evidence comes from aircraft (ADS-B at altitude), ships and a stratospheric balloon. I found no source on ground-level GNSS timing outages in Tulcea or Galați.** A ground node sees a distant jammer only within radio line of sight, so it is plausibly far less affected than aircraft. Proximity to the Ukrainian border (Reni/Izmail, under Russian drone attack) makes local or airborne EW possible. Design for multi-hour GNSS loss anyway.

### Cited Findings
- **Spire report (24 Sep 2025):** jamming and spoofing persisted in the Romanian FIR, over the Danube Delta and around Crimea from mid-2024, "most of which originated from Russian-controlled Crimea".
  - **Tulcea–Babadag, 8 Oct 2024:** spoofing, with at least 10% of aircraft having no valid positional accuracy (NACp = 0).
  - **Same hex, 19 Oct 2024:** 5% of aircraft with total position failure.
  - **Galați–Reni corridor, 26 Oct 2024:** at least 5% of aircraft with NACp = 0 (17 aircraft), near the Ukrainian border.
  - Galați, Brăila and Tulcea were recurring spoofing locations from Aug 2024 to Apr 2025.
  - Spring 2025: near-daily spoofing for ships east of Constanța and south of Snake Island.
  — [Spire, "GNSS interference report: Russia – Part 4: Black Sea & Romanian airspace", 24 Sep 2025](https://spire.com/blog/space-reconnaissance/gnss-interference-report-black-sea-romanian-airspace/)
- **Romanian Chief of Defence, May 2025:** GNSS interference "occur[s] weekly" along the coast, as part of "hybrid warfare" coinciding with naval movements and drone activity. — [Spire, 24 Sep 2025](https://spire.com/blog/space-reconnaissance/gnss-interference-report-black-sea-romanian-airspace/)
- **InSpace Engineering balloon (Aug 2024, launched from Constanța):** jamming across L1, L2 and L5 and a spoofing event at ~11 km altitude, with position shifted toward Simferopol. — [Spire](https://spire.com/blog/space-reconnaissance/gnss-interference-report-black-sea-romanian-airspace/); [RoInSpace](https://roinspace.com/mission-in-the-stratosphere-documentation-of-gps-jamming-over-the-black-sea/)
- **Spread east, Oct 2025:** an analysis (based on Spire, OPSGROUP and InSpace) says interference extended into the Galați–Reni corridor as a deliberate progressive coverage of Romanian territory. — [Bursa, Oct 2025](https://www.bursa.ro/black-sea-under-electronic-control-russian-jamming-rewrites-the-rules-of-navigation-20063751) **[snippet]**
- **Most affected counties:** a Romanian report named Galați, Tulcea, Constanța, Iași and Vaslui. — [Digi24](https://www.digi24.ro/stiri/externe/semnalul-gps-din-tarile-baltice-este-perturbat-iar-bruiajul-vine-de-la-o-baza-militara-secreta-rusa-si-romania-semnaleaza-probleme-3367257) **[snippet, ~2024]**; [IPN, Prut corridor](https://ipn.md/en/print/russias-hybrid-warfare-in-space-of-gps-waves-along-the-prut-river--7978_1104640.html) **[snippet]**
- **2026 data:**
  - EASA data (30 days to 23 Sep 2026) ranked the Bucharest FIR second for interference. — [flysafe.zone](https://flysafe.zone/briefings/black-sea-gps-spoofing-2026/) **[snippet; secondary]** (already in urechea.md)
  - EASA publishes GNSS-outage advisories. — [EASA](https://www.easa.europa.eu/en/domains/air-operations/global-navigation-satellite-system-outages-and-alterations)

### Inferences
- **Line of sight protects ground nodes from distant jammers.** Over flat terrain the radio horizon between a 2 m antenna and a 30 m mast is ~6 + ~23 ≈ 29 km (4/3-earth model, √(2h) km per antenna height). **[background calc]**
  - Jammers in Crimea (~300+ km from Tulcea) reach aircraft at altitude but not ground receivers in the Delta.
  - Ground-level outages therefore need local sources: airborne EW (drones carrying jammers or spoofers), shipborne EW on the Danube or Black Sea, or emitters across the river in Ukraine. Reni and Izmail are 1–10 km from Romanian territory near Galați/Isaccea.
  - Expect intermittent, local, and possibly drone-correlated jamming exactly when the network is needed. **[inference]**
- **Design implication:** jamming that coincides with drone raids is the worst case, so holdover (§2) is the key requirement. A node should keep logging AGC, C/N0 and jamming indicators: as a by-product, the network becomes a ground-level GNSS interference monitor for Tulcea/Galați. That is a genuine Galileo/EGNOS-relevant data product and a possible pitch extra.

### Gaps
- No source on ground-level GNSS timing loss (agriculture, telecom base stations, power grid) in Tulcea or Galați.
- No AMRP, ANCOM or Romanian Naval Authority NOTAM/NAVWARN text retrieved for 2026.
- GPSJam/Flightradar 2026 heatmaps for the Delta were not retrieved.
- Galmon/OSNMA monitoring stations in Romania were not checked.

---

## 5. LoRa / LoRaWAN: regulation, airtime, range, topology, coverage

### Takeaway
A 10–20-byte alert fits LoRa well. It takes 60–250 ms airtime at SF7–SF9 and ~1–1.8 s at SF12. Under the 1% duty-cycle sub-bands (36 s/h), that allows ~20 (SF12) to ~500 (SF7) LoRaWAN messages per hour per node, which is ample for alerts. The 869.4–869.65 MHz "P" sub-band allows 10%, which suits an alert channel. Range over water and reed beds is the real uncertainty. Low-mounted (~2 m) nodes in published over-water and riverside studies reach ~1–2 km, while elevated gateways reach 5–10+ km. Use a star topology with 1–2 elevated gateways per cluster rather than mesh. Public LoRaWAN coverage in Tulcea and Galați is unverified and likely negligible.

### Cited Findings
- **EU868 sub-bands (ETSI EN 300 220-2 V3.2.1, §4.3.3, 2018-06):**

  | Sub-band | Frequency | Duty cycle |
  |---|---|---|
  | K | 863–865 MHz | 0.1% |
  | L | 865–868 MHz | 1% |
  | M | 868.0–868.6 MHz | 1% (the default LoRaWAN channels) |
  | N | 868.7–869.2 MHz | 0.1% |
  | P | 869.4–869.65 MHz | 10% |
  | Q | 869.7–870 MHz | 1% |

  — [The Things Network, "Duty cycle"](https://www.thethingsnetwork.org/docs/lorawan/duty-cycle/) (accessed 28 Nov 2026)
- **TTN community fair use:** 30 s of uplink airtime per node per day and 10 downlinks per day. This does not apply to private networks, although legal limits still apply. — [TTN](https://www.thethingsnetwork.org/docs/lorawan/duty-cycle/)
- **ANCOM (Romania) interface regulations:**
  - Short-range devices are regulated through RO-IR 01 (non-specific SRD).
  - Search snippets indicate an earlier edition listed 0.1% for a device type in 868–868.6 MHz, which conflicts with the EU 1% value. The current V3 PDF could not be fetched (TLS certificate error), so this is unresolved.
  - RO-IR SRD-03 (wideband data, 863–868 MHz, harmonised by EU Implementing Decision 2025/105) sets 10% for network access points and 2.8% for other devices. This covers wideband systems, not narrowband LoRa.
  - Alarm-device bands RO-IR 07 / SRD-06: 868.6–868.7 MHz at ≤1% and 869.25–869.3 MHz at ≤0.1%. These are reserved for alarms. The 869.2–869.25 / 869.65–869.7 social-alarm bands should be checked as a possible dedicated alert channel.
  — [ANCOM RO-IR01 V3](https://www.ancom.ro/en/uploads/links_files/RO_IR01_SRD_nespecifice_RED_V3_en.pdf); [ANCOM RO-IR SRD-03 2025](https://sitevechi.ancom.ro/en/uploads/links_files/RO_IR_SRD_03_Wideband_data_transmission_devices_en_20251.pdf); [ANCOM SRD-06 alarms 2025](https://sitevechi.ancom.ro/en/uploads/links_files/RO_IR_SRD_06_Alarm_systems_en_20251.pdf) **[all snippet]**
- **[calc] Time on air** (Semtech SX127x formula; BW 125 kHz, CR 4/5, 8-symbol preamble, explicit header, CRC on, low-data-rate optimisation at SF11/12; LoRaWAN adds 13 B MAC overhead):

  | App payload | SF7 | SF8 | SF9 | SF10 | SF11 | SF12 |
  |---|---|---|---|---|---|---|
  | 10 B LoRaWAN | 62 ms | 113 ms | 206 ms | 371 ms | 823 ms | 1483 ms |
  | 15 B LoRaWAN | 67 ms | 123 ms | 226 ms | 412 ms | 905 ms | 1647 ms |
  | 20 B LoRaWAN | 72 ms | 134 ms | 247 ms | 453 ms | 987 ms | 1810 ms |
  | 15 B raw LoRa (P2P) | 46 ms | 93 ms | 165 ms | 330 ms | 660 ms | 1155 ms |

  - Messages per hour per node for a 15 B LoRaWAN payload:

    | Duty cycle | SF7 | SF9 | SF10 | SF12 |
    |---|---|---|---|---|
    | 1% | ~540 | ~160 | ~87 | ~22 |
    | 0.1% | ~54 | ~16 | – | ~2 |
    | 10% (P sub-band) | ~5,400 | – | – | ~220 |

  - Under the TTN fair-use policy: ~450/day at SF7 and ~18/day at SF12.
  - **Duty cycle is a rolling budget.** After one SF12 uplink of 1.65 s, a 1% device must stay silent on that sub-band for ~163 s. That matters if a second, updated alert is needed quickly. Spreading across sub-bands (M, L and P) or using lower SF avoids this.
- **Range field data (none from wetlands specifically):**
  - **Near-surface links over semitropical rivers** (Colima, Mexico): water and vegetation noticeably degrade the signal, and the authors fit path-loss models. — [Sensors 2021, PMC8540641](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC8540641/) **[snippet]**
  - **Open radio buoy:**
    - Ranges were 1.2 km and 2.3 km at two lakes, and 1.8 km over the Oslofjord.
    - The authors attribute part of the limit to foliage.
    — [arXiv 2601.05615 (ORB, 2026)](https://arxiv.org/pdf/2601.05615) **[snippet]**
  - **Remote headwater catchments:**
    - Links reached up to nearly 2 km.
    - A buoy network with a 3–4 km "ideal" range achieved ~400 m once deployed.
    — [Scientific Reports 2023, s41598-023-45474-9](https://link.springer.com/10.1038/s41598-023-45474-9) **[snippet]**
  - **Estuary:** tides significantly affected over-water range and reliability at low node heights, which is relevant to Delta water-level swings. — [PMC7411957](https://pmc.ncbi.nlm.nih.gov/articles/PMC7411957) **[snippet]**
  - **Marine LoRaWAN:** 8.33 km in worst-case settings. — [PMC6679513](https://pmc.ncbi.nlm.nih.gov/articles/PMC6679513) **[snippet]**
- **Public coverage:**
  - No TTN community or gateway was found for Tulcea or Galați. Romanian TTN communities exist in Bucharest, Măgurele, Bacău and Sfântu Gheorghe. — [TTN Bacău](https://www.thethingsnetwork.org/community/bacau/); [TTN Bucharest](https://www.thethingsnetwork.org/community/bucharest/) **[snippet]**
  - No Orange Romania NB-IoT, LTE-M or LoRaWAN coverage data for these cities was found.
  - Orange lists 5G upgrades in Galați (2026) and Tulcea (2024).
  - An EU-funded project targets 5G SA and edge cloud for 19 hard-to-reach localities in Tulcea county (Delta).
  — [Orange Romania IoT page](https://www.orange.ro/business/industrii/smart-city/retele-iot-si-conectarea-senzorilor/); [Orange Innovation Report 2026](https://www.orange.ro/docs/pdf/FINAL_Digital_HR_Orange_InnovationReport2026_210x297+5.pdf); [Romania Insider, 2024](https://romania-insider.com/orange-5g-danube-delta-romania-2024) **[snippet]**

### Inferences
- **Topology recommendation: private LoRaWAN star (or raw-LoRa star).**
  - Mount 1–2 gateways per cluster high up: water towers, church towers, ARCID/ISU masts or wind turbines in Tulcea county.
  - Backhaul over LTE/5G or fibre, with a satellite or second-operator fallback.
  - Nodes 3–4 km apart need antennas at 3–6 m on poles. Reed (Phragmites, 2–4 m tall) blocks the first Fresnel zone of low antennas. At 868 MHz over 4 km the first Fresnel radius at mid-path is ~11 m. **[background calc: r = 17.32·√(d/(4f)), d in km, f in GHz]** So ~2 m nodes will lose a lot of signal, as the riverine and buoy studies suggest. **[inference]**
- **Mesh (Meshtastic or LoRa flood mesh) is the wrong default for alerts.**
  - Each hop adds an airtime plus random back-off, and it re-spends duty-cycle budget at every relay.
  - Meshtastic's managed flooding has a default hop limit of 3. **[background]**
  - Use mesh or relay only as a fallback for 1–2 isolated Delta nodes. Better: a dedicated solar repeater/gateway on a high point.
- **Channel plan:**
  - Use the M sub-band (1%) for routine heartbeat and status at SF9–SF10.
  - Reserve the P sub-band (869.4–869.65 MHz, 10%, up to 500 mW ERP in ERC Rec 70-03 **[background]**) for alerts and gateway time beacons. The P band is also the LoRaWAN RX2 downlink default, so in practice a private network must plan around that.
- **Payload sketch** (~16 B, fits SF7–SF10):
  - node ID (2 B)
  - event ID (2 B)
  - onset GNSS-time in µs since the epoch minute (4 B)
  - dominant frequency (2 B)
  - confidence (1 B)
  - SNR or level (1 B)
  - optional bearing (2 B)
  - flags (1 B): GNSS/OSNMA/holdover status
  - battery (1 B)
- **Larger snippets need a separate path.** Sending feature snippets for server cross-correlation (§1) needs hundreds of bytes. That means multiple frames at SF7, or a separate higher-rate link such as LTE/5G where available. **[inference]**

### Gaps
- Current ANCOM RO-IR 01 duty-cycle values for 868–868.6 MHz could not be read (TLS error). The snippet suggests a possible national deviation, so verify directly.
- No LoRa measurement campaign in the Danube Delta or a comparable reed-bed wetland was found.
- Helium hotspot density in Tulcea and Galați was not checked (no explorer data retrieved).
- Vodafone/Orange NB-IoT and LTE-M coverage in the Delta was not found.

---

## 6. Kinéis satellite IoT (and EU GOVSATCOM / IRIS²) as the backup channel

### Takeaway
Kinéis is real and operational: 25 satellites deployed 2024–2025, commercial service from ~June 2025, 20 ground stations. The official latency claim is "usually within a few minutes", with a maximum of ~15 minutes. Third-party sources say minutes to hours, and one says 2–4 h on average. A piston Shahed crosses a 3–5 km detection zone in 1–2 minutes, so **Kinéis cannot carry real-time alerts.** It fits health, heartbeat, tamper and daily-log backup for isolated Delta nodes, and post-event evidence upload within its ~19-byte message budget. GOVSATCOM went live in January 2026 for government users. IRIS² services are expected from 2029. Neither is a hackathon-stage channel for cheap nodes.

### Cited Findings
- **Kinéis official (FAQ, accessed 28 Nov 2026):** "25 nanosatellites dedicated to IoT and AIS connectivity" in LEO, 20 ground stations worldwide and a 24/7 service centre. Delivery is "usually within a few minutes, depending on their location". Devices send "a few messages per day", with very low power and multi-year battery life. — [Kinéis FAQ](https://kineis.com/en/faqs/)
- **Constellation completion:** the final Electron launch was in March 2025, completing 25 satellites in 5 launches (~643 km orbit). — [bcsatellite.net](https://www.bcsatellite.net/blog/rocket-lab-completes-kineis-iot-satellite-constellation-deployment/); [Satnews, 20 Sep 2024](https://satnews.com/2024/09/20/rocket-labs-successful-launch-today-of-kineis-killed-the-radiot-star-after-yesterdays-abort/) **[snippet]**
- **Stated service level (secondary reporting, Mar 2025):** commercial services from 1 June 2025, with a "maximum data latency of 15 minutes" and up to 96 messages per day (19 B each). — [search summary of a Mar 2025 report](https://www.bcsatellite.net/blog/rocket-lab-completes-kineis-iot-satellite-constellation-deployment/) **[snippet]**
- **Other latency figures:**
  - "15 to 20 minutes", planned. — [Daily Galaxy, Sep 2024](https://dailygalaxy.com/2024/09/rocket-lab-kineis-satellites-global-iot/) **[snippet]**
  - Maximum 15 minutes to the end user via 20 ground stations. — [IoT Business News, 22 Aug 2024](https://iotbusinessnews.com/2024/08/22/98110-kineis-space-connectivity-for-the-internet-of-things-revolutionizes-early-detection-of-forest-fires/) **[snippet]**
  - **Conflicting:** "coverage of any point on Earth at least 4–6 times per day with average latency of 2–4 hours… store-and-forward". — [France 2030 AI profile](https://france2030.ai/sectors/space/kineis-iot-satellites/) **[snippet; low-authority aggregator, possibly describing the legacy Argos-era service]**
  - "Minutes to hours". — [Hubble comparison, 2026](https://hubble.com/community/comparisons/direct-to-device-satellite-iot-in-2026-every-option-compared/) **[snippet; competitor-authored]**
- **Pass interval:** a 2026 volcano-monitoring preprint using Kinéis reports satellite passes about every 15 minutes with the full constellation. — [Moiroux-Arvis et al., Volcanica preprint 2026](https://www.jvolcanica.org/docs/preprints/Moiroux_Arvis-et-al_2026_Volcanica_preprint.pdf) **[snippet]**
- **KIM2 module:** 19-byte uplink and 16-byte downlink, with bidirectional acknowledgement. Tx frame under 1 s (vendor page). — [KIM2 datasheet v0.3 (CLS, Jan 2024)](https://telemetry.groupcls.com/wp-content/uploads/2024/01/KINEIS-NT-22-0600-KIM2-Datasheet-v0.3.pdf); [Ground Control KIM2 page](https://www.groundcontrol.com/product/kim2-module/) **[snippet]**
- **GOVSATCOM:** initial service went live on 14 Jan 2026, pooling 8 satellites from 5 member states (FR, ES, IT, GR, LU) for government and military users. Expansion in 2027. Final operational capability and IRIS² integration in 2029. — [European Spaceflight](https://europeanspaceflight.com/?p=6000); [Bloomberg, 27 Jan 2026](https://www.bloomberg.com/news/articles/2026-01-27/eu-deploys-first-satellite-service-in-bid-to-limit-us-dependence); [GOVSATCOM factsheet, Feb/Mar 2026](https://www.protothema.gr/files/2026-03-12/govsatcom_facthseet_vf.pdf); [EUSPA, Cyprus first operational use](https://www.euspa.europa.eu/newsroom-events/news/cyprus-first-operational-use-govsatcom-hub) **[snippet]**
- **IRIS²:** services expected from 2029, according to the Commissioner and the EU GOVSATCOM Hub page. Ka satellites start launching in 2029. The commercial Ku LEO layer is expected around mid-2032. Some outlets call the 2030 operational date "aspirational" given Eutelsat's finances. — [AOL/Reuters, Kubilius](https://www.aol.com/articles/eus-kubilius-confident-iris2-start-090546364.html); [EU Space, "accelerating IRIS²"](https://eu-space.europa.eu/news/observer-how-european-union-accelerating-and-reinforcing-iris2); [TechSpot](https://www.techspot.com/news/111164-europe-answer-starlink-officially-starting-come-online.html) **[snippet]**

### Inferences
- **Latency is set by the ground segment.** With ~25 satellites, the time to the next pass at 45° N is plausibly minutes (the ~15 min pass interval). The delay to a ground station in view depends on Kinéis's station network. With 20 stations, a "few minutes" average and ~15 min worst case is plausible over Europe. **[inference; no independent measurement]**
- **Not a real-time alert channel.** Even the best case of "a few minutes" exceeds the 1–2 minutes a Shahed spends between first detection and overhead (§7). Use Kinéis for:
  - (a) a daily node-health message (battery, GNSS/jamming statistics, tamper),
  - (b) a "node detected something at time T" log for post-event fusion and evidence,
  - (c) a tamper or theft alarm.
- **Message budget:** 19 B per message and tens of messages per day (96/day was stated). That is enough for a compressed event record, not a stream.
- **Brief wording:** keep the idea but reword "backup channel for isolated Delta areas" as "**backup telemetry and evidence channel**". For real-time alerts from isolated nodes, use a LoRa repeater toward a gateway with cellular or wired backhaul.
- **EU sovereign alternatives:** GOVSATCOM and IRIS² are relevant to the C2 backhaul of an ISU/MApN-integrated system later (2027–2029+). They are not a node-level radio. Mention them as a roadmap item, not a component.

### Gaps
- No independently measured Kinéis end-to-end latency in Europe.
- KIM1/KIM2 module price and TX power/current not retrieved. The datasheet was found but not read in full.
- Kinéis service pricing per message not found.
- No confirmation of how many of the 20 ground stations are in or near Europe.

---

## 7. End-to-end latency budget versus drone flight time

### Takeaway
Detection-to-server latency over LoRa can be about 5–15 s. Acoustic propagation alone adds 9–15 s at 3–5 km, during which a piston Shahed covers a further ~0.45–0.75 km. A piston Shahed (150–185 km/h ≈ 42–51 m/s ≈ 2.5–3.1 km/min) detected at 3–5 km gives about **1–1.6 min to overhead and ~40–80 s of usable warning after processing**. That is more than radar-cued RO-ALERT achieves locally, but only for the points the drone flies over next. Jet Geran-3 types (~370–600 km/h) cut this to ~15–40 s. The alert dissemination leg (RO-ALERT/IGSU), not the sensor network, will probably dominate.

### Cited Findings
- **Piston Shahed-136 / Geran-2:** ~185 km/h maximum; Ukraine's HUR gives 150–180 km/h. — [Wikipedia (HESA Shahed 136)](https://wikipedia.com/wiki/Geran-2); [GUR War&Sanctions, Geran-2](https://war-sanctions.gur.gov.ua/en/uav/336) **[snippet]**
- **Jet Geran-3 / Shahed-238:**
  - ~300–370 km/h with the Chinese engine, up to 550–600 km/h with other engines. Brave1 says up to 370 km/h. Ukrainian experts say 400–450 km/h is the aerodynamic maximum. — [CSIS Missile Threat, Shahed-238](https://missilethreat.csis.org/missile/shahed-238/); [Ukrainska Pravda, 19 May 2026](https://www.pravda.com.ua/eng/articles/2026/05/19/8035370/) **[snippet]**
  - Geran-3 hit Kyiv in June 2025, "3× faster". — [Euromaidan Press, 11 Jun 2025](https://euromaidanpress.com/2025/06/11/russia-jet-powered-geran-3-drone-hits-kyiv/) **[snippet]**
- **Acoustic detection range:** FENEK states Shahed detection up to 3 km. Askalon cites ~5–7 km in favourable conditions. — [Defence Blog](https://defence-blog.com/?p=95026); [Askalon](https://askalonindustries.com/acoustic-drone-detection-latvia-lessons/) (already cited in urechea.md)
- **Romanian response times:** fell from 80 min to 11 min to 5 min (2026 incidents). — [OSW, 6 Oct 2026](https://www.osw.waw.pl/en/publikacje/analyses/2026-10-06/more-resolve-resources-romania-and-drone-threat) (already in urechea.md)
- **LoRa airtime:** 60 ms to 1.8 s per alert (§5 [calc]).
- **Kinéis delivery:** minutes, up to ~15 min (§6).

### Inferences
- **[calc/estimate] Latency budget, piston Shahed at 51 m/s, first detection at R = 3 km (and 5 km):**

| Stage | Time | Note |
|---|---|---|
| Acoustic propagation from drone to node | 8.7 s (14.6 s) | R / 343 m/s. The drone flies on another ~450 m (~740 m) meanwhile, so the "detected" position is stale. [calc] |
| Detection: FFT/feature windows, e.g. 1 s windows with 2-of-3 confirmation | 2–3 s | [estimate] |
| Node decision and packet build | <0.1 s | [estimate] |
| LoRa uplink (SF9 ~0.23 s, SF12 ~1.6 s) plus duty-cycle or LBT wait | 0.2–2 s (worst case up to a few min if the duty-cycle budget is exhausted) | [calc] |
| Gateway to network server to app (LTE backhaul) | 0.2–1 s | [estimate] |
| Fusion: wait for ≥3 nodes to detect the same event, then TDoA/track | 3–10 s | Other nodes hear the drone later as it approaches. [estimate] |
| **Subtotal: drone emits sound → located track at server** | **~15–25 s (R = 3 km); ~20–30 s (R = 5 km)** | [estimate] |
| Alert to IGSU/ISU dispatcher (dashboard, push) | 1–5 s automatic; minutes if a human confirms | [estimate] |
| Alert to civilians (RO-ALERT cell broadcast via the MAI/IGSU chain) | Unknown, likely tens of seconds to minutes including human authorisation | Not sourced here; see urechea.md for RO-ALERT critique |

- **Remaining warning time for the location under the flight path:**
  - Time from emission at R to overhead is R / v. At 3 km that is ~59 s, at 5 km ~98 s.
  - Subtracting the ~15–30 s pipeline leaves ~35–70 s of usable warning for the node's own location, before human-in-the-loop dissemination.
  - Down-track locations get more: each network "hop" of 3.5 km adds ~70 s of lead time. A linear chain of nodes along the Danube corridor (Isaccea → Tulcea or Galați) can give towns 5–15 minutes of warning, if the drone's heading is predicted from the track. **[inference]**
- **Jet Geran-3 at ~100–170 m/s:** R / v at 3 km is 18–30 s, which is roughly equal to the pipeline. Local warning is close to zero, and value comes only from down-track prediction. Faster drones also arrive with a larger Mach-angle offset between heard and true position. **[inference]**
- **Design consequences:**
  - (1) The first-detecting node should send an immediate single-node "something heard, bearing/level" alert rather than wait for TDoA fusion. Fusion refines it later.
  - (2) Keep alerts on low SF (SF7–SF9) and the 10% P sub-band so duty-cycle back-off never delays an alert.
  - (3) Timing accuracy (§1) has essentially no effect on latency. The latency is in detection windows, acoustic propagation, multi-node association and human dissemination.
  - (4) Satellite IoT has no role in the real-time path.

### Gaps
- No sourced figure for RO-ALERT end-to-end dissemination latency (decision to handset) in drone incidents.
- No published Shahed acoustic detection-to-alert latency from Sky Fortress or other fielded networks.
- Shahed cruise altitude over Romania (which affects slant range and 3-D geometry) not sourced in this session.
