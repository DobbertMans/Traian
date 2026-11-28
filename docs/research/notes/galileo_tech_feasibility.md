# Galileo-based components of "Proof of Place" (A) and "Urechea" (B): technical feasibility, devil's-advocate view (as of 28 Nov 2026)

Method note: 20 tool calls (web search + fetch). Items marked **[snippet]** come only from search-result summaries, without a full-page read. Items marked **[unverified background]** are general engineering knowledge for which no source was fetched in this session. The report writer should treat those as hypotheses, not facts.

## 1. OSNMA status, mechanism, and what it does and does not protect against

### Takeaway
OSNMA has been an operational, free "Initial Service" since 24 July 2025. It authenticates **navigation data**: ephemeris, clock, status and timing parameters, carried on E1-B I/NAV. It does **not** authenticate the ranging signal itself. It does not stop jamming. Meaconing and replay attacks, and attacks that manipulate the receiver's time reference, have been shown to pass OSNMA checks. "OSNMA-authenticated position" therefore means "built from genuine Galileo data". It does not mean "proven location".

### Cited Findings
- The European Commission declared the OSNMA Initial Service on 24 July 2025, and EUSPA published the Service Definition Document (SDD) the same day. — [EUSPA news](https://www.euspa.europa.eu/newsroom-events/news/testing-operations-galileo-osnma-service-now-available-users); [ESA, 24 Feb 2026](https://www.esa.int/Applications/Satellite_navigation/Galileo_vs._spoofing_ESA_tests_in_real-world_environments); [EC DEFIS, 25 Aug 2025](https://defence-industry-space.ec.europa.eu/galileos-osnma-authentication-service-now-operational-2025-08-25_en)
- The declaration process included switching the broadcast OSNMA status flag from "test" to "operational". — [EUSPA pre-declaration note](https://www.euspa.europa.eu/newsroom-events/news/galileo-getting-ready-upcoming-osnma) **[snippet]**
- GSC marked one year of OSNMA in July 2026. An "OSNMA Day 2026" event exists. — [GSC](https://www.gsc-europa.eu/node/7832); [EUSPA OSNMA Day 2026](https://www.euspa.europa.eu/newsroom-events/news/galileo-osnma-day-2026) **[snippet]**
- Since December 2025, newly registered EU trucks and buses must carry a smart tachograph with OSNMA functionality. This is the first mandated mass-market use. — search summary of EUSPA/EC sources **[snippet]**
- OSNMA uses a previously unused 40-bit field in the E1-B I/NAV message and is backward compatible with older receivers. — [Navipedia (ESA)](https://gssc.esa.int/navipedia/index.php/Galileo_Open_Service_Navigation_Message_Authentication) **[snippet]**
- The authenticated data are I/NAV ephemeris, clock and status (ADKD 0 and ADKD 12, the "slow MAC" variant) and I/NAV timing parameters (ADKD 4). Other ADKDs are reserved for the future. — [GSC FAQ](https://www.gsc-europa.eu/galileo/faq)
- The scheme uses MACK sections with delayed TESLA key disclosure and an HKROOT section. The TESLA chain root (KROOT) is signed with an ECDSA public key, and that key is anchored to a Merkle tree root. — [GSC FAQ](https://www.gsc-europa.eu/galileo/faq); [arXiv 2608.01901](https://arxiv.org/pdf/2608.01901) **[snippet]**; [OSNMA SDD v1.0](https://www.gsc-europa.eu/sites/default/files/sites/all/files/Galileo-OSNMA-SDD_v1.0.pdf) (not fully read)
- **Loose time sync is mandatory.** The receiver must know Galileo System Time before processing OSNMA. The nominal requirement is 30 s. If only TL+300 s is met, the receiver may use slow MACs (ADKD12, 10-subframe delay). If neither holds, OSNMA "shall not be used". — [GSC FAQ](https://www.gsc-europa.eu/galileo/faq)
- The GSC FAQ says OSNMA "does not protect against jamming" and "does not prevent the occurrence of all kinds of spoofing". Range-level authentication is left to the future Signal Authentication Service (SAS). — [GSC FAQ](https://www.gsc-europa.eu/galileo/faq)
- ESA says the future SAS for Galileo First Generation "will complement OSNMA", and Galileo Second Generation will add Signal Range Authentication. At Jammertest (Norway), OSNMA receivers "were able to successfully distinguish" authentic messages from maliciously modified ones. ESA names no receiver models and reports no failure cases. — [ESA, 24 Feb 2026](https://www.esa.int/Applications/Satellite_navigation/Galileo_vs._spoofing_ESA_tests_in_real-world_environments)
- **Meaconing gets through.** During meaconing, or spoofing with genuine broadcast ephemerides, OSNMA without an auxiliary time-consistency check "provided the receiver with a green light". — [Inside GNSS, "OSNMA: Necessary But Not Sufficient"](https://insidegnss.com/osnma-necessary-but-not-sufficient-for-gnss-security/) **[snippet]**
- Wang et al. (arXiv 2501.09246, v1 Jan 2025, v2 Aug 2026) manipulated the receiver's local reference time so the 30 s condition still appeared to hold, then ran three attacks: time-sync replay (TSR), forgery (TSF) and dual-frequency E1+E5b forgery (TSDF). All three passed OSNMA on two commercial receivers and two open-source SDR receivers, and moved the victims to attacker-chosen positions and times. The vendors are not named in the abstract. — [arXiv 2501.09246](https://arxiv.org/abs/2501.09246)
- Forgery is possible when the receiver's clock is too far behind true time, because the adversary can then learn the delayed TESLA key in advance. — [Fernandez et al., ION ITM 2020 (Stanford)](https://web.stanford.edu/group/scpnt/gpslab/pubs/papers/Fernandez_ION_ITM_2020_time_sync_paper.pdf) **[snippet]**
- Distance-decreasing replay attacks send unpredictable bits early to create a signal advance at the victim. A 2025 GPS Solutions paper studies this. The same paper notes that decoded I/NAV availability at user terminals has been reported as "typically less than 10%" in most cases. — [GPS Solutions 2025, s10291-025-01968-9](https://link.springer.com/article/10.1007/s10291-025-01968-9) **[snippet]**
- One paper argues there are fundamental limits to securing broadcast-signal-based localization: an adversary can spoof a receiver to distant locations without capturing signals at the target site. — [arXiv 2204.11641](https://arxiv.org/pdf/2204.11641.pdf) **[snippet]**
- Public key and Merkle tree material is distributed by GSC and needs GSC website registration (Products menu or SFTP). The RCA and SCA certificates are on EUSPA without registration. — [GSC FAQ](https://www.gsc-europa.eu/galileo/faq)
- The OSNMA public key changed from ID 1 to ID 2 on 2025-12-10. Older recordings need the matching key. — [OSNMAlib README](https://github.com/Algafix/OSNMA)

### Inferences
- For idea A, the honest claim is "the device saw a Galileo signal whose navigation data verified as genuine, and its clock was within 30 s of Galileo time". It is not "the photo was taken at X". A replay or meaconing attacker with a cheap SDR can present genuine, authenticated data recorded elsewhere, with an added delay that falls within the slack. OSNMA raises the cost of naive spoofing, such as `gps-sdr-sim`-style synthetic ephemerides, but it is not proof of place. The pitch must say this.
- For idea B, OSNMA does nothing against the main threat a front-line or border sensor faces, which is jamming. It only helps the node notice crude spoofing. Under jamming the node simply loses GNSS and falls back to holdover.
- OSNMA's time requirement is circular for timing. The receiver needs an independent time source within 30 s, such as NTP, an RTC or the network. In practice the "trust anchor" for time is partly that independent source.

### Gaps
- No primary-source time-to-first-authenticated-fix (TTFAF) figure from EUSPA or GSC. The only number found is OSNMAlib's "as low as 44 s in hot start" (see section 3). Cold start needs the 6-hourly public-key/KROOT broadcast or pre-loaded material, per the GPSTest PR notes. Cold-start TTFAF is not quantified here.
- No official EUSPA statement on whether OSNMA should be used for timing applications, or on a timing-specific SDD clause (ADKD 4 covers timing parameters such as GST-UTC). Not researched in depth.

## 2. Smartphones: can Android or iOS do OSNMA?

### Takeaway
Yes, partially, on some Android phones, and this changed recently. Android's `GnssNavigationMessage` API delivers Galileo E1-B I/NAV pages (`TYPE_GAL_I`). In November 2026 the open-source GPSTest app merged a pure-Kotlin OSNMA verifier, tested on Pixel 8 Pro, Pixel 10 Pro XL and Pixel 11 Pro. Page delivery is patchy and chipset-dependent, so authentication works with gaps. The app also **cannot prove that the phone's own position fix used the authenticated data**. No source was found for iOS (see Gaps).

### Cited Findings
- **GPSTest PR #864, "Add Galileo OSNMA navigation message authentication"**, opened 29 Oct 2026 and merged as of 27 Nov 2026. It is a pure Kotlin engine with no new dependencies and supports API 24+. It reads E1-B I/NAV pages from `GnssNavigationMessage` `TYPE_GAL_I`, and tag results were cross-checked against the Rust `galileo-osnma` library. — [GitHub barbeau/gpstest PR #864](https://github.com/barbeau/gpstest/pull/864)
- Device results reported in that PR:
  - Pixel 8 Pro (Android 17), live: 6–7 Galileo satellites authenticated with the built-in key and 0 failed tags, even though under half the subframes were complete.
  - Pixel 10 Pro XL (the PR says "Samsung GNSS"), 88-minute replay: KROOT taken from the signal, 5 satellites authenticated, 241 tags OK, 0 failed.
  - Pixel 11 Pro ("MediaTek GNSS"), 31-minute replay: 4 satellites authenticated, 129 tags OK, 0 failed.
  - No Xiaomi phones or Samsung Galaxy phones were reported.
  — [PR #864](https://github.com/barbeau/gpstest/pull/864)
- Limitations stated in the PR:
  - Phones often deliver only some of the pages, because of duty cycling or E1 pilot tracking, or stop delivering after a few minutes. Authentication still works with 30–70% of pages missing.
  - Chipset quirks include duplicated pages, shifted bit layouts, swapped page halves, and 244 of 647 pages flagged "not nominal".
  - Android does not supply Galileo time per page, so the app derives it from word types 0/5/6.
  - Time check: tags are fully used only within 15 s of the reference clock, only slow MACs within 165 s, and none beyond that.
  - "The app can't tell whether the chipset's own fix used the authenticated data."
  - The built-in TESLA root key is valid only while chain 1 is in force and for about a year (until ~Nov 2027). Without the built-in key the app waits for the 6-hourly broadcast.
  - No measured TTFAF. Authentication "starts within minutes", and one screenshot shows ~1 minute to 5 authenticated satellites on the Pixel 8 Pro.
  — [PR #864](https://github.com/barbeau/gpstest/pull/864)
- An ION/IEEE PLANS 2025 paper, "Assisted NMA Proof of Concept on Android Smartphones", found that phones decode I/NAV at a low and unpredictable rate. It proposes verifying against an internet-sourced navigation-data stream (Galmon) instead of relying only on on-device decoding. — [ION abstract](https://www.ion.org/publications/abstract.cfm?articleID=18794); [ION PLANS listing](https://www.ion.org/plans/abstracts.cfm?paperID=11999) **[snippet]**
- An older Airbus/EUSPA guideline deck (dated years earlier) says Android exposes raw I/NAV page bits. At that time only some Broadcom-based phones exposed Galileo pages, and chipsets tend to favour pilot tracking (E1-C, no data) over data tracking. — [Airbus, "Guidelines: OS-NMA implementation in smartphones"](https://www.euspa.europa.eu/sites/default/files/expo/2.4_moises_navarro-gallardo_-_airbus_-_guidelines_os_nma_implementation_in_smartphones.pdf) **[snippet; old source]**
- The GSC OSNMA Info Note mentions that some Android chipsets offer a "forced tracking" mode for continuous I/NAV decoding. — [GSC OSNMA Info Note](https://www.gsc-europa.eu/sites/default/files/sites/all/files/Galileo_OSNMA_Info_Note.pdf) **[snippet]**
- OSNMAlib supports **post-processing** of Android GNSSLogger files. Live Android use requires contacting the author. — [OSNMAlib README](https://github.com/Algafix/OSNMA)
- The general GSC FAQ cites more than 700 million Galileo-enabled smartphones, but the OSNMA FAQ does not address smartphone OSNMA. — [GSC FAQ](https://www.gsc-europa.eu/galileo/faq)

### Inferences
- For a hackathon, idea A can genuinely run OSNMA verification on a phone if the team has a recent Pixel. They would fork or reuse the GPSTest Kotlin engine, or log with GNSSLogger and verify with OSNMAlib on a laptop or server. On an arbitrary Samsung or Xiaomi phone it may fail silently, so test on the team's phones first.
- The architecture gap matters for the pitch. The phone's reported `Location` comes from the chipset's own solution, which may mix GPS, GLONASS and BeiDou and does not use OSNMA. The app can only say "Galileo nav data received in this session verified". An honest design would compute or cross-check a Galileo-only position from raw measurements (`GnssMeasurement` pseudoranges) using authenticated ephemerides. That is significantly harder than 20 hours allows.
- A rooted or modified phone can also feed fake `GnssNavigationMessage` and location data to the app. Without hardware attestation (Android Key Attestation / Play Integrity, not researched here), the "cryptographic signature" only proves the app signed whatever the OS gave it.
- The external-receiver fallback is a u-blox ZED-F9P (FW ≥1.51) or NEO-F10T board connected over USB-OTG or Bluetooth, with OSNMA done on the receiver (see section 3). This is stronger evidence but costs more hardware, and the team's Arduino kit almost certainly does not include one.

### Gaps
- **iOS:** No source fetched. [unverified background] iOS has no public API for raw GNSS measurements or navigation-message bits, so on-device OSNMA on iOS is very likely impossible. Verify before stating it.
- Samsung Galaxy (Exynos/Snapdragon) and Xiaomi `TYPE_GAL_I` support: no 2025–2026 source found.
- No official EUSPA/GSC Android "OSNMA app" was found in this session. The GSC "receivers implementing OSNMA" list was not fetched.

## 3. Open-source OSNMA implementations and commercial receivers; demoing authentic vs spoofed

### Takeaway
OSNMAlib (Python, EUPL-1.2, by Aleix Galan, KU Leuven) is the best fit for a demo. It runs on the official ICD test vectors and on recorded u-blox, Septentrio, GNSS-SDR and Android GNSSLogger logs. It can also consume Galmon's live internet feed with no receiver. A credible "authentic vs tampered" demo is possible in hours by flipping bits in a recorded or test-vector file and showing MAC/tag failure. A full RF spoofing demo is not feasible or legal at a hackathon. u-blox OSNMA support is confirmed for ZED-F9P (FW 1.51) and NEO-F10T. M10 support is **not** confirmed.

### Cited Findings
- **OSNMAlib** ([github.com/Algafix/OSNMA](https://github.com/Algafix/OSNMA)):
  - Python 3.10–3.12, tested on Linux and Windows, licensed EUPL-1.2.
  - Inputs: Septentrio SBF, u-blox UBX, GNSS-SDR (UDP), Android GNSSLogger (post-processing only), and the Galmon live feed (default 86.82.68.237:10000, "useful without a receiver"). Live inputs are Septentrio over IP (GALRawINAV), u-blox over COM port, and GNSS-SDR. Custom inputs are possible via an iterator.
  - Needs the Merkle tree XML and public key XML from GSC. Without the key it runs a cold start, and it needs KROOT plus the key for a hot start.
  - Time-sync parameter defaults to 30 s and can come from NTP or the local clock.
  - Tests: `pytest icd_test_vectors.py` and `pytest test_corner_cases.py`. Sample run: `python run.py` in `custom_run/`.
  - TTFAF "as low as 44 seconds" in hot start, helped by Reed-Solomon recovery, E5b-I dual-frequency and IOD/COP linking.
  — [OSNMAlib README](https://github.com/Algafix/OSNMA)
- A Rust `galileo-osnma` library exists and was used as the reference cross-check by the GPSTest PR. — [PR #864](https://github.com/barbeau/gpstest/pull/864)
- **u-blox:**
  - ZED-F9P got OSNMA in firmware v1.51, and "all ZED-F9P now support" it. — [Holybro F9P OSNMA doc](https://docs.holybro.com/gps-and-rtk-system/f9p-h-rtk-series/galileo-osnma-support); [u-blox OSNMA firmware news](https://newelectronics.co.uk/content/news/u-blox-announces-osnma-firmware-update) **[snippet]**
  - NEO-F10T (timing module) got OSNMA via firmware, with evaluation from Q2 2025 per a March 2025 release. — [u-blox press release](https://www.u-blox.com/en/latest-update-for-neo-f10t) **[snippet]**
  - u-blox says its 9, 10 and 20 generation receivers are designed to leverage OSNMA, but this is not tied to a specific M10 SKU or firmware. — [u-blox blog](https://www.u-blox.com/en/blogs/insights/spoofing-mitigation-galileo-osnma) **[snippet]**
  - The M10 SPG 5.00 notes list UBX-SEC-SESSID, which is a configuration-lock session ID and not OSNMA. — [M10 ROM 5.00 release notes](https://cdn.sparkfun.com/assets/2/0/d/7/4/u-blox_M10_ROM_5.00_ReleaseNotes_UBX-20050981.pdf) **[snippet]**
- ESA links to a GSC list of OSNMA-capable receivers and says many existing receivers can be upgraded in software. — [ESA 2026](https://www.esa.int/Applications/Satellite_navigation/Galileo_vs._spoofing_ESA_tests_in_real-world_environments)
- GalSAS-SDR-SIM (arXiv 2608.01901, 2026) is an end-to-end simulation platform for Galileo authentication. It is relevant if the team wants simulated signals. — [arXiv 2608.01901](https://arxiv.org/pdf/2608.01901) **[snippet]**

### Inferences
- Recommended "authentic vs tampered" demo, about 2–4 hours:
  1. Run OSNMAlib on an ICD test vector or a Galmon live stream and show the green "authenticated" result.
  2. Change one ephemeris bit in a copy of the recording (or replay with a faked receiver time beyond 30 s) and show the MAC failure or OSNMA refusal.
  3. Label it honestly as "data-level tampering on recorded signal, not RF spoofing".
- Do not transmit GNSS signals at the event. RF spoofing is illegal without authorisation. This is an [unverified background] legal point that should be confirmed for Romania/EU.
- A cheap NEO-M8N (common in Arduino kits) cannot do OSNMA. The M8 tracks Galileo but has no OSNMA firmware. [M8 lacking OSNMA is inferred from no source listing it; not verified.] With an M8N, the team could stream UBX RXM-SFRBX Galileo pages to a laptop running OSNMAlib. Whether the M8 outputs Galileo I/NAV subframes via RXM-SFRBX is [unverified background], so test it.

### Gaps
- GNSS-SDR OSNMA and Galmon OSNMA features were not fetched in detail. Septentrio models with OSNMA were not enumerated.
- The location of GSC test vectors (Annex of the OSNMA receiver guidelines) and their licensing were not checked beyond OSNMAlib's bundled tests.
- Whether u-blox M10 SPG 5.10+ firmware supports OSNMA is unresolved. Check the u-blox M10 interface description for UBX-SEC-OSNMA.

## 4. Timing for acoustic TDOA: is Galileo needed at all?

### Takeaway
Acoustic TDOA needs node-to-node time sync at the ~0.1–1 ms level, because 1 ms ≈ 34 cm of sound travel. Any GNSS PPS, typically tens of ns, beats this by about 4 orders of magnitude. Arguably good NTP over LTE/Wi-Fi (low ms) would also nearly suffice. Galileo is useful here as a **common, infrastructure-free clock**, not because of its precision. OSNMA's timing contribution is marginal: it authenticates the data, not the signal arrival time, and does nothing against jamming.

### Cited Findings
- I could not retrieve the u-blox NEO-M8 datasheet TIMEPULSE accuracy value. The datasheet (UBX-15031086) has a TIMEPULSE section, and the N8UR/TAPR 2020 study measured M8N PPS against an atomic reference but its numbers were not readable in this session. — [NEO-M8 datasheet](https://www.geo.uib.no/eworkshop/uploads/Main/NEO-M8-FW3_DataSheet_-UBX-15031086.pdf) **[snippet]**; [N8UR GPS Evaluation, Aug 2020](https://hamsci.org/sites/default/files/publications/2020_TAPR_DCC/N8UR_GPS_Evaluation_August2020.pdf) **[snippet]**
- The NEO-M8 timepulse is configurable from 0.25 Hz to 10 MHz. — third-party integrator summary in search results **[snippet]**
- OSNMA authenticates timing parameters (ADKD 4, I/NAV timing) but not range or arrival time. — [GSC FAQ](https://www.gsc-europa.eu/galileo/faq)
- OSNMA does not protect against jamming. — [GSC FAQ](https://www.gsc-europa.eu/galileo/faq)
- Replay and time-manipulation attacks can shift a victim's time while passing OSNMA. — [arXiv 2501.09246](https://arxiv.org/abs/2501.09246)

### Inferences
- **Arithmetic:** c ≈ 343 m/s at 20 °C, so 1 ms = 34.3 cm, 100 µs = 3.4 cm and 1 µs = 0.34 mm. Microphone sampling sets a floor. At 16 kHz one sample is 62.5 µs ≈ 2.1 cm, and at 48 kHz it is ≈ 0.7 cm. The real error sources dominate by far: wind (several m/s, i.e. 1–3% speed error), temperature (~0.6 m/s per °C), echoes and multipath, and above all the low-frequency, quasi-tonal drone signature that makes cross-correlation peaks ambiguous. GNSS nanosecond timing is irrelevant beyond being "good enough".
- **Software timestamp error dominates on an ESP32.** The real engineering problem is latching the PPS edge to the I2S sample counter. A PPS GPIO interrupt can be used to count I2S DMA buffers, or the PPS can be injected as a marker into an audio channel. FreeRTOS interrupt latency (tens of µs) is still acceptable. [unverified background]
- **Devil's advocate.** Within ~10 km a drone is heard at most for tens of seconds, and TDOA between nodes 100–500 m apart needs a sync error ≪ (baseline / c) ≈ 0.3–1.5 s. Even 5 ms sync gives ~1.7 m range-difference error. NTP over LTE (typically a few to tens of ms, [unverified background]) would give metres to ~10 m error, which is crude but arguably usable for cueing. GNSS PPS gives an order-of-magnitude improvement and works where there is no cellular network. Front-line Ukraine and Romania's border areas may lose LTE, but GNSS is also heavily jammed there, which cuts both ways.
- **Holdover.** When GNSS is jammed, a node's crystal (~20–50 ppm) drifts about 20–50 µs per second, so 1 ms of error builds up in ~20–50 s. A TCXO (~1–2 ppm) reaches 1 ms in ~10–15 min. Holdover therefore matters, and OSNMA does not help with it. [unverified background figures]
- **Bearing-only alternative.** Direction-of-arrival from a 2–4 mic array on each node, intersecting bearings across nodes, needs only coarse cross-node sync (seconds), which weakens the "Galileo needed" argument further. Precise sync is still required between mics within one node, but that comes for free from a shared ADC/I2S clock.

### Gaps
- No source fetched for NEO-M8N or M10 PPS accuracy in ns. [unverified background] u-blox datasheets typically quote ~30 ns RMS for standard modules and ~5 ns for T-series timing modules. Verify from datasheets.
- No source fetched for typical NTP accuracy over LTE.

## 5. Acoustic drone detection on microcontrollers

### Takeaway
The KY-037/KY-038 modules in Arduino kits are analog envelope and threshold sensors with an electret capsule and comparator. They are useless for drone classification and unusable for TDOA cross-correlation. An ESP32 with an INMP441 I2S MEMS mic (60 Hz–15 kHz flat, ~62 dB SNR) plus MFCC/MFE features and a small CNN (Edge Impulse) is the realistic minimum. Published single-node accuracies of more than 90% are lab or test-set figures. Reported detection ranges cluster around ~100 m for arrays. No sourced range exists for a single INMP441 node.

### Cited Findings
- The INMP441 has a flat response from 60 Hz to 15 kHz and SNR ≈ 62 dB. An 8-mic INMP441 square array for drone detection and localization reported more than 90% detection accuracy and 0.3–0.5 m localization error under tested conditions. — [Acta Acustica 2026, "Passive acoustic detection and localization of drones using MEMS microphones and machine learning"](https://acta-acustica.edpsciences.org/articles/aacus/full_html/2026/01/aacus250134/aacus250134.html) **[snippet; full page returned 403]**
- The Hugging Face "drone-detector-tinyml-v2c1" model is an INT8 CNN on 1 s windows. It reports 98.46% accuracy and 95.45% drone recall on its test set, and is described as a research prototype, "not field-validated". — [Hugging Face Umranz/drone-detector-tinyml-v2c1](https://huggingface.co/Umranz/drone-detector-tinyml-v2c1) **[snippet]**
- EchoHawk (arXiv 2606.29589, 2026) is a reproducible acoustic pipeline for drone detection, classification and direction-finding. It includes a "cautionary study of session-level data leakage", meaning random splits inflate accuracy. — [arXiv 2606.29589](https://arxiv.org/pdf/2606.29589) **[snippet; title only]**
- Edge Impulse on ESP32 (non-drone tasks): speech recognition at 87.14% test accuracy and 266 ms latency ([Springer chapter](https://link.springer.com/chapter/10.1007/978-3-031-97907-1_17) **[snippet]**); urban-sound classification at ~90% with INT8 ([MDPI Sensors 26(9) 2854](https://www.mdpi.com/1424-8220/26/9/2854) **[snippet]**); an INMP441 + ESP32 motor-fault model at 97% validation accuracy and 5 ms inference ([GitHub smart-ear](https://github.com/ybgdon1o1/smart-ear-for-motor-based-machines) **[snippet]**).
- Range claims: package-delivery drones identified acoustically "up to 100 meters" ([arXiv 2602.09991](https://arxiv.org/pdf/2602.09991) **[snippet]**). A 2025 study ran outdoor microphone range tests and spectral analysis of UAV signatures and proposed an 8-channel array ([PMC12656299](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC12656299/) **[snippet; full text blocked by captcha]**).
- Datasets:
  - DroneAudioset (arXiv 2510.15383): 23.5 h of annotated drone-audition recordings, SNR −57.2 to −2.5 dB, recorded from the drone (search-and-rescue framing). — [arXiv 2510.15383](https://arxiv.org/html/2510.15383v1) **[snippet]**
  - DREGON: an 8-channel cube mic array on a quadrotor with ground-truth source directions, recorded from the drone. — [Loria/A. Deleforge](https://members.loria.fr/ADeleforge/?p=300) **[snippet]**
  - The IEEE SP Cup 2019 used drone-embedded audio for search and rescue. — [arXiv 1907.04655](https://arxiv.org/pdf/1907.04655) **[snippet]**
- A vendor guide cites reliable INMP441 voice pickup at ~2–3 m in a quiet room. This is speech, not drones. — [Zbotic guide](https://zbotic.in/inmp441-microphone-esp32-voice-recognition-project-guide/) **[snippet; low-quality source]**

### Inferences
- DREGON and DroneAudioset are recorded **on board** the drone (ego-noise), not by ground sensors. They are the wrong domain for Urechea. For ground-based detection the team should use ground-recorded datasets, e.g. Al-Emadi's "DroneAudioDataset" on GitHub [not fetched, unverified], or record their own with a phone and a toy drone or fan. They should cite EchoHawk's leakage warning when presenting accuracy.
- **Arduino Uno feasibility:** the ATmega328P (2 KB RAM, ~9.6 kHz practical analogRead) cannot do meaningful FFT plus classification of drone audio, and has no I2S. This is [unverified background], but these are standard ATmega328P specs. Use an ESP32 or ESP32-S3. If the kit has no ESP32, buy one (about €5–10) plus an INMP441 (about €2–4) [prices unverified], or use a laptop or phone mic as the "node" in the demo.
- **Range devil's advocate.** Small FPV/Shahed-class threats differ hugely. Shahed-136 piston engines are loud and audible at km scale [unverified], while small quadcopters are realistic at ~100 m or less for MEMS nodes. Wind noise and traffic dominate outdoors, so node density needed for coverage is high. This undermines "low-cost network covers border" claims and should be quantified honestly.
- **Why KY-038 fails:** it outputs a comparator digital output (DO) and a raw analog output (AO) from an electret with an LM393 comparator. It is AC-coupled with no anti-aliasing filter, and Uno sampling is too slow and too jittery. [unverified background; no datasheet fetched.] At best it can be an "acoustic event trigger" LED/buzzer demo.

### Gaps
- No measured outdoor detection range for a single ESP32+INMP441 node against a specific drone.
- Acta Acustica full methods (sample rate, sync, model) could not be read (HTTP 403).
- Contents of the Arduino kit (ESP32? GNSS?) are unknown, so they need to be checked by the team.

## 6. 20-hour demo plans and Copernicus imagery access

### Takeaway
Both ideas can produce honest demos in ~20 h if the satellite and crypto parts use recorded or live-feed data rather than custom RF. For A, the plan is: phone app (or GNSSLogger) → OSNMAlib or the GPSTest engine verifies → Ed25519/ECDSA signature of photo hash + position + time + OSNMA status → verifier web page that also pulls before/after Sentinel-2 via the CDSE Process API. For B, the plan is: 2–3 ESP32+INMP441 nodes (or phones/laptops) with GNSS PPS or NTP timestamps → cross-correlation TDOA on a laptop → map. Classification uses an Edge Impulse model trained on public or own recordings. The CDSE free quota is ample for a hackathon.

### Cited Findings
- CDSE Sentinel Hub free quota: 10,000 processing units (PU) per month and 300 PU/min, per a CDSE presentation and forum. — [CDSE forum](https://forum.dataspace.copernicus.eu/t/band-data-offering-disparities-from-sentinel-hub/323); [CDSE Quotas page](https://documentation.dataspace.copernicus.eu/Quotas.html) **[snippet; official page not read]**
- PU accounting: Process API and OGC requests have a small per-request charge (0.005 PU is quoted as a minimum), and PUs are deducted only on 2XX responses. — [CDSE Processing Unit definition](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Overview/ProcessingUnit.html) **[snippet]**. Caution: the search summary's "≈2 million calls" extrapolation is almost certainly wrong. PU cost scales with output size and number of bands. [unverified background] 1 PU ≈ a 512×512 px, 3-band request.
- Rate limiting is documented. — [CDSE Rate Limiting](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Overview/RateLimiting.html) **[snippet]**
- openEO on CDSE has a free-tier credit system. Users have reported unexpected quota exhaustion and account restriction. — [openEO credit usage](https://documentation.dataspace.copernicus.eu/APIs/openEO/credit_usage.html); [forum: free-tier credit exhaustion](https://forum.dataspace.copernicus.eu/t/clarification-on-openeo-free-tier-credit-calculation-unexpected-quota-exhaustion/5037); [forum: account restricted](https://forum.dataspace.copernicus.eu/t/openeo-account-restricted/694) **[snippet]**
- Process API documentation. — [CDSE Process API](https://documentation.dataspace.copernicus.eu/APIs/SentinelHub/Process.html) **[snippet]**

### Inferences
- **Idea A build plan (~20 h, 3–4 people):**
  - Hours 0–2: confirm which team phones emit `TYPE_GAL_I` pages, using GPSTest's new OSNMA card or GNSSLogger.
  - Hours 2–10: build an Android app (or fork GPSTest) that captures a photo and computes `SHA-256(photo ‖ lat ‖ lon ‖ UTC ‖ OSNMA-status ‖ list of authenticated SVs)`. It signs the hash with an Android Keystore key, or a plain Ed25519 key if time runs out, and optionally timestamps it via an RFC 3161 TSA.
  - Alternative path: upload GNSSLogger logs and verify server-side with OSNMAlib.
  - Hours 10–16: build a verifier web page that checks the signature, shows OSNMA status and pulls Sentinel-2 L2A true-colour before/after chips at the coordinates via the Process API (sentinelhub-py, OAuth client credentials from the CDSE dashboard). Note that Sentinel-2 at 10 m shows only large-scale destruction, not single-building damage, and cloud cover may block "after" images.
  - Hours 16–20: tamper demo (edit EXIF/coords → signature fails; flip nav bit in log → OSNMA fails) and the pitch.
  - Labels: "OSNMA verification of Galileo navigation data (live on Pixel X / replayed log)", "not signal-level proof; vulnerable to replay/meaconing".
- **Idea B build plan:**
  - Hours 0–2: inventory the kit. If there is no ESP32 or GNSS, fall back to 2–3 phones or laptops recording audio with NTP- or GPS-time-stamped files.
  - Hours 2–8: get ESP32+INMP441 streaming 16 kHz over Wi-Fi/UDP. Latch the GNSS PPS on a GPIO and tag buffers. Without GNSS, use NTP and label it as such.
  - Hours 8–14: laptop GCC-PHAT TDOA and hyperbolic multilateration with 3–4 nodes. Test with a phone speaker playing drone audio at known positions, which is controllable and honest.
  - In parallel: train an Edge Impulse drone/no-drone model on public plus own recordings, and deploy it to ESP32 or run it on the laptop.
  - Hours 14–20: map UI, OLED/buzzer/LED alert on the nodes, OSNMA status from Galmon/OSNMAlib shown as "time-source integrity" (simulated per node unless an F9P/F10T is available), and the pitch.
  - Labels: "TDOA demonstrated with loudspeaker source at X m", "classification accuracy on held-out session, not field-validated", "OSNMA shown via OSNMAlib on live Galmon feed; nodes use NEO-M8 PPS without OSNMA".
- The KY-038 in the kit can serve only as a wake-up trigger or for a visual "loudness" LED demo.

### Gaps
- The official CDSE quota table (current 2026 values) was not read directly.
- CASSINI Hackathon-specific CDSE or Galileo credit offers were not checked.
- No verification of the Al-Emadi DroneAudioDataset URL or licence.
