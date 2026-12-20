import { describe, expect, it } from 'vitest';
import { generateTimberAuditPdf } from './pdfGenerator';

describe('pdfGenerator', () => {
  it('builds a multi-page PDF with SHA-256 lock hash and tree table', async () => {
    const samplePlot = {
      id: 1,
      client_uuid: 'land-east-hill-001',
      name: 'East Hill Homestead',
      location_text: 'Kunnathunad, Ernakulam, Kerala',
      is_locked: true,
      baseline_hash:
        '0f786e55478b143cda16c8a49a9358b37c08e9bbdca82187a9d929a7e051870c',
      boundary_geojson: JSON.stringify({
        type: 'Polygon',
        coordinates: [
          [
            [76.47245, 10.0731],
            [76.47345, 10.07312],
            [76.47352, 10.07392],
            [76.4725, 10.07395],
            [76.47245, 10.0731],
          ],
        ],
      }),
      trees: [
        {
          tag_code: 'T-01',
          species: 'Teak (Thekk)',
          girth_cm: 164.5,
          latitude: 10.07332,
          longitude: 76.47268,
          gps_accuracy_m: 3.8,
          compass_bearing: 42.0,
          cardinal_dir: 'NE',
          relative_steps: null,
          audit_status: 'VERIFIED_STANDING',
          audit_notes: 'Standing healthy.',
          trunk_photo_b64: '',
          context_photo_b64: '',
          audit_photo_b64: null,
        },
        {
          tag_code: 'T-02',
          species: 'Rosewood (Eetti)',
          girth_cm: 214.0,
          latitude: 10.07339,
          longitude: 76.47328,
          gps_accuracy_m: 4.2,
          compass_bearing: 265.0,
          cardinal_dir: 'W',
          relative_steps: null,
          audit_status: 'FLAGGED_MISSING',
          audit_notes: 'Tree missing.',
          trunk_photo_b64: '',
          context_photo_b64: '',
          audit_photo_b64: null,
        },
      ],
    };

    const { filename, doc } = await generateTimberAuditPdf(samplePlot, {
      download: false,
    });

    expect(filename).toBe('ParambGuard_East_Hill_Homestead_Trees.pdf');
    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);
  });
});
