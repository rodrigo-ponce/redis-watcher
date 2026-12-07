import React, { useEffect, useState } from 'react';
import { Line } from 'react-chartjs-2';
import 'chart.js/auto';
import './ConnectionsChart.css';
import { fetchHistory } from '../services/redisService';

// Límite de puntos mientras no se conoce el del backend
const DEFAULT_MAX_POINTS = 1800;

const CHART_OPTIONS = {
  animation: false,
  maintainAspectRatio: false,
  interaction: { mode: 'index', intersect: false },
  elements: { point: { radius: 0 } },
  scales: {
    x: { ticks: { maxTicksLimit: 8, maxRotation: 0 } },
    y: { beginAtZero: true, ticks: { precision: 0 } },
  },
};

const ConnectionsChart = ({ instanceName, group, snapshot }) => {
  const [points, setPoints] = useState([]);
  const [maxPoints, setMaxPoints] = useState(DEFAULT_MAX_POINTS);
  const [historyError, setHistoryError] = useState(null);

  // Al cambiar de instancia o de grupo, cargar el histórico guardado en el backend
  useEffect(() => {
    const controller = new AbortController();
    setPoints([]);
    setHistoryError(null);

    fetchHistory(instanceName, group, { signal: controller.signal })
      .then(history => {
        setMaxPoints(history.maxPoints);
        // Unir con los puntos que hayan llegado por el stream mientras tanto
        setPoints(current => {
          const lastStored = history.points.at(-1)?.t ?? 0;
          return [...history.points, ...current.filter(p => p.t > lastStored)];
        });
      })
      .catch(err => {
        if (err.name !== 'AbortError') setHistoryError(err.message);
      });

    return () => controller.abort();
  }, [instanceName, group]);

  // Añadir un punto por cada resultado nuevo del stream
  useEffect(() => {
    const instance = snapshot.instances.find(i => i.name === instanceName);
    if (!snapshot.timestamp || !instance || instance.error) {
      return;
    }
    const data = instance.connections[group] || { active: 0, inactive: 0 };

    setPoints(current => {
      if (current.length > 0 && current.at(-1).t >= snapshot.timestamp) {
        return current;
      }
      const next = [...current, { t: snapshot.timestamp, active: data.active, inactive: data.inactive }];
      return next.length > maxPoints ? next.slice(next.length - maxPoints) : next;
    });
    // Solo reacciona a resultados nuevos (cambia el timestamp)
  }, [snapshot.timestamp]);

  const chartData = {
    labels: points.map(p => new Date(p.t).toLocaleTimeString()),
    datasets: [
      {
        label: 'Active Connections',
        data: points.map(p => p.active),
        borderColor: 'rgba(75, 192, 192, 1)',
        backgroundColor: 'rgba(75, 192, 192, 0.2)',
        fill: true,
      },
      {
        label: 'Inactive Connections',
        data: points.map(p => p.inactive),
        borderColor: 'rgba(255, 99, 132, 1)',
        backgroundColor: 'rgba(255, 99, 132, 0.2)',
        fill: true,
      },
    ],
  };

  return (
    <section className="chart-card" aria-label={`${group} connections over time`}>
      <h3>{group} Connections Over Time</h3>
      {historyError && <p className="chart-note" role="alert">Could not load history: {historyError}</p>}
      <div className="chart-container">
        <Line data={chartData} options={CHART_OPTIONS} />
      </div>
    </section>
  );
};

export default ConnectionsChart;
