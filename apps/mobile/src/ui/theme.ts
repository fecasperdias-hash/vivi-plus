import { useColorScheme } from 'react-native';

const light = {
  bg: '#F6F5FB', card: '#FFFFFF', text: '#17142B', sub: '#6B6890', line: '#E8E6F2',
  primary: '#6C4DF6', primaryText: '#FFFFFF', accent: '#FF5C8A', gold: '#F5A524',
  success: '#22B573', danger: '#E5484D', overlay: 'rgba(15,12,35,0.55)', chip: '#EFEBFF',
};
const dark: typeof light = {
  bg: '#0F0D1E', card: '#1A1730', text: '#F3F1FF', sub: '#9C98C4', line: '#2A2647',
  primary: '#8A71FF', primaryText: '#0F0D1E', accent: '#FF6F98', gold: '#FFB84D',
  success: '#34D399', danger: '#FF6B70', overlay: 'rgba(0,0,0,0.65)', chip: '#262244',
};

export type Theme = typeof light;
export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light);

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 } as const;
export const radius = { sm: 8, md: 14, lg: 22, pill: 999 } as const;
export const font = { title: 28, h2: 20, body: 16, small: 13, tiny: 11 } as const;
