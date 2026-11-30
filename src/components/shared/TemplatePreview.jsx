import clsx from 'clsx';
import { Image as ImageIcon } from 'lucide-react';
import { useSchemaConfigImage } from '@/components/shared/SchemaConfigImage';

// A template's uploaded design, or a plain placeholder when it has none. The image is always shown
// whole, never cropped. `compact` for thumbnails; `fitScreen` for the popup, where the image takes its
// own shape but never grows past the window.
export const TemplatePreview = ({ orgId, option, className, compact = false, fitScreen = false }) => {
  const url = useSchemaConfigImage(orgId, option?.config);
  const hasImage = !!(option?.config?.image_url || option?.config?.image_updated_at);
  return (
    <div className={clsx('flex items-center justify-center overflow-hidden rounded-lg', !(fitScreen && url) && 'border border-slate-200 bg-slate-50', className)}>
      {url ? (
        <img
          src={url}
          alt={`${option.name} preview`}
          className={clsx('min-h-0 min-w-0 object-contain', fitScreen ? 'h-auto max-h-[calc(90dvh-8rem)] w-auto max-w-full rounded-lg' : 'h-full w-full')}
        />
      ) : (
        <span className="flex flex-col items-center gap-1 px-2 text-center font-inter text-xs text-slate-400">
          <ImageIcon size={compact ? 16 : 22} aria-hidden="true" />
          {!hasImage && !compact && 'No preview image'}
        </span>
      )}
    </div>
  );
};

export default TemplatePreview;
