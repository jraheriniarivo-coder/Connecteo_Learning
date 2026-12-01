import React, { useMemo, useState } from 'react';
import type { ProgressRecord } from '../types';
import { APP_STRINGS, type AppLanguage } from '../lib/i18n';

interface ActivityChartProps {
  progressList: ProgressRecord[];
  targetDenominator: number;
  lang: AppLanguage;
}

const MONTH_NAMES_FR = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
const MONTH_NAMES_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const ActivityChart: React.FC<ActivityChartProps> = ({
  progressList,
  targetDenominator,
  lang,
}) => {
  const [monthsCount, setMonthsCount] = useState<3 | 6>(6);
  const t = APP_STRINGS[lang];

  const monthlyData = useMemo(() => {
    const now = new Date();
    const buckets: Array<{ key: string; label: string; count: number; pct: number }> = [];
    const safeDenom = Math.max(1, targetDenominator);

    for (let i = monthsCount - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const y = d.getFullYear();
      const m = d.getMonth();
      const key = `${y}-${String(m + 1).padStart(2, '0')}`;
      const label = lang === 'fr' ? MONTH_NAMES_FR[m] : MONTH_NAMES_EN[m];

      const count = progressList.filter((p) => {
        if (!p.completed || !p.completed_at) return false;
        const pd = new Date(p.completed_at);
        return pd.getFullYear() === y && pd.getMonth() === m;
      }).length;

      const pct = Math.min(100, Math.round((count / safeDenom) * 100));
      buckets.push({ key, label, count, pct });
    }

    return buckets;
  }, [progressList, targetDenominator, monthsCount, lang]);

  return (
    <section className="connecteo-panel p-5 flex flex-col justify-between">
      <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
        <div>
          <h2 className="text-[15px] font-bold text-[#172b36] tracking-tight">
            {t.learningActivity}
          </h2>
          <p className="text-xs text-[#71818a] mt-1">{t.activitySub}</p>
        </div>

        <select
          value={monthsCount}
          onChange={(e) => setMonthsCount(Number(e.target.value) === 3 ? 3 : 6)}
          aria-label="Période du graphique"
          className="h-8 px-2.5 rounded-lg border border-[#e5ecee] bg-white text-xs font-semibold text-[#172b36] focus:outline-none focus:border-[#00afa9] cursor-pointer"
        >
          <option value={6}>{t.last6Months}</option>
          <option value={3}>{t.last3Months}</option>
        </select>
      </div>

      <div className="h-[190px] flex gap-3">
        {/* Y-Axis */}
        <div className="w-8 pb-6 flex flex-col justify-between text-right text-[10px] text-[#9aa8ad] font-mono-tabular">
          <span>100%</span>
          <span>75%</span>
          <span>50%</span>
          <span>25%</span>
          <span>0%</span>
        </div>

        {/* Plot Area */}
        <div className="relative flex-1 min-w-0 flex flex-col">
          {/* Grid lines */}
          <div className="absolute inset-0 bottom-6 flex flex-col justify-between pointer-events-none">
            {[0, 1, 2, 3, 4].map((idx) => (
              <div key={idx} className="border-t border-dashed border-[#e9eff0] w-full" />
            ))}
          </div>

          {/* Bar pairs */}
          <div className="relative z-10 flex-1 mb-6 px-2 flex items-end justify-around gap-3">
            {monthlyData.map((b) => (
              <div
                key={b.key}
                className="group relative flex-1 max-w-[46px] h-full flex items-end gap-1.5"
                title={`${b.label} : ${b.count} validation(s) (${b.pct}%)`}
              >
                <div
                  className="w-1/2 rounded-t bg-[#00afa9] transition-all duration-300"
                  style={{ height: `${Math.max(3, b.pct)}%` }}
                />
                <div
                  className="w-1/2 rounded-t bg-[#d8efed]"
                  style={{ height: '85%' }}
                />
              </div>
            ))}
          </div>

          {/* X-Axis Labels */}
          <div className="h-6 flex items-center justify-around px-2 text-[10px] font-semibold text-[#94a2a8]">
            {monthlyData.map((b) => (
              <span key={b.key} className="truncate text-center">
                {b.label}
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="flex items-center gap-5 mt-3 pt-2 text-[11px] text-[#7b8c93] font-medium">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-[2px] bg-[#00afa9]" />
          <span>{t.completion}</span>
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-[2px] bg-[#d8efed]" />
          <span>{t.target} (85%)</span>
        </span>
      </div>
    </section>
  );
};
