# Urechea: realistic cost of the acoustic node and network (Tulcea – Danube Delta – Galați), and comparison with Sky Fortress and other acoustic systems

*Researcher notes. Current to 28 Nov 2026. Distributor prices come from search-engine snapshots of distributor pages, retrieved 28 Nov 2026. The snapshots are cached and their dates are unknown, so treat them as indicative ±20%. Anything without a source is labelled **estimate**. Builds on `../Evaluare SatProof Proof of Place Urechea/urechea.md` and `galileo_tech_feasibility.md`, which already cover Sky Fortress basics, the Osinto vendor survey, OSNMA limits and acoustic range limits. Those points are not repeated here except where they bear on cost.*

*Currency assumptions (**estimate**, not fetched): 1 EUR ≈ 1.15 USD and 1 EUR ≈ 5.09 RON. Costs are excl. VAT unless stated. Romanian VAT is 21% per the brief (not re-verified here). For a public buyer, VAT is generally a real cost.*

## 1. Bill of materials: real 2025–2026 component prices (qty 1 vs qty 100–1000)

### Takeaway
The core electronics (MCU + mic + LoRa + non-OSNMA GNSS) cost about **$25–30 per node at qty ≥250–1000**. That is the only reading under which "~$40/node" holds. The brief requires **OSNMA**, and that changes the picture. The only cheap u-blox part (MAX-M10S) has **no confirmed OSNMA**. The confirmed u-blox OSNMA parts (NEO-F10T, ZED-F9P) cost **$87–160 for the GNSS module alone**. Quectel's LC29H(AA) is the only plausible low-cost OSNMA option, but it has no public price and conflicting support statements. The ICS-43434 mic is now **"Last Time Buy"** at DigiKey, which is a supply risk.

