import { cn } from '@/lib/utils';

/** "Round off  +₹0.01" row for bill summaries, shown only when the total was rounded. */
export function RoundOffLine({
  amount,
  size = 'md',
  className,
}: {
  amount: number;
  size?: 'md' | 'lg';
  className?: string;
}) {
  const text = size === 'lg' ? 'text-[15px]' : 'text-[14px]';
  const sign = amount < 0 ? '−' : '+';
  return (
    <div className="flex justify-between items-center">
      <span className={cn(text, 'text-[#4C4F4D] font-medium')}>Round off</span>
      <span className={cn(text, 'font-bold text-[#181725]', className)}>
        {sign}₹{Math.abs(amount).toFixed(2)}
      </span>
    </div>
  );
}
