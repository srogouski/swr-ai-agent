"use client";

import { useMemo } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartType, CountSeries, PieValueLabelProps } from "./types";

export function parseChartBlock(content: string): { type: ChartType; data: CountSeries[] } | null {
  const match = /\[CHART:(bar|pie|line|area)\]\s*([\s\S]*?)\s*\[\/CHART\]/i.exec(content);
  if (!match) return null;
  const type = match[1].toLowerCase() as ChartType;
  const lines = match[2].split("\n");
  const data: CountSeries[] = [];
  for (const line of lines) {
    const m = /^(.+?):\s*([\d,]+)\s*$/.exec(line.trim());
    if (!m) continue;
    const label = m[1].trim();
    const value = Number.parseInt(m[2].replace(/,/g, ""), 10);
    if (label && Number.isFinite(value)) data.push({ label, value });
  }
  return data.length >= 1 ? { type, data } : null;
}

function chartColor(index: number): string {
  const palette = ["#2563eb", "#0d9488", "#7c3aed", "#ea580c", "#dc2626", "#16a34a"];
  return palette[index % palette.length];
}

function renderPieValueLabel({ cx, cy, midAngle, innerRadius, outerRadius, value }: PieValueLabelProps) {
  if (cx === undefined || cy === undefined || midAngle === undefined || innerRadius === undefined || outerRadius === undefined || value === undefined) {
    return null;
  }
  const RADIAN = Math.PI / 180;
  const radius = innerRadius + (outerRadius - innerRadius) * 0.55;
  const x = cx + radius * Math.cos(-midAngle * RADIAN);
  const y = cy + radius * Math.sin(-midAngle * RADIAN);
  const numericValue = typeof value === "number" ? value : Number.parseFloat(String(value));
  if (!Number.isFinite(numericValue)) return null;
  return (
    <text x={x} y={y} fill="#ffffff" textAnchor="middle" dominantBaseline="central" fontSize={12} fontWeight={600}>
      {numericValue.toLocaleString()}
    </text>
  );
}

export default function MessageChart({ content }: { content: string }) {
  const chart = useMemo(() => parseChartBlock(content), [content]);

  if (!chart) return null;
  const { type: chartType, data } = chart;

  return (
    <div className="chart-box" style={{ width: "100%", height: 320 }}>
      <ResponsiveContainer width="100%" height="100%">
        {chartType === "pie" ? (
          <PieChart margin={{ top: 12, right: 12, left: 12, bottom: 12 }}>
            <Tooltip formatter={value => Number(value).toLocaleString()} />
            <Legend />
            <Pie data={data} dataKey="value" nameKey="label" outerRadius="65%" labelLine={false} label={renderPieValueLabel}>
              {data.map((entry, index) => (
                <Cell key={`${entry.label}-${index}`} fill={chartColor(index)} />
              ))}
            </Pie>
          </PieChart>
        ) : chartType === "line" ? (
          <LineChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 24 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" angle={-20} textAnchor="end" interval={0} height={55} />
            <YAxis />
            <Tooltip formatter={value => Number(value).toLocaleString()} />
            <Line dataKey="value" stroke="#2563eb" strokeWidth={2} dot={{ r: 4 }} />
          </LineChart>
        ) : chartType === "area" ? (
          <AreaChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 24 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" angle={-20} textAnchor="end" interval={0} height={55} />
            <YAxis />
            <Tooltip formatter={value => Number(value).toLocaleString()} />
            <Area dataKey="value" stroke="#2563eb" fill="#93c5fd" strokeWidth={2} />
          </AreaChart>
        ) : (
          <BarChart data={data} margin={{ top: 8, right: 8, left: 8, bottom: 24 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="label" angle={-20} textAnchor="end" interval={0} height={55} />
            <YAxis />
            <Tooltip formatter={value => Number(value).toLocaleString()} />
            <Bar dataKey="value" fill="#2563eb" radius={[6, 6, 0, 0]} />
          </BarChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
