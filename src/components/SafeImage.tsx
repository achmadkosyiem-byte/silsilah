import React, { useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';

interface SafeImageProps {
  src?: string;
  alt: string;
  className?: string;
  fallbackLabel?: string;
  fallbackInitials?: string;
}

export const SafeImage: React.FC<SafeImageProps> = ({
  src,
  alt,
  className = 'h-full w-full object-cover',
  fallbackLabel,
  fallbackInitials,
}) => {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#E7EFEA] text-[#1B4332] select-none ${className}`}
        role="img"
        aria-label={alt}
      >
        {fallbackInitials ? (
          <span className="font-display text-lg font-semibold tracking-tight">
            {fallbackInitials}
          </span>
        ) : (
          <ImageIcon className="h-6 w-6 opacity-50" />
        )}
        {fallbackLabel && (
          <span className="mt-1 px-2 text-center text-[11px] font-medium text-[#526058] truncate max-w-full">
            {fallbackLabel}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
};
