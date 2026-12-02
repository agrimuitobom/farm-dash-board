import React, { useState, useEffect } from 'react';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceArea, ResponsiveContainer } from 'recharts';
import { Clock, RefreshCw } from 'lucide-react';
import { calcHumidityDeficit, HUMIDITY_DEFICIT_RANGE } from '../utils/humidityDeficit';

// 最新の値（末尾から探す）
const latestValue = (rows, key) => {
  for (let i = rows.length - 1; i >= 0; i--) {
    const v = rows[i][key];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
};

// Y軸の範囲: データの最小〜最大に余白をつける。
// 変化が小さすぎて線がギザギザに見えないよう、最低限の幅（minSpan）を確保する。
export const yDomain = (rows, metric) => {
  const values = rows
    .map(r => r[metric.id])
    .filter(v => typeof v === 'number' && Number.isFinite(v));
  if (values.length === 0) return ['auto', 'auto'];
  let min = Math.min(...values);
  let max = Math.max(...values);
  const span = max - min;
  if (span < metric.minSpan) {
    const mid = (min + max) / 2;
    min = mid - metric.minSpan / 2;
    max = mid + metric.minSpan / 2;
  } else {
    min -= span * 0.1;
    max += span * 0.1;
  }
  if (metric.floor != null) min = Math.max(metric.floor, min);
  if (metric.ceil != null) max = Math.min(metric.ceil, max);
  return [Math.floor(min), Math.ceil(max)];
};

const EnvironmentalChart = ({ data, onRefresh, timeRange = 24, onTimeRangeChange }) => {
  const [selectedMetrics, setSelectedMetrics] = useState(['temperature', 'humidity', 'soilMoisture', 'humidityDeficit']);
  const [localTimeRange, setLocalTimeRange] = useState(timeRange);

  // 親から渡された時間範囲が変わったら同期
  useEffect(() => {
    setLocalTimeRange(timeRange);
  }, [timeRange]);

  // メトリクスの定義
  const metrics = [
    { id: 'temperature', name: '温度', color: '#ef4444', unit: '°C', digits: 1, minSpan: 4 },
    { id: 'humidity', name: '湿度', color: '#3b82f6', unit: '%', digits: 0, minSpan: 10, floor: 0, ceil: 100 },
    { id: 'soilMoisture', name: '土壌水分', color: '#10b981', unit: '%', digits: 0, minSpan: 10, floor: 0, ceil: 100 },
    { id: 'humidityDeficit', name: '飽差', color: '#f97316', unit: 'g/m³', digits: 1, minSpan: 4, floor: 0 },
    { id: 'light', name: '光量', color: '#f59e0b', unit: 'lux', digits: 0, minSpan: 100, floor: 0 },
    { id: 'co2', name: 'CO2', color: '#8b5cf6', unit: 'ppm', digits: 0, minSpan: 100, floor: 0 }
  ];

  // メトリクスの選択を切り替える
  const toggleMetric = (metricId) => {
    if (selectedMetrics.includes(metricId)) {
      setSelectedMetrics(selectedMetrics.filter(id => id !== metricId));
    } else {
      setSelectedMetrics([...selectedMetrics, metricId]);
    }
  };

  // 時間範囲の変更を処理
  const handleTimeRangeChange = (value) => {
    setLocalTimeRange(value);
    if (onTimeRangeChange) {
      onTimeRangeChange(value);
    }
  };

  // カスタムツールチップ（グラフごとにその項目の値を表示）
  const CustomTooltip = ({ active, payload, label, metric }) => {
    if (!active || !payload || !payload.length) return null;
    const value = payload[0].value;
    return (
      <div className="bg-white px-2 py-1 border border-gray-200 shadow-sm rounded text-xs">
        <span className="text-gray-500 mr-2">{label}</span>
        <span className="font-medium" style={{ color: metric.color }}>
          {value != null ? value.toFixed(metric.digits) : 'N/A'} {metric.unit}
        </span>
      </div>
    );
  };

  // タイムスタンプをDateに変換（Firestore Timestamp にも対応）
  const toDate = (timestamp) => {
    if (!timestamp) return null;
    if (typeof timestamp.toDate === 'function') return timestamp.toDate();
    const date = new Date(timestamp);
    return isNaN(date.getTime()) ? null : date;
  };

  // データのフォーマット（選択した期間で絞り込み、古い順に並べる）
  const formatData = (inputData) => {
    if (!inputData || !Array.isArray(inputData) || inputData.length === 0) {
      return [];
    }

    const startTime = Date.now() - localTimeRange * 60 * 60 * 1000;
    const showDate = localTimeRange > 24;

    return inputData
      .map(item => ({ item, date: toDate(item.timestamp) }))
      .filter(({ date }) => date && date.getTime() >= startTime)
      .sort((a, b) => a.date - b.date)
      .map(({ item, date }) => {
        const timeLabel = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const time = showDate
          ? `${date.getMonth() + 1}/${date.getDate()} ${timeLabel}`
          : timeLabel;

        return {
          ...item,
          // 飽差は温度と湿度から計算する
          humidityDeficit: calcHumidityDeficit(item.temperature, item.humidity),
          time
        };
      });
  };

  const formattedData = formatData(data);
  const visibleMetrics = metrics.filter(
    m => selectedMetrics.includes(m.id) && latestValue(formattedData, m.id) != null
  );

  return (
    <div className="bg-white rounded-lg shadow p-4">
      <div className="flex justify-between items-center mb-4">
        <h3 className="text-lg font-semibold">環境データ推移</h3>
        <div className="flex items-center space-x-2">
          <select
            value={localTimeRange}
            onChange={(e) => handleTimeRangeChange(Number(e.target.value))}
            className="px-2 py-1 border border-gray-300 rounded text-sm"
          >
            <option value={6}>6時間</option>
            <option value={12}>12時間</option>
            <option value={24}>24時間</option>
            <option value={48}>2日間</option>
            <option value={168}>1週間</option>
          </select>
          {onRefresh && (
            <button
              onClick={onRefresh}
              className="p-1 rounded-full hover:bg-gray-100"
              title="データを更新"
            >
              <RefreshCw className="h-5 w-5 text-gray-500" />
            </button>
          )}
        </div>
      </div>

      {/* メトリクス選択ボタン */}
      <div className="flex flex-wrap gap-2 mb-4">
        {metrics.map(metric => (
          <button
            key={metric.id}
            className={`px-3 py-1 text-xs rounded-full flex items-center ${
              selectedMetrics.includes(metric.id) 
                ? 'bg-gray-200 font-medium' 
                : 'bg-gray-100 text-gray-500'
            }`}
            onClick={() => toggleMetric(metric.id)}
          >
            <div 
              className="w-2 h-2 rounded-full mr-1" 
              style={{ backgroundColor: metric.color }}
            />
            {metric.name}
          </button>
        ))}
      </div>

      {/* チャート: 項目ごとに縦に並べ、時間軸をそろえる（目盛りは項目ごとに自動調整） */}
      {formattedData.length > 0 && visibleMetrics.length > 0 ? (
        <div className="space-y-1">
          {visibleMetrics.map((metric, index) => {
            const isLast = index === visibleMetrics.length - 1;
            const latest = latestValue(formattedData, metric.id);
            return (
              <div key={metric.id}>
                <div className="flex items-baseline justify-between px-1">
                  <span className="text-xs font-medium" style={{ color: metric.color }}>
                    {metric.name}
                  </span>
                  <span className="text-xs text-gray-500">
                    現在 <span className="font-semibold text-gray-800">
                      {latest != null ? latest.toFixed(metric.digits) : '-'}
                    </span> {metric.unit}
                  </span>
                </div>
                <div style={{ height: isLast ? 110 : 90 }}>
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={formattedData}
                      syncId="environmental"
                      margin={{ top: 4, right: 8, left: 0, bottom: 0 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                      {metric.id === 'humidityDeficit' && (
                        <ReferenceArea
                          y1={HUMIDITY_DEFICIT_RANGE.min}
                          y2={HUMIDITY_DEFICIT_RANGE.max}
                          fill="#22c55e"
                          fillOpacity={0.08}
                          ifOverflow="hidden"
                        />
                      )}
                      <XAxis
                        dataKey="time"
                        tick={isLast ? { fontSize: 11 } : false}
                        tickLine={isLast}
                        height={isLast ? 24 : 1}
                        minTickGap={20}
                      />
                      <YAxis
                        width={44}
                        tick={{ fontSize: 11 }}
                        domain={yDomain(formattedData, metric)}
                        allowDecimals={metric.digits > 0}
                        tickCount={3}
                      />
                      <Tooltip content={<CustomTooltip metric={metric} />} />
                      <Line
                        type="monotone"
                        dataKey={metric.id}
                        name={metric.name}
                        stroke={metric.color}
                        strokeWidth={1.5}
                        dot={false}
                        activeDot={{ r: 4 }}
                        isAnimationActive={false}
                        connectNulls
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="flex justify-center items-center h-32">
          {formattedData.length > 0 ? (
            <p className="text-gray-500">表示する項目を選んでください</p>
          ) : localTimeRange > 24 ? (
            // 24時間を超える期間は1時間ごとのまとめ（environmental_hourly）だけを読む
            <div className="text-center text-sm text-gray-500 space-y-1">
              <p>この期間のデータがありません</p>
              <p className="text-xs">
                2日間・1週間のグラフは、Raspberry Pi が作る「1時間ごとのまとめ」から表示します。<br />
                まだ作られていない場合は 24時間 を選ぶと表示できます。
              </p>
            </div>
          ) : (
            <p className="text-gray-500">データがありません</p>
          )}
        </div>
      )}

      {formattedData && formattedData.length > 0 && (
        <div className="mt-2 flex items-center justify-end text-xs text-gray-500">
          <Clock className="h-3 w-3 mr-1" />
          <span>最終更新: {new Date().toLocaleTimeString()}</span>
        </div>
      )}
    </div>
  );
};

export default EnvironmentalChart;