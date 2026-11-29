interface AdzohoLogoProps {
  height?: number;
  className?: string;
  decorative?: boolean;
  priority?: boolean;
}

/** Renders the cropped transparent AZ monogram logo cleanly without enclosing containers or squircles. */
export function AdzohoLogo({
  height = 28,
  className = '',
  decorative = true,
  priority = false,
}: AdzohoLogoProps) {
  const width = Math.round((height * 92) / 71);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/images/adzoho-logo.png"
      srcSet="/images/adzoho-logo.png 1x, /images/adzoho-logo@2x.png 2x"
      alt={decorative ? '' : 'Adzoho'}
      aria-hidden={decorative ? true : undefined}
      width={width}
      height={height}
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      className={`shrink-0 object-contain select-none ${className}`.trim()}
      style={{ width, height }}
    />
  );
}
