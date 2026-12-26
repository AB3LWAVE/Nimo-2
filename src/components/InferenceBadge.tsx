import React from 'react';
import { Cloud, Cpu, Mic } from 'lucide-react';
import type { MessageInferenceSource } from '../types';

interface InferenceBadgeProps {
  source?: MessageInferenceSource;
  modelUsed?: string;
  latencyMs?: number;
}

export function InferenceBadge({ source, modelUsed, latencyMs }: InferenceBadgeProps) {
  if (!source || source === 'user') return null;

  const isServerFallback = Boolean(modelUsed && modelUsed.includes('(server fallback)'));
  const displayModel = modelUsed?.replace(/\s*\(server fallback\)$/, '');

  const config =
    source === 'on_device'
      ? {
          label: 'On-Device',
          sdkLabel: 'ON_DEVICE',
          icon: <Cpu className="w-3 h-3 text-emerald-600 dark:text-emerald-400 shrink-0" />,
        }
      : source === 'server_multimodal'
        ? {
            label: 'Speech / Multimodal',
            sdkLabel: 'SERVER_MULTIMODAL',
            icon: <Mic className="w-3 h-3 text-slate-500 dark:text-slate-400 shrink-0" />,
          }
        : isServerFallback
          ? {
              label: 'Server Cloud',
              sdkLabel: 'IN_CLOUD',
              icon: <Cloud className="w-3 h-3 text-slate-500 dark:text-slate-400 shrink-0" />,
            }
          : {
              label: 'Cloud',
              sdkLabel: 'IN_CLOUD',
              icon: <Cloud className="w-3 h-3 text-slate-500 dark:text-slate-400 shrink-0" />,
            };

  return (
    <span
      data-inference-source={config.sdkLabel}
      title={`Inference source: ${config.sdkLabel}${isServerFallback ? ' (Express server Gemini fallback)' : ''}`}
      className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap"
    >
      {config.icon}
      <span>
        {config.label} ({config.sdkLabel})
      </span>
      {displayModel && <span className="font-mono text-slate-600 dark:text-slate-300">· {displayModel}</span>}
      {typeof latencyMs === 'number' && latencyMs > 0 && (
        <span className="font-mono tabular-nums">· {latencyMs} ms</span>
      )}
    </span>
  );
}
