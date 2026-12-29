import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CheckCircle2,
  CornerUpLeft,
  CornerUpRight,
  GitFork,
  Merge,
  Navigation,
  RotateCcw,
  Undo2,
} from 'lucide-react';
import { ManeuverType } from '../types/navigation';

interface ManeuverIconProps {
  type: ManeuverType;
  size?: number;
  className?: string;
}

export function ManeuverIcon({
  type,
  size = 24,
  className = '',
}: ManeuverIconProps) {
  switch (type) {
    case 'turn-left':
    case 'turn-sharp-left':
      return <CornerUpLeft size={size} className={className} />;
    case 'turn-slight-left':
      return <ArrowUpLeft size={size} className={className} />;
    case 'turn-right':
    case 'turn-sharp-right':
      return <CornerUpRight size={size} className={className} />;
    case 'turn-slight-right':
      return <ArrowUpRight size={size} className={className} />;
    case 'uturn':
      return <Undo2 size={size} className={className} />;
    case 'roundabout':
      return <RotateCcw size={size} className={className} />;
    case 'exit':
      return <ArrowUpRight size={size} className={className} />;
    case 'merge':
      return <Merge size={size} className={className} />;
    case 'fork-left':
      return <ArrowLeft size={size} className={className} />;
    case 'fork-right':
      return <ArrowRight size={size} className={className} />;
    case 'depart':
      return <Navigation size={size} className={className} />;
    case 'arrive':
      return <CheckCircle2 size={size} className={className} />;
    case 'straight':
    default:
      return <ArrowUp size={size} className={className} />;
  }
}
