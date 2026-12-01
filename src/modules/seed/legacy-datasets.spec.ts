import { readFileSync } from 'node:fs';

import {
  countGeometryPositions,
  geometryBBox,
} from '@darmawanweb/ais-its-contracts/domain';
import { describe, expect, it } from 'vitest';

import { assertZoneGeometryRules } from '../../domain/zone-geometry.js';
import { parseZoneProperties } from '../../domain/zone-properties.js';
import {
  BATAM_SEA_BOUNDARY_OFFSET_DEG,
  BATAM_SEA_EXTENSION_BBOX,
  BATAM_ZONE_CODE,
  batamSeaExtension,
  batamSeedZone,
  INDONESIA_SINGAPORE_BOUNDARY_1973,
  MVP_DATASET_NOTE,
  PIPELINE_CORRIDOR_BUFFER_M,
  PIPELINE_ZONE_CODE,
  pipelineSeedZone,
} from './legacy-datasets.js';

/** A dataset file of the repository, parsed. */
function load(path: string): unknown {
  return JSON.parse(
    readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8'),
  );
}

const PIPELINE = { path: 'data/legacy/pipeline.json', sha256: 'p' };
const BATAM = { path: 'data/legacy/batam.json', sha256: 'b' };

describe('pipelineSeedZone (data.pipeline_route)', () => {
  const { zone, repairInvalidGeometry } = pipelineSeedZone(
    load(PIPELINE.path),
    PIPELINE,
  );

  it('is the global pipeline zone with the 1 750 m corridor', () => {
    expect(zone).toMatchObject({
      code: PIPELINE_ZONE_CODE,
      kind: 'pipeline',
      bufferM: 1750,
      active: true,
      alertOnEnter: false,
    });
    expect(PIPELINE_CORRIDOR_BUFFER_M).toBe(1750);
    expect(zone.properties).toMatchObject({
      note: MVP_DATASET_NOTE,
      methodId: 'data.pipeline_route',
      dataset: PIPELINE,
    });
    expect(repairInvalidGeometry).toBe(false);
  });

  // Golden values from the legacy file (61 points, file order = the line of
  // legacy checkShipStatus, not KP order).
  it('keeps the 61 KP points in legacy file order', () => {
    expect(zone.geometry.type).toBe('LineString');
    expect(countGeometryPositions(zone.geometry)).toBe(61);
    const coordinates =
      zone.geometry.type === 'LineString' ? zone.geometry.coordinates : [];
    expect(coordinates[0]).toEqual([112.719384869178, -6.87197219605424]);
    expect(coordinates[3]).toEqual([112.719447222222, -6.85389660250285]);
    expect(coordinates[4]).toEqual([112.719227390428, -6.88101386272091]);
    expect(coordinates.at(-1)).toEqual([112.656890832097, -7.1438932181303]);
    expect(geometryBBox(zone.geometry)).toEqual([
      112.651261111111, -7.1438932181303, 112.719447222222, -6.85389660250285,
    ]);
  });

  it('keeps every KP name as a marker, duplicates included', () => {
    const markers = zone.properties.markers as { name: string }[];
    expect(markers).toHaveLength(61);
    expect(markers.slice(0, 5).map((marker) => marker.name)).toEqual([
      'KP 29.200',
      'KP 28.200',
      'KP 27.200',
      'KP 26.700',
      'KP 30.200',
    ]);
    expect(
      markers.filter((marker) => marker.name === 'KP 42.200'),
    ).toHaveLength(2);
    expect(markers[0]).toEqual({
      name: 'KP 29.200',
      lat: -6.87197219605424,
      lon: 112.719384869178,
    });
  });

  it('passes the registry input rules', () => {
    expect(() => {
      assertZoneGeometryRules(zone.kind, zone.geometry, zone.bufferM);
    }).not.toThrow();
    expect(parseZoneProperties(zone.kind, zone.properties)).toEqual(
      zone.properties,
    );
  });

  it('refuses a file that is not the legacy shape', () => {
    expect(() => pipelineSeedZone({ pipeline: [] }, PIPELINE)).toThrow();
  });
});

