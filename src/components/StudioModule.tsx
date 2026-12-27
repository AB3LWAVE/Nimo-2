import React, { useState } from 'react';
import {
  CheckSquare,
  FileText,
  Globe,
  Languages,
  Mic,
  Network,
  Volume2,
} from 'lucide-react';
import { DocsPanel, GroundedSearchPanel } from './studio/DocsAndSearchPanels';
import { LiveTranslatePanel, TranscribePanel } from './studio/AudioLivePanels';
import { DecisionsPanel, SmartMatchPanel } from './studio/EmbeddingsAndDecisionsPanels';
import { ElevenLabsPanel } from './studio/ElevenLabsPanel';

type StudioTabId = 'docs' | 'search' | 'transcribe' | 'translate' | 'voices' | 'match' | 'decide';

const STUDIO_TABS: Array<{
  id: StudioTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'docs', label: 'Docs & Files', icon: FileText },
  { id: 'search', label: 'Web Search', icon: Globe },
  { id: 'transcribe', label: 'Transcribe', icon: Mic },
  { id: 'translate', label: 'Live Translate', icon: Languages },
  { id: 'voices', label: 'Voices', icon: Volume2 },
  { id: 'match', label: 'Smart Match', icon: Network },
  { id: 'decide', label: 'Sort & Score', icon: CheckSquare },
];

export function StudioModule() {
  const [activeTab, setActiveTab] = useState<StudioTabId>('docs');

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#F6F7F9] dark:bg-[#111317]">
      <div className="shrink-0 px-4 sm:px-6 py-2.5 border-b border-slate-200 dark:border-[#242934] bg-white dark:bg-[#15181F] flex items-center gap-1.5 overflow-x-auto">
        {STUDIO_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 transition-colors border ${
                active
                  ? 'border-slate-900 dark:border-slate-200 bg-slate-900 dark:bg-slate-200 text-white dark:text-slate-900'
                  : 'border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1E232D] hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-6">
        {activeTab === 'docs' && <DocsPanel />}
        {activeTab === 'search' && <GroundedSearchPanel />}
        {activeTab === 'transcribe' && <TranscribePanel />}
        {activeTab === 'translate' && <LiveTranslatePanel />}
        {activeTab === 'voices' && <ElevenLabsPanel />}
        {activeTab === 'match' && <SmartMatchPanel />}
        {activeTab === 'decide' && <DecisionsPanel />}
      </div>
    </div>
  );
}
