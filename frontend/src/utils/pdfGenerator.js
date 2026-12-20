/**
 * Multi-page PDF report generator for landowners powered by jsPDF + jspdf-autotable.
 * Rasterizes both JPEG camera photos and SVG base64 assets onto HTML5 Canvas
 * before embedding thumbnails into the PDF.
 */

import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  computePolygonAreaAcres,
  parseGeoJsonPolygonLatLngs,
} from './spatialMath';

async function rasterizeImageForPdf(dataUrl, width = 320, height = 220) {
  if (!dataUrl || typeof dataUrl !== 'string') return null;

  if (
    dataUrl.startsWith('data:image/jpeg') ||
    dataUrl.startsWith('data:image/jpg')
  ) {
    return { dataUrl, format: 'JPEG' };
  }
  if (dataUrl.startsWith('data:image/png')) {
    return { dataUrl, format: 'PNG' };
  }

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return null;
  }

  try {
    const img = await new Promise((resolve, reject) => {
      const element = new Image();
      element.onload = () => resolve(element);
      element.onerror = () => reject(new Error('Image load failed'));
      element.src = dataUrl;
    });

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#f4f7f2';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.86),
      format: 'JPEG',
    };
  } catch {
    return null;
  }
}

function statusColors(auditStatus) {
  if (auditStatus === 'VERIFIED_STANDING') {
    return { text: [21, 128, 61], fill: [220, 252, 231], label: 'SAFE & STANDING' };
  }
  if (auditStatus === 'FLAGGED_MISSING') {
    return { text: [185, 28, 28], fill: [254, 226, 226], label: 'MISSING / CUT' };
  }
  return { text: [180, 83, 9], fill: [254, 243, 199], label: 'NEEDS CHECK' };
}

/**
 * Generate and download (or return) a multi-page landowner tree map PDF.
 * @param {object} plot - Plot object with nested `trees` array.
 * @param {{ download?: boolean }} [options]
 * @returns {Promise<{ filename: string, doc: jsPDF }>}
 */
