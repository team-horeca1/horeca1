'use client';

import { RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';

interface RefreshButtonProps {
  onClick: () => void;
  refreshing: boolean;
  updatedAt: Date | null;
  className?: string;
}

/** Manual refresh with a "Updated hh:mm:ss" stamp. Pairs with useAutoRefresh. */
export function RefreshButton({ onClick, refreshing, updatedAt, className }: RefreshButtonProps) {
  return (
    <div className={cn('flex items-center gap-2 shrink-0', className)}>
      {updatedAt && (
        <span className="hidden sm:inline text-[11px] text-[#9CA3AF] tabular-nums">
          Updated {updatedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </span>
      )}
      <button
        type="button"
        onClick={onClick}
        disabled={refreshing}
        title="Refresh orders"
        className="h-[40px] px-3 rounded-[10px] bg-white border border-[#EEEEEE] text-[#7C7C7C] hover:bg-[#F5F5F5] flex items-center gap-1.5 text-[12px] font-semibold shadow-sm disabled:opacity-60"
      >
        <RefreshCw size={14} className={refreshing ? 'animate-spin' : undefined} />
        Refresh
      </button>
    </div>
  );
}
