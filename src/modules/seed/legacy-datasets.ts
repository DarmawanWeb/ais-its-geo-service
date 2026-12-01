import { GeoJsonMultiPolygonSchema } from '@darmawanweb/ais-its-contracts/domain';
import * as z from 'zod';

import type { SeedZoneDefinition } from '../zones/zones.service.js';

/**
 * Seed datasets of the MVP (legacy `ais-its-cii-seemp-be/data/*.json`, kept
 * byte-identical in `data/legacy/`) mapped to global zones of the registry
 * (spec §13.6). Pure functions: the files are read and the zones written by
 * `ZoneSeeder`.
 */

/** A dataset file of the seed and its provenance. */
export interface SeedDatasetFile {
  /** Path relative to the repository root, e.g. `data/legacy/pipeline.json`. */
  readonly path: string;
  /** SHA-256 of the file bytes (hex). */
  readonly sha256: string;
}

/** A seed zone and how to treat its geometry. */
export interface SeedZone {
  readonly zone: SeedZoneDefinition;
  /**
   * `true` when the dataset is known to contain an invalid geometry that the
   * seed repairs explicitly (`ST_MakeValid`, recorded in
   * `properties.geometryRepair`). The API never repairs geometries.
   */
  readonly repairInvalidGeometry: boolean;
}

/** Provenance note of the MVP datasets (spec §13.6). */
export const MVP_DATASET_NOTE =
  'MVP dataset, origin to be cited from the thesis';

/** Code of the pipeline seed zone. */
export const PIPELINE_ZONE_CODE = 'mvp-pipeline';

/** Code of the Batam transhipment seed zone. */
export const BATAM_ZONE_CODE = 'mvp-batam-transhipment';

/**
 * Buffer of the pipeline corridor, meters: the EWS warning distance
 * d_warning = 1 750 m (500 m prohibited + 1 250 m restricted zone around
 * installations at sea), which is also the legacy frontend's outer buffer.
 * The EWS itself (safety service) keeps its own 500 m / 1 750 m thresholds.
 *
 * Units: meters.
 *
 * @method data.pipeline_route (corridor buffer of the seed zone; the value is
 *   the constant d_warning of ews.pipeline_distance_status, implemented by safety)
 * @see docs/METHODOLOGY.md §5.1 (ews.pipeline_distance_status), §15.2 (data.pipeline_route)
 * @see https://peraturan.bpk.go.id/Details/161858/pp-no-27-tahun-2021 (PP 27/2021 Pasal 31(3))
 * @see https://migas.esdm.go.id/post/tumpahan-minyak-pipa-penyalur-minyak-pertamina-sesuai-standar
 */
// SOURCE: thesis — needs citation (the 1 750 m EWS warning distance is marked
// needsCitation in the catalog, see ews.pipeline_distance_status).
export const PIPELINE_CORRIDOR_BUFFER_M = 1_750;

/** Legacy `data/pipeline.json`: `{ pipeline: [{ Latitude, Longitude, Name }] }`. */
const LegacyPipelineSchema = z.object({
  pipeline: z
    .array(
      z.object({
        Latitude: z.number().min(-90).max(90),
        Longitude: z.number().min(-180).max(180),
        Name: z.string().min(1),
      }),
    )
    .min(2),
});

/**
 * The subsea pipeline of the MVP as one global `pipeline` zone: a
 * LineString through the 61 kilometre points (KP) **in file order** — the
 * line the legacy EWS (`checkShipStatus`, turf `nearestPointOnLine`) measures
 * against, kept for numerical parity although the file is not in KP order
 * (it backtracks; 48.6 km in file order, 33.6 km in KP order). Every point
 * is kept as a marker `{ name, lat, lon }` in `properties.markers` (contracts
 * `PipelineZonePropertiesSchema`), the two different points labelled
 * "KP 42.200" included. Buffer {@link PIPELINE_CORRIDOR_BUFFER_M} m.
 *
 * Units: degrees (WGS84 datum assumed: the legacy file states none), meters.
 *
 * @method data.pipeline_route
 * @see docs/METHODOLOGY.md §15.2 (data.pipeline_route)
 * @see be-legacy/data/pipeline.json, be-legacy/src/utils/calculate-ews.ts:checkShipStatus
 */
