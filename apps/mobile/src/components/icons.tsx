import Svg, { Circle, Path, Rect } from 'react-native-svg';

/** Icônes au trait (grille 24×24), identiques aux maquettes. */
type IconProps = { size?: number; color: string; strokeWidth?: number };

const common = (color: string, strokeWidth: number) =>
  ({
    stroke: color,
    strokeWidth,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    fill: 'none',
  }) as const;

export function ChevronLeftIcon({ size = 20, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M15 18l-6-6 6-6" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function ChevronRightIcon({ size = 20, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 18l6-6-6-6" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function HomeIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function SearchIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={11} cy={11} r={7} {...common(color, strokeWidth)} />
      <Path d="M20 20l-3.5-3.5" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function PlusIcon({ size = 24, color, strokeWidth = 2.5 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 5v14M5 12h14" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function BellIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" {...common(color, strokeWidth)} />
      <Path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function UserIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={8} r={4} {...common(color, strokeWidth)} />
      <Path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function MailIcon({ size = 44, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={5} width={18} height={14} rx={2} {...common(color, strokeWidth)} />
      <Path d="M3 7l9 6 9-6" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function LockIcon({ size = 44, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={4} y={11} width={16} height={10} rx={2} {...common(color, strokeWidth)} />
      <Path d="M8 11V7a4 4 0 0 1 8 0v4" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function CheckIcon({ size = 16, color, strokeWidth = 3 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M5 12.5l4.5 4.5L19 7.5" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function PaletteIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.9 1.8-1.8 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.8 1.8-1.8H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z"
        {...common(color, strokeWidth)}
      />
      <Circle cx={7.5} cy={11.5} r={1} fill={color} />
      <Circle cx={10.5} cy={7.5} r={1} fill={color} />
      <Circle cx={15.5} cy={8} r={1} fill={color} />
    </Svg>
  );
}

export function LogOutIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" {...common(color, strokeWidth)} />
      <Path d="M16 17l5-5-5-5M21 12H9" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function LogInIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" {...common(color, strokeWidth)} />
      <Path d="M10 17l5-5-5-5M15 12H3" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function CloseIcon({ size = 20, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M6 6l12 12M18 6L6 18" {...common(color, strokeWidth)} />
    </Svg>
  );
}

/** Tableau de bord (4 carrés). */
export function GridIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={3} width={7} height={7} rx={1.5} {...common(color, strokeWidth)} />
      <Rect x={14} y={3} width={7} height={7} rx={1.5} {...common(color, strokeWidth)} />
      <Rect x={3} y={14} width={7} height={7} rx={1.5} {...common(color, strokeWidth)} />
      <Rect x={14} y={14} width={7} height={7} rx={1.5} {...common(color, strokeWidth)} />
    </Svg>
  );
}

/** Matchs (crayon). */
export function PenIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function CalendarIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Rect x={3} y={5} width={18} height={16} rx={2} {...common(color, strokeWidth)} />
      <Path d="M3 10h18M8 3v4M16 3v4" {...common(color, strokeWidth)} />
    </Svg>
  );
}

/** Tableaux (coupe sans anses). */
export function CupIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M7 3h10v5a5 5 0 0 1-10 0z" {...common(color, strokeWidth)} />
      <Path d="M12 13v4.5" {...common(color, strokeWidth)} />
      <Path d="M7.5 17.5h9v3h-9z" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function DotsIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={5} cy={12} r={1.5} {...common(color, strokeWidth)} />
      <Circle cx={12} cy={12} r={1.5} {...common(color, strokeWidth)} />
      <Circle cx={19} cy={12} r={1.5} {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function TeamIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Circle cx={9} cy={8} r={3.5} {...common(color, strokeWidth)} />
      <Circle cx={17} cy={9} r={2.5} {...common(color, strokeWidth)} />
      <Path d="M3 20c.8-3.5 3.2-5 6-5s5.2 1.5 6 5M15 15.5c2.6-.3 4.8 1 5.5 4" {...common(color, strokeWidth)} />
    </Svg>
  );
}

export function ShareIcon({ size = 20, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" {...common(color, strokeWidth)} />
    </Svg>
  );
}

/** Classement (podium à trois marches). */
export function PodiumIcon({ size = 22, color, strokeWidth = 2 }: IconProps) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d="M9 20V8h6v12" {...common(color, strokeWidth)} />
      <Path d="M3 20v-7h6M15 20v-5h6v5" {...common(color, strokeWidth)} />
      <Path d="M2 20h20" {...common(color, strokeWidth)} />
    </Svg>
  );
}
