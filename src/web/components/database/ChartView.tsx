import React, { useMemo, useState } from 'react';
import { BarChart3, Layers, PieChart, TrendingUp } from 'lucide-react';
import type {
  DatabaseChartType,
  DatabaseSchema,
  DatabaseView,
  NotionColor,
  PageRecord,
} from '../../types';
import { computeChartSeries } from '../../core/databaseEngine';
import { computeMultiSeriesChart } from '../../core/pivotEngine';

interface ChartViewProps {
  db: DatabaseSchema;
  view: DatabaseView;
  rows: PageRecord[];
  allPages: Record<string, PageRecord>;
  allDatabases: Record<string, DatabaseSchema>;
  readOnly?: boolean;
  onUpdateView: (patch: Partial<DatabaseView>) => void;
}

const CHART_FILL_HEX: Record<NotionColor, string> = {
  default: '#787774',
  gray: '#9B9A97',
  brown: '#9F6B53',
  orange: '#D9730D',
  yellow: '#CB912F',
  green: '#448361',
  blue: '#2383E2',
  purple: '#9065B0',
  pink: '#C14C8A',
  red: '#D44C47',
};

export const ChartView: React.FC<ChartViewProps> = ({
  db,
  view,
  rows,
  allPages,
  allDatabases,
  readOnly = false,
  onUpdateView,
}) => {
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const chartType: DatabaseChartType = view.chartType ?? 'bar';
  const groupableCols = useMemo(
    () =>
      db.columns.filter((c) =>
        ['status', 'select', 'multiSelect', 'checkbox', 'relation', 'date'].includes(c.type)
      ),
    [db.columns]
  );
  const numericCols = useMemo(
    () =>
      db.columns.filter(
        (c) => c.type === 'number' || c.type === 'formula' || c.type === 'rollup'
      ),
    [db.columns]
  );

  const groupCol =
    db.columns.find((c) => c.id === view.chartGroupByColumnId) ?? groupableCols[0];
  const seriesCol =
    db.columns.find((c) => c.id === view.chartSeriesColumnId) ??
    (chartType === 'stacked'
      ? groupableCols.find((c) => c.id !== groupCol?.id) ?? groupableCols[0]
      : undefined);
  const metricAgg = view.chartMetricAggregation ?? 'count';
  const metricCol =
    metricAgg === 'count'
      ? undefined
      : db.columns.find((c) => c.id === view.chartMetricColumnId) ?? numericCols[0];

  const series = useMemo(
    () =>
      computeChartSeries(
        rows,
        groupCol,
        metricCol,
        metricAgg,
        db.columns,
        allPages,
        allDatabases
      ),
    [rows, groupCol, metricCol, metricAgg, db.columns, allPages, allDatabases]
  );

  const multiSeries = useMemo(
    () =>
      seriesCol
        ? computeMultiSeriesChart(
            rows,
            groupCol,
            seriesCol,
            metricCol,
            metricAgg,
            db.columns,
            allPages,
            allDatabases
          )
        : null,
    [rows, groupCol, seriesCol, metricCol, metricAgg, db.columns, allPages, allDatabases]
  );

  const totalValue = useMemo(
    () => series.reduce((acc, s) => acc + Math.max(0, s.value), 0),
    [series]
  );
  const maxValue = useMemo(
    () => Math.max(1, ...series.map((s) => Math.max(0, s.value))),
    [series]
  );

  const activeDatum = series.find((s) => s.key === hoveredKey) ?? null;

  return (
    <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--background)] p-4">
      {/* Inline Chart Controls */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3 text-xs">
        <div className="flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--sidebar-bg)] p-0.5">
          {(
            [
              ['bar', 'Bar', <BarChart3 key="bar" className="h-3.5 w-3.5" />],
              ['stacked', 'Stacked', <Layers key="stacked" className="h-3.5 w-3.5" />],
              ['donut', 'Donut', <PieChart key="donut" className="h-3.5 w-3.5" />],
              ['line', 'Line', <TrendingUp key="line" className="h-3.5 w-3.5" />],
            ] as const
          ).map(([type, label, icon]) => (
            <button
              key={type}
              type="button"
              disabled={readOnly}
              onClick={() => onUpdateView({ chartType: type })}
              className={`inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                chartType === type
                  ? 'bg-[var(--background)] text-[var(--foreground)] shadow-xs'
                  : 'text-[var(--muted-foreground)] hover:text-[var(--foreground)]'
              }`}
            >
              {icon}
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[var(--muted-foreground)]">
            <span>Group by</span>
            <select
              aria-label="Chart group property"
              disabled={readOnly}
              value={groupCol?.id ?? ''}
              onChange={(e) => onUpdateView({ chartGroupByColumnId: e.target.value })}
              className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
            >
              {groupableCols.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>

          {(chartType === 'stacked' || chartType === 'line') && groupableCols.length > 1 && (
            <label className="inline-flex items-center gap-1.5 text-[var(--muted-foreground)]">
              <span>Split by</span>
              <select
                aria-label="Chart series split property"
                disabled={readOnly}
                value={view.chartSeriesColumnId ?? (chartType === 'stacked' ? seriesCol?.id ?? '' : '')}
                onChange={(e) =>
                  onUpdateView({ chartSeriesColumnId: e.target.value || undefined })
                }
                className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
              >
                {chartType === 'line' && <option value="">None (Single line)</option>}
                {groupableCols.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="inline-flex items-center gap-1.5 text-[var(--muted-foreground)]">
            <span>Metric</span>
            <select
              aria-label="Chart metric aggregation"
              disabled={readOnly}
              value={metricAgg}
              onChange={(e) =>
                onUpdateView({
                  chartMetricAggregation: e.target.value as 'count' | 'sum' | 'avg',
                  chartMetricColumnId: view.chartMetricColumnId ?? numericCols[0]?.id,
                })
              }
              className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
            >
              <option value="count">Count items</option>
              {numericCols.length > 0 && <option value="sum">Sum of</option>}
              {numericCols.length > 0 && <option value="avg">Average of</option>}
            </select>
          </label>

          {metricAgg !== 'count' && numericCols.length > 0 && (
            <select
              aria-label="Chart metric property"
              disabled={readOnly}
              value={metricCol?.id ?? numericCols[0]?.id ?? ''}
              onChange={(e) => onUpdateView({ chartMetricColumnId: e.target.value })}
              className="rounded border border-[var(--border)] bg-[var(--background)] px-2 py-1 text-xs text-[var(--foreground)] focus:outline-none"
            >
              {numericCols.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {series.length === 0 ? (
        <div className="py-12 text-center text-sm text-[var(--muted-foreground)]">
          No data to chart for the current filter.
        </div>
      ) : (
        <div className="space-y-4">
          {/* BAR CHART */}
          {chartType === 'bar' && (() => {
            const width = Math.max(460, series.length * 88);
            const height = 240;
            const padLeft = 42;
            const padRight = 20;
            const padTop = 26;
            const padBottom = 42;
            const plotW = width - padLeft - padRight;
            const plotH = height - padTop - padBottom;
            const slotW = plotW / series.length;
            const barW = Math.min(54, Math.max(22, slotW * 0.56));

            return (
              <div className="overflow-x-auto">
                <svg
                  role="img"
                  aria-label={`${db.title} bar chart`}
                  viewBox={`0 0 ${width} ${height}`}
                  className="mx-auto h-[240px] w-full max-w-[760px]"
                >
                  {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                    const y = padTop + plotH * (1 - t);
                    const tickVal = Math.round(maxValue * t * 10) / 10;
                    return (
                      <g key={t}>
                        <line
                          x1={padLeft}
                          y1={y}
                          x2={width - padRight}
                          y2={y}
                          stroke="currentColor"
                          strokeOpacity={0.1}
                          strokeDasharray={t === 0 ? undefined : '3 3'}
                        />
                        <text
                          x={padLeft - 8}
                          y={y + 3.5}
                          textAnchor="end"
                          fontSize="10"
                          fill="currentColor"
                          opacity={0.55}
                          className="font-mono"
                        >
                          {tickVal}
                        </text>
                      </g>
                    );
                  })}

                  {series.map((d, idx) => {
                    const barH = Math.max(2, (Math.max(0, d.value) / maxValue) * plotH);
                    const x = padLeft + idx * slotW + (slotW - barW) / 2;
                    const y = padTop + plotH - barH;
                    const fill = CHART_FILL_HEX[d.color] ?? CHART_FILL_HEX.blue;
                    const isHover = hoveredKey === d.key;

                    return (
                      <g
                        key={d.key}
                        onMouseEnter={() => setHoveredKey(d.key)}
                        onMouseLeave={() => setHoveredKey(null)}
                        className="cursor-pointer"
                      >
                        <rect
                          x={x}
                          y={y}
                          width={barW}
                          height={barH}
                          rx={5}
                          fill={fill}
                          fillOpacity={isHover ? 1 : 0.86}
                        />
                        <text
                          x={x + barW / 2}
                          y={y - 6}
                          textAnchor="middle"
                          fontSize="11"
                          fontWeight="600"
                          fill="currentColor"
                          className="font-mono"
                        >
                          {d.value}
                        </text>
                        <text
                          x={x + barW / 2}
                          y={height - 16}
                          textAnchor="middle"
                          fontSize="11"
                          fill="currentColor"
                          opacity={0.8}
                        >
                          {d.label.length > 13 ? `${d.label.slice(0, 12)}…` : d.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            );
          })()}

          {/* MULTI-SERIES STACKED BAR CHART */}
          {chartType === 'stacked' && multiSeries && (() => {
            const width = Math.max(460, multiSeries.buckets.length * 96);
            const height = 250;
            const padLeft = 42;
            const padRight = 20;
            const padTop = 26;
            const padBottom = 42;
            const plotW = width - padLeft - padRight;
            const plotH = height - padTop - padBottom;
            const slotW = plotW / Math.max(1, multiSeries.buckets.length);
            const barW = Math.min(56, Math.max(24, slotW * 0.56));

            return (
              <div className="space-y-3">
                <div className="overflow-x-auto">
                  <svg
                    role="img"
                    aria-label={`${db.title} stacked bar chart`}
                    viewBox={`0 0 ${width} ${height}`}
                    className="mx-auto h-[250px] w-full max-w-[780px]"
                  >
                    {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                      const y = padTop + plotH * (1 - t);
                      const tickVal = Math.round(multiSeries.maxTotal * t * 10) / 10;
                      return (
                        <g key={t}>
                          <line
                            x1={padLeft}
                            y1={y}
                            x2={width - padRight}
                            y2={y}
                            stroke="currentColor"
                            strokeOpacity={0.1}
                            strokeDasharray={t === 0 ? undefined : '3 3'}
                          />
                          <text
                            x={padLeft - 8}
                            y={y + 3.5}
                            textAnchor="end"
                            fontSize="10"
                            fill="currentColor"
                            opacity={0.55}
                            className="font-mono"
                          >
                            {tickVal}
                          </text>
                        </g>
                      );
                    })}

                    {multiSeries.buckets.map((bucket, idx) => {
                      const x = padLeft + idx * slotW + (slotW - barW) / 2;
                      let cursorY = padTop + plotH;

                      return (
                        <g key={bucket.groupLabel}>
                          {multiSeries.series.map((s) => {
                            const val = Math.max(0, bucket.values[s.key] ?? 0);
                            if (val <= 0) return null;
                            const segH = Math.max(2, (val / multiSeries.maxTotal) * plotH);
                            cursorY -= segH;
                            const fill = CHART_FILL_HEX[s.color] ?? CHART_FILL_HEX.blue;
                            const isHover = hoveredKey === s.key;
                            return (
                              <rect
                                key={`${bucket.groupLabel}-${s.key}`}
                                x={x}
                                y={cursorY}
                                width={barW}
                                height={segH}
                                rx={2}
                                fill={fill}
                                fillOpacity={hoveredKey && !isHover ? 0.35 : 0.9}
                                onMouseEnter={() => setHoveredKey(s.key)}
                                onMouseLeave={() => setHoveredKey(null)}
                                className="cursor-pointer transition-opacity"
                              >
                                <title>{`${bucket.groupLabel} · ${s.label}: ${val}`}</title>
                              </rect>
                            );
                          })}
                          <text
                            x={x + barW / 2}
                            y={Math.max(padTop - 4, cursorY - 6)}
                            textAnchor="middle"
                            fontSize="11"
                            fontWeight="600"
                            fill="currentColor"
                            className="font-mono"
                          >
                            {bucket.total}
                          </text>
                          <text
                            x={x + barW / 2}
                            y={height - 16}
                            textAnchor="middle"
                            fontSize="11"
                            fill="currentColor"
                            opacity={0.8}
                          >
                            {bucket.groupLabel.length > 13
                              ? `${bucket.groupLabel.slice(0, 12)}…`
                              : bucket.groupLabel}
                          </text>
                        </g>
                      );
                    })}
                  </svg>
                </div>

                {/* Multi-Series Legend */}
                <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
                  {multiSeries.series.map((s) => (
                    <button
                      key={`stack-leg-${s.key}`}
                      type="button"
                      onMouseEnter={() => setHoveredKey(s.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 transition-colors ${
                        hoveredKey === s.key ? 'bg-[var(--surface-hover)] font-medium' : ''
                      }`}
                    >
                      <span
                        className="h-2.5 w-2.5 rounded-sm"
                        style={{ backgroundColor: CHART_FILL_HEX[s.color] }}
                      />
                      <span className="text-[var(--foreground)]">{s.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            );
          })()}

          {/* DONUT CHART */}
          {chartType === 'donut' && (() => {
            const radius = 74;
            const strokeWidth = 28;
            const circumference = 2 * Math.PI * radius;
            let cumulative = 0;

            return (
              <div className="flex flex-col items-center justify-center gap-6 sm:flex-row">
                <svg
                  role="img"
                  aria-label={`${db.title} donut chart`}
                  viewBox="0 0 220 220"
                  className="h-[210px] w-[210px] shrink-0"
                >
                  <circle
                    cx="110"
                    cy="110"
                    r={radius}
                    fill="none"
                    stroke="currentColor"
                    strokeOpacity={0.08}
                    strokeWidth={strokeWidth}
                  />
                  {series.map((d) => {
                    const fraction = totalValue > 0 ? Math.max(0, d.value) / totalValue : 0;
                    const dashLen = fraction * circumference;
                    const dashOffset = -cumulative * circumference;
                    cumulative += fraction;
                    const fill = CHART_FILL_HEX[d.color] ?? CHART_FILL_HEX.blue;
                    const isHover = hoveredKey === d.key;

                    return (
                      <circle
                        key={d.key}
                        cx="110"
                        cy="110"
                        r={radius}
                        fill="none"
                        stroke={fill}
                        strokeWidth={isHover ? strokeWidth + 4 : strokeWidth}
                        strokeDasharray={`${Math.max(0, dashLen - 1.5)} ${circumference}`}
                        strokeDashoffset={dashOffset}
                        transform="rotate(-90 110 110)"
                        onMouseEnter={() => setHoveredKey(d.key)}
                        onMouseLeave={() => setHoveredKey(null)}
                        className="cursor-pointer transition-all"
                      />
                    );
                  })}
                  <text
                    x="110"
                    y="106"
                    textAnchor="middle"
                    fontSize="22"
                    fontWeight="700"
                    fill="currentColor"
                    className="font-mono"
                  >
                    {activeDatum ? activeDatum.value : Math.round(totalValue * 100) / 100}
                  </text>
                  <text
                    x="110"
                    y="124"
                    textAnchor="middle"
                    fontSize="10.5"
                    fill="currentColor"
                    opacity={0.65}
                  >
                    {activeDatum
                      ? activeDatum.label.slice(0, 14)
                      : metricAgg === 'count'
                      ? 'Total items'
                      : `Total ${metricCol?.name ?? ''}`}
                  </text>
                </svg>

                <div className="min-w-[180px] space-y-1.5 text-xs">
                  {series.map((d) => {
                    const pct = totalValue > 0 ? Math.round((d.value / totalValue) * 100) : 0;
                    return (
                      <div
                        key={`leg-${d.key}`}
                        onMouseEnter={() => setHoveredKey(d.key)}
                        onMouseLeave={() => setHoveredKey(null)}
                        className={`flex items-center justify-between gap-4 rounded px-2 py-1 transition-colors ${
                          hoveredKey === d.key ? 'bg-[var(--surface-hover)]' : ''
                        }`}
                      >
                        <span className="flex items-center gap-2 text-[var(--foreground)]">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: CHART_FILL_HEX[d.color] }}
                          />
                          <span>{d.label}</span>
                        </span>
                        <span className="font-mono tabular-nums text-[var(--muted-foreground)]">
                          {d.value} ({pct}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* LINE CHART (Single or Multi-Series) */}
          {chartType === 'line' && (() => {
            const useMultiLine = Boolean(view.chartSeriesColumnId && multiSeries && multiSeries.series.length > 0);
            const bucketCount = useMultiLine ? multiSeries!.buckets.length : series.length;
            const yMax = useMultiLine ? multiSeries!.maxSingleSeriesValue : maxValue;
            const width = Math.max(460, bucketCount * 90);
            const height = 240;
            const padLeft = 42;
            const padRight = 28;
            const padTop = 26;
            const padBottom = 42;
            const plotW = width - padLeft - padRight;
            const plotH = height - padTop - padBottom;

            if (useMultiLine && multiSeries) {
              return (
                <div className="space-y-3">
                  <div className="overflow-x-auto">
                    <svg
                      role="img"
                      aria-label={`${db.title} multi-series line chart`}
                      viewBox={`0 0 ${width} ${height}`}
                      className="mx-auto h-[240px] w-full max-w-[780px]"
                    >
                      {[0, 0.5, 1].map((t) => {
                        const y = padTop + plotH * (1 - t);
                        return (
                          <g key={t}>
                            <line
                              x1={padLeft}
                              y1={y}
                              x2={width - padRight}
                              y2={y}
                              stroke="currentColor"
                              strokeOpacity={0.1}
                              strokeDasharray={t === 0 ? undefined : '3 3'}
                            />
                            <text
                              x={padLeft - 8}
                              y={y + 3.5}
                              textAnchor="end"
                              fontSize="10"
                              fill="currentColor"
                              opacity={0.55}
                              className="font-mono"
                            >
                              {Math.round(yMax * t * 10) / 10}
                            </text>
                          </g>
                        );
                      })}

                      {multiSeries.series.map((s) => {
                        const stroke = CHART_FILL_HEX[s.color] ?? CHART_FILL_HEX.blue;
                        const pts = multiSeries.buckets.map((b, idx) => {
                          const x =
                            multiSeries.buckets.length === 1
                              ? padLeft + plotW / 2
                              : padLeft + (idx / (multiSeries.buckets.length - 1)) * plotW;
                          const val = Math.max(0, b.values[s.key] ?? 0);
                          const y = padTop + plotH - (val / yMax) * plotH;
                          return { x, y, val, label: b.groupLabel };
                        });
                        const dimmed = hoveredKey && hoveredKey !== s.key;
                        return (
                          <g
                            key={`ml-${s.key}`}
                            opacity={dimmed ? 0.25 : 1}
                            onMouseEnter={() => setHoveredKey(s.key)}
                            onMouseLeave={() => setHoveredKey(null)}
                            className="cursor-pointer transition-opacity"
                          >
                            <polyline
                              fill="none"
                              stroke={stroke}
                              strokeWidth={hoveredKey === s.key ? 3 : 2.2}
                              strokeLinejoin="round"
                              strokeLinecap="round"
                              points={pts.map((p) => `${p.x},${p.y}`).join(' ')}
                            />
                            {pts.map((p) => (
                              <circle
                                key={`${s.key}-${p.label}`}
                                cx={p.x}
                                cy={p.y}
                                r={hoveredKey === s.key ? 5 : 3.5}
                                fill={stroke}
                                stroke="var(--background)"
                                strokeWidth={1.5}
                              >
                                <title>{`${s.label} · ${p.label}: ${p.val}`}</title>
                              </circle>
                            ))}
                          </g>
                        );
                      })}

                      {multiSeries.buckets.map((b, idx) => {
                        const x =
                          multiSeries.buckets.length === 1
                            ? padLeft + plotW / 2
                            : padLeft + (idx / (multiSeries.buckets.length - 1)) * plotW;
                        return (
                          <text
                            key={`xl-${b.groupLabel}`}
                            x={x}
                            y={height - 16}
                            textAnchor="middle"
                            fontSize="11"
                            fill="currentColor"
                            opacity={0.8}
                          >
                            {b.groupLabel.length > 13
                              ? `${b.groupLabel.slice(0, 12)}…`
                              : b.groupLabel}
                          </text>
                        );
                      })}
                    </svg>
                  </div>
                  <div className="flex flex-wrap items-center justify-center gap-3 text-xs">
                    {multiSeries.series.map((s) => (
                      <button
                        key={`ml-leg-${s.key}`}
                        type="button"
                        onMouseEnter={() => setHoveredKey(s.key)}
                        onMouseLeave={() => setHoveredKey(null)}
                        className="inline-flex items-center gap-1.5 rounded px-2 py-0.5 hover:bg-[var(--surface-hover)]"
                      >
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: CHART_FILL_HEX[s.color] }}
                        />
                        <span className="text-[var(--foreground)]">{s.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              );
            }

            const points = series.map((d, idx) => {
              const x =
                series.length === 1
                  ? padLeft + plotW / 2
                  : padLeft + (idx / (series.length - 1)) * plotW;
              const y = padTop + plotH - (Math.max(0, d.value) / maxValue) * plotH;
              return { ...d, x, y };
            });

            const polylineStr = points.map((p) => `${p.x},${p.y}`).join(' ');

            return (
              <div className="overflow-x-auto">
                <svg
                  role="img"
                  aria-label={`${db.title} line chart`}
                  viewBox={`0 0 ${width} ${height}`}
                  className="mx-auto h-[240px] w-full max-w-[760px]"
                >
                  {[0, 0.5, 1].map((t) => {
                    const y = padTop + plotH * (1 - t);
                    return (
                      <g key={t}>
                        <line
                          x1={padLeft}
                          y1={y}
                          x2={width - padRight}
                          y2={y}
                          stroke="currentColor"
                          strokeOpacity={0.1}
                          strokeDasharray={t === 0 ? undefined : '3 3'}
                        />
                        <text
                          x={padLeft - 8}
                          y={y + 3.5}
                          textAnchor="end"
                          fontSize="10"
                          fill="currentColor"
                          opacity={0.55}
                          className="font-mono"
                        >
                          {Math.round(maxValue * t * 10) / 10}
                        </text>
                      </g>
                    );
                  })}

                  <polyline
                    fill="none"
                    stroke="#2383E2"
                    strokeWidth={2.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={polylineStr}
                  />

                  {points.map((p) => (
                    <g
                      key={p.key}
                      onMouseEnter={() => setHoveredKey(p.key)}
                      onMouseLeave={() => setHoveredKey(null)}
                      className="cursor-pointer"
                    >
                      <circle
                        cx={p.x}
                        cy={p.y}
                        r={hoveredKey === p.key ? 6 : 4.5}
                        fill={CHART_FILL_HEX[p.color] ?? '#2383E2'}
                        stroke="var(--background)"
                        strokeWidth={2}
                      />
                      <text
                        x={p.x}
                        y={p.y - 10}
                        textAnchor="middle"
                        fontSize="11"
                        fontWeight="600"
                        fill="currentColor"
                        className="font-mono"
                      >
                        {p.value}
                      </text>
                      <text
                        x={p.x}
                        y={height - 16}
                        textAnchor="middle"
                        fontSize="11"
                        fill="currentColor"
                        opacity={0.8}
                      >
                        {p.label.length > 13 ? `${p.label.slice(0, 12)}…` : p.label}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
            );
          })()}

          {/* Compact Footer Summary */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)]/60 pt-2.5 text-[11.5px] text-[var(--muted-foreground)]">
            <span>
              {rows.length} item{rows.length === 1 ? '' : 's'} grouped by{' '}
              <strong className="font-medium text-[var(--foreground)]">
                {groupCol?.name ?? 'All'}
              </strong>
            </span>
            <span className="font-mono tabular-nums">
              {metricAgg === 'count'
                ? `Total: ${totalValue}`
                : `${metricAgg.toUpperCase()}(${metricCol?.name ?? ''}) · Total: ${
                    Math.round(totalValue * 100) / 100
                  }`}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
