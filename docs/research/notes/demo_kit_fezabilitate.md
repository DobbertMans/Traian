# "Urechea" live demo on the Grove Beginner Kit for Arduino: what works, what must be simulated, and how to state it honestly (research as of 28 Nov 2026)

**Method:**
- 28 tool calls: web search, fetches, and a direct download and inspection of Seeed's official KiCad schematic for the kit.
- **[schematic]** marks findings read directly from Seeed's schematic file `Grove_Beginner_Kit_for_Arduino_SCH_PCB_v1.1_251111.zip`. It contains "Grove Beginner Kit for Arduino V2.5" `.kicad_sch` and `.pdf`. Download it from the [Seeed wiki Resources section](https://files.seeedstudio.com/wiki/Grove-Beginner-Kit-For-Arduino/res/Grove_Beginner_Kit_for_Arduino_SCH_PCB_v1.1_251111.zip).
- **[calc]** marks my own arithmetic from cited values.
- **[estimate]** marks engineering judgement with no source fetched.
- **[snippet]** marks findings seen only in search summaries.
- OSNMA material reuses `../Evaluare SatProof Proof of Place Urechea/galileo_tech_feasibility.md`, dated 28 Nov 2026.

---

## 1. Which sound sensor is in the kit, and does its SIG output carry the waveform (usable for FFT) or only an envelope?

### Takeaway
The kit's sound module is the Grove Sound Sensor v1.6 circuit: an electret capsule feeding two cascaded LM358 non-inverting stages, gain about 121× (≈42 dB), then a series 220 nF capacitor to A2. There is **no envelope detector, no peak detector and no anti-aliasing filter**, so SIG does carry an audio-rate waveform and an FFT on it is physically meaningful.

The waveform is distorted in two ways:
- The op-amp input is biased at 0 V on a single 5 V supply, so **negative half-cycles are clipped**. This is effectively half-wave rectification, which **creates artificial harmonics**.
- The signal reaches the ADC through a series capacitor with no visible DC bias resistor, so the baseline floats and drifts.

Sensitivity is also low: with the default 5 V reference, sounds quieter than ≈62 dB SPL at the capsule are below 1 LSB.

The sensor is good enough for a "harmonic structure appears when a loud engine-like sound plays close by" demo. It is **not** good enough to claim faithful spectral measurement.

### Cited Findings
- **Module, pin and kit versions:**
  - The kit's sound sensor sits on A2. The wiki says it "can detect the sound intensity of the environment". Its sample code is a plain `analogRead(A2)` with an LED threshold at 400. — [Seeed wiki, Grove Beginner Kit for Arduino](https://wiki.seeedstudio.com/Grove-Beginner-Kit-For-Arduino/)
  - The same page says kits made after Oct 2025 use a DHT20 temp/humidity sensor (older kits: DHT11) and an SPA06-003 pressure sensor (older kits: BMP280). The accelerometer is the LIS3DHTR at I2C 0x19, the OLED is 0.96" (SSD1315, driven with the SSD1306 driver in examples), the LED is on D4, the buzzer (passive, PWM) on D5, the button on D6, the potentiometer on A0, the light sensor on A6, and the temperature/humidity sensor on D3. — [Seeed wiki, kit](https://wiki.seeedstudio.com/Grove-Beginner-Kit-For-Arduino/)
