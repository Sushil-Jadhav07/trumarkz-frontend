import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { Image as ImageIcon } from 'lucide-react';
import { useSchemaConfigImage } from '@/components/shared/SchemaConfigImage';
import { flatBorder, hasBorder } from '@/utils/trimImageBorder';

// The design without the flat grey band some images are saved with. Until it is measured nothing is
// shown, so the band never flashes. If the image cannot be read, it is shown as it is.
const useTrimmedImage = (url) => {
  const [state, setState] = useState({ from: '', src: '' });
  useEffect(() => {
    if (!url) return undefined;
    let active = true;
    let made = '';
    const done = (src) => { if (active) setState({ from: url, src }); };
    const image = new Image();
    image.onload = () => {
      try {
        const { naturalWidth: w, naturalHeight: h } = image;
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const border = flatBorder(context.getImageData(0, 0, w, h).data, w, h);
        if (!hasBorder(border)) { done(url); return; }
        const width = w - border.left - border.right;
        const height = h - border.top - border.bottom;
        const cut = document.createElement('canvas');
        cut.width = width; cut.height = height;
        cut.getContext('2d').drawImage(canvas, border.left, border.top, width, height, 0, 0, width, height);
        cut.toBlob((blob) => {
          if (!blob) { done(url); return; }
          made = URL.createObjectURL(blob);
          if (active) setState({ from: url, src: made }); else URL.revokeObjectURL(made);
        }, 'image/png');
      } catch { done(url); }
    };
    image.onerror = () => done(url);
    image.src = url;
    return () => { active = false; if (made) URL.revokeObjectURL(made); };
  }, [url]);
  return url && state.from === url ? state.src : '';
};

// A template's uploaded design, or a plain placeholder when it has none. The image is always shown
// whole, never cropped. `compact` for thumbnails; `fitScreen` for the popup, where the image takes its
// own shape but never grows past the window.
// `bare`: no frame of its own, for use inside a card that already has a border.
export const TemplatePreview = ({ orgId, option, className, compact = false, fitScreen = false, bare = false }) => {
  const original = useSchemaConfigImage(orgId, option?.config);
  const url = useTrimmedImage(original);
  const hasImage = !!(option?.config?.image_url || option?.config?.image_updated_at);
  return (
    <div className={clsx('flex items-center justify-center overflow-hidden', !bare && 'rounded-lg', !bare && !(fitScreen && url) && 'border border-slate-200 bg-slate-50', className)}>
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
