import {
  Asterisk,
  Cpu,
  Hexagon,
  Infinity as InfinityIcon,
  MousePointer2,
  Sparkle,
  Waves,
  Wind,
  Zap,
  type LucideIcon,
} from 'lucide-react';

import { providerOf } from '@/components/chat/modelSelector/modelParams';

/** Provider display name (from `providerOf`) → its glyph. Presentation-only
 *  lookup (§2.9): the catalog carries no provider artwork, so each provider
 *  gets a distinct lucide mark, mirroring the model picker's per-brand icons. */
const PROVIDER_ICON: Record<string, LucideIcon> = {
  Anthropic: Asterisk,
  OpenAI: Hexagon,
  Google: Sparkle,
  Cursor: MousePointer2,
  xAI: Zap,
  Meta: InfinityIcon,
  Mistral: Wind,
  DeepSeek: Waves,
};

/** The glyph for a model's provider (generic CPU mark when unknown). */
export const ModelProviderIcon = ({ modelId, className }: { modelId: string; className?: string }) => {
  const Icon = PROVIDER_ICON[providerOf(modelId)] ?? Cpu;
  return <Icon className={className} aria-hidden="true" />;
};
