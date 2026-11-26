import { Loader2 } from 'lucide-react';

// A button that opens the file chooser for one file. The input sits invisibly over the label, so the
// whole control is keyboard- and click-accessible without a hidden-ref hack. `compact` shows the icon
// only (the spreadsheet cells); `link` looks like a text link; `label` is always the accessible name.
export const ImagePickButton = ({ label, onPick, icon: Icon, children, disabled = false, busy = false, compact = false, link = false, accept = 'image/*', className = '' }) => {
  const look = link
    ? 'font-inter text-sm text-brand-blue underline-offset-2 hover:underline focus-within:underline'
    : `rounded-lg border border-blue-200 bg-blue-50/40 font-inter font-semibold text-brand-blue transition-colors focus-within:ring-2 focus-within:ring-brand-blue/30 ${compact ? 'h-7 w-7 text-[11px]' : 'px-2.5 py-1.5 text-xs'} ${disabled || busy ? '' : 'hover:bg-blue-50'}`;
  return (
    <label title={label} className={`relative inline-flex items-center justify-center gap-1.5 ${look} ${disabled || busy ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'} ${className}`}>
      {busy ? <Loader2 size={compact ? 13 : 14} className="animate-spin" /> : Icon && <Icon size={compact ? 13 : 14} />}
      {!compact && children}
      <input
        type="file"
        accept={accept}
        aria-label={label}
        disabled={disabled || busy}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
        onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; if (file) onPick(file); }}
      />
    </label>
  );
};

export default ImagePickButton;