### Cited Findings
**MCU**
- ESP32-S3-WROOM-1-N8R8 (LCSC C2913201): one snapshot gives **$3.4182 per unit at the 650+ tier** and others give $3.5427. JLCPCB lists $3.4087 at 650+. Stock varies from 0 to 11,395 between snapshots. — [LCSC](https://www.lcsc.com/product-detail/C2913201.html); [JLCPCB](https://jlcpcb.com/partdetail/3198299-ESP32_S3_WROOM_1N8R8/C2913201)
- The RAK3172 LoRa module (below) has an STM32WL SoC inside (MCU + SX126x-class radio), so it can double as the low-power MCU for housekeeping. — [CNX Software, "$6 RAK3172 … STM32WL"](https://cnx-software.com/?p=89742)
- STM32L4/U5, nRF52840 and RP2040 prices were **not fetched (gap)**. Background, **estimate**: these chips cost about $2–6 at volume, so the MCU choice changes the BOM by only ±$3. It matters far more for power (section 2).

**MEMS I2S microphone**
- TDK InvenSense ICS-43434 at DigiKey US: **$3.27 (qty 1) → $2.00432 (qty 250) → $1.6375 (qty 10,000, T&R)**. Status is **"Last Time Buy"**. DigiKey CA/AU are out of stock and suggest MMICT5837-00-012 ($2.40) as a substitute. — [DigiKey ICS-43434](https://www.digikey.com/en/products/detail/tdk-invensense/ICS-43434/6140298)
- INMP441 breakout boards: OnBuy.ro lists a 10-pack at 132.16 RON (≈13 RON ≈ €2.6 per board, shipped from China). Hackster lists one at $4.75. Optimus Digital (RO) stocks it, but its price was not visible in the snippet. INMP441 spec: 24-bit I2S, SNR 61 dBA, 1.8–3.3 V. — [Optimus Digital](https://www.optimusdigital.ro/en/others/12548-inmp441-mems-high-precision-omnidirectional-microphone-module-i2s.html); [OnBuy RO](https://www.onbuy.com/ro/p/10pcs-inmp441-omnidirectional-microphone-module-mems-high-precision-low-power-i2s-interface-support-esp32~p245201147/)
- SPH0645, Vesper and Infineon (IM69D) mic prices were **not fetched (gap)**. Background, unverified: Infineon IM69D and Vesper VM3011 are PDM/analog parts, not I2S.

**GNSS (Galileo + 1PPS; OSNMA status is decisive)**

| Module | OSNMA? | Price found | Source |
|---|---|---|---|
| u-blox MAX-M10S-00B | **Not confirmed.** ROM SPG 5.10, not upgradeable. No OSNMA in the M10 release notes found | LCSC **$9.49–10.27** (qty 1–10); a Flux.ai table shows $13.90; Octopart reel $10.29 | [LCSC C4153167](https://www.lcsc.com/product-image/C4153167.html); [Findchips](https://www.findchips.com/search/MAX-M10S-00B); [Octopart](https://octopart.com/part/u-blox/MAX-M10S-00B); [MAX-M10S datasheet](https://content.u-blox.com/sites/default/files/MAX-M10S_DataSheet_UBX-20035208.pdf); [u-blox M10 migration blog](https://www.u-blox.com/en/blogs/tech/easy-migration-to-upgradeable-m10-gnss) |
| u-blox NEO-F10T-00B (timing, L1/L5) | **Yes**, via firmware (u-blox press release, Mar 2025, cited in the earlier notes) | DigiKey EU **€137.25 (qty 1)**; a DigiKey US listing shows **$160**; Future Electronics **$86.98 at 500+** (20-week lead time); LCSC $307.35 (1) / **$122.64 (250+)**, out of stock. Some DigiKey regions show "Discontinued" or "constrained supply" | [DigiKey NEO-F10T](https://www.digikey.fr/en/products/detail/u-blox/NEO-F10T-00B/17942669); [Future Electronics](https://www.futureelectronics.com/p/3175226); [u-blox F10T update](https://www.u-blox.com/en/latest-update-for-neo-f10t) |
| u-blox ZED-F9P (FW ≥1.51) | **Yes** | Price not fetched (gap). Background, **estimate**: ~$150–250 | [Holybro F9P OSNMA doc](https://docs.holybro.com/gps-and-rtk-system/f9p-h-rtk-series/galileo-osnma-support) |
| Quectel LC29H(AA) (L1/L5) | **Yes per the Quectel product page**, which links an OSNMA application note V1.1 for LC29H(AA/BA/CA/DA) and LC79H(AL). The spec marks other variants as "under development". A Quectel forum reply (undated) says the "LC29H series don't support OSNMA". Verify the firmware | **No public price** ("prices depend on volume, variant and region") | [Quectel LC29H](https://www.quectel.com/product/gnss-lc29h); [Quectel forum](https://forums.quectel.com/t/lc29h-osnma-data/27668) |

- LC29H power at 3.3 V tracking: **AA 24 mA (≈79 mW)**, AI 16 mA, CA/DA/EA 30 mA, BA 32 mA. Backup current is 25 µA. 1PPS accuracy is **20 ns RMS** (AI 80 ns). — [Quectel LC29H](https://www.quectel.com/product/gnss-lc29h)
- Quectel L76K was not checked (gap). Background: it is a GPS/BeiDou/GLONASS part, not a known OSNMA part.

**LoRa radio**
- RAKwireless RAK3172 (STM32WL): **$5.99–6.99 (qty 1)** on the RAK store. LCSC lists the EU868 variant at **$8.38 (1+) / $8.17 (10+)**, and DigiKey UK at £7.73 (qty 1). — [RAK store](https://store.rakwireless.com/products/wisduo-lpwan-module-rak3172); [LCSC datasheet listing](https://lcsc.com/datasheet/lcsc_datasheet_2208301101_RAKwireless-RAK3172--EU868--without-IPEX_C2886287.pdf); [DigiKey UK](https://www.digikey.co.uk/en/products/detail/rakwireless-technology-limited/RAK3172-8-SM-NI/17138049)
- Ebyte E22-900M22S and Heltec board prices were not found (gap). The open-source Batear project uses Heltec WiFi LoRa 32 V3/V4 boards (ESP32-S3 + SX1262). — [Batear GitHub](https://github.com/batear-io/batear)

**TCXO/RTC for holdover**
- No prices fetched (gap). **Estimate:** a 1–2 ppm TCXO or a temperature-compensated RTC (DS3231/RV-3028 class) costs about $1–3 at volume. NEO-F10T and LC29H have their own timing outputs, but holdover under jamming needs a local disciplined oscillator in firmware.

### Inferences
- **Electronics core, no OSNMA, qty ~1000** (ESP32-S3 $3.4 + ICS-43434 $2.0 + MAX-M10S ~$10 + RAK3172 ~$6 + PCB/passives/TCXO/power IC ~$5–8 **estimate**) ≈ **$27–30 (≈€24–26)**.
- **Electronics core with NEO-F10T** ≈ **$105–175** (the GNSS module alone is 70–90% of it).
- **With LC29H(AA)** ≈ **$35–50** if Quectel quotes ~$12–25 at volume (**estimate**; no public price).
- Qty-1 prototype prices run about 1.5–3× volume prices: the ICS-43434 is +60%, the NEO-F10T is €137 vs $87, and the LCSC NEO-F10T is 2.5× its 250+ price. A hackathon or pilot-batch BOM will therefore sit at the top of every range.
- Design recommendation that follows from the prices (**inference**): run OSNMA on gateways or on a minority of "anchor" nodes, and use cheap non-OSNMA GNSS PPS on ordinary nodes, cross-checked against anchors. The earlier notes already show OSNMA adds little to acoustic timing, so paying $80+ per node for it is hard to justify.

### Gaps
- No live, dated LCSC/Mouser page could be fetched. All figures are cached snippets.
- No price was found for LC29H(AA), ZED-F9P, STM32U5, nRF52840, RP2040, SPH0645 or Ebyte modules.
- MAX-M10 OSNMA remains unconfirmed. The search found no M10 firmware with OSNMA.

## 2. Winter power budget in Tulcea (45°N, December, −15 °C) and solar/battery sizing

### Takeaway
PVGIS (EU JRC) gives Tulcea a **December mean of 2.26 kWh/m²/day** on a 60° south-facing panel and **1.15 kWh/m²/day in the worst December** (2005–2023). The node design dominates the sizing.
- **Low-power design (~6 Wh/day ≈ 0.25 W):** a **10–20 W panel + ~64–100 Wh LiFePO4** suffices, with 0–2% of December days ending on an empty battery.
- **Phone-class design (≥1 W, 24 Wh/day):** fails in December even with 50 W + 128 Wh (3% of days empty).

Lithium cells must not be charged below 0 °C. The pack needs a charge inhibit plus thermal mass/insulation, or a heater, which costs energy.

### Cited Findings
- PVGIS v5.3 MRcalc for 45.18°N, 28.80°E (Tulcea, 7 m elevation, SARAH3 radiation, ERA5 meteo, 2005–2023, DEM horizon). The query was run by the researcher on 28 Nov 2026. Monthly irradiation in kWh/m², mean and minimum year:
  - On the **60° tilt**: Dec mean 70.0 (min 35.6), Jan 66.7 (min 37.5), Nov 81.4, Feb 85.9.
  - Horizontal: Dec mean 34.6 (min 23.6).
  - This gives **2.26 peak-sun-hours/day on average in December, 1.15 in the worst year, and 1.12 on a horizontal panel**. — [PVGIS API (JRC)](https://re.jrc.ec.europa.eu/api/v5_3/MRcalc?lat=45.18&lon=28.80&horirrad=1&optrad=1&selectrad=1&angle=60&outputformat=json)
- PVGIS v5.3 off-grid (SHScalc), same site, 60° south, 20% discharge cutoff. Each cell gives the share of December days with the battery full / empty at day end:

| Daily load | Panel | Battery | Dec full | Dec empty | Year empty |
|---|---|---|---|---|---|
| 6 Wh/d | 10 W | 64 Wh | 55% | 2% | 0.2% |
| 6 Wh/d | 20 W | 64 Wh | 80% | 0% | 0% |
| 12 Wh/d | 10 W | 128 Wh | 29% | 8% | 1.9% |
| 12 Wh/d | 20 W | 128 Wh | 55% | 2% | 0.2% |
| 12 Wh/d | 30 W | 64 Wh | 69% | 0% | 0% |
| 24 Wh/d | 20 W | 256 Wh | 29% | 8% | 1.9% |
| 24 Wh/d | 30 W | 256 Wh | 46% | 5% | 0.5% |
| 24 Wh/d | 50 W | 128 Wh | 63% | 3% | 0.3% |
| 24 Wh/d | 50 W | 256 Wh | 63% | 0% | 0% |

  — [PVGIS SHScalc (JRC)](https://re.jrc.ec.europa.eu/api/v5_3/SHScalc?lat=45.18&lon=28.80&peakpower=20&batterysize=128&cutoff=20&consumptionday=12&angle=60&aspect=0&outputformat=json). PVGIS does **not** model snow on panels, cold-charge inhibit or battery capacity loss in cold.
- **Cold charging.** LiFePO4 low-temperature protection typically blocks charging at **0 °C**, and discharge cuts at −20 °C (Renogy). LiTime allows only **0.1C between −10 and 0 °C and 0.05C between −20 and −10 °C**. Heater packs switch on at about 5 °C. — [Renogy](https://www.renogy.com/blogs/buyers-guide/self-heating-vs-low-temperature-protection-lithium-battery); [Practical Sailor](https://www.practical-sailor.com/systems-propulsion/electrical/lfp-battery-temperature-limits/); [Victron community](https://communityarchive.victronenergy.com/questions/207794/slow-charging-lifepo4-when-freezing-weather.html)
- **Tulcea extremes.** The coldest recorded night at the station was −11 °F (≈ −24 °C) on 22 Feb 1985. The record series ends in 2022, and another site gives contradicting values. — [climate-zone.com](https://www.climate-zone.com/climate/ro/tulcea/records/) (low-quality aggregator; ANM data not found)
- **Phone-class power.** A 2024 student study says Sky Fortress sensing and comms were analysed at **1–10 W average** (search snippet; PDF returned 403). — [SHIELD 2024 "Acoustic Lily Pads"](https://www.missiledefenseadvocacy.org/wp-content/uploads/2024/07/Team-6-Acoustic-Lily-Pads-Final-Report.pdf)
- **GNSS power.** The LC29H(AA) draws 24 mA @3.3 V continuous (≈79 mW). — [Quectel](https://www.quectel.com/product/gnss-lc29h)

### Inferences
**Node power budget (estimate, no component power figures fetched except GNSS)**

| Block | ESP32-S3 design | Low-power M4/M33 design |
|---|---|---|
| MCU, continuous I2S DMA + FFT | ~100–200 mW | ~15–30 mW |
| Mic | ~2 mW | ~2 mW |
| GNSS continuous | ~50–80 mW | ~50–80 mW, or ~10–20 mW duty-cycled with TCXO holdover |
| LoRa (100–200 short uplinks/day at SF7–10) | <10 mWh/day, i.e. negligible | same |
| Regulator/BMS losses (~15%) | included in total | included in total |
| **Total** | **≈ 0.18–0.33 W → 4.5–8 Wh/day** | **≈ 0.08–0.13 W → 2–3 Wh/day** |

**Five-day autonomy at −15 °C (estimate)**
- Assume 8 Wh/d × 5 = 40 Wh usable.
- Divide by 0.8 (DoD) and by about 0.8 (cold capacity derating, **estimate**) to get **≈ 62 Wh nominal**.
- That is one 3.2 V 20 Ah LiFePO4 pack (64 Wh), e.g. 1S4P 32700 cells. PVGIS: a 20 W panel then gives 0–2% empty December days.
- The low-power design halves this: about 30 Wh and a 10 W panel.
- **Cost estimate (no price fetched):**

| Item | Cost (estimate) |
|---|---|
| 64 Wh LiFePO4 with BMS and low-temp cutoff | €15–30 |
| 20 W mono panel | €15–25 |
| MPPT/CC charger IC or board | €3–8 |
| **Power subsystem total** | **≈ €35–60** |

- **Cold-charge inhibit is a real design constraint.** After a −15 °C night the battery may not charge until mid-day. Adding thermal mass (the battery inside an insulated inner box) or extra battery days is cheaper energetically than a resistive heater. A 5 W heater for 1 h burns 5 Wh, nearly a full day's budget. LTO chemistry charges below 0 °C but costs more per Wh (**estimate**, unsourced).
- **Sizing is very sensitive to design power.** A phone-class node at ≥1 W needs roughly 50 W + 256 Wh to survive a Tulcea December. That means a much larger mast load and €100–200 more per node (**estimate**). This is the strongest quantified support for the brief's point about limited autonomy for phone-based nodes. Note, however, that Sky Fortress gen-3 is no longer phone-based (section 7).

### Gaps
- No fetched power figures for ESP32-S3, STM32U5 or nRF52840 under continuous audio, and none for NEO-F10T current. All are estimates.
- No ANM-quality cold-snap statistics for Tulcea or Galați. Snow and ice shedding on panels is not modelled.
- No 2026 retail prices fetched for LiFePO4 cells or panels.

## 3. Enclosure (IP67), mic windscreen and rain protection, mounting, lightning/surge protection

### Takeaway
No priced sources were found for these items. They are **estimated at €25–60 per node** at volume, and they are typically omitted from "$40 node" claims. Acoustic weatherproofing (keeping the MEMS port dry without killing sensitivity, plus wind-noise reduction) is an engineering problem, not just a cost line. Windshields recover only a few dB (see earlier notes: upwind −20 dB, windshields +2–3 dB, rain masking 6–9 dB).

### Cited Findings
- Wind above 5 m/s degrades acoustic detection severely, windshields recover only 2–3 dB, and rain adds 6–9 dB of masking (vendor source, from earlier notes). — [Askalon Industries](https://askalonindustries.com/acoustic-drone-detection-latvia-lessons/)
- A NATO NSATU paper describes a Ukrainian **five-sensor complex weighing ~25 kg**, set up by 1–2 people (from earlier notes; AI-assisted paper, caveats there). — [NATO JALLC PDF](https://nllp.jallc.nato.int/iks/sharing%20public/20260109_(nu)_%20uas_acoustic_sensor_systems_for_artillery_and_drone_threat_detection.pdf)
- The RAK7289V2 gateway manual warns against connecting solar chargers directly; off-grid use goes through the separate RAK9155 Battery Plus. This illustrates that "solar" adds accessories even at the gateway. — [RAK7289V2 datasheet](https://docs.rakwireless.com/product-categories/wisgate/rak7289v2/datasheet/)

### Inferences
**Per-node estimate at qty 100–1000 (no sources fetched)**

| Item | Cost |
|---|---|
| IP67 polycarbonate box ~150×100×60 mm | €5–12 |
| Cable glands + pressure-equalising vent | €2–5 |
| Acoustic membrane over mic port (ePTFE, IP67-rated) | €1–4 |
| Foam/fur windscreen + rain hood | €3–8 |
| Stainless banding + bracket for concrete/wood pole + panel bracket | €6–15 |
| LoRa antenna (868 MHz, 2–3 dBi) + active GNSS patch | €6–15 |
| Surge protection (TVS on antenna/solar lines, GDT/coax arrester if external antenna) | €3–10 |
| **Total** | **≈ €26–69** |

- Full lightning protection is not practical per node. Short antennas and bonding to the pole earth are the usual approach (**estimate/engineering judgement**).

### Gaps
- No fetched prices for enclosures, acoustic membranes or mounting hardware.
- No field data on MEMS mic failure rates from water ingress, icing or insects (e.g. wasps in ports).

## 4. Installation labour, permits and pole access, gateways, server, maintenance, replacement, insurance: 3-year TCO per node

### Takeaway
Realistic installed cost is about **€100–400 per node** (lean volume → pilot batch). The **3-year TCO is about €240–960 per node** before network overhead. Including gateways, server and a fraction of an ops engineer, it is **≈ €300–1,300 per node** depending on density. Labour and maintenance visits, not electronics, dominate the TCO. Romanian pole access is cheap (a few €/pole/year) but needs a contract with the distribution operator.

### Cited Findings
- **Labour.** Romania's average hourly labour cost was **€13.6 in 2025**, second lowest in the EU (EU average €34.9). It was €12.5 in 2024, and RON-terms growth was +10.6%. — [Eurostat news, 31 Mar 2026](https://ec.europa.eu/eurostat/product?code=ddn-20260331-2) (figure via secondary reports, e.g. [Brussels Times](https://www.brusselstimes.com/2054440/eu-labour-costs-climb-4-1-in-2025-amid-stark-country-disparities)); [Eurostat 2024 release](https://ec.europa.eu/eurostat/web/products-eurostat-news/w/ddn-20250328-1)
- **Pole access (Romania).** ANCOM Decision 156/2022 sets *orientative* tariffs:

  | Pole type | Tariff (excl. VAT, indexable to inflation) | Per year |
  |---|---|---|
  | Low-voltage overhead line | **2.05 RON/pole/cable/month** | ≈ 24.6 RON ≈ €4.8 |
  | Medium-voltage | **3.51 RON** | ≈ €8.3 |
  | Tram/trolleybus | 7.44 RON | — |

  — [Profit.ro](https://profit.ro/stiri/ancom-a-stabilit-tarifele-orientative-pentru-accesul-la-stalpii-operatorilor-de-retea-20637170); [ANCOM Decision 156/2022 (EN)](https://www.ancom.ro/en/uploads/forms_files/DECIZIE_nr_156_2022_tarife_orientative__en1690971179.pdf)
- **Operator commercial price.** Rețele Electrice's 2026 price list gives **6.55 RON/pole/month** for electronic-communications lines (≈ 78.6 RON ≈ €15.4/yr). — [Rețele Electrice 2026 tariffs](https://www.reteleelectrice.ro/wp-content/uploads/2026-tarife-rer.pdf) (snippet). Tulcea and Galați are served by a different DSO (Electrica/DEER area per background, **unverified**), so the applicable list may differ.
- **Public-property cap.** Law 198/2022 caps access fees on public property at **3.5 RON/pole/year** (separate regime). — [revistabiz.ro](https://www.revistabiz.ro/care-sunt-noile-tarife-pentru-accesul-la-stalpii-operatorilor-de-retea/) (snippet)
- **Gateway hardware.** The RAK7289V2 outdoor 8/16-channel LoRaWAN gateway is listed at **$382 on the RAK store**, $599 at Arduino US and **€689–706 at Arduino EU**. LoRa antennas are not included, and solar needs the separate RAK9155 Battery Plus (price not found). — [RAK store](https://store.rakwireless.com/products/wisgate-edge-pro-rak7289v2-rak7289cv2); [Arduino EU](https://store.arduino.cc/wisgate-edge-pro); [RAK docs](https://docs.rakwireless.com/product-categories/wisgate/rak7289v2/datasheet/)
- **Kinéis backup channel.** The KIM2 module carries **19-byte uplinks** and 16-byte downlinks, with satellite pass prediction and buffering. **No public module or airtime price was found.** — [KIM2 datasheet v0.3](https://static.helpjuice.com/helpjuice_production/uploads/upload/image/10644/3686266/1701958121157-KINEIS-NT-22-0600%2B-%2BKIM2%2BDatasheet%2Bv0.3.pdf)
- **Comparators for satellite airtime.** Iridium Certus 100 costs $35/month for 1 MB (reseller), and Iridium IMT packs run $29 (64 KB) to $1,350 (8 MB). Swarm once offered a $119 modem and $5/month for 750 packets. That is an old figure, and current Swarm service status was not verified. — [Ground Control](https://www.groundcontrol.com/products/iridium/iridium-certus-100-range/iridium-certus-100-plans/); [Hackster on Swarm](https://www.hackster.io/news/satellite-iot-connectivity-startup-swarm-releases-pricing-for-the-swarm-tile-modem-and-data-plan-ebe205e6465b)

### Inferences
**Installation (estimate)**
- A 2-person crew with a bucket truck/ladder costs about €300–500/day in Romania (≈ €13.6/h × 2 × 8 h ≈ €220 raw labour, plus vehicle, travel, contractor margin).
- Mounting a pre-assembled node takes 30–60 min. With Delta travel times, realistically **4–8 nodes/day → €40–120/node**.
- Site survey, DSO contract paperwork, as-built mapping and commissioning add about €10–40/node.
- Delta sites reachable only by boat could double this.

**Permits (estimate)**
- DSO pole-use contract: €5–16/pole/yr.
- Local authority (primărie) approvals for public-domain poles: likely low fee but slow. Not quantified.
- Mobile/temporary devices on own posts avoid DSO contracts but need land-owner consent.

**Gateway site (estimate)**

| Item | Cost |
|---|---|
| Gateway | €350–700 |
| Antennas + surge arrestors | €100–200 |
| 100–200 W solar + 1–2 kWh LiFePO4 + cabinet | €600–1,500 |
| Mast/rooftop mount | €200–800 |
| Install | €300–600 |
| **Capex total** | **≈ €1,500–3,800** |
| Opex: LTE SIM €3–5/month + 1 visit/yr | ≈ €250–300/yr |

- Prefer existing powered sites (ISU stations, primării, water towers, DSO substations) to cut the cost to about €800–1,500.

**Kinéis (estimate)**
- Put it on gateways or anchor nodes only. The 19-byte payload suits alert summaries, not continuous data.
- Budget **€50–150 per Kinéis-equipped device + a few €/month airtime** until a quote is obtained. This is a pure estimate, because no public price exists.

**Central server/dashboard (estimate)**
- Cloud VM + DB + map tiles costs €30–300/month depending on redundancy.
- Real ops cost is people: about 0.25–0.5 FTE of an ops/firmware engineer at about €30k/yr loaded (Romanian level, **estimate**).

**Maintenance (estimate)**
- 1–2 visits per node per year (cleaning panel and mic membrane, battery check, vandalism), at €30–60 per visit when batched.
- Annual replacement rate 10–15% of hardware: theft, lightning, water ingress, mic drift.
- Battery replacement is not needed within 3 years for LiFePO4 at shallow cycling (**estimate**).
- Insurance: 0–3% of capex/yr. Civil-protection assets are often self-insured.

**3-year per-node TCO model (EUR, excl. VAT; all inputs are estimates built on the cited prices above)**

| Scenario | BOM | Assembly/test | Install | Capex/node | Visits/yr × € | Replacement/yr | Pole fee/yr | Insurance/yr | **3-yr TCO/node** |
|---|---|---|---|---|---|---|---|---|---|
| Lean (qty 1000, no OSNMA, small battery) | 45 | 10 | 50 | **105** | 1 × 30 | 10% | 8 | 0% | **≈ €236** |
| Realistic (LC29H-class OSNMA or anchor-OSNMA, 20 W + 64–100 Wh, IP67, surge) | 110 | 15 | 90 | **215** | 1.5 × 40 | 10% | 16 | 2% | **≈ €493** |
| Pilot batch (50–100 units, NEO-F10T, qty-1 pricing) | 220 | 30 | 150 | **400** | 2 × 60 | 15% | 16 | 3% | **≈ €956** |

- Adding 21% VAT, where the buyer cannot recover it, gives ≈ €286 / €597 / €1,157.

### Gaps
- No Romanian contractor quotes for pole-mounting work.
- No confirmation of which DSO tariff list applies in Tulcea or Galați.
- No Kinéis pricing.
- No field data on vandalism or theft rates for pole-mounted IoT in the Delta.
- Insurance practice for ISU/prefecture assets was not researched.

## 5. Cost per km² at node spacings of 1 km, 2 km and 3–4 km (hex grid)

### Takeaway
Hex-grid area per node is **A = (√3/2)·d²**. Area per node is 0.87 km² at 1 km spacing, 3.46 km² at 2 km, 7.79 km² at 3 km and 13.86 km² at 4 km. Over 1,000 km² (with gateways, server and ops), the **3-year TCO** is:

| Spacing | Lean | Realistic | Pilot |
|---|---|---|---|
| 1 km | €289/km² | €623/km² | €1,200/km² |
| 2 km | €85/km² | €196/km² | €372/km² |
| 4 km | €34/km² | €90/km² | €165/km² |

Which spacing is physically valid is for the propagation researcher. Zvook's FPV sensor is quoted at 400–600 m spacing (earlier notes), so quadcopter-class detection would push spacing to the expensive end.

### Cited Findings
- Zvook NW0 FPV sensor: 150–450 m detection range, suggested spacing 400–600 m (from earlier notes). — [Militarnyi](https://militarnyi.com/en/news/ukraine-develops-acoustic-detector-for-fpv-drones/)
- NATO NSATU: a 9,500-sensor network costs under $5m (≈ $526/sensor all-in), and about 12,500 sensors would cover Ukraine. — [NATO JALLC PDF](https://nllp.jallc.nato.int/iks/sharing%20public/20260109_(nu)_%20uas_acoustic_sensor_systems_for_artillery_and_drone_threat_detection.pdf)

### Inferences
**Arithmetic.** These are the researcher's calculations using the section-4 per-node TCO. Gateways are assumed at €3,000 capex + €930 over 3 years each, covering 300/150/100 km² (lean/realistic/pilot). Server costs €30/100/300 per month, and ops is 0/0.25/0.5 FTE at €30k/yr. All are **estimates**.

| Spacing d | km² per node | Nodes per km² | Nodes per 1,000 km² | Lean 3-yr TCO (capex) | Realistic 3-yr TCO (capex) | Pilot 3-yr TCO (capex) |
|---|---|---|---|---|---|---|
| 1 km | 0.866 | 1.155 | 1,155 | €289k (€133k) → **€289/km²** | €623k (€269k) → **€623/km²** | €1.20m (€492k) → **€1,200/km²** |
| 2 km | 3.464 | 0.289 | 289 | €85k (€42k) → **€85/km²** | €196k (€83k) → **€196/km²** | €372k (€146k) → **€372/km²** |
| 3 km | 7.794 | 0.128 | 129 | €47k (€26k) → **€47/km²** | €117k (€49k) → **€117/km²** | €218k (€82k) → **€218/km²** |
| 4 km | 13.856 | 0.072 | 73 | €34k (€20k) → **€34/km²** | €90k (€37k) → **€90/km²** | €165k (€59k) → **€165/km²** |

- **All-in 3-yr TCO per node, network overhead included**, rises as spacing widens because fixed costs are spread over fewer nodes. Realistic: €540 (1 km), €679 (2 km), €909 (3 km), €1,228 (4 km).
- **Linear barrier alternative:** one line of nodes along the border, per 100 km. Realistic node-only 3-yr TCO:

  | Spacing | Nodes | 3-yr TCO |
  |---|---|---|
  | 1 km | 101 | ≈ €50k |
  | 2 km | 51 | ≈ €25k |
  | 3 km | 35 | ≈ €17k |
  | 4 km | 26 | ≈ €13k |

  Add about 1 gateway per 15–30 km of line. A single line gives detection and coarse bearing but poor TDOA geometry. Two staggered lines roughly double the cost.
- **Critical-site ring:** a 5 km-radius disc around a port or refinery is 78.5 km². That is about 91 nodes at 1 km spacing and about 23 at 2 km, or about €45k / €11k realistic node-only 3-yr TCO.
- **Rule of thumb:** cost per km² scales with 1/d², so halving spacing quadruples cost. Physics (section 5 of the propagation work) therefore drives the budget more than the BOM does.

### Gaps
- Gateway coverage radius in the Delta (flat terrain, wetlands, reed beds) was not sourced. The 100–300 km² per gateway is an **estimate**, and the propagation/LoRa researcher should replace it.
- No authoritative length of the Romania–Ukraine/Moldova border segment in Tulcea and Galați was fetched, so linear costs are given per 100 km.

## 6. Is "~$40/node" realistic?

### Takeaway
**Only for the electronics core, without OSNMA, at ≥500–1,000 units.** That core is about $27–30. Adding power, enclosure, antennas and mounting gives a **complete unit BOM of about $70–125 (€60–110) without OSNMA**, or **$160–260 with a NEO-F10T**. Real all-in figures:

| Measure | Cost |
|---|---|
| **Installed** | **≈ €105–400/node** |
| **3-yr TCO per node** | **≈ €240–960** |
| **All-in with network overhead** | **≈ €300–1,300/node** |

The pitch should present "$40" as "electronics BOM at volume" and give the installed figure alongside it.

### Cited Findings
- The open-source Batear project (ESP32-S3 + ICS-43434, FFT harmonic detection, encrypted LoRa alert, up to 3 mesh hops) has hardware press-reported at **under $15** (ESP32-S3 + mic only). — [Hackster.io](https://www.hackster.io/news/the-15-ear-that-listens-for-unwanted-drones-b5f44e5b23b5); [Hackaday, 23 Mar 2026](https://hackaday.com/2026/03/23/acoustic-drone-detection-on-the-cheap-with-esp32/); [Batear GitHub](https://github.com/batear-io/batear)
- An Embry-Riddle paper on embedded audio + neural nets for UA detection (Arduino Mega and ESP32 prototypes) cites a sensor of **$18.23** (search snippet only; the PDF text could not be extracted). — [NSF PAR 10599614](https://par.nsf.gov/servlets/purl/10599614)
- Component prices: see section 1 (ESP32-S3 $3.42, ICS-43434 $2.00, MAX-M10S ~$10, RAK3172 ~$6, NEO-F10T $87–160).

### Inferences
**Full unit BOM, Realistic, qty 500–1000 (EUR)**

| Item | Cost |
|---|---|
| Electronics core (no OSNMA) | 24–26 |
| OSNMA uplift via LC29H(AA) (**estimate**) | +5–15 |
| Power subsystem | 35–60 |
| Enclosure/acoustic/mount/antennas/surge | 26–69 |
| **Total** | **≈ €85–170** |

- The "Realistic" model's €110 sits mid-range.
- The ~$15–18 open-source/academic figures cover **mic + MCU only**. They show the team's $40 is plausible as an electronics claim but not as a deployable-node claim.
- A credible pitch line (inference): "≈ $40 electronics, ≈ €200 installed, ≈ €500 over 3 years per node. That is comparable to Sky Fortress hardware alone ($400–1,000), but with 5-day winter solar autonomy and no cellular dependence."

### Gaps
- No full commercial teardown or BOM of any acoustic node was found. Volume pricing for LC29H(AA) is the single biggest unknown.

## 7. Sky Fortress today: generations, price, sensor count, power and connectivity, Lithuania pilot, Romania

### Takeaway
The brief's description ("Android phones, ~$400–500 per pole, 4G dependence, limited autonomy in extreme temperatures") is **partly outdated**.
- Phones were generation 1 (Army journal 2024: Android phone + backup battery in a housing, manufacturing cost "just over $500").
- **Gen-3 is custom hardware with its own CPU and sound card** (UNITED24, Jul 2025), and NATO allies reportedly funded 15,000 gen-3 units.
- The $400–1,000 per-sensor range is consistent across sources.
- Connectivity is cellular, with inter-node radio reported in one student study.
- No source quantifies temperature-related autonomy limits. That claim is unsourced.
- Lithuania signed a contract in summer 2026 and announced a pilot on ~2 Oct 2026. The contract covers sensors, data processing, acoustic **and RF** signature libraries and training. No value was published.
- Romania "testing/evaluating" still rests only on UNITED24 and the US Army paper (see earlier notes).

### Cited Findings
- **Generations.** The first generation used phones as processors. By mid-2025 developers were on the **third generation**, "built specifically for the task, with its own CPU and sound card". The network had about 14,000 sensors at roughly $400–1,000 each (Jul 2025). An anonymous engineer claims NATO funding for 15,000 gen-3 sensors (unverified). — [UNITED24, 1 Jul 2025](https://united24media.com/war-in-ukraine/sky-fortress-ukraines-acoustic-detection-system-that-tracks-drones-cheap-and-fast-9451)
- **2024 configuration.** US Army *Air Defense Artillery Journal* (2024): each housing contains **an off-the-shelf Android phone and a backup battery** in the event of power loss, with a manufacturing cost of **just over $500**. A 2024 Air Force commander cited **$400–500**. Search snippet; the PDF returned 403. — [ADA Journal 2024 "Mobile-UA"](https://www.lineofdeparture.army.mil/Portals/144/PDF/Journals/Air-Defense-Artillery/Mobile-UA.pdf); [National Defense Magazine, 17 Sep 2024](https://www.nationaldefensemagazine.org/articles/2024/9/17/ukraine-driving-air-force-search-for-low-cost-systems)
- **Power and links.** A 2024 student report says nodes draw **1–10 W average** and use **both cellular networking and inter-node radio**, with solar and batteries as options (snippet; PDF 403). — [SHIELD 2024 Team 6 report](https://www.missiledefenseadvocacy.org/wp-content/uploads/2024/07/Team-6-Acoustic-Lily-Pads-Final-Report.pdf)
- **Cellular data.** Data goes over mobile networks to an AI tracking system. — [CEPA, 9 Mar 2026](https://cepa.org/article/drone-defenses-buyers-flock-to-the-ukrainian-bazaar/) (from earlier notes)
- **Lithuania.** The contract was signed in summer 2026. It covers sensor installation, data processing, acoustic and RF signature libraries and personnel training. The pilot was announced around 2 Oct 2026, and Lithuania will assess detection of low-flying drones before deciding on further use. **No contract value was published.** — [Militarnyi](https://militarnyi.com/en/news/lit-ukr-skyfortress-acoustic-uav-detection/); [Eurointegration, 2 Oct 2026](https://www.eurointegration.com.ua/eng/news/2026/10/2/7246786/); [Kurs](https://kurs.com.ua/en/novost/1482397-litva-pochala-rozgortati-ukrayinsku-sistemu-vijavlennja-droniv-skyfortress); [LRT](https://www.lrt.lt/en/news-in-english/19/3070136/lithuania-tests-ukrainian-developed-drone-detection-system-skyfortress)
- **US Army paper.** "Listening to the Sky – Acoustic Drone Detection in Ukraine" (No. 26-1115, Mar 2026) is by COL J.J. Serowik, posted 30 Apr 2026. The article page has only a synopsis ("thousands of passive sensors"; Sky Fortress, Zvook, FENEK), and the PDF was not retrievable. — [army.mil](https://www.army.mil/article/292099/listening_to_the_sky_acoustic_drone_detection_systems_ukraine_emerging_technologies)
- A 2026 drone-warfare explainer says gen-3 uses "custom computing units optimized for acoustic processing and secure communication". This is a low-quality, unsourced summary. — [drone-warfare.com](https://drone-warfare.com/counter-uas/acoustic-detection/)

### Inferences
- **Price comparison.** Sky Fortress hardware alone ($400–1,000, ≈ €350–870) is comparable to Urechea's *3-year all-in TCO per node* (€300–1,300). Urechea's hardware is about 3–8× cheaper per unit, but the system-level cost advantage is smaller, and Sky Fortress's NATO-paper all-in figure (≈ $526/sensor) is in the same range.
- **Defensible differentiators.** Urechea's ~0.1–0.3 W design runs on a 10–20 W panel through a Tulcea December (PVGIS), and LoRa plus satellite backup removes the 4G dependency. A 1–10 W node would need about 50 W + 256 Wh (section 2). Both claims rest on the brief's design, which is not field-proven.
- "Phones" should be dropped from the pitch as a characterisation of current Sky Fortress. Say instead: "early generations used phones; gen-3 is custom hardware, still cellular-linked."

### Gaps
- No gen-3 spec sheet: power, radio, enclosure, operating temperature.
- No Lithuanian contract value or sensor count.
- No primary MApN or Romanian source on Romanian testing.
- No source on cold-weather performance of Sky Fortress nodes.

## 8. Other acoustic systems (prices and architecture) and low-cost academic/open-source nodes

### Takeaway
Public prices are rare. The only one found besides Sky Fortress/Zvook is **Airspeed Electronics at £6.5k–12k per node** (Osinto, from earlier notes). Squarehead Discovair, Microflown AVISA, Bionic Komodo, Arcani, Monava, FENEK and DroneShield acoustic have **no public unit prices** (searches this session found nothing). Open-source/academic nodes cost **$15–20 for mic + MCU**, but none publish an installed or TCO figure.

### Cited Findings
- **Osinto survey (28 Jan 2026):**
  - Airspeed Electronics (UK): £6.5k–12k per node.
  - Squarehead Discovair (NO): apparently derived from a Norsonic acoustic camera retailing at £25k+ (Osinto inference).
  - Zvook/Sky Fortress: $400–1,000.
  - Bionic Komodo (DK): 0–5 km reported.
  - Monava (SE): TRL6.
  - Microflown AVISA (NL): particle-velocity sensing.
  - Arcani (UK): DIANA participant.

  — [Osinto / Osborne Report](https://www.osinto.com/the-osborne-report/acoustic-drone-detection/) (from earlier notes)
- **FENEK:** passive TDOA triangulation, Shahed-type up to 3 km, cruise missiles up to 5 km (snippet). — [Defence Blog](https://defence-blog.com/?p=95026) (from earlier notes)
- **Batear:** ESP32-S3 + ICS-43434, FFT harmonic detection, SX1262 LoRa alerts (Heltec V3/V4), optional PoE/Ethernet (LILYGO T-ETH-Lite S3, W5500), up to 3 relay hops. The repo gives no BOM, power or range figures. — [GitHub batear-io/batear](https://github.com/batear-io/batear); [Hackaday, 10 Sep 2026 "open source acoustic drone detection"](https://hackaday.com/2026/09/10/open-source-acoustic-drone-detection/) (title only)
- **Embry-Riddle (NSF PAR):** Arduino Mega 2560 + electret mics and ESP32 prototypes, neural-net classification, "$18.23" sensor (snippet). Embry-Riddle also has a student sensor-network poster aiming for ≥50 ft detection. — [NSF PAR](https://par.nsf.gov/servlets/purl/10599614); [ERAU Discovery Day 2025](https://commons.erau.edu/pr-discovery-day/2025/presentations/64)
- **Acta Acustica 2026 (Ghouli):** distributed MEMS microphone array, Random Forest classifier, TDOA 2D localisation. No node cost in the snippets. — [Acta Acustica](https://acta-acustica.edpsciences.org/articles/aacus/full_html/2026/01/aacus250134/aacus250134.html)
- **Market context.** Radar and C-UAS contracts run to €9–84m with no per-unit acoustic prices disclosed (from earlier notes). — e.g. [Unmanned Airspace (Weibel €84m)](https://www.unmannedairspace.info/counter-uas-systems-and-policies/weibel-secures-eur84-million-radar-contract-for-polands-san-counter-uas-programme/)

### Inferences
- **Price ladder per node (hardware):**

| System | Price per node |
|---|---|
| DIY/open-source | $15–30 (core) |
| Urechea | ≈ $70–260 complete BOM; €105–400 installed |
| Sky Fortress/Zvook | $400–1,000 |
| Western dedicated arrays (Airspeed) | £6.5k–12k |
| Acoustic cameras (Squarehead-class) | likely £25k+ (Osinto inference) |

  Urechea sits between DIY and Sky Fortress. Its cost claim is credible against Western vendors, but not dramatically below Sky Fortress at the system level.
- **What a Western buyer pays for.** Western vendors mostly sell arrays with direction-finding per node (multi-mic), which allows wider spacing. A single-mic Urechea node needs TDOA across several nodes, so the per-km² comparison depends on spacing (section 5), not on unit price.

### Gaps
- No public prices for Squarehead, Microflown AVISA, Bionic Komodo, Arcani, Monava, FENEK or DroneShield acoustic modules. A request for quotation (RFQ) would be needed.
- No academic paper with a full installed-cost or TCO table for an acoustic drone sensor network was found.
- The Embry-Riddle PDF text could not be extracted to confirm what the $18.23 covers.
