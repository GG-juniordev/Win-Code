// Liquid Composer drew its icons with Phosphor; in WinCode they are the Lucide icons the rest of the app uses, under
// the names the composer's components import.
import type { ComponentType, SVGProps } from 'react';
import {
  Check as LCheck, ChevronDown, ChevronRight, ChevronsUpDown, Copy as LCopy, Download, Eye as LEye, EyeOff, FolderPlus,
  Grid3x3, Image as LImage, Layers, Pencil, Plus as LPlus, RotateCcw, Search, Settings, SlidersHorizontal as LSliders, Square as LSquare, Sun as LSun, X as LX, Contrast,
  type LucideIcon,
} from 'lucide-react';

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'ref'> {
  size?: number | string;
  weight?: 'thin' | 'light' | 'regular' | 'bold' | 'fill' | 'duotone';
}
export type Icon = ComponentType<IconProps>;

const STROKE: Record<NonNullable<IconProps['weight']>, number> = { thin: 1, light: 1.5, regular: 1.75, bold: 2.4, fill: 2.2, duotone: 1.75 };

function make(L: LucideIcon): Icon {
  return function PhosphorName({ weight = 'regular', size = 16, ...rest }: IconProps) {
    return <L size={size} strokeWidth={STROKE[weight]} fill={weight === 'fill' ? 'currentColor' : 'none'} fillOpacity={weight === 'fill' ? 0.2 : undefined} {...rest} />;
  };
}

export const ArrowCounterClockwise = make(RotateCcw);
export const CaretDown = make(ChevronDown);
export const CaretRight = make(ChevronRight);
export const CaretUpDown = make(ChevronsUpDown);
export const Check = make(LCheck);
export const CircleHalf = make(Contrast);
export const Copy = make(LCopy);
export const DownloadSimple = make(Download);
export const Eye = make(LEye);
export const EyeSlash = make(EyeOff);
export const FolderSimplePlus = make(FolderPlus);
export const GearSix = make(Settings);
export const GridFour = make(Grid3x3);
export const Image = make(LImage);
export const MagnifyingGlass = make(Search);
export const PencilSimple = make(Pencil);
export const Plus = make(LPlus);
export const SlidersHorizontal = make(LSliders);
export const Square = make(LSquare);
export const Stack = make(Layers);
export const Sun = make(LSun);
export const X = make(LX);