- **[schematic] Sound section of the kit (V2.5), signal chain:**
  - Microphone MIC1 is "KS-9745P, −56 dB", biased from VCC through R50 10 kΩ.
  - It is AC-coupled through C52 1 µF into a node tied to GND by R51 100 kΩ, which feeds R52 100 kΩ into U10B (+).
  - U10B is LM358DR, non-inverting, R48 10 k / R49 1 k, gain 11.
  - U10A is LM358DR, non-inverting, R47 10 k / R46 1 k, gain 11.
  - The output goes through series **C53 220 nF** to the A2/PC2 net, with a test point.
  - The board has no low-pass filter capacitor, no rectifier diode and no bias divider on the output.
  — [Seeed kit schematic zip](https://files.seeedstudio.com/wiki/Grove-Beginner-Kit-For-Arduino/res/Grove_Beginner_Kit_for_Arduino_SCH_PCB_v1.1_251111.zip)
- **[schematic]** The standalone "Grove – Sound Sensor v1.6" schematic has the same topology: R3 10 k bias, C3 1 µF, R6/R7 100 k, two LM358 stages at 1 k/10 k, and series C2 220 nF to SIG. The kit therefore embeds the v1.6 sound sensor. — [Grove Sound Sensor v1.6 schematic PDF](https://files.seeedstudio.com/wiki/Grove_Sound_Sensor/res/Grove%20-%20Sound%20Sensor%20v1.6%20Schematic.pdf)
- **Seeed's Grove Sound Sensor wiki:**
  - It describes the module as "based on the L358 [sic] amplifier" with analog output.
  - Specs: 26 dB voltage gain at 1 kHz, mic sensitivity −60 to −56 dBV/Pa, mic impedance 2.2 kΩ, mic S/N 54 dB, and "Microphone Frequency 16–20 kHz" (almost certainly a typo for 16 Hz–20 kHz).
  - Its example averages 32 readings, i.e. it is used as a loudness meter.
  — [Seeed wiki, Grove Sound Sensor](https://wiki.seeedstudio.com/Grove-Sound_Sensor/)
- **Discrepancy:** the wiki's 26 dB gain conflicts with the schematic resistor values. Two stages of (1 + 10k/1k) give 121× ≈ 41.7 dB **[calc]**. Trust the schematic.
- **Source of the "loudness" reputation:** the wiki text and examples present the sensor as an intensity/level sensor, but nothing in the circuit integrates or rectifies to an envelope (no diode, no RC hold). — [Seeed wiki, kit](https://wiki.seeedstudio.com/Grove-Beginner-Kit-For-Arduino/); [schematic]

### Inferences
- **[calc] Low-frequency corner:**
  - The C52 corner is 1/(2π·1 µF·~110 kΩ) ≈ 1.4 Hz, so 120 Hz is passed without loss.
  - The upper bandwidth is set by the LM358 gain-bandwidth divided by 11 per stage. **[estimate]** That is roughly tens of kHz, so frequencies above the sampling Nyquist will **alias** into the 120–900 Hz analysis band.
- **[calc] Half-wave clipping:**
  - The U10B (+) input sits at 0 V DC, because R51 goes to GND and there is no mid-rail bias. On a single supply the LM358 output cannot go below ~0 V, so only positive half-cycles are amplified.
  - A pure 300 Hz tone will therefore show energy at 600, 900, 1200 Hz… in the FFT.
  - **This matters for the pitch:** a "multiple harmonics in 120–900 Hz" detector could fire on *any* loud tonal sound (a whistle, a beep, a voice) because the sensor manufactures harmonics.
  - Mitigation: train or calibrate on clips **recorded through this same sensor chain**, so the classifier learns sensor-specific distortion, and show the pure-tone test openly as a known limitation.
- **[calc] Sensitivity**, from −56 dBV/Pa (≈1.58 mV/Pa) and gain 121:

  | ADC mode | 1 LSB at the output | Equivalent sound level at the capsule |
  |---|---|---|
  | 10-bit, 5 V reference (4.88 mV/LSB) | 4.88 mV | ≈62 dB SPL |
  | 10-bit, 1.1 V internal reference (`analogReference(INTERNAL)`) | 1.07 mV | ≈49 dB SPL |
  | 8-bit (ADLAR), 5 V reference | 19.5 mV | ≈74 dB SPL |
  | 8-bit (ADLAR), 1.1 V reference | 4.3 mV | ≈61 dB SPL |

  - Implications for the demo:
    - Quiet room noise (≈35–45 dB SPL) is essentially invisible to this sensor.
    - The "drone" playback must be loud and close, roughly ≥75–85 dB SPL at the mic.
    - Use 10-bit samples, or the 1.1 V reference if clipping is acceptable.
- **[estimate] Floating ADC node:**
  - With C53 in series and no resistor to a bias point, the A2 DC level is set by ADC input leakage and the pin's ESD clamp diodes.
  - Expect a drifting baseline and clamping of large swings.
  - In Python, high-pass or de-mean each frame before the FFT. Do not interpret absolute ADC values as SPL.
- **Bench test (about 20 min) before committing to the plan:**
  1. Stream at 8 kHz (see section 2).
  2. Play a 200 Hz and a 440 Hz sine from a phone 10–20 cm from the mic.
  3. Check that the FFT shows the fundamental and a decaying harmonic series.
  4. If the spectrum is just noise or a slowly varying level, switch to the fallback in section 5.

### Gaps
- No datasheet was fetched for the KS-9745P capsule (frequency response curve), and no LM358 datasheet was fetched (GBW, output swing near ground). The bandwidth figures above are estimates.
- Not verified on the Lotus side: whether the board adds any resistor or capacitor on the A2 trace between the module and the ATmega. The labels suggest a direct net. The team's kit may also be an older revision; the V1.0 schematic zip was not inspected.
- Nobody was found publishing an FFT of this exact module's output.

---

## 2. ATmega328P ADC sampling rate, USB-serial throughput, and whether on-board FFT fits in 2 KB RAM with the OLED

### Takeaway
- **Sampling:** timer-triggered ADC sampling at **8 kHz** is easily achievable on the 16 MHz ATmega328P (ADC prescaler 32 or 64).
- **Streaming:** use **8-bit or 10-bit raw samples at 500,000 or 1,000,000 baud**. These rates have 0% UART error at 16 MHz, and the board's USB-serial chip, a **CP2102N**, supports up to 3 Mbaud. Even 115200 baud can carry 8 kS/s at 8 bits, but its rate error is 2.1–3.5%.
- **On-board FFT:** possible only at 128 points with the OLED in page mode. That gives ~31 Hz bins at 4 kHz, which is too coarse and too RAM-tight to be worth it.
- **Recommendation:** run the FFT on the laptop. The Arduino samples, streams and drives the OLED, LED and buzzer from commands sent back over serial.

### Cited Findings
- **ADC conversion time:** 13 ADC clock cycles per conversion.
  - The default `analogRead` uses prescaler 128: ≈104 µs per conversion (109.8 µs measured including overhead), ≈9,615 conversions/s maximum.
  - Prescaler 64: 52 µs (19,231/s). Prescaler 32: 26 µs (38,462/s). Prescaler 16: 13 µs (76,923/s).
  - Prescaler ≥16 gave stable results; 2/4/8 were "quite wrong".
  - Only prescaler 128 meets the datasheet's 50–200 kHz ADC clock recommendation; 64 (250 kHz) "could well be acceptable".
  — [Nick Gammon, ADC conversion on the Arduino](http://www.gammon.com.au/adc)
- **Timer-triggered sampling:** Gammon demonstrates auto-triggered ADC (ADATE) from Timer1 compare-match B, sampling at 50 kHz into a 256-entry buffer, with an `ADC_vect` ISR. This is the exact pattern needed for a jitter-free 8 kHz stream. — [Gammon](http://www.gammon.com.au/adc)
- **[schematic] USB-serial chip:** the kit's Seeeduino Lotus section uses a **CP2102N (QFN24)**. The wiki tells users to install the **CP2102** driver. — [kit schematic](https://files.seeedstudio.com/wiki/Grove-Beginner-Kit-For-Arduino/res/Grove_Beginner_Kit_for_Arduino_SCH_PCB_v1.1_251111.zip); [Seeed wiki, kit](https://wiki.seeedstudio.com/Grove-Beginner-Kit-For-Arduino/)
- **CP2102N baud range:** 300 baud to 3 Mbaud. The older CP2102 maxes out at 921.6 kbaud. — [CP2102N datasheet (Silicon Labs)](https://silabs.com/documents/public/data-sheets/CP2102N-DataSheet.pdf) **[snippet]**; [Silicon Labs AN1505](https://www.silabs.com/documents/public/application-notes/an1505-cp2101-2-3-4-9-2n-to-cp2102c-porting-guide.pdf) **[snippet]**
- **UART error at 16 MHz:** 115200 baud has −3.5% error in normal mode, while 250k, 500k and 1M have 0% error. — [Arduino forum, "Random errors with ATmega328p … at 115200 baud"](https://forum.arduino.cc/t/random-errors-with-atmega328p-and-the-new-bootloader-at-115200-baud/1192667) **[snippet]**. **[calc]** With U2X, 115200 → UBRR 16 → 117,647 baud (+2.1%), and 230400 → UBRR 8 → 222,222 baud (−3.5%). **Avoid 230400.**
- **arduinoFFT:** now at version 2.0 with a changed API. Memory details are only on the project wiki, which was not fetched. — [kosme/arduinoFFT README](https://github.com/kosme/arduinoFFT)
- **U8g2 buffer modes:** `_1_` keeps one page in RAM, `_2_` keeps two, and `_F_` keeps the full frame buffer, which "needs sufficient RAM". U8g2 has an "SSD1315 128X64_NONAME" constructor family. — [U8g2 setup wiki](https://github.com/olikraus/u8g2/wiki/u8g2setupcpp)

### Inferences
- **[calc] Serial throughput budget** (8N1 = 10 bits/byte):

  | Baud rate | Bytes/s | Max samples/s at 8-bit | Max samples/s at 10-bit (2 bytes) |
  |---|---|---|---|
  | 115,200 | 11,520 | 11.5 k | 5.8 k |
  | 500,000 | 50,000 | 50 k | 25 k |
  | 1,000,000 | 100,000 | 100 k | 50 k |

  - **Recommended:** 8 kS/s, 10-bit packed in 2 bytes plus a sync byte per block of 256 samples, at 500,000 baud. That uses about 33% of the link.
  - pyserial on macOS and Linux accepts 500000 and 1000000. **[estimate]** This is commonly done, but not verified for this machine.
- **[calc] Nyquist and FFT resolution:**
  - Sampling at 8 kHz gives a 4 kHz Nyquist, so the 120–900 Hz band and harmonics up to roughly the 4th of 900 Hz are inside it.
  - Because there is no anti-aliasing filter (section 1), oversampling at 8 kHz rather than 2 kHz cuts the aliasing that would otherwise fold into the band.
  - An N=1024 FFT at 8 kHz gives 7.8 Hz bins and a 128 ms frame. N=2048 gives 3.9 Hz and 256 ms.
  - With a Hann window, 7.8 Hz resolution easily separates harmonics spaced ≥100 Hz.
  - Suggested settings: N=2048, hop 512 (≈64 ms updates, smooth in pyqtgraph), exponential averaging over ~0.5–1 s for "sustained" harmonics.
- **[estimate] On-board FFT RAM:**
  - On AVR, `float` and `double` are both 4 bytes. A 128-point arduinoFFT needs vReal + vImag = 1,024 B, and 256 points need 2,048 B, which already exceeds the 2 KB SRAM.
  - The U8g2 full buffer for a 128×64 display is 1,024 B **[calc]** (128 × 64 / 8). Full buffer plus a 128-point FFT does not fit.
  - Page mode (`_1_`, 128 B) or U8x8 (no buffer) plus a 128-point FFT might just fit, alongside the Serial buffers (~128 B) and the DHT and LIS3DH libraries.
  - 128 points at 4 kHz is 31 Hz per bin. That can show "there is a tonal peak" but not a convincing harmonic series.
  - Integer FFT libraries (e.g. fix_fft, Open Music Labs FHT) use less RAM but were not checked.
  - **Verdict:** do the FFT on the laptop. Optionally show a coarse 16-bar "spectrum" on the OLED computed by the laptop and sent back over serial, which is honest because the OLED labels it "PC-computed".
- **[estimate] ISR load:** at 8 kHz the ADC ISR runs every 125 µs (2,000 CPU cycles). Writing bytes into the UART TX buffer is fine. Avoid I2C OLED redraws, which take tens of ms, inside the sampling path: either pause the OLED while streaming or update it only between blocks. If glitches appear, the safest option is to drop OLED updates to ~2 Hz.

### Gaps
- The ATmega328P datasheet baud-rate table was not fetched directly. The 0% figures for 250k/500k/1M come from a forum snippet and my own UBRR arithmetic.
- arduinoFFT v2's exact RAM footprint (whether it caches window weighing factors) was not verified.
- Whether the Lotus V2.5 exposes the AREF pin in a way that conflicts with `analogReference(INTERNAL)` was not checked.

---

## 3. Python side: real-time FFT, adaptive noise-floor calibration, and "without hardcoding" detection; test audio and playback pitfalls

### Takeaway
A pyserial + numpy/scipy + pyqtgraph pipeline with these parts is buildable in about 4–6 h **[estimate]**:
- a per-bin adaptive noise floor (calibrated by the button);
- data-driven features: harmonic product spectrum, harmonic-peak count, spectral flatness and band-energy ratios;
- a tiny scikit-learn classifier (k-NN or logistic regression) trained on clips **recorded through the Grove sensor itself**.

"Without hardcoding" is defensible only if the team states precisely what is learned (noise floor, class boundaries) and what is a design prior (analysis band, frame length). Shahed audio has **no clearly licensed public source** found. Laptop and phone speakers lose output below ~150–400 Hz, so a Shahed fundamental near 120 Hz may be largely missing on playback.

### Cited Findings
- **Background on the target sound:**
  - The Shahed-136 uses a piston engine derived from commercial products. — [CSIS Missile Threat](https://missilethreat.csis.org/missile/shahed-131-and-136/) **[snippet]**
  - It is widely described as sounding like a "lawn mower" or "old moped". — [Airwars](https://airwars.org/investigation/shahed-year-russia-ukraine-iran) **[snippet]**; [Kyiv Independent](https://kyivindependent.com/sensory-overload-how-russian-attacks-change-your-relationship-with-sound/) **[snippet]**
  - **No published Shahed-specific spectrum was found** in this session (see Gaps).
- **Propeller physics:**
  - Blade-pass frequency = number of blades × RPM / 60. A two-blade rotor at ~3,840 RPM gives ≈128 Hz. — [arXiv 2602.09991](https://arxiv.org/html/2602.09991) **[snippet]**
  - A modelled two-blade propeller at 5,000 RPM gives a ~167 Hz fundamental with harmonics through at least the 8th, over broadband noise. — [Preprints 202604.2113](https://www.preprints.org/manuscript/202604.2113) **[snippet]**
  - A ground array reported a mean blade-pass-frequency estimation error of 16 Hz for drones under 150 m away. — [arXiv 2602.09991](https://arxiv.org/html/2602.09991) **[snippet]**
  - An older DRDO propeller-UAV measurement found the spectrum dominated by propeller-rate harmonics and noted a ~50 Hz power-line contaminant. — [DRDO DSJ](https://publications.drdo.gov.in/ojs/index.php/dsj/article/download/2238/1198/7489) **[snippet]**
- **Test audio sources:**
  - The Kyiv Independent embeds a "Sound of Shahed drone" clip credited to Elsa Court. Its licence is not stated. — [Kyiv Independent](https://kyivindependent.com/sensory-overload-how-russian-attacks-change-your-relationship-with-sound/) **[snippet]**
  - Freesound has generic drone, aircraft and pass-by recordings (e.g. a CC0 pass-by by TSP-Talk), but nothing labelled Shahed. Licences vary per file. — [Freesound search results](https://freesound.org/people/TSP-Talk/sounds/847113) **[snippet]**
- **Playback through small speakers:**
  - Consumer guidance says laptop and tablet speakers typically cut off around 150–200 Hz. — [mic-tests bass test](https://mic-tests.github.io/bass-test) **[snippet, low-authority]**
  - A Framework laptop user measured a steep fall-off below ~400 Hz. — [Framework community](https://community.frame.work/t/speakers-sound-quality/1078/34) **[snippet]**
  - Notebookcheck says passive radiators bring good laptop designs close to ~100 Hz. — [Notebookcheck](https://www.notebookcheck.net/Laptops-101-Designing-a-capable-laptop-audio-subsystem.430253.0.html) **[snippet]**
- **Overfitting warning (from existing notes):** EchoHawk (arXiv 2606.29589) warns that session-level data leakage inflates accuracy in acoustic drone classification. — [arXiv 2606.29589](https://arxiv.org/pdf/2606.29589), via galileo_tech_feasibility.md §5

### Inferences
- **[estimate] Pipeline:**
  - `pyserial` reader thread → ring buffer → de-mean and high-pass (the ADC baseline floats).
  - Hann window, N=2048, `numpy.fft.rfft` → dB spectrum → **EMA (exponential moving average) over ~1 s** → features → classifier → state machine (needs K consecutive positive frames) → serial command back to the Arduino for the LED, buzzer and OLED → event to the map.
  - Use `pyqtgraph` for a live spectrum and waterfall at ≥15 fps. matplotlib animation is usually too slow at this frame rate.
- **Adaptive calibration (button on D6):**
  - Press → record 5–10 s of room sound → store the per-bin median and MAD (median absolute deviation) of the dB spectrum → the detection threshold per bin is median + k·MAD, with **k set live by the potentiometer on A0**.
  - Re-estimate slowly (e.g. a 60 s minimum-statistics tracker) when no detection is active.
  - This is the honest meaning of "calibrates room noise live".
- **Data-driven features**, all generic and none tuned to the Shahed specifically:
  1. Count of prominent peaks above the adaptive floor in 80–1000 Hz.
  2. Harmonic product spectrum (HPS) f0 estimate and its salience.
  3. Harmonicity: the fraction of above-floor peaks lying within ±1 bin of integer multiples of the HPS f0.
  4. Spectral flatness (geometric/arithmetic mean). Tonal engines are low; fans, wind and rain are high.
  5. f0 stability over 1–2 s ("sustained").
  6. The ratio of energy in 80–1000 Hz to energy in 1–4 kHz.
- **Classifier:** feed the features into a k-NN (k≈5) or logistic regression trained on labelled 1 s frames from 4 classes: room/ambient, car engine, chainsaw/motorboat/moped (hard negatives), "Shahed playback".
  - Split train and test **by recording session**, not by random frames (per EchoHawk).
  - Show the confusion matrix on the screen and state that it is lab-only.
- **Honest wording for "without hardcoding":** "No frequency thresholds are hand-tuned per class. The noise floor is measured live, and the class boundaries are learned from N labelled clips recorded through this sensor. The analysis band (80–1000 Hz) and frame length are design choices."
  - Do **not** say "it recognises Shahed drones". Say "it separates our Shahed-recording playback from our car/chainsaw/room recordings in a lab setting".
- **Hard negatives matter:** a motorbike, chainsaw, two-stroke moped or outboard motor is the honest stress test, since all are piston engines with harmonic spectra. Showing one false positive and explaining it builds more credibility than a perfect demo.
- **Playback:** use the **largest available Bluetooth or party speaker**, not the laptop, placed 20–50 cm from the mic at a loud level (section 1 sensitivity).
  - Expect fundamentals below ~150 Hz to be attenuated. The harmonic series above that survives, and HPS still recovers the "missing fundamental" **[estimate]**.
  - Record training clips **through the same speaker → Grove mic chain** so training and test conditions match.
- **If no licensed Shahed clip is available:**
  - Option (a): use a news or YouTube clip privately for testing only, without redistributing it or bundling it in the repo, and cite the source on the slide. The legal status of this use was not researched.
  - Option (b): synthesise a "piston-engine-like" signal (f0 ≈ 100–200 Hz with 8–10 harmonics, ±2% f0 jitter, AM (amplitude modulation) and pink noise) and **label it "synthetic Shahed-like signature"**.
  - Option (c): record a real 2-stroke or 4-stroke engine (moped, leaf blower, lawn mower) as a proxy, labelled as such.
- **Fallback trigger:** the 50 Hz mains hum and its 100 Hz rectified harmonic can appear in the Grove chain when it is USB-powered from a charging laptop. Calibration absorbs this, but a notch at 50/100/150 Hz is a cheap guard **[estimate]**.

### Gaps
- **No primary source was found for the Shahed-136 acoustic spectrum** (engine RPM, blade count, fundamental), so the team's "120–900 Hz, multiple sustained harmonics" claim is unsourced here. It is consistent with generic piston-engine and propeller physics, but needs its own citation or should be stated as an assumption.
- No clearly licensed Shahed recording was found. Wikimedia Commons was not searched directly.
- Python library docs (pyqtgraph, scikit-learn, librosa) were not fetched. The pipeline effort above is an estimate.

---

## 4. Fallback if the Grove sensor proves unusable for FFT: laptop microphone for analysis, Grove kit as the node UI

### Takeaway
If the 20-minute bench test (section 1) shows no usable spectrum, split the roles:
- The laptop microphone (or a USB or phone mic) does the 16–48 kHz capture and FFT.
- The Grove kit is the node's **physical interface and sensor pack**: OLED status, LED and buzzer alert, calibration button, sensitivity knob, environment sensors, tamper accelerometer.
- The Grove microphone keeps an honest secondary role as a loudness wake-up trigger and level bar.

This is a standard "hardware-in-the-loop prototype". It is honest as long as the slide and the OLED say which mic does the classification.

### Cited Findings
- **Existing notes:** KY-037/038-class kit sound modules are suitable only as an acoustic event trigger. A realistic node uses an I2S MEMS mic (INMP441, 60 Hz–15 kHz flat) on an ESP32. — galileo_tech_feasibility.md §5–6 (sources therein: [Acta Acustica 2026](https://acta-acustica.edpsciences.org/articles/aacus/full_html/2026/01/aacus250134/aacus250134.html) **[snippet]**)
- The Grove sensor's own wiki frames it as a sound-intensity sensor. — [Seeed wiki, Grove Sound Sensor](https://wiki.seeedstudio.com/Grove-Sound_Sensor/)

### Inferences
- **[estimate] Implementation:** use Python `sounddevice` at 16 kHz mono. The same feature and classifier code applies, with only the input source swapped. This fallback is actually *easier* and gives a better spectrum, which reduces demo risk. Build the Python pipeline with a `--source grove|mic` switch from hour 0.
- **Honest presentation:**
  - OLED line: "AUDIO: PC MIC (proto)".
  - Slide footnote: "In the prototype, audio analysis runs on a laptop microphone. The Arduino node handles the UI, environment and tamper sensors. The production node is ESP32-S3 + INMP441 MEMS mic + GNSS."
  - Show the Grove mic level bar beside the laptop FFT to show it reacts to the same event.
- **Middle option:** first check whether the Grove stream gives a usable spectrum for loud playback only. If so, show both spectra side by side ("cheap analog mic vs reference mic"). That turns the sensor's weakness into an honest engineering argument for the MEMS mic in the bill of materials.

### Gaps
- None researched beyond the above. Audio latency and permissions of the macOS microphone API were not checked.

---

## 5. Meaningful roles for the other kit sensors; is the temperature/humidity sensor a DHT11 or a DHT20?

### Takeaway
Every kit sensor can be given a defensible role:
- temperature + humidity → live speed of sound and ISO 9613-1 absorption → a "current estimated detection radius";
- accelerometer → tamper / pole-knock / theft alarm;
- light sensor → enclosure-opened tamper, or day/night duty cycling;
- potentiometer → detection sensitivity (k in median + k·MAD);
- button → noise calibration;
- pressure → feeds the absorption model (minor) and altitude (minor).

The temperature/humidity sensor is a **DHT20 (I2C, ±0.5 °C, ±3% RH) on kits made after Oct 2025, otherwise a DHT11** (±1 °C or ±2 °C depending on source, ±5% RH). Check the board silkscreen.

**Honesty caveat:** at 100–900 Hz, atmospheric absorption is small compared with geometric spreading, wind and ground effects. The temperature/humidity → range effect is real but modest, so do not oversell it.

### Cited Findings
- **Kit sensors by version:** DHT11 → DHT20 and BMP280 → SPA06-003 for kits after Oct 2025. The accelerometer is the LIS3DHTR (0x19). — [Seeed wiki, kit](https://wiki.seeedstudio.com/Grove-Beginner-Kit-For-Arduino/)
- **[schematic]** The V2.5 schematic shows U11 "SENSOR-DHT20", U12 "SPA06-003", U1 "LIS3DH" and a light sensor "LS-06" (phototransistor) buffered by LM358 U9A as a follower with a 68 kΩ load to ADC6. — [kit schematic](https://files.seeedstudio.com/wiki/Grove-Beginner-Kit-For-Arduino/res/Grove_Beginner_Kit_for_Arduino_SCH_PCB_v1.1_251111.zip)
- **DHT20:** temperature accuracy ±0.5 °C, humidity ±3% RH at 25 °C, range 0–100% RH, I2C output. — [Seeed wiki, DHT20](https://wiki.seeedstudio.com/Grove-Temperature-Humidity-Sensor-DH20/)
- **DHT11 vs DHT20:** Seeed's comparison gives the DHT11 as ±1 °C and ±5% RH (5–95% RH). — [Seeed blog, 25 May 2021](https://www.seeedstudio.com/blog/2021/05/25/introducing-dht20-temperature-and-humidity-sensor-and-comparing-it-with-dht11/) **[snippet]**. An element14 user cites ±2 °C. — [element14 forum](https://community.element14.com/technologies/sensor-technology/f/forum/55112/temperature-sensor-accuracy/224097) **[snippet]**. The sources conflict, and the Aosong datasheet was not checked.
- **ISO 9613-1 absorption in Python:**
  - The `acoustics` / `acoustic-toolbox` package implements ISO 9613-1:1993 (`attenuation_coefficient` in dB/m from frequency, temperature, pressure and humidity). — [acoustic-toolbox docs](https://acoustic-toolbox.readthedocs.io/en/latest/atmosphere/) **[snippet]**; [python-acoustics source](https://python-acoustics.github.io/python-acoustics/_modules/acoustics/atmosphere.html) **[snippet]**
  - A single-function gist exists. — [gist dbetchkal](https://gist.github.com/dbetchkal/bc6b724e5c63786106f3559dd0ab6cf8) **[snippet]**
  - The equations are reproduced at [SonarDocs](https://gorbatschow.github.io/SonarDocs/sound_absorption_air_iso.en) **[snippet]**.

### Inferences
- **Speed of sound:** c ≈ 331.3 + 0.606·T(°C) m/s. This is a standard textbook approximation; no source was fetched **[estimate]**.
  - DHT20 ±0.5 °C → ±0.3 m/s, about 0.1%. This is negligible for detection and matters only for future TDOA between nodes.
  - Display it on the OLED as "c = 343.2 m/s". It is honest and cheap.
- **Range estimate shown live:**
  - Model: Lp(r) = Lw − 20·log10(r) − 11 − α(f, T, RH, p)·r, solved for the r where Lp equals the calibrated noise floor plus margin.
  - **Lw (the source sound power) for a Shahed is not sourced** (see Gaps). Present it as an adjustable assumption, e.g. a slider, labelled "assumed source level".
  - **[estimate]** At a few hundred Hz, α is of the order of ~1 dB/km or less, versus spreading losses of 60+ dB to 1 km. Humidity and temperature therefore change the predicted range by only a few percent at these frequencies.
  - The bigger real effects are wind, temperature gradients (refraction), ground and terrain screening, and the **measured** background noise.
  - The honest framing is "range estimate driven by measured noise floor + weather (absorption term)". The noise floor term dominates and is the genuinely live, data-driven part.
- **Accelerometer (LIS3DHTR):**
  - Tamper detection: a jolt above a threshold → "node tampered" event to the map.
  - Mount orientation check: tilt changed → "node knocked off pole".
  - Wind-induced vibration: optionally flag when the mount vibrates, which correlates with wind noise in the mic.
  - **[estimate]** All three are simple and robust in a demo (tap the board).
- **Light sensor (A6):**
  - "Enclosure opened" tamper: light appears inside a closed box. Demo it with a cardboard box over the kit.
  - Or a day/night mode that changes duty cycle and alert policy.
- **Potentiometer (A0):** live sensitivity k, so a visible trade-off between false alarms and missed detections. This is a good talking point: the operator can tune per site.
- **Button (D6):** short press = recalibrate the noise floor; long press = "test alarm" or mute the buzzer.
- **Pressure sensor (SPA06-003/BMP280):** feeds p into ISO 9613-1, which is a minor effect. It also gives node altitude as a sanity check against the DEM, which is weak but true. Speed of sound for an ideal gas does not depend on pressure **[estimate]**, so do not claim it does.
- **OLED (SSD1315):** state ("CALIBRATING / LISTENING / ALERT"), the top features (f0, number of harmonics, flatness), T/RH/c, estimated range, tamper flags, and the "PC-computed" or "PC mic" labels where applicable.
- **Buzzer (D5, passive):** local alert. Keep it short; it is loud enough to feed back into the mic, so mute detection while buzzing **[estimate]**.

### Gaps
- No ISO 9613-1 reference value at 100–900 Hz was fetched. The "~1 dB/km" magnitude is an estimate; run acoustic-toolbox to get real numbers.
- No source was found for Shahed source sound power or SPL at distance, which blocks any sourced range number.
- The c(T) formula was not cited from a primary source.

---

## 6. What the Education Add-on Pack contains, and could the Arduino Uno R3 make a second node?

### Takeaway
The Education Add-on Pack (Seeed 110020328) contains **no second sound sensor**, and no GNSS, LoRa or Wi-Fi. Retailers list:
- Ultrasonic Ranger, Infrared Receiver plus a 20-key IR remote, Mini PIR Motion Sensor, Servo, Mini Fan v1.1, Water Atomization v1.0;
- green and blue "wrapper" mounts (8 wrappers), brackets, and 5 Grove cables.

A second Uno R3 node therefore cannot be an acoustic node unless the single sound module is moved to it. The second node is best presented as a **simulated or replayed acoustic node** plus real non-acoustic sensors (PIR, ultrasonic for a "node enclosure intrusion" demo), clearly labelled.

### Cited Findings
- **Pack contents (Rato Education):** Grove Ultrasonic Ranger, Infrared Receiver, Water Atomization v1.0, Mini PIR Motion Sensor, Mini Fan v1.1, Green Wrapper, Blue Wrapper, Servo, 20-key mini IR remote, Grove Cable ×5. — [Rato Education listing](https://rato-education.odoo.com/en/shop/see-110020328-grove-beginner-kit-for-arduino-education-add-on-pack-1600) **[snippet]**
- **Other listings:**
  - Element14 and Elektor list an ultrasonic sensor bracket set, a motor bracket set and a servo base, and say the controller board is not included. — [element14](https://uk.farnell.com/seeed-studio/110020328/beginner-kit-arduino-edu-pack/dp/4007844) **[snippet]**; [Elektor](https://elektor.com/products/seeed-studio-grove-beginner-kit-for-arduino-education-add-on-pack) **[snippet]**
  - Kiwi Electronics says "8 wrappers". — [Kiwi Electronics](https://www.kiwi-electronics.com/en/grove-kits-modules-other-parts-216/grove-beginner-kit-for-arduino-education-add-on-pack-11388) **[snippet]**
  - Mouser lists servos, ultrasonic, infrared, water atomization, PIR and fans. — [Mouser](https://www.mouser.ee/new/seeed-studio/seeed-grove-beginner-kit-arduino-add-on/) **[snippet]**
- The official Seeed product page URL I tried returned 404, so the contents were not confirmed from Seeed directly. — (attempted seeedstudio.com product page)

### Inferences
- **[estimate] Second node on the Uno R3:**
  - The Uno has no Grove sockets. Wire Grove modules with jumper wires; Grove-to-female-jumper cables are not confirmed in the pack.
  - The most honest two-node story: Node 1 is the Lotus with the real mic, real sensors and live classification. Node 2 is the Uno R3 with PIR and ultrasonic as "site-intrusion / tamper" sensors, plus a **replayed** acoustic detection stream injected from the laptop, labelled "Node 2: simulated audio (replayed recording)".
- **Useful add-on modules:**
  - The PIR can act as a "human near node" tamper or anti-theft sensor.
  - The ultrasonic ranger can act as an enclosure-intrusion or proximity sensor. Note that ultrasonic (40 kHz) emissions are far above the audio band but can disturb an electret mic chain **[estimate]**; test before using both together.
  - The servo can pan a "camera cue" pointer or flag toward the alert bearing on a physical map, a theatrical but honest actuator ("would cue a camera / operator").
  - The fan is a **broadband-noise distractor**: show that the fan does not trigger the alarm because of high spectral flatness. This is a nice, honest negative test.

### Gaps
- Contents were not confirmed on an official Seeed page. Quantities may differ by batch, so the team should check their box.

---

## 7. Galileo/OSNMA demo without a GNSS module: what is honestly demonstrable in a few hours

### Takeaway
Without a GNSS receiver, the honest Galileo element is **OSNMAlib (Python, KU Leuven/UAB) running on the live Galmon internet feed, or on the bundled ICD test vectors**. It is shown as a "time/position-integrity service the production node would use".

It can be paired with a tamper demo: flip one navigation bit in a recorded file and watch the MAC (message authentication code) fail. On-node OSNMA is not demonstrable with this kit. A recent Pixel running GPSTest's new OSNMA card could show phone-side verification if a team member has one.

### Cited Findings
- **OSNMAlib inputs:**
  - Septentrio SBF, u-blox UBX, GNSS-SDR, Android GNSSLogger (post-processing), and the Galmon live feed ("useful without a receiver").
  - Needs the GSC public key and Merkle tree XML (GSC registration).
  - The public key changed from ID 1 to ID 2 on 10 Dec 2025.
  - TTFAF (time to first authenticated fix) can be as low as 44 s in hot start.
  — [OSNMAlib README](https://github.com/Algafix/OSNMA) (via galileo_tech_feasibility.md §1, §3)
- **Galmon live demo:** there is a `live_galmon_run/` folder for receiver-less live processing. Galmon aggregates many receivers peer-to-peer, packets can arrive out of order, and "there may be some problems with the data received from galmon". — [OSNMAlib GitHub](https://github.com/Algafix/OSNMA) **[snippet]**
- **Galmon feed address:** the feed is at 86.82.68.237, TCP 10000, per the Rust `galileo-osnma` docs. That crate also ships a converter from the OSNMA test vectors into Galmon format piped into `galmon-osnma`. — [docs.rs galileo-osnma](https://docs.rs/crate/galileo-osnma/latest) **[snippet]**
- **GPSTest PR #864:** merged Nov 2026, a pure-Kotlin OSNMA verifier. It authenticated 6–7 Galileo satellites live on a Pixel 8 Pro. It "can't tell whether the chipset's own fix used the authenticated data". — [GPSTest PR #864](https://github.com/barbeau/gpstest/pull/864) (via galileo_tech_feasibility.md §2)
- **Scope of OSNMA:** it authenticates navigation data, not the ranging signal. It does not protect against jamming, and replay or time-manipulation attacks can pass it. — [GSC FAQ](https://www.gsc-europa.eu/galileo/faq); [arXiv 2501.09246](https://arxiv.org/abs/2501.09246) (via galileo_tech_feasibility.md §1)

### Inferences
- **[estimate] 2–3 h plan:**
  1. `pip install` OSNMAlib and register at GSC for the key XML.
  2. Run `pytest icd_test_vectors.py` to confirm the install.
  3. Run `live_galmon_run` and show authenticated satellites in a terminal panel next to the map.
  4. Pre-record ~10 min of output as a backup in case the venue network blocks TCP 10000 or Galmon misbehaves.
  5. Tamper demo: a copied test-vector file with one ephemeris bit flipped → tag failure.
- **Labels:**
  - "OSNMA verification of live Galileo navigation data from the public Galmon network (not from our node)."
  - "Production node: OSNMA-capable receiver, e.g. u-blox ZED-F9P FW 1.51 / NEO-F10T; not in our kit."
  - **Do not** show a fake "OSNMA ✓" icon on the OLED as if the Arduino verified it. If shown at all, label it "simulated, fed from laptop".
- **What OSNMA does for Urechea:** OSNMA strengthens trust in the node's **timestamps and position metadata** against crude spoofing. It does nothing against jamming, which is the main threat near the Ukrainian border. Say so on the slide; per existing notes, judges with GNSS knowledge will check this.

### Gaps
- Whether the hackathon venue network allows outbound TCP to Galmon is unknown.
- The exact OSNMAlib Galmon run commands were not fetched (only the README summary).

---

## 8. Map of Tulcea county with civil objectives and a Copernicus DEM GLO-30 hillshade or viewshed layer: quickest route and effort

### Takeaway
- **Folium (Leaflet) + an Overpass query for schools, hospitals and kindergartens** inside Județul Tulcea gives a clickable map in about 1–2 h **[estimate]**.
- **Copernicus DEM GLO-30** is downloadable as a GeoTIFF for a bounding box via the OpenTopography Global DEM API (free API key, `demtype=COP30`). It also appears on Copernicus Data Space / Planetary Computer.
- A `gdaldem hillshade` overlay adds about 1–2 h. A `gdal_viewshed` "terrain screening" layer per node adds about 1–2 h more. It must be labelled as a **line-of-sight proxy**, because sound diffracts over terrain unlike light or radio.
- Alerts can be pushed from the detection script to the map over a local WebSocket, or more simply by rewriting a GeoJSON file that the page polls every second.

### Cited Findings
- **OpenTopography Global DEM API:**
  - Requires a free API key (My Account). The default dataset is COP30.
  - Request pattern: `https://portal.opentopography.org/API/globaldem?demtype=COP30&south=…&north=…&west=…&east=…&outputFormat=GTiff&API_Key=…`
  - Commercial integration needs an Enterprise key.
  — [OpenTopography for Developers](https://www.opentopography.org/node/3158) **[snippet]**; [OpenTopography Copernicus update](https://opentopography.org/node/3557) **[snippet]**
- **Point Elevation API:** announced 17 Aug 2026, it serves COP30 and COP90 point values with a free key. — [OpenTopography news](https://opentopography.org/node/3621) **[snippet]**
- **Other hosts:** OpenTopography serves GLO-30 DGED 2023_1 from ESA PRISM. — [OpenTopography](https://opentopography.org/node/3557) **[snippet]**. Microsoft Planetary Computer hosts `cop-dem-glo-30` (STAC). — [Planetary Computer](https://planetarycomputer.microsoft.com/api/stac/v1/collections/cop-dem-glo-30) **[snippet]**
- **CDSE:** the free tier is generous for hackathon use (10,000 PU/month per the forum). — via galileo_tech_feasibility.md §6

### Inferences
- **[estimate] Overpass query (Overpass Turbo / `overpy`):**
  ```
  [out:json][timeout:60];
  area["name"="Tulcea"]["admin_level"="4"]->.a;
  (nwr["amenity"~"school|kindergarten|hospital|clinic|fire_station|townhall"](area.a););
  out center;
  ```
  Check the admin_level and name tag for the county (Județul Tulcea) in OSM first. Export to GeoJSON and add it to Folium as clustered markers coloured by type.
- **[estimate] DEM layer steps:**
  - Bounding box ≈ 44.4–45.5°N, 28.0–29.8°E. At 30 m this is a GeoTIFF of a few tens of MB.
  - Run `gdaldem hillshade` → convert to a PNG overlay (`folium.raster_layers.ImageOverlay`), or tile with `gdal2tiles` for nicer zooming.
  - For screening, run `gdal_viewshed -ox -oy -oz 5` (5 m mast) per demo node → a binary raster overlay "terrain line-of-sight from node".
  - Note that most of Tulcea county is the flat Danube Delta. The hilly part is around Măcin–Babadag. That makes terrain screening mostly irrelevant in the Delta, and an honest point to make.
- **[estimate] Alert visual:** on detection, draw a circle at the node with radius = the live range estimate (section 5), and highlight civil objectives within that radius (shapely distance). Show "time-to-objective" assuming a stated speed, e.g. "assumed 180 km/h", labelled as an assumption.
- **[estimate] Node locations:** the real node is on the table. The map nodes at plausible Tulcea sites (e.g. near Isaccea or the Danube crossing) are **illustrative positions**, so label them "illustrative deployment".

### Gaps
- Folium and Overpass documentation were not fetched. The query syntax and effort figures above are estimates from common practice.
- The current CDSE route to download GLO-30 (S3 or Process API) was not verified in this session.
- No terrain-aware acoustic propagation model (e.g. ISO 9613-2 ground and screening) was researched. Viewshed is only a proxy.

### Inferences (cross-cutting, synthesised from sections 1–8): what is real, what is simulated, and how to label it

| Demo element | Status with the actual kit | Label on screen or slide |
|---|---|---|
| Live audio spectrum from the Grove mic (A2 → 8 kHz → 500 kbaud → laptop FFT) | **Real, if the bench test passes.** Distorted (half-wave clipping); needs loud, close playback | "Cheap analog mic (LM358, 8 kHz); production: MEMS I2S mic" |
| Fallback: spectrum from the laptop mic | Real | "Audio analysis: laptop mic (prototype)" |
| Live noise calibration (button) and sensitivity (pot) | Real | none needed |
| Ambient / car / chainsaw / "Shahed" separation | Real classifier, **lab-only**, trained on own recordings through the same speaker and mic chain | "Lab test on N clips, session-split; not field-validated" |
| Shahed sound | **Playback of a recording or synthetic signal** | "Recorded/synthetic Shahed-like signal via speaker" (state source and licence) |
| T/RH/p → speed of sound and absorption → range | Real sensors; **range uses an assumed source level** | "Estimated range; source level assumed X dB" |
| Tamper (accelerometer, light) | Real | none needed |
| Second node (Uno R3) | Real PIR/ultrasonic; **acoustic stream replayed** | "Node 2 audio simulated (replay)" |
| Galileo OSNMA | Real OSNMAlib on the **live public Galmon feed or test vectors**, not on the node | "OSNMA verified on public Galmon data; node receiver not in kit" |
| GNSS position and time of nodes | **Simulated** (no GNSS module) | "Positions illustrative; time from laptop NTP" |
| Network link (LoRa/Kinéis) | **Simulated** (USB serial / local WebSocket) | "Transport simulated over USB; production: LoRa / satellite IoT" |
| Map with civil objectives and DEM | Real OSM and Copernicus data | "OSM © contributors; Copernicus DEM GLO-30 © ESA/EU" |
