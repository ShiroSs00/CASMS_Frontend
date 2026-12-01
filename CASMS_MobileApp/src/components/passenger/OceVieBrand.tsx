import { Image } from 'expo-image';

/** Approved logo kit artwork; preserve the original bird and drum proportions. */
export function OceVieBrand({ variant = 'horizontal', dark = false, scale = 1 }: {
  variant?: 'horizontal' | 'stacked' | 'symbol';
  dark?: boolean;
  scale?: number;
}) {
  const source = variant === 'horizontal'
    ? dark ? require('../../../assets/ocevie/ocevie-horizontal-dark-no-tagline.png') : require('../../../assets/ocevie/ocevie-horizontal-light-no-tagline.png')
    : variant === 'stacked'
      ? require('../../../assets/ocevie/ocevie-stacked-dark-no-tagline.png')
      : require('../../../assets/ocevie/ocevie-symbol-dark-transparent.png');
  const base = variant === 'horizontal' ? { width: 158, height: 48 }
    : variant === 'stacked' ? { width: 220, height: 192 } : { width: 88, height: 88 };
  const size = { width: Math.round(base.width * scale), height: Math.round(base.height * scale) };
  return <Image source={source} contentFit="contain" style={size} accessibilityLabel="OceVie Cruises" accessible />;
}
