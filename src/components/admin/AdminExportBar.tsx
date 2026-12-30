import { useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { apiDownloadFile, ApiError } from '../../lib/api';

type ExportDataset = 'catalog' | 'analytics' | 'activity';
type ExportFormat = 'csv' | 'json';

interface AdminExportBarProps {
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}

const DATASETS: { id: ExportDataset; label: string }[] = [
  { id: 'catalog', label: 'Catalog' },
  { id: 'analytics', label: 'Analytics' },
  { id: 'activity', label: 'Audit Log' },
];

export function AdminExportBar({ onSuccess, onError }: AdminExportBarProps) {
  const [dataset, setDataset] = useState<ExportDataset>('catalog');
  const [busyFormat, setBusyFormat] = useState<ExportFormat | null>(null);

  async function handleExport(format: ExportFormat) {
    setBusyFormat(format);
    try {
      const dateStamp = new Date().toISOString().slice(0, 10);
      await apiDownloadFile(
        `/api/admin/export?dataset=${encodeURIComponent(dataset)}&format=${encodeURIComponent(format)}`,
        `kinovault-${dataset}-${dateStamp}.${format}`
      );
      onSuccess(`Exported ${dataset} as ${format.toUpperCase()}.`);
    } catch (err) {
      onError(err instanceof ApiError ? err.message : 'Unable to export dataset.');
    } finally {
      setBusyFormat(null);
    }
  }

  return (
    <div className="bg-[#12141A] border border-white/10 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-white inline-flex items-center gap-1.5 mr-1">
          <Download className="w-3.5 h-3.5 text-[#E50914]" />
          Bulk Export
        </span>
        <div className="inline-flex items-center gap-1 p-0.5 bg-[#08090B] border border-white/10 rounded-lg">
          {DATASETS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setDataset(item.id)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                dataset === item.id ? 'bg-white text-[#08090B]' : 'text-[#9CA3AF] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={busyFormat !== null}
          onClick={() => void handleExport('csv')}
          className="px-3 py-1.5 rounded-lg bg-[#1D2029] hover:bg-[#262A36] border border-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
        >
          {busyFormat === 'csv' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
          Export CSV
        </button>
        <button
          type="button"
          disabled={busyFormat !== null}
          onClick={() => void handleExport('json')}
          className="px-3 py-1.5 rounded-lg bg-[#1D2029] hover:bg-[#262A36] border border-white/15 text-xs font-medium text-white inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
        >
          {busyFormat === 'json' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
          Export JSON
        </button>
      </div>
    </div>
  );
}
