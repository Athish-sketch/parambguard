import React from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileDown,
  Lock,
  ShieldCheck,
  Trash2,
  Trees,
} from 'lucide-react';
import {
  computePolygonAreaAcres,
  parseGeoJsonPolygonLatLngs,
} from '../utils/spatialMath';

export function AuditReportDashboard({
  activePlot,
  onLockPlot,
  onDeletePlot,
  isLocking,
  onSelectTreeForAudit,
}) {
  const [isGeneratingPdf, setIsGeneratingPdf] = React.useState(false);
  const [pdfNotice, setPdfNotice] = React.useState('');
  const [copiedHash, setCopiedHash] = React.useState(false);

  if (!activePlot) return null;

  const trees = activePlot.trees || [];
  const total = activePlot.tree_count ?? trees.length;
  const verified = activePlot.verified_count ?? 0;
  const pending = activePlot.pending_count ?? 0;
  const flagged = activePlot.flagged_count ?? 0;
  const safeRatePct = total > 0 ? Math.round((verified / total) * 100) : 0;

  const polygonRing = parseGeoJsonPolygonLatLngs(activePlot.boundary_geojson);
  const areaAcres = computePolygonAreaAcres(polygonRing);
  const areaCents = Math.round(areaAcres * 100);

  const handleCopyHash = async () => {
    if (!activePlot.baseline_hash || !navigator?.clipboard) return;
    await navigator.clipboard.writeText(activePlot.baseline_hash);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 2000);
  };

  const handleGeneratePdf = async () => {
    setIsGeneratingPdf(true);
    setPdfNotice('');
    try {
      const { generateTimberAuditPdf } = await import(
        '../utils/pdfGenerator'
      );
      const { filename } = await generateTimberAuditPdf(activePlot);
      setPdfNotice(`Saved report: ${filename}`);
    } catch (err) {
      setPdfNotice(err.message || 'Could not generate PDF report.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <section className="space-y-4">
      {/* Land Overview Card */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-emerald-900/10 bg-white p-5 shadow-sm">
        <div>
          <h2 className="text-xl font-extrabold text-[#14281d]">
            {activePlot.name}
          </h2>
          <p className="text-xs font-medium text-stone-600">
            {activePlot.location_text}
            {areaAcres > 0
              ? ` • ${areaAcres} acres (${areaCents} cents)`
              : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onDeletePlot(activePlot)}
          className="inline-flex min-h-10 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-bold text-rose-700 hover:bg-rose-100"
        >
          <Trash2 className="h-3.5 w-3.5" /> Remove Land
        </button>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="rounded-2xl border border-emerald-900/10 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-bold text-stone-600">
            <Trees className="h-4 w-4 text-[#2d6a4f]" /> Total Trees
          </div>
          <div className="mt-1.5 text-3xl font-extrabold text-[#14281d]">
            {total}
          </div>
        </div>

        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800">
            <CheckCircle2 className="h-4 w-4 text-emerald-700" /> Safe &amp;
            Standing
          </div>
          <div className="mt-1.5 text-3xl font-extrabold text-emerald-900">
            {verified}
          </div>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
            <Clock className="h-4 w-4 text-amber-700" /> Needs Check
          </div>
          <div className="mt-1.5 text-3xl font-extrabold text-amber-900">
            {pending}
          </div>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 shadow-sm">
          <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
            <AlertTriangle className="h-4 w-4 text-rose-700" /> Missing / Cut
          </div>
          <div className="mt-1.5 text-3xl font-extrabold text-rose-900">
            {flagged}
          </div>
        </div>

        <div className="col-span-2 rounded-2xl bg-[#1b4332] p-4 text-white shadow-sm md:col-span-1">
          <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-100">
            <ShieldCheck className="h-4 w-4 text-amber-300" /> Safe Rate
          </div>
          <div className="mt-1.5 text-3xl font-extrabold text-white">
            {safeRatePct}%
          </div>
        </div>
      </div>

      {/* Protect List (Lock) + PDF Download */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-3xl border border-emerald-900/10 bg-white p-5 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-base font-extrabold text-[#14281d]">
                Protect Tree List (Digital Lock)
              </h3>
              <p className="mt-1 text-xs text-stone-600">
                Creates a permanent digital fingerprint (SHA-256) of your tree
                locations and sizes so your original record cannot be altered.
              </p>
            </div>
            <span
              className={`rounded-full px-3 py-1 text-[11px] font-extrabold ${
                activePlot.is_locked
                  ? 'bg-emerald-100 text-emerald-900'
                  : 'bg-amber-100 text-amber-900'
              }`}
            >
              {activePlot.is_locked ? 'LOCKED' : 'EDITABLE'}
            </span>
          </div>

          {activePlot.baseline_hash && (
            <div className="mt-3 rounded-2xl border border-emerald-200 bg-[#f4f7f2] p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-[#1b4332]">
                  Digital Proof (SHA-256)
                </span>
                <button
                  type="button"
                  onClick={handleCopyHash}
                  className="inline-flex items-center gap-1 rounded-lg border border-stone-300 bg-white px-2.5 py-1 text-[11px] font-bold text-[#14281d] hover:bg-stone-50"
                >
                  {copiedHash ? (
                    <>
                      <Check className="h-3 w-3 text-emerald-600" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" /> Copy
                    </>
                  )}
                </button>
              </div>
              <p className="mt-1.5 break-all font-mono text-xs font-semibold text-[#1b4332]">
                {activePlot.baseline_hash}
              </p>
            </div>
          )}

          <button
            type="button"
            onClick={onLockPlot}
            disabled={activePlot.is_locked || isLocking || total === 0}
            className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 text-sm font-extrabold text-white shadow transition hover:bg-amber-600 disabled:cursor-not-allowed disabled:bg-stone-200 disabled:text-stone-500"
          >
            <Lock className="h-4 w-4" />
            {activePlot.is_locked
              ? 'Tree List Protected & Locked'
              : isLocking
                ? 'Locking…'
                : 'Lock & Protect Tree List'}
          </button>
        </div>

        <div className="flex flex-col justify-between rounded-3xl border border-emerald-900/10 bg-white p-5 shadow-sm">
          <div>
            <h3 className="text-base font-extrabold text-[#14281d]">
              Download Printable PDF Report
            </h3>
            <p className="mt-1 text-xs text-stone-600">
              Saves a clean, printable multi-page PDF with your land details,
              GPS locations, status table, and tree photos for personal records.
            </p>
            {pdfNotice && (
              <p className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-900">
                {pdfNotice}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={handleGeneratePdf}
            disabled={isGeneratingPdf}
            className="mt-4 inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#1b4332] px-4 text-sm font-extrabold text-white shadow transition hover:bg-[#23533d] disabled:opacity-50"
          >
            <FileDown className="h-5 w-5 text-amber-300" />
            {isGeneratingPdf
              ? 'Creating PDF…'
              : 'Download Tree Map PDF'}
          </button>
        </div>
      </div>

      {/* Simple Tree Ledger Table */}
      <div className="overflow-hidden rounded-3xl border border-emerald-900/10 bg-white shadow-sm">
        <div className="border-b border-emerald-900/10 px-5 py-3.5">
          <h3 className="text-sm font-extrabold text-[#14281d]">
            All Marked Trees ({total})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#f4f7f2] text-[11px] uppercase tracking-wider text-stone-600">
              <tr>
                <th className="px-4 py-3">Tag</th>
                <th className="px-4 py-3">Species</th>
                <th className="px-4 py-3">Girth</th>
                <th className="px-4 py-3">Location</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Check</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-stone-100">
              {trees.map((tree) => (
                <tr key={tree.client_uuid} className="hover:bg-[#f9fbf8]">
                  <td className="px-4 py-3 font-mono font-extrabold text-[#1b4332]">
                    {tree.tag_code}
                  </td>
                  <td className="px-4 py-3 font-semibold text-[#14281d]">
                    {tree.species}
                  </td>
                  <td className="px-4 py-3 text-stone-700">
                    {Number(tree.girth_cm).toFixed(1)} cm
                  </td>
                  <td className="px-4 py-3 font-mono text-stone-500">
                    {Number(tree.latitude).toFixed(5)},{' '}
                    {Number(tree.longitude).toFixed(5)}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                        tree.audit_status === 'VERIFIED_STANDING'
                          ? 'bg-emerald-100 text-emerald-900'
                          : tree.audit_status === 'FLAGGED_MISSING'
                            ? 'bg-rose-100 text-rose-900'
                            : 'bg-amber-100 text-amber-900'
                      }`}
                    >
                      {tree.audit_status === 'VERIFIED_STANDING'
                        ? 'Safe'
                        : tree.audit_status === 'FLAGGED_MISSING'
                          ? 'Missing'
                          : 'Needs Check'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => onSelectTreeForAudit(tree)}
                      className="min-h-10 rounded-xl border border-stone-300 bg-white px-3 text-xs font-bold text-[#1b4332] hover:bg-emerald-50"
                    >
                      Open
                    </button>
                  </td>
                </tr>
              ))}
              {trees.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-4 py-6 text-center text-xs text-stone-500"
                  >
                    No trees marked on this land yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
