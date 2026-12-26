import React from 'react';
import { AlertTriangle, Cpu, WifiOff } from 'lucide-react';
import {
  PROVIDER_KIND_META,
  resolveActiveProvider,
} from '../services/providerGateway';
import type {
  AiModuleId,
  AiPreferences,
  ProviderConfig,
} from '../types';

interface ProviderSelectorBarProps {
  module: AiModuleId;
  providers: ProviderConfig[];
  preferences: AiPreferences;
  selectedProviderId: string | null;
  selectedModel: string | null;
  onSelectProvider: (providerId: string | null) => void;
  onSelectModel: (model: string | null) => void;
  onOpenApiSettings?: () => void;
  activeNotice?: string | null;
  onDismissNotice?: () => void;
}

export function ProviderSelectorBar({
  module,
  providers,
  preferences,
  selectedProviderId,
  selectedModel,
  onSelectProvider,
  onSelectModel,
  onOpenApiSettings,
  activeNotice,
  onDismissNotice,
}: ProviderSelectorBarProps) {
  const activeProvider = resolveActiveProvider(module, selectedProviderId);
  const enabledProviders = providers.filter((p) => p.enabled);
  const modelOptions =
    activeProvider.availableModels && activeProvider.availableModels.length > 0
      ? activeProvider.availableModels
      : PROVIDER_KIND_META[activeProvider.kind].defaultModels;

  const currentModelValue = selectedModel || activeProvider.model;
  const hasCurrentInList = modelOptions.some((m) => m.id === currentModelValue);

  return (
    <div className="shrink-0 border-b border-slate-200 dark:border-[#262B35] bg-white/80 dark:bg-[#15181F]/90 px-3 sm:px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <div className="flex items-center gap-1.5 text-slate-500 dark:text-slate-400">
          {preferences.offlineMode ? (
            <WifiOff className="w-3.5 h-3.5 text-amber-500 shrink-0" />
          ) : (
            <Cpu className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          )}
          <span className="hidden sm:inline whitespace-nowrap">Provider:</span>
        </div>

        <select
          aria-label={`Select AI provider for ${module}`}
          value={selectedProviderId ?? activeProvider.id}
          onChange={(e) => {
            onSelectProvider(e.target.value);
            onSelectModel(null);
          }}
          className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#1C2029] text-slate-800 dark:text-slate-100 text-xs font-medium focus:outline-none focus:ring-1 focus:ring-slate-400"
        >
          {enabledProviders.map((p) => (
            <option
              key={p.id}
              value={p.id}
              disabled={preferences.offlineMode && p.kind !== 'ollama' && p.id !== 'gemini-default'}
            >
              {p.name}
              {p.connectionStatus === 'connected'
                ? ' (Connected)'
                : p.connectionStatus === 'error'
                  ? ' (Error)'
                  : ''}
            </option>
          ))}
        </select>

        {modelOptions.length > 0 ? (
          <select
            aria-label={`Select model for ${module}`}
            value={currentModelValue}
            onChange={(e) => onSelectModel(e.target.value)}
            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#1C2029] text-slate-800 dark:text-slate-100 text-xs font-mono max-w-[220px] truncate focus:outline-none focus:ring-1 focus:ring-slate-400"
          >
            {!hasCurrentInList && currentModelValue && (
              <option value={currentModelValue}>{currentModelValue}</option>
            )}
            {modelOptions.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            aria-label={`Model identifier for ${module}`}
            value={currentModelValue}
            onChange={(e) => onSelectModel(e.target.value)}
            placeholder="Model ID"
            className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-[#2E3440] bg-white dark:bg-[#1C2029] text-slate-800 dark:text-slate-100 text-xs font-mono w-40 focus:outline-none focus:ring-1 focus:ring-slate-400"
          />
        )}

        {onOpenApiSettings && (
          <button
            type="button"
            onClick={onOpenApiSettings}
            className="text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 underline whitespace-nowrap"
          >
            Manage APIs
          </button>
        )}
      </div>

      {activeNotice && (
        <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate max-w-md">{activeNotice}</span>
          {onDismissNotice && (
            <button type="button" onClick={onDismissNotice} className="underline shrink-0">
              Dismiss
            </button>
          )}
        </div>
      )}
    </div>
  );
}
