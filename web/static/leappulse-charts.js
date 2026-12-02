/* LeapPulse · 零脉 — Apache ECharts 5 Theme-Aware Chart Engine
 * Replaces ApexCharts & Chart.js with a single hardware-accelerated ECharts canvas layer. */
(function () {
  if (window.LeapPulseCharts) return;

  var registry = [];
  var ro = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(function (entries) {
        entries.forEach(function (entry) {
          var inst = entry.target && entry.target._lpChart;
          if (inst && !inst.isDisposed()) inst.resize();
        });
      })
    : null;

  function isDark() {
    return document.documentElement.getAttribute('data-theme') === 'dark';
  }

  function palette() {
    var dark = isDark();
    return {
      dark: dark,
      text: dark ? '#f8fafc' : '#0f172a',
      text2: dark ? '#cbd5e1' : '#334155',
      muted: dark ? '#94a3b8' : '#64748b',
      surface: dark ? '#111827' : '#ffffff',
      grid: dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.08)',
      axis: dark ? 'rgba(148, 163, 184, 0.28)' : '#cbd5e1',
      tooltipBg: dark ? 'rgba(15, 23, 42, 0.94)' : 'rgba(255, 255, 255, 0.96)',
      tooltipBorder: dark ? '#334155' : '#e2e8f0',
      tooltipText: dark ? '#f1f5f9' : '#0f172a',
    };
  }

  function mount(el, renderFn) {
    if (!el || typeof echarts === 'undefined') return null;
    if (el._lpChart && !el._lpChart.isDisposed()) {
      try { el._lpChart.dispose(); } catch (e) {}
    }
    var chart = echarts.init(el, null, { renderer: 'canvas' });
    el._lpChart = chart;
    el._c = {
      destroy: function () {
        if (ro) try { ro.unobserve(el); } catch (e) {}
        if (!chart.isDisposed()) chart.dispose();
        el._lpChart = null;
      },
      instance: chart,
    };
    if (ro) ro.observe(el);

    function draw() {
      if (!el.isConnected || chart.isDisposed()) return;
      chart.setOption(renderFn(palette()), true);
    }
    draw();
    registry.push({ el: el, draw: draw });
    return el._c;
  }

  window.addEventListener('leappulse:themechange', function () {
    registry = registry.filter(function (item) {
      if (!item.el.isConnected || !item.el._lpChart || item.el._lpChart.isDisposed()) return false;
      item.draw();
      return true;
    });
  });

  function hexAlpha(hex, alpha) {
    if (!hex || hex[0] !== '#' || (hex.length !== 7 && hex.length !== 4)) return hex;
    var h = hex.length === 4
      ? '#' + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3]
      : hex;
    var r = parseInt(h.slice(1, 3), 16);
    var g = parseInt(h.slice(3, 5), 16);
    var b = parseInt(h.slice(5, 7), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + alpha + ')';
  }

  function baseTooltip(pal, extra) {
    return Object.assign({
      backgroundColor: pal.tooltipBg,
      borderColor: pal.tooltipBorder,
      borderWidth: 1,
      textStyle: { color: pal.tooltipText, fontSize: 12 },
      confine: true,
    }, extra || {});
  }

  function donut(el, opts) {
    var total = (opts.values || []).reduce(function (a, b) { return a + (Number(b) || 0); }, 0);
    return mount(el, function (pal) {
      var data = (opts.values || []).map(function (v, i) {
        return {
          value: v,
          name: (opts.labels || [])[i] || '',
          itemStyle: { color: (opts.colors || [])[i] || '#0d9488' },
        };
      });
      return {
        animationDuration: 350,
        tooltip: baseTooltip(pal, {
          trigger: 'item',
          formatter: function (p) {
            return '<b>' + p.name + '</b><br/>' + p.value + (opts.unitSuffix ? ' ' + opts.unitSuffix : '') + ' (' + Math.round(p.percent) + '%)';
          },
        }),
        title: {
          text: String(total),
          subtext: opts.centerLabel || '',
          left: 'center',
          top: '38%',
          itemGap: 2,
          textStyle: { color: pal.text, fontSize: 22, fontWeight: 700 },
          subtextStyle: { color: pal.muted, fontSize: 11 },
        },
        series: [{
          type: 'pie',
          radius: ['58%', '82%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          itemStyle: { borderRadius: 6, borderColor: pal.surface, borderWidth: 2 },
          label: {
            show: true,
            position: 'inside',
            formatter: function (p) { return p.percent >= 8 ? Math.round(p.percent) + '%' : ''; },
            color: '#ffffff',
            fontSize: 11,
            fontWeight: 600,
          },
          labelLine: { show: false },
          data: data,
        }],
      };
    });
  }

  function area(el, opts) {
    var color = opts.color || '#0d9488';
    return mount(el, function (pal) {
      return {
        animationDuration: 300,
        grid: { left: 40, right: 14, top: 14, bottom: 26 },
        tooltip: baseTooltip(pal, {
          trigger: 'axis',
          axisPointer: { type: 'line', lineStyle: { color: pal.axis, type: 'dashed' } },
          formatter: function (items) {
            var it = items && items[0];
            if (!it || it.value == null) return '';
            var v = opts.dec != null ? Number(it.value).toFixed(opts.dec) : it.value;
            return '<div style="font-weight:600;margin-bottom:2px">' + it.axisValueLabel + '</div>'
              + '<span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:' + color + ';margin-right:6px"></span>'
              + v + (opts.unit ? ' ' + opts.unit : '');
          },
        }),
        xAxis: {
          type: 'category',
          data: opts.labels || [],
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: pal.muted, fontSize: 10 },
        },
        yAxis: {
          type: 'value',
          min: opts.beginAtZero ? 0 : null,
          splitLine: { lineStyle: { color: pal.grid, type: 'dashed' } },
          axisLabel: {
            color: pal.muted,
            fontSize: 10,
            formatter: function (v) { return Number.isInteger(v) ? String(v) : v.toFixed(1); },
          },
        },
        series: [{
          name: opts.name || '',
          type: 'line',
          smooth: 0.35,
          showSymbol: true,
          symbolSize: 6,
          connectNulls: !!opts.spanGaps,
          itemStyle: { color: color, borderColor: pal.surface, borderWidth: 2 },
          lineStyle: { width: 2.5, color: color },
          areaStyle: {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: hexAlpha(color, 0.32) },
              { offset: 1, color: hexAlpha(color, 0.02) },
            ]),
          },
          data: opts.data || [],
        }],
      };
    });
  }

  function bar(el, opts) {
    var color = opts.color || '#0d9488';
    return mount(el, function (pal) {
      return {
        animationDuration: 300,
        grid: { left: 42, right: 12, top: 14, bottom: 28 },
        tooltip: baseTooltip(pal, {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          formatter: function (items) {
            var it = items && items[0];
            if (!it || it.value == null) return '';
            var v = opts.dec != null ? Number(it.value).toFixed(opts.dec) : it.value;
            return '<div style="font-weight:600;margin-bottom:2px">' + it.axisValueLabel + '</div>'
              + v + (opts.unit ? ' ' + opts.unit : '');
          },
        }),
        xAxis: {
          type: 'category',
          data: opts.labels || [],
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { color: pal.muted, fontSize: 10 },
        },
        yAxis: {
          type: 'value',
          min: 0,
          splitLine: { lineStyle: { color: pal.grid, type: 'dashed' } },
          axisLabel: { color: pal.muted, fontSize: 10 },
        },
        series: [{
          name: opts.name || '',
          type: 'bar',
          barMaxWidth: 26,
          itemStyle: { color: hexAlpha(color, 0.85), borderColor: color, borderWidth: 1, borderRadius: [4, 4, 0, 0] },
          data: opts.data || [],
        }],
      };
    });
  }

  function sohScatter(el, opts) {
    return mount(el, function (pal) {
      var pts = (opts.getData ? opts.getData() : opts.data) || [];
      var nominal = opts.nominal;
      var xMode = opts.getMode ? opts.getMode() : 'time';
      return {
        animationDuration: 250,
        grid: { left: 48, right: 18, top: 18, bottom: 32 },
        dataZoom: [{ type: 'inside', xAxisIndex: 0 }],
        tooltip: baseTooltip(pal, {
          trigger: 'item',
          formatter: function (p) {
            var d = (p.data && p.data.meta) || {};
            var xStr = xMode === 'dist'
              ? Math.round(p.value[0]).toLocaleString() + ' km'
              : new Date(p.value[0]).toLocaleDateString();
            var lines = ['<b>' + xStr + '</b>'];
            lines.push(p.value[1] + ' kWh · ' + (d.soh != null ? d.soh + '% SoH' : ''));
            lines.push('+' + d.delta + '% → ' + (d.end != null ? d.end + '%' : '') + ' / ' + d.energy + ' kWh (' + d.type + ')');
            if (d.temp != null) lines.push(d.temp + '°C');
            if (d.excl_note) lines.push('<span style="color:#f59e0b">' + d.excl_note + '</span>');
            return lines.join('<br/>');
          },
        }),
        xAxis: xMode === 'dist'
          ? {
              type: 'value',
              splitLine: { show: false },
              axisLine: { lineStyle: { color: pal.axis } },
              axisLabel: { color: pal.muted, fontSize: 10, formatter: function (v) { return Math.round(v).toLocaleString() + ' km'; } },
            }
          : {
              type: 'time',
              splitLine: { show: false },
              axisLine: { lineStyle: { color: pal.axis } },
              axisLabel: { color: pal.muted, fontSize: 10 },
            },
        yAxis: {
          type: 'value',
          min: Math.round(nominal * 0.6),
          max: Math.round(nominal * 1.1),
          name: 'kWh',
          nameTextStyle: { color: pal.muted, fontSize: 10 },
          splitLine: { lineStyle: { color: pal.grid, type: 'dashed' } },
          axisLabel: { color: pal.muted, fontSize: 10, formatter: function (v) { return v.toFixed(0); } },
        },
        series: [{
          type: 'scatter',
          symbolSize: 11,
          data: pts,
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: pal.muted, type: 'dashed', width: 1.5 },
            label: { show: false },
            data: [{ yAxis: nominal }],
          },
        }],
      };
    });
  }

  function vampireBar(el, opts) {
    return mount(el, function (pal) {
      var cur = opts.getItems ? opts.getItems() : [];
      var unitStr = opts.getUnit ? opts.getUnit() : '%/d';
      var valFn = opts.getVal || function (w) { return w.pct_per_day; };
      return {
        animationDuration: 220,
        grid: { left: 48, right: 16, top: 18, bottom: 32 },
        tooltip: baseTooltip(pal, {
          trigger: 'axis',
          axisPointer: { type: 'shadow' },
          formatter: function (items) {
            var it = items && items[0];
            if (!it) return '';
            var d = cur[it.dataIndex];
            if (!d) return '';
            var s = '<b>' + it.axisValueLabel + '</b><br/>'
              + it.value + ' ' + unitStr + ' · −' + d.drop_pct + '% / ' + d.hours + ' h<br/>'
              + d.soc_start + '→' + d.soc_end + '%';
            if (d.n && d.n > 1) s += ' · ' + d.n + '×';
            if (d.note) s += '<br/><span style="color:#f59e0b">' + d.note + '</span>';
            return s;
          },
        }),
        xAxis: {
          type: 'category',
          data: cur.map(opts.labelFn),
          axisLine: { lineStyle: { color: pal.axis } },
          axisLabel: { color: pal.muted, fontSize: 10 },
        },
        yAxis: {
          type: 'value',
          name: unitStr,
          nameTextStyle: { color: pal.muted, fontSize: 10 },
          splitLine: { lineStyle: { color: pal.grid, type: 'dashed' } },
          axisLabel: { color: pal.muted, fontSize: 10, formatter: function (v) { return Number(v).toFixed(1); } },
        },
        series: [{
          type: 'bar',
          barMaxWidth: 28,
          data: cur.map(function (w) {
            var col = w.active_use
              ? 'rgba(245, 158, 11, 0.72)'
              : (w.reliable && !w.ongoing ? '#0d9488' : 'rgba(13, 148, 136, 0.35)');
            return {
              value: valFn(w),
              itemStyle: { color: col, borderRadius: [4, 4, 0, 0] },
            };
          }),
        }],
      };
    });
  }

  function effTemp(el, opts) {
    return mount(el, function (pal) {
      var series = [];
      (opts.series || []).forEach(function (s) {
        if (s.type === 'band') {
          series.push({
            name: s.name + '_lo',
            type: 'line',
            symbol: 'none',
            silent: true,
            lineStyle: { opacity: 0 },
            stack: s.stack,
            data: s.lo,
          });
          series.push({
            name: s.name + '_hi',
            type: 'line',
            symbol: 'none',
            silent: true,
            lineStyle: { opacity: 0 },
            areaStyle: { color: s.fill },
            stack: s.stack,
            data: s.diff,
          });
        } else if (s.type === 'line') {
          series.push({
            name: s.name,
            type: 'line',
            symbol: 'none',
            smooth: 0.25,
            lineStyle: { color: s.color, width: 2.5 },
            itemStyle: { color: s.color },
            data: s.data,
          });
        } else {
          series.push({
            name: s.name,
            type: 'scatter',
            symbolSize: 8,
            itemStyle: { color: s.color },
            data: s.data,
          });
        }
      });
      return {
        animationDuration: 280,
        grid: { left: 48, right: 24, top: 36, bottom: 32 },
        legend: {
          top: 4,
          textStyle: { color: pal.muted, fontSize: 11 },
          data: (opts.legend || []),
        },
        tooltip: baseTooltip(pal, {
          trigger: 'axis',
          axisPointer: { type: 'cross', lineStyle: { color: pal.axis, type: 'dashed' } },
          formatter: opts.formatter,
        }),
        xAxis: {
          type: 'value',
          min: opts.xMin,
          max: opts.xMax,
          name: '°C',
          nameTextStyle: { color: pal.muted, fontSize: 10 },
          splitLine: { lineStyle: { color: pal.grid, type: 'dashed' } },
          axisLabel: { color: pal.muted, fontSize: 10 },
        },
        yAxis: opts.yAxes || [{
          type: 'value',
          splitLine: { lineStyle: { color: pal.grid, type: 'dashed' } },
          axisLabel: { color: pal.muted, fontSize: 10 },
        }],
        series: series,
      };
    });
  }

  window.LeapPulseCharts = {
    palette: palette,
    mount: mount,
    donut: donut,
    area: area,
    bar: bar,
    sohScatter: sohScatter,
    vampireBar: vampireBar,
    effTemp: effTemp,
  };
})();
