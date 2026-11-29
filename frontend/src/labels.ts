/**
 * English stage copy for the honesty labels (D-43). The mandated Romanian Annex B7 originals
 * (`HONESTY_LABELS` in `contracts/ts`) are still shown verbatim in the Technical Audit drawer.
 */
export const EN_LABELS = {
  grove_mic: "Low-cost analog mic (LM358) · production: MEMS I2S",
  laptop_mic: "Audio analysis: laptop microphone (prototype)",
  classifier: "Lab test on our own clips, session-split · unvalidated in the field",
  shahed_audio: "Shahed-like signal replayed through a speaker (our own lab clip)",
  range: "Estimated range · assumed source level 110 dB @ 1 m",
  second_node: "Second-node audio simulated (replay)",
  osnma: "OSNMA verified offline on a synthetic ICD-structured vector · node receiver not in kit",
  node_positions: "Illustrative positions",
  transport: "Transport simulated over USB · production: LoRa / satellite IoT",
  map: "OSM © contributors · Copernicus DEM GLO-30 © ESA/EU · viewshed = line-of-sight proxy",
  mock_mode: "Simulation mode — no hardware",
} as const;

/** One-line honesty caption for the page footer. */
export const FOOTER_CAPTION =
  "Illustrative sensor layout · Lab acoustic classifier (unvalidated in field) · Copernicus DEM GLO-30 (30 m) & CORINE 2018 (100 m) · Internal ISU/MApN support only";
