'use client';

import React, { useState } from 'react';
import { BookOpen, FileText, Clock, DollarSign, Zap } from 'lucide-react';
import { MessageMetrics, formatTime, formatNumber, formatProcessingTime } from '@/lib/metrics-calculator';
import { deferredComponent } from '@/lib/deferred-component';
import type { TimeSavedBreakdownDialog as TimeSavedBreakdownDialogType } from './time-saved-breakdown-dialog';

const TimeSavedBreakdownDialog = deferredComponent<React.ComponentProps<typeof TimeSavedBreakdownDialogType>>(() =>
  import('./time-saved-breakdown-dialog').then((m) => m.TimeSavedBreakdownDialog)
);

interface MetricsPillsProps {
  metrics: MessageMetrics;
}

export function MetricsPills({ metrics }: MetricsPillsProps) {
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [everOpened, setEverOpened] = useState(false);

  const openBreakdown = () => {
    setEverOpened(true);
    setShowBreakdown(true);
  };

  if (metrics.timeSavedMinutes === 0) {
    return null;
  }


  return (
    <>
      <div className="flex flex-nowrap overflow-x-auto scrollbar-hide items-center gap-2 sm:gap-2.5 px-2 py-2 sm:py-2.5 -mx-2 sm:mx-0">
        {/* Processing Time */}
        {metrics.processingTimeMs > 0 && (
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] sm:text-xs rounded-lg border border-border bg-card text-muted-foreground font-medium whitespace-nowrap shadow-sm">
            <Zap className="w-3 h-3" />
            <span>{formatProcessingTime(metrics.processingTimeMs)}</span>
          </div>
        )}

        {/* Sources Read */}
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] sm:text-xs rounded-lg border border-border bg-card text-muted-foreground font-medium whitespace-nowrap shadow-sm">
          <BookOpen className="w-3 h-3" />
          <span>{formatNumber(metrics.sourcesAnalyzed)} sources</span>
        </div>

        {/* Words Read */}
        <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] sm:text-xs rounded-lg border border-border bg-card text-muted-foreground font-medium whitespace-nowrap shadow-sm">
          <FileText className="w-3 h-3" />
          <span>{formatNumber(metrics.wordsProcessed)} words</span>
        </div>

        {/* Time Saved - Clickable - Orange */}
        <button
          onClick={openBreakdown}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] sm:text-xs rounded-lg border border-primary/30 bg-primary/10 text-primary hover:bg-primary/15 font-medium transition-all whitespace-nowrap shadow-sm"
          title="Click to see breakdown"
        >
          <Clock className="w-3 h-3" />
          <span>{formatTime(metrics.timeSavedMinutes)} saved</span>
        </button>

        {/* Cost Saved - Clickable - Green */}
        <button
          onClick={openBreakdown}
          className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] sm:text-xs rounded-lg border border-primary/30 bg-primary/10 text-primary hover:bg-primary/15 font-medium transition-all whitespace-nowrap shadow-sm"
          title="Click to see breakdown"
        >
          <DollarSign className="w-3 h-3" />
          <span>{metrics.moneySaved.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 })} saved</span>
        </button>
      </div>

      {/* Breakdown Dialog */}
      {everOpened && (
        <TimeSavedBreakdownDialog
          metrics={metrics}
          open={showBreakdown}
          onOpenChange={setShowBreakdown}
        />
      )}
    </>
  );
}
