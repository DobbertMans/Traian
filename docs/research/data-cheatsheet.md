# Data cheat sheet — CASSINI 12th Hackathon (Bucharest, 27–29 Nov 2026)

What we can use, what it can and can't do, and where it fits our ideas. Checked against sources on 27 Nov 2026.

## The 6 hard limits
1. **Small things are invisible.** Best free resolution is 10 m per pixel: no drones, people, cars, small boats or single rooftop solar panels.
2. **Not live.** A satellite passes over Romania every few days, and data arrives hours after the pass.
3. **Sentinel-2 (optical) is blind at night and under clouds.** Sentinel-1 (radar) sees through both.
4. **Ground-movement data (EGMS) is history, not an alarm.** Updated yearly; latest release covers 2020–2024.
5. **New Galileo services need special hardware.** OSNMA (anti-spoofing) and HAS (20 cm accuracy) don't just work on a normal phone.
6. **Not available to us:** IRIS², GOVSATCOM, Galileo PRS (government), Galileo EWSS emergency warnings (still in testing, so simulate it).

## Copernicus satellites (raw data, free)
| Satellite | Type | Detail / frequency | ✅ Can see | ❌ Can't see |
|---|---|---|---|---|
| **Sentinel-1** (1C + 1D) | Radar, day/night, through clouds | 10 m, every few days (6-day repeat) | Floods, water, large ships, oil slicks (dark smooth patches), ground movement (time series), damage/change | Drones, cars, people, small boats, cargo |
| **Sentinel-2** | Optical, 13 bands | 10–20 m, every ~3–5 days | Forest cuts, burn scars, big fires, water colour (algae, mud), solar parks, new building clusters, gravel pits | Night, clouds, single rooftop panels, cars |
| **Sentinel-3** | Ocean/land colour, heat, altimetry | 300 m – 1 km, daily | Land temperature, big fires, water level of large rivers/lakes (Danube) | Anything smaller than a big field |
| **Sentinel-5P** | Air pollution | ~5 km, daily | Big plumes (NO₂, SO₂, CO, smoke) | A single illegal fire or small leak |
| **Copernicus DEM (GLO-30)** | Elevation | 30 m, one fixed map | Terrain, slopes, water flow, high ground | Change over time |

## Copernicus ready-made services
| Service | What it gives | Good for | Limit |
|---|---|---|---|
| **Global Flood Monitoring (GFM)** | Flood extent from every Sentinel-1 image, archive 2015→, ~5 h after the pass | Follow the Water, Pașaportul | Misses flash floods between passes, floods under forest or in cities |
| **EFAS / GloFAS** | Flood forecasts up to ~10 days | Mamaie vine apa!, early alerts | Full EFAS detail for authorities only |
| **CEMS Rapid Mapping** | Detailed damage maps of past disasters | Demo data (e.g. Galați 2024) | Only when authorities activate it, so use past maps |
| **EFFIS** | Fire danger forecasts, burned areas | Fire angles | Mostly forest fires |
| **EGMS** (ground motion) | mm/year movement on buildings and rock, with API | Tailings Watch, Praid, Pașaportul | Yearly updates (2020–2024); weak on vegetation |
| **Land Monitoring** (CORINE, Urban Atlas, HR layers) | Land cover, city maps, tree cover, sealed surfaces, building heights | Unde Să Cadă, Siren Gaps, Depozitul | CORINE is coarse (25 ha) and from 2018 |
| **GHSL** (JRC) | Population on a 100 m grid | Norul, Unde Să Cadă | Modelled estimate, not live |
| **Copernicus Marine** | Black Sea currents, waves, 10-day forecasts, Python toolbox | MineDrift, oil drift | ~2–3 km, coarse near the coast |
| **CAMS** (atmosphere) | Air-quality forecasts, ~10 km | Background for Norul | Doesn't model a specific accident; we need our own dispersion model |
| **ERA5** (climate) | Hourly weather history since 1940 | Wind/rain history | Coarse (9–31 km) |

## Galileo & EGNOS
| Service | Status | Use | Limit |
|---|---|---|---|
| **Open Service** | ✅ | 1–2 m on most phones | Worse indoors and in dense cities |
| **HAS** (high accuracy) | ✅ free | ~20 cm | Needs compatible receiver/software and minutes to settle; mention rather than build on |
| **OSNMA** (authentication) | ✅ since 24 July 2025 | Proves a position wasn't spoofed | Needs an OSNMA receiver (e.g. Septentrio mosaic-X5) or software reading raw nav data; limited on phones |
| **Timing** | ✅ | GNSS module with a timing pulse is nanosecond-accurate (Urechea, 25 de Secunde) | Phone apps only get ~millisecond timing |
| **Search & Rescue** | ✅ | Story for rescue ideas | Needs real beacons; can't test |
| **EWSS** (emergency warnings) | ⚠️ testing, not available | Simulate it, pitch "EWSS-ready" | Affects Clopotul and Danube villages |
| **EGNOS** | ✅ | Most receivers use it automatically | Mainly matters for aviation |
| **IRIS², GOVSATCOM, PRS** | ❌ | Roadmap slide only | Not running yet / government only |

## ESA APEx Algorithm Catalogue (ready-made processing on CDSE)
85 algorithms from 16 providers, about half on agriculture. Catalogue: https://algorithm-catalogue.apex.esa.int/ — records on GitHub: https://github.com/ESA-APEx/apex_algorithms (see the `examples` folder for calling patterns). Run with the **openEO Python client** on the **CDSE openEO federation** (connect, call the algorithm by its published definition with area + dates, run as batch job, download GeoTIFF/netCDF), or test without code in the **openEO Web Editor**. Uses CDSE processing credits.

