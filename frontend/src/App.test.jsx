import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import App from './App';

// jsdom no tiene canvas: se sustituye el gráfico por un elemento que muestra sus datos
vi.mock('react-chartjs-2', () => ({
  Line: ({ data }) => (
    <div data-testid="line-chart">
      {data.datasets[0].data.join(',')}|{data.datasets[1].data.join(',')}
    </div>
  ),
}));

// jsdom no implementa EventSource: se simula para controlar los mensajes
class FakeEventSource {
  static instances = [];
  constructor(url) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }
  emit(data) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
  fail() {
    this.onerror?.();
  }
  close() {}
}

const stream = () => FakeEventSource.instances[0];

const SETTINGS = { pollIntervalMs: 2000, idleThresholdSeconds: 60, groupBy: 'name' };
const billing = (active, inactive) => ({
  active, inactive, totalConnections: active + inactive, ageAvg: '120.00', idleAvg: '30.00',
});
const snapshot = (timestamp, instances) => ({ timestamp, settings: SETTINGS, instances });
const instance = (name, connections, extra = {}) => ({
  name, cluster: false, nodes: 1, error: null, connections, ...extra,
});

let fetchMock;

beforeEach(() => {
  FakeEventSource.instances = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  fetchMock = vi.fn(async () => ({
    ok: true,
    json: async () => ({
      pollIntervalMs: 2000,
      maxPoints: 1800,
      points: [{ t: 1000, active: 5, inactive: 0 }, { t: 3000, active: 4, inactive: 1 }],
    }),
  }));
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test('renders the cards and the settings from a single shared stream', () => {
  render(<App />);
  expect(screen.getByText(/waiting for data/i)).toBeInTheDocument();
  expect(FakeEventSource.instances).toHaveLength(1);
  expect(stream().url).toBe('/api/connections/stream');

  act(() => stream().emit(snapshot(5000, [instance('main', { billing: billing(2, 1) })])));

  expect(screen.getByRole('heading', { name: 'billing' })).toBeInTheDocument();
  expect(screen.getByText(/last update/i)).toBeInTheDocument();
  expect(screen.getByText(/inactive = idle ≥ 60 s/i)).toBeInTheDocument();
  // Con una sola instancia no se muestran pestañas
  expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
});

test('the chart loads the stored history and appends new points', async () => {
  render(<App />);
  act(() => stream().emit(snapshot(5000, [instance('main', { billing: billing(2, 1) })])));

  fireEvent.click(screen.getByRole('button', { name: /billing/ }));
  expect(fetchMock).toHaveBeenCalledWith('/api/history?instance=main&group=billing', expect.anything());

  // Histórico (t=1000, t=3000) + el punto del stream que llegó mientras tanto (t=5000)
  await waitFor(() => expect(screen.getByTestId('line-chart')).toHaveTextContent('5,4,2|0,1,1'));

  act(() => stream().emit(snapshot(7000, [instance('main', { billing: billing(3, 0) })])));
  expect(screen.getByTestId('line-chart')).toHaveTextContent('5,4,2,3|0,1,1,0');

  // Abrir el gráfico no crea otra suscripción
  expect(FakeEventSource.instances).toHaveLength(1);
});

test('switches between instances and flags the failing one', () => {
  render(<App />);
  act(() => stream().emit(snapshot(5000, [
    instance('cache', { billing: billing(1, 0) }),
    instance('sessions', {}, { error: 'connect ECONNREFUSED' }),
  ])));

  const tabs = screen.getAllByRole('button', { pressed: true });
  expect(tabs[0]).toHaveTextContent('cache');
  expect(screen.getByRole('heading', { name: 'billing' })).toBeInTheDocument();
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'sessions' }));
  expect(screen.getByRole('alert')).toHaveTextContent('connect ECONNREFUSED');
  expect(screen.queryByRole('heading', { name: 'billing' })).not.toBeInTheDocument();
  expect(screen.getByText(/no client connections/i)).toBeInTheDocument();
});

test('shows an error while the stream is down and clears it on recovery', () => {
  render(<App />);
  act(() => stream().fail());
  expect(screen.getByRole('alert')).toHaveTextContent(/lost connection/i);

  act(() => stream().emit(snapshot(5000, [instance('main', { billing: billing(1, 0) })])));
  expect(screen.queryByRole('alert')).not.toBeInTheDocument();
});
