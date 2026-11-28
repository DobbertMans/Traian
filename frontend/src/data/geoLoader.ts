import manifestJson from "../../../data/processed/manifest.json";
import type { Provenance } from "../../../contracts/ts";

export interface GeoFeature {
  type: "Feature";
  properties: Record<string, unknown>;
  geometry: {
    type: string;
    coordinates: unknown;
  };
}

export interface GeoFeatureCollection {
  type: "FeatureCollection";
  name?: string;
  properties?: Record<string, unknown>;
  features: GeoFeature[];
}

export interface ManifestArtifact {
  id: string;
  path: string;
  status: "REAL_PROCESSED" | "DEMO_FIXTURE_ONLY" | "PENDING_P4";
  owner: string;
  record_count: number;
  bytes: number;
  sha256: string | null;
  provenance: Provenance;
  native_resolution: string;
  license: string;
  attribution: string;
}

export interface GeoManifest {
  schema_version: string;
  updated_ts: string;
  max_single_file_bytes: number;
  max_total_geo_bytes: number;
  artifacts: ManifestArtifact[];
}

export interface HillshadeAsset {
  url: string;
  coordinates: [
    [number, number],
    [number, number],
    [number, number],
    [number, number],
  ];
  status: ManifestArtifact["status"];
  nativeResolution: string;
  attribution: string;
}

export interface OfflineGeoBundle {
  manifest: GeoManifest;
  corridor: GeoFeatureCollection;
  objectives: GeoFeatureCollection;
  landcover: GeoFeatureCollection | null;
  losScreen: GeoFeatureCollection | null;
  hillshade: HillshadeAsset | null;
  /** D-38: generalized Natural Earth 1:10M regional context (land, Danube + Delta arms, lakes,
   * reference towns, graticule, EO AOI outline) so zoom-out never shows an empty void. */
  basemap: GeoFeatureCollection | null;
  artifactsById: Record<string, ManifestArtifact>;
}

const rawGeoJsonModules = import.meta.glob<string>(
  "../../../data/processed/geo/*.geojson",
  { eager: true, query: "?raw", import: "default" },
);

const rawBoundsModules = import.meta.glob<string>(
  "../../../data/processed/geo/*.bounds.json",
  { eager: true, query: "?raw", import: "default" },
);

const rasterAssetModules = import.meta.glob<string>(
  "../../../data/processed/geo/*.png",
  { eager: true, query: "?url", import: "default" },
);

function findByFilename<T>(
  modules: Record<string, T>,
  filename: string,
): T | null {
  for (const [key, value] of Object.entries(modules)) {
    if (key.endsWith(`/${filename}`) || key === filename) {
      return value;
    }
  }
  return null;
}

function parseGeoJson(raw: string | null): GeoFeatureCollection | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as GeoFeatureCollection;
    if (parsed && parsed.type === "FeatureCollection" && Array.isArray(parsed.features)) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

function parseHillshadeBounds(
  raw: string | null,
): [[number, number], [number, number], [number, number], [number, number]] | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (Array.isArray(parsed.coordinates) && parsed.coordinates.length === 4) {
      return parsed.coordinates as [
        [number, number],
        [number, number],
        [number, number],
        [number, number],
      ];
    }
    if (Array.isArray(parsed.bounds) && parsed.bounds.length === 4) {
      const [west, south, east, north] = parsed.bounds as [
        number,
        number,
        number,
        number,
      ];
      return [
        [west, north],
        [east, north],
        [east, south],
        [west, south],
      ];
    }
    if (
      typeof parsed.west === "number" &&
      typeof parsed.south === "number" &&
      typeof parsed.east === "number" &&
      typeof parsed.north === "number"
    ) {
      return [
        [parsed.west, parsed.north],
        [parsed.east, parsed.north],
        [parsed.east, parsed.south],
        [parsed.west, parsed.south],
      ];
    }
  } catch {
    return null;
  }
  return null;
}

export function loadOfflineGeoBundle(): OfflineGeoBundle {
  const manifest = manifestJson as GeoManifest;
  const artifactsById: Record<string, ManifestArtifact> = {};
  for (const artifact of manifest.artifacts) {
    artifactsById[artifact.id] = artifact;
  }

  const stub = parseGeoJson(findByFilename(rawGeoJsonModules, "geo_stub.geojson")) ?? {
    type: "FeatureCollection" as const,
    features: [],
  };

  const corridorReal = parseGeoJson(findByFilename(rawGeoJsonModules, "corridor.geojson"));
  const objectivesReal = parseGeoJson(findByFilename(rawGeoJsonModules, "objectives.geojson"));
  const landcover = parseGeoJson(findByFilename(rawGeoJsonModules, "landcover_masks.geojson"));
  const losScreen = parseGeoJson(findByFilename(rawGeoJsonModules, "los_screen.geojson"));
  const basemap = parseGeoJson(findByFilename(rawGeoJsonModules, "regional_basemap.geojson"));

  const corridor: GeoFeatureCollection = corridorReal ?? {
    type: "FeatureCollection",
    name: "corridor_stub",
    features: stub.features.filter((f) => f.geometry.type === "LineString"),
  };

  const objectives: GeoFeatureCollection = objectivesReal ?? {
    type: "FeatureCollection",
    name: "objectives_stub",
    features: stub.features.filter((f) => f.geometry.type === "Point"),
  };

  const hillshadeUrl = findByFilename(rasterAssetModules, "tulcea_hillshade.png");
  const hillshadeCoords = parseHillshadeBounds(
    findByFilename(rawBoundsModules, "tulcea_hillshade.bounds.json"),
  );
  const hillshadeMeta = artifactsById.tulcea_hillshade;

  const hillshade: HillshadeAsset | null =
    hillshadeUrl && hillshadeCoords
      ? {
          url: hillshadeUrl,
          coordinates: hillshadeCoords,
          status: hillshadeMeta?.status ?? "REAL_PROCESSED",
          nativeResolution:
            hillshadeMeta?.native_resolution ?? "30 m native (Copernicus DEM GLO-30)",
          attribution: hillshadeMeta?.attribution ?? "Copernicus DEM GLO-30 © ESA/UE",
        }
      : null;

  return {
    manifest,
    corridor,
    objectives,
    landcover,
    losScreen,
    hillshade,
    basemap,
    artifactsById,
  };
}