| Algorithm | What it does | Fits | Licence |
|---|---|---|---|
| **GFM Temporal Aggregation** ⭐ | Max flood extent, **flood frequency**, counts over area + period | Follow the Water, Pașaportul | Other |
| **Flood Detection (S1/S2)** | Flood extent under clouds from Sentinel-1 VV over a Sentinel-2 background | Follow the Water | CC-BY-SA |
| **Ship Detection (S1/S2)** | Ships as bright radar returns over a Sentinel-2 water mask | Shield (dark vessels, compare with AIS) | CC-BY-SA |
| **Photovoltaic farms mapping** (EURAC) ⭐ | Solar farms from Sentinel-2 (demonstrator) | Insulele de Lumină | CC-BY |
| **Solar PV detection** (Rayview) | Trained model for PV installations | Insulele de Lumină | ⚠️ Proprietary |
| **MAGO Water Quality** | Chlorophyll, cyanobacteria, turbidity, suspended solids in lakes/ponds | Tailings Watch, Setea | CC-BY-SA |
| **NDCI Cyanobacteria / Aquatic Plants & Algae** | Algae and cyanobacteria in water bodies | Water quality layers | CC-BY-SA |
| **S2-SAM** | Matches pixels to a mining/geology spectral library | Tailings Watch | ⚠️ Proprietary |
| **Sentinel-1 Interferogram / Coherence** (EURAC) | Radar interferometry (ground movement raw material), by burst | Tailings Watch (fresher than EGMS, advanced) | Other |
| **Sentinel-1 Change Detection** (GISAT) | Land-cover change from radar time series | Depozitul | CC-BY |
| **Urban Areas** (S1) | Built-up areas and buildings from radar | Depozitul, Unde Să Cadă | CC-BY-SA |
| **WorldCover statistics** | % land cover inside any shape | Unde Să Cadă | ⚠️ Proprietary |
| **Urban Heat Island / Land Surface Temperature (S3)** | Summer heat per pixel | Pașaportul (heat layer) | Apache-2.0 / CC-BY-SA |
| **SAR-COIN** | Before/after radar coherence + intensity composites | Earthquake damage | CC-BY (GEP platform) |
| **NDVI Anomaly, Barren Soil, Fire Boundary, Cloudless Mosaic, Forest Fire (RF, S1/S2)** | Vegetation loss, bare ground, burns, cloud-free backgrounds | Supporting layers | Mostly CC-BY / CC-BY-SA |

Caveats: many are visualisation scripts (ported Sentinel Hub custom scripts), so call results "indicators", not proven detections; some are demonstrators; check proprietary licences before building on them; not all run on the same platform. Nothing covers **oil slicks** or **cloud dispersion (Norul)**, so we build those ourselves.

## Non-space data we'll need
- **Ship positions (AIS):** Global Fishing Watch API (free non-commercial token; AIS gaps + its own Sentinel-1 ship detections)
- **Roads & buildings:** OpenStreetMap (Overpass API); OSM also gives free training labels (solar parks, reservoirs, industrial sites)
- **Weather forecasts:** Open-Meteo (free, no key) or ECMWF open data
- **Romanian public lists:** Bucharest seismic-risk buildings (bulina roșie), Seveso high-risk industrial sites, ISU and Border Police press releases, public procurement (SEAP), ANRE prosumer statistics, INS census

## Building our own detection (instead of FlyPix)
- **Level 1 — colour-index rules (1–3 h):** NDWI (water), NDVI change (vegetation loss), bare-soil indices, dark patches on Sentinel-1 (slicks), CFAR (ships). Fast and explainable.
- **Level 2 — classifier with OSM labels (half a day):** OSM polygons as labels + Sentinel-2 bands/indices + random forest (scikit-learn). Runs on a laptop.
- **Level 3 — deep learning (1 day + GPU, e.g. Modal):** fine-tune a pre-trained model via TorchGeo (U-Net/ResNet, Prithvi, Clay). Only if detection *is* the product and we have an ML person; freeze the model Sunday morning.
- **FlyPix:** only for no-ML-person custom detection or sharp drone/aerial imagery; uncertain at 10 m, credits unclear.

## Register / do tonight (no code — allowed before Friday 18:00)
1. Copernicus Data Space Ecosystem account (browser, Jupyter, Sentinel Hub, openEO)
2. GloFAS registration (GFM API access)
3. Copernicus Marine account (if doing sea ideas)
4. Global Fishing Watch API token (if doing ships)
5. Try EGMS Explorer (if doing ground movement)
6. Test **GFM Temporal Aggregation** on Galați county 2015–2026 in the openEO Web Editor
7. Look at the APEx `examples` folder to learn the calling pattern

## Per-idea feasibility
| Idea | Buildable? | Main limit |
|---|---|---|
| Follow the Water | ✅✅ GFM + GFM Temporal Aggregation + OSM | Flash floods between passes |
| Pașaportul de Risc | ✅✅ all layers open | It's a combination, so design must be excellent |
| Black Sea & Danube Shield | ✅ Ship Detection + GFW AIS | Small boats missed, not live; Danube drones invisible from space |
| Tailings Watch | ✅ EGMS + MAGO water quality + S2-SAM | EGMS yearly, so "trend monitoring" |
| Norul | ✅ wind forecast + own dispersion model + GHSL | Approximate model, so present as planning tool |
| Urechea | ✅ Galileo timing + hardware | No imagery; buy GNSS modules with timing pulse |
| Unde Să Cadă | ⚠️ GHSL + land cover fine | No real radar tracks, so simulate drone paths |
| Insulele de Lumină | ✅ PV farm mapping (EURAC) | Rooftop panels invisible, so need ANRE stats |
| Depozitul | ⚠️ S1 change detection | Single house borderline; real depots sensitive |
