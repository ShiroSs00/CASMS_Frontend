import { Image } from 'expo-image';

/** Approved logo kit artwork; preserve the original bird and drum proportions. */
export function OceVieBrand({ variant = 'horizontal', dark = false, scale = 1, decorative = false }: {
  variant?: 'horizontal' | 'compact' | 'stacked' | 'symbol' | 'mark';
  dark?: boolean;
  scale?: number;
  decorative?: boolean;
}) {
  const source = variant === 'horizontal' || variant === 'compact'
    ? dark ? require('../../../assets/ocevie/ocevie-horizontal-dark-no-tagline.png') : require('../../../assets/ocevie/ocevie-horizontal-light-no-tagline.png')
    : variant === 'stacked'
      ? require('../../../assets/ocevie/ocevie-stacked-dark-no-tagline.png')
      : require('../../../assets/ocevie/ocevie-symbol-dark-transparent.png');
  const base = variant === 'horizontal'
    ? { width: 152, height: 46 }
    : variant === 'compact'
      ? { width: 112, height: 34 }
      : variant === 'stacked'
        ? { width: 220, height: 192 }
        : variant === 'mark'
          ? { width: 30, height: 30 }
          : { width: 88, height: 88 };
  const size = { width: Math.round(base.width * scale), height: Math.round(base.height * scale) };
  return (
    <Image
      source={source}
      contentFit="contain"
      style={size}
      accessible={!decorative}
      accessibilityLabel={decorative ? undefined : 'OceVie Cruises'}
      accessibilityElementsHidden={decorative}
      importantForAccessibility={decorative ? 'no-hide-descendants' : 'auto'}
    />
  );
}
