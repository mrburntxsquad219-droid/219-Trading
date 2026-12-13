import React, { useMemo, useState } from 'react';
import { Task, TaskStatus, TASK_STATUS_META } from '../types';

type ChartMode = 'status' | 'timeline' | 'assignee';

interface TerminalChartProps {
  tasks: Task[];
  projectName: string;
  projectDeadline?: string;
}

export const TerminalChart: React.FC<TerminalChartProps> = ({
  tasks,
  projectName,
  projectDeadline,
}) => {
  const [mode, setMode] = useState<ChartMode>('status');
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const activeTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'archived'),
    [tasks]
  );

  const statusSeries = useMemo(() => {
    const order: TaskStatus[] = ['todo', 'in_progress', 'in_review', 'done'];
    const colors: Record<string, string> = {
      todo: '#64748B',
      in_progress: '#3B82F6',
      in_review: '#F59E0B',
      done: '#10B981',
    };
    return order.map((st) => ({
      key: st,
      label: TASK_STATUS_META[st].label,
      count: activeTasks.filter((t) => t.status === st).length,
      color: colors[st],
    }));
  }, [activeTasks]);

  const assigneeSeries = useMemo(() => {
    const map = new Map<string, { label: string; open: number; done: number }>();
    activeTasks.forEach((t) => {
      const existing = map.get(t.assigneeId) ?? {
        label: t.assigneeName,
        open: 0,
        done: 0,
      };
      if (t.status === 'done') existing.done += 1;
      else existing.open += 1;
      map.set(t.assigneeId, existing);
    });
    return Array.from(map.entries())
      .map(([key, val]) => ({
        key,
        label: val.label,
        open: val.open,
        done: val.done,
        total: val.open + val.done,
      }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);
  }, [activeTasks]);

  const timelineSeries = useMemo(() => {
    const map = new Map<string, { total: number; done: number }>();
    activeTasks.forEach((t) => {
      const dateKey = t.dueDate || 'Unscheduled';
      const entry = map.get(dateKey) ?? { total: 0, done: 0 };
      entry.total += 1;
      if (t.status === 'done') entry.done += 1;
      map.set(dateKey, entry);
    });
    const entries = Array.from(map.entries()).sort((a, b) => {
      if (a[0] === 'Unscheduled') return 1;
      if (b[0] === 'Unscheduled') return -1;
      return a[0].localeCompare(b[0]);
    });
    let cumulative = 0;
    return entries.map(([dateKey, val]) => {
      cumulative += val.total;
      return {
        key: dateKey,
        label: dateKey,
        count: val.total,
        done: val.done,
        cumulative,
      };
    });
  }, [activeTasks]);

  const maxStatus = Math.max(1, ...statusSeries.map((s) => s.count));
  const maxAssignee = Math.max(1, ...assigneeSeries.map((s) => s.total));
  const maxTimeline = Math.max(1, ...timelineSeries.map((s) => s.cumulative));

  const completionPct =
    activeTasks.length === 0
      ? 0
      : Math.round(
          (activeTasks.filter((t) => t.status === 'done').length / activeTasks.length) * 100
        );

  return (
    <div className="bg-white dark:bg-[#11161F] border border-slate-200 dark:border-[#232B38] rounded-md overflow-hidden">
      <div className="px-4 py-2 border-b border-slate-200 dark:border-[#232B38] flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-[#151B26]">
        <div className="flex items-center gap-3 min-w-0">
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {projectName}
          </span>
          <span aria-hidden="true" className="text-slate-400 dark:text-slate-600 text-xs">
            /
          </span>
          <span className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
            {completionPct}% Complete
          </span>
          {projectDeadline && (
            <>
              <span aria-hidden="true" className="text-slate-400 dark:text-slate-600 text-xs">
                ·
              </span>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                Target {projectDeadline}
              </span>
            </>
          )}
        </div>

        <div className="inline-flex items-center p-0.5 bg-slate-200/70 dark:bg-[#0D1117] border border-slate-200 dark:border-[#232B38] rounded">
          {(
            [
              { id: 'status', label: 'Workflow' },
              { id: 'timeline', label: 'Due Curve' },
              { id: 'assignee', label: 'Workload' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setMode(item.id)}
              className={`px-2.5 py-1 text-[11px] font-medium rounded-xs transition-colors whitespace-nowrap ${
                mode === item.id
                  ? 'bg-white dark:bg-[#1E2634] text-slate-900 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4">
        {activeTasks.length === 0 ? (
          <div className="h-36 flex items-center justify-center border border-dashed border-slate-200 dark:border-[#232B38] rounded text-xs text-slate-500 dark:text-slate-400">
            Create tasks to plot live workflow distribution and due curves.
          </div>
        ) : mode === 'status' ? (
          <div className="h-40 flex flex-col justify-between">
            <svg
              viewBox="0 0 640 120"
              className="w-full h-28 overflow-visible"
              role="img"
              aria-label="Workflow status distribution chart"
            >
              {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                const y = 10 + (1 - ratio) * 90;
                return (
                  <line
                    key={ratio}
                    x1={0}
                    x2={640}
                    y1={y}
                    y2={y}
                    className="stroke-slate-200 dark:stroke-[#1E2634]"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                );
              })}

              {statusSeries.map((bar, idx) => {
                const colWidth = 640 / statusSeries.length;
                const barWidth = 76;
                const x = idx * colWidth + (colWidth - barWidth) / 2;
                const barHeight = Math.max(bar.count > 0 ? 6 : 2, (bar.count / maxStatus) * 86);
                const y = 100 - barHeight;
                const isHovered = hoveredKey === bar.key;

                return (
                  <g
                    key={bar.key}
                    onMouseEnter={() => setHoveredKey(bar.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                    className="cursor-default"
                  >
                    <rect
                      x={x}
                      y={y}
                      width={barWidth}
                      height={barHeight}
                      rx={2}
                      fill={bar.color}
                      fillOpacity={isHovered ? 1 : 0.85}
                    />
                    <text
                      x={x + barWidth / 2}
                      y={y - 6}
                      textAnchor="middle"
                      className="fill-slate-700 dark:fill-slate-200 text-[11px] font-mono"
                    >
                      {bar.count}
                    </text>
                  </g>
                );
              })}
            </svg>

            <div className="grid grid-cols-4 gap-2 pt-1 border-t border-slate-100 dark:border-[#1E2634]">
              {statusSeries.map((bar) => (
                <div key={bar.key} className="text-center">
                  <span className="text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {bar.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : mode === 'timeline' ? (
          <div className="h-40 flex flex-col justify-between">
            <svg
              viewBox="0 0 640 120"
              className="w-full h-28 overflow-visible"
              role="img"
              aria-label="Cumulative task due curve"
            >
              {[0, 0.33, 0.66, 1].map((ratio) => {
                const y = 10 + (1 - ratio) * 90;
                return (
                  <line
                    key={ratio}
                    x1={0}
                    x2={640}
                    y1={y}
                    y2={y}
                    className="stroke-slate-200 dark:stroke-[#1E2634]"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                );
              })}

              {timelineSeries.length > 1 && (
                <polyline
                  fill="none"
                  stroke="#3B82F6"
                  strokeWidth={2}
                  points={timelineSeries
                    .map((pt, idx) => {
                      const x = 32 + (idx / (timelineSeries.length - 1)) * 576;
                      const y = 100 - (pt.cumulative / maxTimeline) * 84;
                      return `${x},${y}`;
                    })
                    .join(' ')}
                />
              )}

              {timelineSeries.map((pt, idx) => {
                const x =
                  timelineSeries.length === 1
                    ? 320
                    : 32 + (idx / (timelineSeries.length - 1)) * 576;
                const y = 100 - (pt.cumulative / maxTimeline) * 84;
                return (
                  <g
                    key={pt.key}
                    onMouseEnter={() => setHoveredKey(pt.key)}
                    onMouseLeave={() => setHoveredKey(null)}
                  >
                    <circle
                      cx={x}
                      cy={y}
                      r={hoveredKey === pt.key ? 5 : 3.5}
                      fill="#3B82F6"
                    />
                    <text
                      x={x}
                      y={y - 8}
                      textAnchor="middle"
                      className="fill-slate-600 dark:fill-slate-300 text-[10px] font-mono"
                    >
                      {pt.cumulative}
                    </text>
                  </g>
                );
              })}
            </svg>
            <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-[#1E2634] text-[11px] font-mono text-slate-500 dark:text-slate-400 overflow-x-auto">
              {timelineSeries.map((pt) => (
                <span key={pt.key} className="whitespace-nowrap">
                  {pt.label} ({pt.count})
                </span>
              ))}
            </div>
          </div>
        ) : (
          <div className="h-40 overflow-y-auto space-y-2.5 pr-1">
            {assigneeSeries.map((row) => {
              const openPct = (row.open / maxAssignee) * 100;
              const donePct = (row.done / maxAssignee) * 100;
              return (
                <div key={row.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-700 dark:text-slate-300 truncate max-w-[200px]">
                      {row.label}
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                      {row.open} open · {row.done} done
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 dark:bg-[#1E2634] rounded-xs overflow-hidden flex">
                    <div
                      className="bg-blue-500 h-full"
                      style={{ width: `${openPct}%` }}
                    />
                    <div
                      className="bg-emerald-500 h-full"
                      style={{ width: `${donePct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
