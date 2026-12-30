import React from 'react';
import { RotateCcw, Trash2 } from 'lucide-react';
import { CloudinaryUploadZone } from './CloudinaryUploadZone';

/**
 * Admin thumbnail editor: preview, upload/replace, remove, reset to curated.
 * Storage: Cloudinary (existing KaizenQ cloud, unsigned-preset fallback when
 * the signing backend is offline). Validation in CloudinaryUploadZone:
 * JPG/PNG/WebP/AVIF, max 5MB. Removing/resetting clears the saved URL, so
 * student surfaces fall back to the curated cover for that course/internship.
 */
interface ThumbnailEditorProps {
  /** Admin-uploaded thumbnail URL ('' = none, curated cover is shown). */
  currentUrl?: string;
  currentPublicId?: string;
  /** Curated cover shown when no uploaded thumbnail is saved. */
  curatedUrl?: string | null;
  folder: string;
  label?: string;
  onChange: (url: string, publicId: string) => void;
}

export const ThumbnailEditor: React.FC<ThumbnailEditorProps> = ({
  currentUrl = '',
  currentPublicId = '',
  curatedUrl,
  folder,
  label = 'Thumbnail',
  onChange,
}) => {
  const hasUploaded = Boolean(currentUrl && /^https?:\/\//.test(currentUrl));
  const effectiveUrl = hasUploaded ? currentUrl : curatedUrl || '';

  return (
    <div className="space-y-3">
      {effectiveUrl && (
        <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800">
          <img
            src={effectiveUrl}
            alt={`${label} preview`}
            className="w-full h-44 object-cover"
            loading="lazy"
            decoding="async"
          />
          <span className="absolute top-3 left-3 bg-slate-900/80 text-white px-2.5 py-1 rounded-full text-[10px] font-bold">
            {hasUploaded ? 'Your uploaded thumbnail' : 'Curated KaizenQ thumbnail'}
          </span>
        </div>
      )}

      <CloudinaryUploadZone
        currentImageUrl={hasUploaded ? currentUrl : undefined}
        currentPublicId={currentPublicId || undefined}
        folder={folder}
        label={label}
        onUploadSuccess={(res) => onChange(res.secureUrl, res.publicId)}
        onImageRemove={() => onChange('', '')}
      />

      <div className="flex flex-wrap gap-2">
        {hasUploaded && (
          <>
            <button
              type="button"
              onClick={() => onChange('', '')}
              className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" /> Remove thumbnail
            </button>
            <button
              type="button"
              onClick={() => onChange('', '')}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset to curated
            </button>
          </>
        )}
      </div>
      <p className="text-[11px] text-slate-400 font-medium">
        JPG, PNG, WebP or AVIF, max 5MB, 16:9 recommended. Upload or replace, then Save — students see it live.
        Remove/reset brings back the curated KaizenQ thumbnail.
      </p>
    </div>
  );
};

export default ThumbnailEditor;