export async function generateTimberAuditPdf(plot, options = { download: true }) {
  if (!plot) {
    throw new Error('No land selected for PDF generation.');
  }

  const trees = [...(plot.trees || [])].sort((a, b) =>
    a.tag_code.localeCompare(b.tag_code)
  );
  const total = trees.length;
  const verified = trees.filter(
    (t) => t.audit_status === 'VERIFIED_STANDING'
  ).length;
  const pending = trees.filter((t) => t.audit_status === 'PENDING').length;
  const flagged = trees.filter(
    (t) => t.audit_status === 'FLAGGED_MISSING'
  ).length;
  const safeRatePct = total > 0 ? Math.round((verified / total) * 100) : 0;

  const polygonRing = parseGeoJsonPolygonLatLngs(plot.boundary_geojson);
  const areaAcres = computePolygonAreaAcres(polygonRing);
  const areaCents = Math.round(areaAcres * 100);

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 14;
  const contentWidth = pageWidth - margin * 2;

  // Woodland emerald header banner (#1B4332)
  doc.setFillColor(27, 67, 50);
  doc.rect(0, 0, pageWidth, 28, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text('PARAMBGUARD — LAND & TREE RECORD REPORT', margin, 12);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(209, 250, 229);
  doc.text(
    `Generated: ${new Date().toLocaleString()}   |   Land ID: ${plot.id ?? 'LOCAL-DRAFT'}`,
    margin,
    20
  );

  let y = 35;

  // Landowner Plot Metadata Box
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(244, 247, 242);
  doc.roundedRect(margin, y, contentWidth, 24, 2, 2, 'FD');

  doc.setTextColor(20, 40, 29);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.text(plot.name, margin + 4, y + 7);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(55, 65, 81);
  doc.text(`Place / Village: ${plot.location_text}`, margin + 4, y + 13.5);
  doc.text(
    `Mapped Area: ${areaAcres > 0 ? `${areaAcres} acres (${areaCents} cents)` : 'Custom Outline'}`,
    margin + 4,
    y + 19.5
  );

  y += 29;

  // Digital Proof Hash Box
  const isLocked = Boolean(plot.is_locked && plot.baseline_hash);
  doc.setFillColor(isLocked ? 236 : 254, isLocked ? 253 : 243, isLocked ? 245 : 199);
  doc.setDrawColor(isLocked ? 27 : 217, isLocked ? 67 : 119, isLocked ? 50 : 6);
  doc.roundedRect(margin, y, contentWidth, 18, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(isLocked ? 27 : 146, isLocked ? 67 : 64, isLocked ? 50 : 14);
  doc.text(
    isLocked
      ? 'PROTECTED TREE RECORD LOCKED (SHA-256 DIGITAL FINGERPRINT)'
      : 'EDITABLE TREE LIST (NOT YET LOCKED)',
    margin + 4,
    y + 6.5
  );

  doc.setFont('courier', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(20, 40, 29);
  doc.text(
    plot.baseline_hash ||
      'Use "Lock & Protect Tree List" in ParambGuard to seal this inventory.',
    margin + 4,
    y + 13
  );

  y += 23;

  // KPI summary row
  const kpis = [
    { label: 'TOTAL TREES', value: String(total), color: [20, 40, 29] },
    { label: 'SAFE & STANDING', value: String(verified), color: [21, 128, 61] },
    { label: 'NEEDS CHECK', value: String(pending), color: [180, 83, 9] },
    { label: 'MISSING / CUT', value: String(flagged), color: [185, 28, 28] },
    { label: 'SAFE RATE', value: `${safeRatePct}%`, color: [27, 67, 50] },
  ];

  const cardGap = 2.5;
  const cardWidth = (contentWidth - cardGap * (kpis.length - 1)) / kpis.length;
  kpis.forEach((kpi, idx) => {
    const cardX = margin + idx * (cardWidth + cardGap);
    doc.setFillColor(244, 247, 242);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(cardX, y, cardWidth, 16, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.5);
    doc.setTextColor(71, 85, 105);
    doc.text(kpi.label, cardX + cardWidth / 2, y + 5, { align: 'center' });
    doc.setFontSize(12);
    doc.setTextColor(...kpi.color);
    doc.text(kpi.value, cardX + cardWidth / 2, y + 12.5, { align: 'center' });
  });

  y += 22;

  // Tree Location Table
  const tableRows = trees.map((t) => [
    t.tag_code,
    t.species,
    `${Number(t.girth_cm).toFixed(1)} cm`,
    `${Number(t.latitude).toFixed(6)}, ${Number(t.longitude).toFixed(6)}`,
    `±${Number(t.gps_accuracy_m).toFixed(1)}m`,
    `${Math.round(t.compass_bearing)}° ${t.cardinal_dir}`,
    t.relative_steps != null ? `${t.relative_steps} steps` : 'Direct',
    statusColors(t.audit_status).label,
    t.audit_notes ? String(t.audit_notes).slice(0, 72) : '—',
  ]);

  autoTable(doc, {
    startY: y,
    margin: { left: margin, right: margin },
    head: [
      [
        'Tag',
        'Species',
        'Girth',
        'GPS Coordinates',
        'Spot',
        'Direction',
        'Ref',
        'Status',
        'Notes',
      ],
    ],
    body: tableRows,
    styles: {
      fontSize: 7.5,
      cellPadding: 2,
      textColor: [20, 40, 29],
      valign: 'middle',
    },
    headStyles: {
      fillColor: [27, 67, 50],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
    },
    alternateRowStyles: {
      fillColor: [244, 247, 242],
    },
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.column.index === 7) {
        const val = hookData.cell.raw;
        if (val === 'SAFE & STANDING') {
          hookData.cell.styles.textColor = [21, 128, 61];
          hookData.cell.styles.fontStyle = 'bold';
        } else if (val === 'MISSING / CUT') {
          hookData.cell.styles.textColor = [185, 28, 28];
          hookData.cell.styles.fontStyle = 'bold';
        } else {
          hookData.cell.styles.textColor = [180, 83, 9];
          hookData.cell.styles.fontStyle = 'bold';
        }
      }
    },
  });

  // Page 2+: Tree Photo Registry
  if (trees.length > 0) {
    doc.addPage();
    doc.setFillColor(27, 67, 50);
    doc.rect(0, 0, pageWidth, 18, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(255, 255, 255);
    doc.text(`TREE PHOTO LOG — ${plot.name}`, margin, 11.5);

    let cardY = 25;
    const cardHeight = 56;

    for (const tree of trees) {
      if (cardY + cardHeight > pageHeight - 16) {
        doc.addPage();
        cardY = 18;
      }

      const st = statusColors(tree.audit_status);
      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(248, 250, 248);
      doc.roundedRect(margin, cardY, contentWidth, cardHeight, 2, 2, 'FD');

      doc.setFillColor(...st.fill);
      doc.rect(margin + 0.5, cardY + 0.5, contentWidth - 1, 9, 'F');

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(20, 40, 29);
      doc.text(
        `${tree.tag_code}  |  ${tree.species}  |  Girth ${Number(tree.girth_cm).toFixed(1)} cm`,
        margin + 3.5,
        cardY + 6.3
      );

      doc.setTextColor(...st.text);
      doc.text(st.label, pageWidth - margin - 3.5, cardY + 6.3, {
        align: 'right',
      });

      const [trunkImg, contextImg, auditImg] = await Promise.all([
        rasterizeImageForPdf(tree.trunk_photo_b64),
        rasterizeImageForPdf(tree.context_photo_b64),
        rasterizeImageForPdf(tree.audit_photo_b64),
      ]);

      const thumbW = 46;
      const thumbH = 31;
      const thumbY = cardY + 12;

      const slots = [
        { title: 'Trunk Photo', img: trunkImg, x: margin + 3.5 },
        { title: 'Full View', img: contextImg, x: margin + 52.5 },
        { title: 'Recent Check', img: auditImg, x: margin + 101.5 },
      ];

      slots.forEach((slot) => {
        if (slot.img) {
          doc.addImage(
            slot.img.dataUrl,
            slot.img.format,
            slot.x,
            thumbY,
            thumbW,
            thumbH
          );
        } else {
          doc.setFillColor(229, 236, 229);
          doc.rect(slot.x, thumbY, thumbW, thumbH, 'F');
          doc.setFont('helvetica', 'normal');
          doc.setFontSize(7);
          doc.setTextColor(100, 116, 139);
          doc.text('No Photo', slot.x + thumbW / 2, thumbY + thumbH / 2, {
            align: 'center',
          });
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.5);
        doc.setTextColor(71, 85, 105);
        doc.text(slot.title, slot.x, thumbY + thumbH + 3.5);
      });

      const infoX = margin + 151;
      const infoW = contentWidth - 154;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(30, 41, 59);
      doc.text(
        `GPS: ${Number(tree.latitude).toFixed(5)}, ${Number(tree.longitude).toFixed(5)}`,
        infoX,
        thumbY + 4
      );
      doc.text(
        `Direction: ${Math.round(tree.compass_bearing)}° ${tree.cardinal_dir}`,
        infoX,
        thumbY + 9
      );
      if (tree.audit_notes) {
        const wrapped = doc.splitTextToSize(`Notes: ${tree.audit_notes}`, infoW);
        doc.text(wrapped.slice(0, 4), infoX, thumbY + 15);
      }

      cardY += cardHeight + 4.5;
    }
  }

  const totalPages = doc.getNumberOfPages();
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `ParambGuard Land & Tree Record  |  Page ${page} of ${totalPages}`,
      pageWidth / 2,
      pageHeight - 7,
      { align: 'center' }
    );
  }

  const safeName = plot.name
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const filename = `ParambGuard_${safeName || 'Land'}_Trees.pdf`;

  if (options.download !== false) {
    doc.save(filename);
  }

  return { filename, doc };
}