describe('batamSeedZone (data.batam_area)', () => {
  const { zone, repairInvalidGeometry } = batamSeedZone(
    load(BATAM.path),
    BATAM,
  );

  it('is the global transhipment area of the legacy MultiPolygon', () => {
    expect(zone).toMatchObject({
      code: BATAM_ZONE_CODE,
      kind: 'transhipment_area',
      bufferM: 0,
      active: true,
      alertOnEnter: false,
    });
    expect(zone.properties).toMatchObject({
      methodId: 'data.batam_area',
      province: 'Kepulauan Riau',
      provinceCode: '21',
      dataset: BATAM,
    });
    expect(zone.properties.note).toContain(MVP_DATASET_NOTE);
    // Known invalid (overlapping parts): repaired explicitly by the seeder.
    expect(repairInvalidGeometry).toBe(true);
  });

  // Golden values from the legacy file (methods.json: 73 parts, 795 vertices),
  // followed by the sea extension as a 74th part (11 positions).
  it('keeps the 73 parts and 795 vertices of the legacy file, then the sea', () => {
    expect(zone.geometry.type).toBe('MultiPolygon');
    const parts =
      zone.geometry.type === 'MultiPolygon' ? zone.geometry.coordinates : [];
    expect(parts).toHaveLength(74);
    const legacy = load(BATAM.path) as {
      features: { geometry: { coordinates: unknown[] } }[];
    };
    expect(parts.slice(0, 73)).toEqual(
      legacy.features[0]?.geometry.coordinates,
    );
    expect(parts[73]).toEqual(batamSeaExtension());
    expect(countGeometryPositions(zone.geometry)).toBe(795 + 11);
    const [minLon, minLat, maxLon, maxLat] = geometryBBox(zone.geometry);
    expect(minLon).toBeCloseTo(103.311, 3);
    expect(minLat).toBeCloseTo(-0.684, 3);
    expect(maxLon).toBeCloseTo(109.118, 3);
    expect(maxLat).toBeCloseTo(4.735, 3);
  });

  it('passes the kind rules (validity is checked with PostGIS)', () => {
    expect(() => {
      assertZoneGeometryRules(zone.kind, zone.geometry, zone.bufferM);
    }).not.toThrow();
  });

  it('records the sea extension in source and properties', () => {
    expect(zone.source).toContain('sea extension');
    expect(zone.properties.seaExtension).toMatchObject({
      bbox: [...BATAM_SEA_EXTENSION_BBOX],
      approximate: true,
    });
    expect(zone.properties.note).toContain('extended over the surrounding sea');
    expect(() => parseZoneProperties(zone.kind, zone.properties)).not.toThrow();
  });

  /** Ray casting on the exterior ring of every part (holes ignored). */
  const insideZone = (lon: number, lat: number): boolean =>
    zone.geometry.type === 'MultiPolygon' &&
    zone.geometry.coordinates.some(([ring]) =>
      insideRing(ring ?? [], lon, lat),
    );

  it('covers the waters of Batu Ampar and between Batam and Bintan', () => {
    expect(insideZone(103.95, 1.17)).toBe(true); // Batu Ampar approaches
    expect(insideZone(104.0, 1.17)).toBe(true);
    expect(insideZone(104.2, 1.0)).toBe(true); // Riau Strait, Batam–Bintan
    expect(insideZone(103.6, 1.0)).toBe(true); // Batam–Karimun
  });

  it('leaves the Singapore anchorages outside', () => {
    expect(insideZone(103.85, 1.27)).toBe(false); // Eastern anchorages
    expect(insideZone(103.72, 1.19)).toBe(false); // Western/Sudong anchorages
    expect(insideZone(103.98, 1.25)).toBe(false); // Singapore side, off Changi
  });
});

/** Point in a closed ring (`[lon, lat]` positions), ray casting. */
function insideRing(
  ring: readonly number[][],
  lon: number,
  lat: number,
): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi = 0, yi = 0] = ring[i] ?? [];
    const [xj = 0, yj = 0] = ring[j] ?? [];
    if (
      yi > lat !== yj > lat &&
      lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi
    ) {
      inside = !inside;
    }
  }
  return inside;
}

describe('batamSeaExtension (data.batam_area)', () => {
  const [ring = []] = batamSeaExtension();

  it('is one closed, counter-clockwise ring inside its bounding box', () => {
    expect(ring.length).toBe(11);
    expect(ring[0]).toEqual(ring.at(-1));
    let twiceArea = 0;
    for (let i = 0; i < ring.length - 1; i += 1) {
      const [x1 = 0, y1 = 0] = ring[i] ?? [];
      const [x2 = 0, y2 = 0] = ring[i + 1] ?? [];
      twiceArea += x1 * y2 - x2 * y1;
    }
    expect(twiceArea).toBeGreaterThan(0);
    const [minLon, minLat, maxLon, maxLat] = BATAM_SEA_EXTENSION_BBOX;
    for (const [lon = 0, lat = 0] of ring) {
      expect(lon).toBeGreaterThanOrEqual(minLon);
      expect(lon).toBeLessThanOrEqual(maxLon);
      expect(lat).toBeGreaterThanOrEqual(minLat);
      expect(lat).toBeLessThanOrEqual(maxLat);
    }
  });

  it('stays south of the 1973 Indonesia–Singapore boundary by the offset', () => {
    const boundary = INDONESIA_SINGAPORE_BOUNDARY_1973;
    for (let k = 0; k < boundary.length - 1; k += 1) {
      const [lon1, lat1] = boundary[k] ?? [0, 0];
      const [lon2, lat2] = boundary[k + 1] ?? [0, 0];
      for (let t = 0; t <= 1; t += 0.05) {
        const lon = lon1 + t * (lon2 - lon1);
        const lat = lat1 + t * (lat2 - lat1);
        // Just inside the offset band: outside the sea extension.
        expect(
          insideRing(ring, lon, lat - BATAM_SEA_BOUNDARY_OFFSET_DEG * 0.9),
        ).toBe(false);
      }
    }
  });
});
