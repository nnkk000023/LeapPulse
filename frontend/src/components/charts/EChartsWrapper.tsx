import { useEffect, useRef } from 'react';
import * as echarts from 'echarts/core';
import { BarChart, LineChart, PieChart, ScatterChart } from 'echarts/charts';
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkLineComponent,
  TooltipComponent,
} from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsCoreOption } from 'echarts/core';
import { useUiStore } from '@/stores/useUiStore';

echarts.use([
  LineChart,
  BarChart,
  PieChart,
  ScatterChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  DataZoomComponent,
  MarkLineComponent,
  CanvasRenderer,
]);

export interface EChartsWrapperProps {
  option: EChartsCoreOption;
  className?: string;
  height?: number | string;
  onAxisPointerMove?: (dataIndex: number | null) => void;
}

export function EChartsWrapper({
  option,
  className = '',
  height = 240,
  onAxisPointerMove,
}: EChartsWrapperProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<echarts.ECharts | null>(null);
  const moveCbRef = useRef(onAxisPointerMove);
  moveCbRef.current = onAxisPointerMove;

  const themeMode = useUiStore((s) => s.themeMode);
  const isDark =
    themeMode === 'dark' ||
    (themeMode === 'system' &&
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = echarts.init(el, undefined, { renderer: 'canvas' });
    chartRef.current = chart;

    const handleAxisPointer = (event: unknown) => {
      if (!moveCbRef.current) return;
      const ev = event as { axesInfo?: Array<{ value?: number }> };
      const idx = ev?.axesInfo?.[0]?.value;
      if (typeof idx === 'number' && Number.isFinite(idx)) {
        moveCbRef.current(idx);
      }
    };

    const handleGlobalOut = () => {
      moveCbRef.current?.(null);
    };

    chart.on('updateAxisPointer', handleAxisPointer);
    chart.on('globalout', handleGlobalOut);

    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            chart.resize();
          })
        : null;
    ro?.observe(el);

    return () => {
      ro?.disconnect();
      chart.off('updateAxisPointer', handleAxisPointer);
      chart.off('globalout', handleGlobalOut);
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const textColor = isDark ? '#94A3B8' : '#475569';
    const lineColor = isDark ? 'rgba(148, 163, 184, 0.16)' : 'rgba(15, 23, 42, 0.08)';
    const themed: EChartsCoreOption = {
      textStyle: {
        color: textColor,
        fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
      },
      tooltip: {
        backgroundColor: isDark ? '#1E293B' : '#FFFFFF',
        borderColor: isDark ? 'rgba(148, 163, 184, 0.2)' : 'rgba(15, 23, 42, 0.12)',
        textStyle: { color: isDark ? '#F1F5F9' : '#0F172A', fontSize: 12 },
      },
      ...option,
      // Keep grid splitLine subtle unless overridden
      ...(option.yAxis
        ? {}
        : {
            yAxis: {
              splitLine: { lineStyle: { color: lineColor } },
            },
          }),
    };
    chart.setOption(themed, { notMerge: true, lazyUpdate: true });
  }, [option, isDark]);

  return (
    <div
      ref={containerRef}
      className={`w-full ${className}`}
      style={{ height: typeof height === 'number' ? `${height}px` : height }}
    />
  );
}

export default EChartsWrapper;
