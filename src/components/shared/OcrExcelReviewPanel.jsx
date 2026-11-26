import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Camera, CheckCircle, Download, FileSpreadsheet, Upload, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { Button } from '@/components/ui/Button';
import { ocrExcelReviewAPI, triggerBlobDownload, verificationAPI, getApiError } from '@/services/api';
import {
  accessModeLabel, changeLabel, fileSizeLabel, isXlsxFile, normalizeConfirmResult, normalizeReport,
  downloadErrorMessage, readDownloadInfo, readExcelError, requiredFieldsText, rowErrorText,
} from '@/utils/ocrExcelReview';

const Stat = ({ label, value, tone = 'text-slate-900' }) => (
  <div className="rounded-xl border border-slate-100 bg-white px-3 py-2">
    <p className="font-inter text-[11px] font-medium text-slate-500">{label}</p>
    <p className={`font-sora text-lg font-semibold ${tone}`}>{value}</p>
  </div>
);

const ReportTable = ({ report }) => (
  <div className="overflow-x-auto rounded-xl border border-slate-200">
    <table className="w-full min-w-[640px] border-collapse text-left font-inter text-xs">
      <thead>
        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
          <th className="px-3 py-2 font-semibold">Row</th>
          <th className="px-3 py-2 font-semibold">Holder</th>
          <th className="px-3 py-2 font-semibold">Status</th>
          <th className="px-3 py-2 font-semibold">Problems</th>
          <th className="px-3 py-2 font-semibold">Will change</th>
          <th className="px-3 py-2 font-semibold">Photo</th>
        </tr>
      </thead>
      <tbody>
        {report.rows.map((row, index) => {
          const invalid = row.status === 'invalid';
          return (
            <tr key={`${row.row}-${row.userId || index}`} data-status={row.status} className={`border-b border-slate-100 align-top last:border-0 ${invalid ? 'bg-red-50/60' : ''}`}>
              <td className="whitespace-nowrap px-3 py-2 font-medium text-slate-900">Row {row.row ?? '—'}</td>
              <td className="px-3 py-2 text-slate-800">{row.fullName || <span className="text-slate-400">Unnamed</span>}</td>
              <td className="px-3 py-2">
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${invalid ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                  {invalid ? <AlertTriangle size={11} /> : <CheckCircle size={11} />}{invalid ? 'Invalid' : 'Valid'}
                </span>
              </td>
              <td className="px-3 py-2">
                {row.errors.length === 0 && row.warnings.length === 0 ? <span className="text-slate-400">—</span> : (
                  <ul className="space-y-1">
                    {row.errors.map((error, errorIndex) => <li key={`e-${errorIndex}`} className="text-red-700">{rowErrorText(error)}</li>)}
                    {row.warnings.map((warning, warningIndex) => <li key={`w-${warningIndex}`} className="text-amber-700">{warning}</li>)}
                  </ul>
                )}
              </td>
              <td className="px-3 py-2 text-slate-700">
                {row.changes.length ? row.changes.map(changeLabel).join(', ') : <span className="text-slate-400">No changes</span>}
              </td>
              <td className="px-3 py-2 text-slate-700">{row.photoChanged ? 'Will be replaced' : <span className="text-slate-400">Unchanged</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  </div>
);

// A failed photo never undoes the review; the existing single photo upload is offered for that holder.
const PhotoRetryRow = ({ row }) => {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try {
      const { data } = await verificationAPI.uploadOcrPhoto(row.userId, file);
      if (!data?.document_id) throw new Error('The server did not confirm the photo was saved');
      setSaved(true);
      toast.success(`Photo saved for ${row.fullName || 'holder'}`);
    } catch (error) {
      toast.error(getApiError(error, error?.message || 'Could not upload the photo'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white px-3 py-2">
      <span className="min-w-0 font-inter text-xs text-slate-700">
        <span className="font-semibold text-slate-900">{row.fullName || 'Holder'}</span> (Row {row.row ?? '—'}){row.photoError ? `: ${row.photoError}` : ''}
      </span>
      {saved ? (
        <span className="flex items-center gap-1 font-inter text-xs text-emerald-700"><CheckCircle size={12} /> Photo saved</span>
      ) : (
        <label className={`relative inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50/40 px-3 py-1.5 font-inter text-xs font-semibold text-brand-blue ${busy ? 'opacity-60' : 'cursor-pointer hover:bg-blue-50'}`}>
          <Camera size={13} /> {busy ? 'Uploading…' : 'Upload photo'}
          <input type="file" accept="image/*" disabled={busy} aria-label={`Upload photo for ${row.fullName || 'holder'}`} className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            onChange={(event) => { upload(event.target.files?.[0]); event.target.value = ''; }} />
        </label>
      )}
    </li>
  );
};

// `alreadyConfirmed` is read once on mount: coming back to a batch whose workbook was already applied shows a
// note, while the confirmation made in this visit keeps its result (and any photo retries) on screen.
// `autoDownload` starts the workbook download once, right after the batch and its photos exist, so the photos are in it.
export const OcrExcelReviewPanel = ({ batchId, userIds, holderCount, onConfirmed, alreadyConfirmed = false, autoDownload = false, onDownloadStarted }) => {
  const [wasConfirmed] = useState(alreadyConfirmed);
  const autoStarted = useRef(false);
  const [downloadFailed, setDownloadFailed] = useState(false);
  const fileRef = useRef(null);
  const inputRef = useRef(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadInfo, setDownloadInfo] = useState(null);
  const [fileName, setFileName] = useState('');
  const [fileSize, setFileSize] = useState(0);
  const [checking, setChecking] = useState(false);
  const [report, setReport] = useState(null);
  const [problem, setProblem] = useState(null); // { message, errors }
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState(null);

  const busy = downloading || checking || submitting;

  const reset = () => { fileRef.current = null; setFileName(''); setFileSize(0); setReport(null); setProblem(null); };

  const download = async () => {
    setDownloading(true);
    setProblem(null);
    setDownloadFailed(false);
    try {
      const response = await ocrExcelReviewAPI.download(batchId, { status: 'pending_review', userIds });
      const info = readDownloadInfo(response, batchId);
      triggerBlobDownload(response.data, info.fileName);
      setDownloadInfo(info);
      // A workbook downloaded now supersedes anything checked against an older one.
      reset();
      toast.success('Workbook downloaded');
    } catch (error) {
      const read = await readExcelError(error, 'Could not download the workbook.');
      setProblem({ message: downloadErrorMessage(read), errors: read.errors });
      setDownloadFailed(true);
    } finally {
      setDownloading(false);
    }
  };

  // The batch is kept if this fails; the button below repeats only the download.
  useEffect(() => {
    if (!autoDownload || wasConfirmed || autoStarted.current) return;
    autoStarted.current = true;
    onDownloadStarted?.();
    download();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const check = async (file) => {
    setChecking(true);
    setReport(null);
    setProblem(null);
    try {
      const { data } = await ocrExcelReviewAPI.validate(batchId, file);
      setReport(normalizeReport(data));
    } catch (error) {
      const read = await readExcelError(error, 'Could not check the workbook.');
      if (read.kind === 'report') setReport(read.report);
      else setProblem({ message: read.message, errors: read.errors });
    } finally {
      setChecking(false);
    }
  };

  const pick = (file) => {
    if (!file) return;
    if (!isXlsxFile(file)) {
      reset();
      setProblem({ message: 'Choose the completed .xlsx workbook that you downloaded here.', errors: [] });
      return;
    }
    fileRef.current = file; // kept in memory so Submit sends exactly the file that was checked
    setFileName(file.name);
    setFileSize(file.size);
    check(file);
  };

  const submit = async () => {
    const file = fileRef.current;
    if (!file || !report?.valid || submitting) return;
    setSubmitting(true);
    setProblem(null);
    try {
      const { data } = await ocrExcelReviewAPI.confirm(batchId, file);
      const confirmed = normalizeConfirmResult(data);
      setResult(confirmed);
      reset();
      toast.success(confirmed.message);
      onConfirmed?.(confirmed);
    } catch (error) {
      const read = await readExcelError(error, 'Could not confirm the workbook. Nothing was saved.');
      if (read.kind === 'report') { setReport(read.report); setProblem({ message: read.message, errors: [] }); }
      else setProblem({ message: read.message, errors: read.errors });
    } finally {
      setSubmitting(false);
    }
  };

  const stale = !!report?.rows.some((row) => row.errors.some((error) => /changed after the workbook was downloaded/i.test(error.message)));
  const required = report ? requiredFieldsText(report.requiredFields) : '';

  if (wasConfirmed && !result) {
    return (
      <p className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 font-inter text-sm text-emerald-800"><CheckCircle size={16} /> The OCR records were confirmed in Excel.</p>
    );
  }

  if (result) {
    return (
      <section aria-label="Excel confirmation result" className="space-y-3 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4">
        <p className="flex items-center gap-2 font-sora text-sm font-semibold text-emerald-800"><CheckCircle size={16} /> {result.confirmed} holder{result.confirmed === 1 ? '' : 's'} confirmed</p>
        <p className="font-inter text-xs text-slate-600">The holders are now reviewed and the batch continues with verification, invitations, approvals and SDC generation as usual.</p>
        {result.photoFailures.length > 0 && (
          <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3">
            <p className="flex items-center gap-1.5 font-inter text-xs font-semibold text-amber-800"><AlertTriangle size={13} /> {result.photoFailures.length} photo{result.photoFailures.length === 1 ? '' : 's'} could not be saved. The review itself was kept.</p>
            <ul className="space-y-1.5">{result.photoFailures.map((row) => <PhotoRetryRow key={row.userId || row.row} row={row} />)}</ul>
          </div>
        )}
      </section>
    );
  }

  return (
    <section aria-label="Review in Excel" className="space-y-4 rounded-2xl border border-blue-100 bg-blue-50/30 p-4">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-brand-blue"><FileSpreadsheet size={18} /></div>
        <div className="min-w-0">
          <h3 className="font-sora text-sm font-semibold text-slate-950">Review in Excel</h3>
          <p className="mt-0.5 font-inter text-xs leading-5 text-slate-600">
            Confirm {holderCount ? `the ${holderCount} OCR record${holderCount === 1 ? '' : 's'}` : 'the OCR records'} of this batch in a workbook. It updates the same holders and never adds one.
          </p>
        </div>
      </div>

      <ol className="space-y-3">
        <li className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="font-inter text-xs font-semibold text-slate-900">1. Download the workbook</p>
          <p className="mt-1 font-inter text-[11px] leading-5 text-slate-500">Required columns end with * and are highlighted. Do not unhide or edit the hidden columns holder_id, row_version and photo_ref.</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <Button size="sm" variant="outline" icon={Download} loading={downloading} disabled={busy} onClick={download}>{downloading ? 'Preparing workbook…' : downloadFailed ? 'Download workbook again' : downloadInfo ? 'Download again' : 'Download workbook'}</Button>
            {downloadInfo && (
              <span className="font-inter text-xs text-emerald-700">
                {downloadInfo.fileName}{downloadInfo.rows !== null ? ` · ${downloadInfo.rows} row${downloadInfo.rows === 1 ? '' : 's'}` : ''}
              </span>
            )}
          </div>
          {downloadInfo?.photosOmitted > 0 && (
            <p className="mt-2 flex items-start gap-1.5 font-inter text-xs text-amber-700"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {downloadInfo.photosOmitted} photo{downloadInfo.photosOmitted === 1 ? ' was' : 's were'} left out of the workbook because of its size. Those holders keep their current photos.</p>
          )}
        </li>

        <li className="rounded-xl border border-slate-200 bg-white p-3">
          <p className="font-inter text-xs font-semibold text-slate-900">2. Upload the completed workbook</p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <label className={`relative inline-flex items-center gap-1.5 rounded-lg border border-dashed border-blue-300 bg-blue-50/40 px-3 py-2 font-inter text-xs font-semibold text-brand-blue transition-colors focus-within:ring-2 focus-within:ring-brand-blue/30 ${busy ? 'opacity-60' : 'cursor-pointer hover:bg-blue-50'}`}>
              <Upload size={14} /> {fileName ? 'Choose a different file' : 'Choose .xlsx file'}
              <input ref={inputRef} type="file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" disabled={busy}
                aria-label="Upload completed OCR review workbook" className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                onChange={(event) => { pick(event.target.files?.[0]); event.target.value = ''; }} />
            </label>
            {fileName && (
              <span className="flex min-w-0 items-center gap-1.5 font-inter text-xs text-slate-700">
                <FileSpreadsheet size={13} className="shrink-0 text-emerald-600" /><span className="truncate" title={fileName}>{fileName}</span>
                <span className="shrink-0 text-slate-400">{fileSizeLabel(fileSize)}</span>
                {!busy && <button type="button" aria-label="Remove workbook" onClick={reset} className="shrink-0 text-slate-400 hover:text-red-500"><X size={13} /></button>}
              </span>
            )}
          </div>
          {checking && <p className="mt-2 font-inter text-xs text-slate-500" role="status">Checking the workbook…</p>}
        </li>
      </ol>

      {problem && (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3">
          <p className="flex items-start gap-1.5 font-inter text-xs font-semibold text-red-700"><AlertTriangle size={13} className="mt-0.5 shrink-0" /> {problem.message}</p>
          {problem.errors.length > 0 && <ul className="mt-1.5 list-disc space-y-0.5 pl-6 font-inter text-xs text-red-700">{problem.errors.map((line, index) => <li key={index}>{line}</li>)}</ul>}
        </div>
      )}

      {report && (
        <div className="space-y-3" aria-label="Workbook check">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <Stat label="Rows" value={report.summary.rows} />
            <Stat label="Valid" value={report.summary.validRows} tone="text-emerald-700" />
            <Stat label="Invalid" value={report.summary.invalidRows} tone={report.summary.invalidRows ? 'text-red-600' : 'text-slate-900'} />
            <Stat label="Changed" value={report.summary.changedRows} />
            <Stat label="Photo updates" value={report.summary.photoUpdates} />
          </div>
          {(report.accessMode || required) && (
            <p className="font-inter text-xs text-slate-600">
              {report.accessMode ? <><span className="font-semibold">{accessModeLabel(report.accessMode)}</span> batch. </> : null}
              {required ? <>Required for every holder: {required}.</> : null}
            </p>
          )}
          <ReportTable report={report} />
          {report.valid ? (
            <p className="flex items-center gap-1.5 font-inter text-xs font-medium text-emerald-700"><CheckCircle size={14} /> Every row is valid. Submit to confirm these holders.</p>
          ) : (
            <p role="status" className="flex items-start gap-1.5 font-inter text-xs font-medium text-red-700">
              <AlertTriangle size={14} className="mt-0.5 shrink-0" />
              <span>{stale ? 'Some holders changed after this workbook was downloaded. Download a fresh workbook, correct the rows and upload again.' : 'Correct the highlighted rows in Excel and upload again. Nothing is saved until every row is valid.'}</span>
            </p>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-3 border-t border-blue-100 pt-3">
        <Button variant="primary" icon={CheckCircle} loading={submitting} disabled={!report?.valid || !fileName || busy} onClick={submit}>
          {submitting ? 'Confirming…' : 'Submit & confirm holders'}
        </Button>
      </div>
    </section>
  );
};

export default OcrExcelReviewPanel;