export function pipelineSeedZone(
  file: unknown,
  dataset: SeedDatasetFile,
): SeedZone {
  // SOURCE: thesis — needs citation (KP list of the MVP; origin, datum and
  // design/as-laid status unknown, see data.pipeline_route).
  const { pipeline } = LegacyPipelineSchema.parse(file);
  return {
    repairInvalidGeometry: false,
    zone: {
      code: PIPELINE_ZONE_CODE,
      name: 'Subsea pipeline (MVP dataset)',
      kind: 'pipeline',
      geometry: {
        type: 'LineString',
        coordinates: pipeline.map((point) => [point.Longitude, point.Latitude]),
      },
      bufferM: PIPELINE_CORRIDOR_BUFFER_M,
      alertOnEnter: false,
      active: true,
      source: `legacy MVP backend ${dataset.path} (ais-its-cii-seemp-be data/pipeline.json)`,
      properties: {
        note: MVP_DATASET_NOTE,
        methodId: 'data.pipeline_route',
        vertexOrder:
          'legacy file order (parity with the MVP EWS); not sorted by KP',
        dataset: { ...dataset },
        markers: pipeline.map((point) => ({
          name: point.Name,
          lat: point.Latitude,
          lon: point.Longitude,
        })),
      },
    },
  };
}

/**
 * Offset of the sea extension's northern edge south of the Indonesia–
 * Singapore territorial sea boundary, degrees of latitude (about 2.2 km):
 * keeps vessels anchored at the edge of the Singapore anchorages (Western/
 * Sudong, Eastern), where ship-to-ship transfers are lawful, outside the area.
 *
 * Units: degrees.
 *
 * @method data.batam_area
 */
export const BATAM_SEA_BOUNDARY_OFFSET_DEG = 0.02;

/** Northernmost latitude of the sea extension east of the boundary dip, degrees. */
export const BATAM_SEA_MAX_LAT = 1.2;

/**
 * Points 1–6 of the Indonesia–Singapore territorial sea boundary in the
 * Singapore Strait (agreement of 25 May 1973), `[lon, lat]`, west to east.
 * Used only to keep the sea extension on the Indonesian side; quoted from
 * the published treaty coordinates, not a legal limit of this system.
 *
 * Units: degrees (WGS84 assumed).
 *
 * @see https://treaties.un.org (Indonesia–Singapore, territorial seas, 1973)
 */
export const INDONESIA_SINGAPORE_BOUNDARY_1973: readonly (readonly [
  number,
  number,
])[] = [
  [103.67072, 1.17944], // 1: 01°10'46.0"N 103°40'14.6"E
  [103.74069, 1.13036], // 2: 01°07'49.3"N 103°44'26.5"E
  [103.805, 1.17144], // 3: 01°10'17.2"N 103°48'18.0"E
  [103.85983, 1.19597], // 4: 01°11'45.5"N 103°51'35.4"E
  [103.88075, 1.20725], // 5: 01°12'26.1"N 103°52'50.7"E
  [104.03333, 1.2695], // 6: 01°16'10.2"N 104°02'00.0"E
];

/** Five decimals (about 1 m), so the ring is stable byte for byte. */
const round5 = (value: number): number => Math.round(value * 1e5) / 1e5;

/**
 * The sea added to the Batam transhipment area: the waters between Batam,
 * Bintan and Karimun and the Indonesian side of the Singapore Strait,
 * 103.40–104.75° E, 0.80–1.20° N. Its northern edge follows the 1973
 * boundary points shifted {@link BATAM_SEA_BOUNDARY_OFFSET_DEG} south (the
 * boundary dips to 1.13° N off the Singapore western anchorages) and is
 * capped at {@link BATAM_SEA_MAX_LAT}; west of point 1 it stays at 1.15° N
 * (Indonesia–Malaysia waters off Karimun). One exterior ring, counter-
 * clockwise, closed. An approximation for the detector, editable in the
 * Zones menu; not a designated transhipment or STS area.
 *
 * Units: degrees (WGS84 assumed).
 *
 * @method data.batam_area
 */
export function batamSeaExtension(): [number, number][][] {
  const north = INDONESIA_SINGAPORE_BOUNDARY_1973.map(
    ([lon, lat]) =>
      [lon, round5(lat - BATAM_SEA_BOUNDARY_OFFSET_DEG)] as [number, number],
  );
  const last = north.length - 1;
  // Where the shifted boundary between points 5 and 6 reaches the cap.
  const [lon5, lat5] = north[last - 1] ?? [0, 0];
  const [lon6, lat6] = north[last] ?? [0, 0];
  const capLon = round5(
    lon5 + ((BATAM_SEA_MAX_LAT - lat5) / (lat6 - lat5)) * (lon6 - lon5),
  );
  const westToCap = north.slice(0, last); // points 1–5, all below the cap
  const ring: [number, number][] = [
    [103.4, 0.8],
    [104.75, 0.8],
    [104.75, BATAM_SEA_MAX_LAT],
    [capLon, BATAM_SEA_MAX_LAT],
    ...westToCap.reverse(),
    [103.4, 1.15],
    [103.4, 0.8],
  ];
  return [ring];
}

