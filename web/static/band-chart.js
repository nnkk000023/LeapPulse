/* LeapPulse · 零脉 — Multi-Band Synchronized Telemetry Chart (Apache ECharts 5)
 * Preserves the full mateBandChart(el, opts) API + .spread, .niceScale, .extent, .present helpers. */
(function () {
  function niceScale(lo, hi, minSpan, dec) {
    var unit = Math.pow(10, dec || 0);
    function snap(v) { return Math.round(v * unit * 1e6) / 1e6; }
    var L = snap(lo), H = snap(hi), M = snap(minSpan);
    if (H - L < M - 1e-6) { var mid = (L + H) / 2; L = mid - M / 2; H = mid + M / 2; }
    var mag = Math.pow(10, Math.floor(Math.log10((H - L) / 4)));
    var steps = [1, 2, 2.5, 3, 4, 5, 10, 20].map(function (m) { return Math.round(m * mag * 1e6) / 1e6; })
                                             .filter(function (s) { return s % 1 === 0 && s > 0; });
    for (var s = 0; s < steps.length; s++) {
      var a = Math.floor(L / steps[s] + 1e-9) * steps[s];
      if (a + 4 * steps[s] >= H - 1e-6) return [a / unit, (a + 4 * steps[s]) / unit];
    }
    return [lo, hi];
  }
  function extent(arr) {
    var v = arr.filter(function (x) { return x != null; });
    return [Math.min.apply(null, v), Math.max.apply(null, v)];
  }
  function present(arr) { return arr.some(function (v) { return v != null; }); }

  function spread(ms) {
    var deltas = [];
    for (var j = 1; j < ms.length; j++) { var d = ms[j] - ms[j - 1]; if (d > 0) deltas.push(d); }
    deltas.sort(function (a, b) { return a - b; });
    var step = deltas.length ? deltas[Math.floor(deltas.length / 2)] : 0;
    var slots = [], at = [];
    ms.forEach(function (t, i) {
      if (step > 0 && i > 0 && !isNaN(t) && !isNaN(ms[i - 1]) && t - ms[i - 1] > step * 3) {
        var blanks = Math.min(Math.round((t - ms[i - 1]) / step) - 1, 300);
        for (var k = 1; k <= blanks; k++) { slots.push(ms[i - 1] + step * k); at.push(null); }
      }
      slots.push(t); at.push(i);
    });
    return { slots: slots, at: at };
  }
  function esc(text) { return String(text).replace(/[&<>"]/g, function (ch) { return '&#' + ch.charCodeAt(0) + ';'; }); }

  var ro = typeof ResizeObserver !== 'undefined'
    ? new ResizeObserver(function (entries) {
        entries.forEach(function (entry) {
          var inst = entry.target && entry.target._lpBandInst;
          if (inst && !inst.isDisposed()) inst.resize();
        });
      })
    : null;

  function mateBandChart(el, opts) {
    var C = opts.lines, BANDS = opts.bands, labels = opts.labels;
    var onHover = opts.onHover || function () {}, onLeave = opts.onLeave || function () {};
    function fix(v, dec) { var s = v.toFixed(dec); return opts.decimalComma ? s.replace('.', ',') : s; }
    Object.keys(C).forEach(function (id) { C[id].present = present(C[id].data); });

    var shown = {};
    try { shown = JSON.parse(localStorage.getItem(opts.storageKey)) || {}; } catch (e) { shown = {}; }
    function isShown(id) {
      var byDefault = opts.shownByDefault ? !!opts.shownByDefault[id] : true;
      return C[id].present && (id in shown ? !!shown[id] : byDefault);
    }

    function hoverBox(bands, i) {
      var dark = document.documentElement.getAttribute('data-theme') === 'dark';
      var borderCol = dark ? '#334155' : '#e2e8f0';
      var html = '<div style="font-weight:600;font-size:12px;margin-bottom:4px">' + esc(opts.hoverTitle(i)) + '</div>';
      bands.forEach(function (b, n) {
        var rows = b.ids.filter(isShown).map(function (id) {
          var c = C[id], v = c.data[i];
          var value = v == null ? '—' : fix(v, c.dec) + (c.unit === '%' ? '' : ' ') + c.unit;
          var w = c.rangeHover && c.dashed ? c.dashed[i] : null;
          if (v != null && w != null && fix(w, c.dec) !== fix(v, c.dec)) {
            value = fix(v, c.dec) + ' – ' + fix(w, c.dec) + (c.unit === '%' ? '' : ' ') + c.unit;
          }
          return '<div style="display:flex;align-items:center;gap:6px;padding:2px 0;font-size:12px">'
            + '<span style="width:8px;height:8px;border-radius:50%;background:' + c.color + '"></span>'
            + '<span>' + esc(c.name) + ':</span><b style="margin-left:auto;padding-left:10px">' + esc(value) + '</b></div>';
        });
        if (rows.length) {
          html += '<div style="padding:3px 0;' + (n ? 'border-top:1px solid ' + borderCol : '') + '">' + rows.join('') + '</div>';
        }
      });
      return html;
    }

    function render() {
      if (el._c) { try { el._c.destroy(); } catch (e) {} el._c = null; }
      var bands = BANDS.filter(function (b) { return b.ids.some(isShown); });
      var nb = bands.length;
      el.style.display = nb ? '' : 'none';
      if (!nb) { onLeave(); return; }
      if (typeof echarts === 'undefined') return;

      var dark = document.documentElement.getAttribute('data-theme') === 'dark';
      var mutedCol = dark ? '#94a3b8' : '#64748b';
      var gridCol = dark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.08)';
      var bandBg = dark ? 'rgba(15, 23, 42, 0.45)' : 'rgba(248, 250, 252, 0.9)';
      var tipBg = dark ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255, 255, 255, 0.97)';
      var tipBorder = dark ? '#334155' : '#e2e8f0';
      var tipText = dark ? '#f1f5f9' : '#0f172a';

      var bandH = 114;
      var gapH = 18;
      var topPad = 14;
      var botPad = 26;
      var totalH = topPad + nb * bandH + Math.max(0, nb - 1) * gapH + botPad;
      el.style.height = totalH + 'px';

      var chart = echarts.init(el, null, { renderer: 'canvas' });
      el._lpBandInst = chart;
      if (ro) ro.observe(el);

      var grids = [], xAxes = [], yAxes = [], series = [];
      var allXIdx = [];

      // Pause markAreas mapped to xAxis categories
      var pauseAreas = (opts.annotations || []).map(function (a) {
        return [{ xAxis: a.x }, { xAxis: a.x2 }];
      });

      bands.forEach(function (b, bi) {
        var topPx = topPad + bi * (bandH + gapH);
        var isLast = (bi === nb - 1);
        allXIdx.push(bi);
        grids.push({
          left: 46, right: b.right ? 44 : 16, top: topPx, height: bandH,
          show: true, backgroundColor: bandBg, borderColor: gridCol, borderWidth: 1,
        });
        xAxes.push({
          type: 'category',
          gridIndex: bi,
          boundaryGap: false,
          data: labels,
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: {
            show: isLast,
            color: mutedCol,
            fontSize: 10,
            hideOverlap: true,
          },
        });

        // Determine left & right axis lines for this band
        var activeInBand = b.ids.filter(isShown);
        var leftId = activeInBand.filter(function (id) {
          return b.left && C[id].scale === C[b.left].scale;
        })[0] || activeInBand[0];
        var rightId = b.right
          ? activeInBand.filter(function (id) { return C[id].scale === C[b.right].scale; })[0]
          : null;
        if (rightId && leftId && C[rightId].scale === C[leftId].scale) rightId = null;

        var leftYIdx = yAxes.length;
        var lc = C[leftId];
        yAxes.push({
          type: 'value',
          gridIndex: bi,
          position: 'left',
          min: lc.scale[0],
          max: lc.scale[1],
          interval: (lc.scale[1] - lc.scale[0]) / 4,
          splitLine: { lineStyle: { color: gridCol, type: 'dashed' } },
          axisLabel: {
            color: lc.color,
            fontSize: 10,
            formatter: function (val, idx) {
              if (idx === 4) return lc.unit;
              return val.toFixed(lc.axisDec || 0).replace('.', opts.decimalComma ? ',' : '.');
            },
          },
        });

        var rightYIdx = leftYIdx;
        if (rightId) {
          rightYIdx = yAxes.length;
          var rc = C[rightId];
          yAxes.push({
            type: 'value',
            gridIndex: bi,
            position: 'right',
            min: rc.scale[0],
            max: rc.scale[1],
            interval: (rc.scale[1] - rc.scale[0]) / 4,
            splitLine: { show: false },
            axisLabel: {
              color: rc.color,
              fontSize: 10,
              formatter: function (val, idx) {
                if (idx === 4) return rc.unit;
                return val.toFixed(rc.axisDec || 0).replace('.', opts.decimalComma ? ',' : '.');
              },
            },
          });
        }

        activeInBand.forEach(function (id, si) {
          var c = C[id];
          var yIdx = (rightId && c.scale === C[rightId].scale) ? rightYIdx : leftYIdx;
          var sObj = {
            name: c.name,
            type: 'line',
            xAxisIndex: bi,
            yAxisIndex: yIdx,
            smooth: 0.25,
            showSymbol: !!c.dots,
            symbolSize: function (val, params) {
              if (!c.dots) return 0;
              var arr = c.data, idx = params.dataIndex;
              var isolated = val != null && (idx === 0 || arr[idx - 1] == null) && (idx === arr.length - 1 || arr[idx + 1] == null);
              return isolated ? 6 : 0;
            },
            itemStyle: { color: c.color },
            lineStyle: { color: c.color, width: 2 },
            data: c.data,
          };
          if (bi === 0 && si === 0 && pauseAreas.length) {
            sObj.markArea = {
              silent: true,
              itemStyle: { color: 'rgba(100, 116, 139, 0.14)' },
              data: pauseAreas,
            };
          }
          if (c.zeroLine) {
            sObj.markLine = {
              silent: true,
              symbol: 'none',
              lineStyle: { color: c.color, type: 'dashed', opacity: 0.6 },
              label: { show: false },
              data: [{ yAxis: 0 }],
            };
          }
          series.push(sObj);

          if (c.dashed) {
            series.push({
              name: c.name + '__dash',
              type: 'line',
              xAxisIndex: bi,
              yAxisIndex: yIdx,
              smooth: 0.25,
              showSymbol: false,
              itemStyle: { color: c.color },
              lineStyle: { color: c.color, width: 2, type: 'dashed' },
              data: c.dashed,
            });
          }
        });
      });

      chart.setOption({
        animation: false,
        grid: grids,
        xAxis: xAxes,
        yAxis: yAxes,
        axisPointer: { link: [{ xAxisIndex: 'all' }] },
        dataZoom: [{ type: 'inside', xAxisIndex: allXIdx }],
        tooltip: {
          trigger: 'axis',
          confine: true,
          backgroundColor: tipBg,
          borderColor: tipBorder,
          borderWidth: 1,
          textStyle: { color: tipText, fontSize: 12 },
          formatter: function (params) {
            if (!params || !params.length) return '';
            var idx = params[0].dataIndex;
            onHover(idx);
            return hoverBox(bands, idx);
          },
        },
        series: series,
      }, true);

      chart.on('globalout', function () { onLeave(); });

      el._c = {
        destroy: function () {
          if (ro) try { ro.unobserve(el); } catch (e) {}
          if (!chart.isDisposed()) chart.dispose();
          el._lpBandInst = null;
        },
        instance: chart,
      };
    }

    function paintLegend(id) {
      var b = opts.legend.querySelector('[data-series="' + id + '"]');
      if (C[id].present && b) b.style.display = '';
      if (!b) return;
      b.setAttribute('aria-pressed', isShown(id) ? 'true' : 'false');
      b.querySelector('[data-swatch]').textContent = isShown(id) ? '■' : '□';
    }
    Object.keys(C).forEach(function (id) {
      if (!C[id].present) return;
      paintLegend(id);
      opts.legend.querySelector('[data-series="' + id + '"]').onclick = function () {
        shown[id] = !isShown(id);
        try {
          var saved = JSON.parse(localStorage.getItem(opts.storageKey)) || {};
          saved[id] = shown[id];
          localStorage.setItem(opts.storageKey, JSON.stringify(saved));
        } catch (e) {}
        paintLegend(id);
        render();
      };
    });
    render();
    window.addEventListener('leappulse:themechange', function () {
      if (el.isConnected) render();
    });
  }

  mateBandChart.spread = spread;
  mateBandChart.niceScale = niceScale;
  mateBandChart.extent = extent;
  mateBandChart.present = present;
  window.mateBandChart = mateBandChart;
})();