/** Bounding box of {@link batamSeaExtension}: `[minLon, minLat, maxLon, maxLat]`. */
export const BATAM_SEA_EXTENSION_BBOX = [103.4, 0.8, 104.75, 1.2] as const;

/** Legacy `data/batam.json`: a FeatureCollection with one MultiPolygon feature. */
const LegacyBatamSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z
    .array(
      z.object({
        type: z.literal('Feature'),
        properties: z
          .object({
            PROVINSI: z.string().min(1).optional(),
            KODE_PROV: z.string().min(1).optional(),
          })
          .loose(),
        geometry: GeoJsonMultiPolygonSchema,
      }),
    )
    .length(1),
});

/**
 * The Batam transhipment area of the MVP as one global `transhipment_area`
 * zone: the MultiPolygon of legacy `data/batam.json` (73 parts, 795
 * vertices; the Kepulauan Riau province polygon, KODE_PROV 21) plus the
 * sea of {@link batamSeaExtension} as a 74th part. The province polygon is
 * land only, so the waters where transhipment happens (Batu Ampar, the
 * Indonesian side of the Singapore Strait) were outside the area; since
 * ais-pipeline 0.2.2 removed the Batam feed, the area is the detector's only
 * source of candidates. The legacy code never read the file (transhipment
 * used the Batam AIS feed flag); neither part is an authoritative
 * transhipment, STS or anchorage area. The parts overlap (`ST_IsValid`:
 * self-intersection), so the seed repairs the geometry explicitly, which
 * unions them, and records the repair. Buffer 0 m, no geofence alerts.
 *
 * Units: degrees (WGS84 datum assumed).
 *
 * @method data.batam_area
 * @see docs/METHODOLOGY.md §15.3 (data.batam_area)
 * @see be-legacy/data/batam.json, be-legacy/src/config/ws-batam.ts
 */
export function batamSeedZone(
  file: unknown,
  dataset: SeedDatasetFile,
): SeedZone {
  // SOURCE: thesis — needs citation (mapshaper export of a province polygon,
  // licence unknown; the area should be defined by the thesis or the port
  // authority, see data.batam_area).
  const [feature] = LegacyBatamSchema.parse(file).features;
  if (feature === undefined) throw new RangeError('batam.json has no feature');
  return {
    repairInvalidGeometry: true,
    zone: {
      code: BATAM_ZONE_CODE,
      name: 'Batam transhipment area (MVP dataset)',
      kind: 'transhipment_area',
      geometry: {
        type: 'MultiPolygon',
        coordinates: [...feature.geometry.coordinates, batamSeaExtension()],
      },
      bufferM: 0,
      alertOnEnter: false,
      active: true,
      source: `legacy MVP backend ${dataset.path} (ais-its-cii-seemp-be data/batam.json) + approximate sea extension (properties.seaExtension)`,
      properties: {
        note: `${MVP_DATASET_NOTE}. Province land polygon (Kepulauan Riau) extended over the surrounding sea (approximate, editable in the Zones menu); not an authoritative transhipment area definition`,
        methodId: 'data.batam_area',
        dataset: { ...dataset },
        seaExtension: {
          description:
            'Waters of Batam, Bintan and Karimun and the Indonesian side of the Singapore Strait, added so the transhipment detector sees vessels at sea (the province polygon is land only)',
          bbox: [...BATAM_SEA_EXTENSION_BBOX],
          northernEdge: `Indonesia–Singapore territorial sea boundary of 1973 (points 1–6) shifted ${String(BATAM_SEA_BOUNDARY_OFFSET_DEG)}° south, capped at ${String(BATAM_SEA_MAX_LAT)}° N: the Singapore anchorages (lawful ship-to-ship transfers) stay outside`,
          approximate: true,
          editing:
            'Edit the geometry in the Zones menu; `seed --update` restores this one',
        },
        ...(feature.properties.PROVINSI === undefined
          ? {}
          : { province: feature.properties.PROVINSI }),
        ...(feature.properties.KODE_PROV === undefined
          ? {}
          : { provinceCode: feature.properties.KODE_PROV }),
      },
    },
  };
}
