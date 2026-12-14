import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Loader2, Plus, RefreshCw } from 'lucide-react';
import SpeedTrendChart from '../components/SpeedTrendChart';
import { fetchReadings } from '../services/readingService';

const FILTERS = [
  { label: 'All', value: 'All' },
  { label: 'Within limit', value: 'Normal' },
  { label: 'Pending', value: 'Pending Review' },
  { label: 'Approved', value: 'Approved' },
  { label: 'Rejected', value: 'Rejected' },
];

const STATUS_META = {
  Normal: { label: 'Within limit', className: 'status-normal' },
  Overspeeding: { label: 'Overspeeding', className: 'status-overspeeding' },
  'Pending Review': { label: 'Pending', className: 'status-pending-review' },
  Approved: { label: 'Approved', className: 'status-approved' },
  Rejected: { label: 'Rejected', className: 'status-rejected' },
};

const EMPTY_SUMMARY = {
  total: 0,
  normal: 0,
  overspeeding: 0,
  pendingReview: 0,
  approved: 0,
  rejected: 0,
  speedThreshold: null,
};

function statusMeta(status) {
  return STATUS_META[status] || { label: status, className: 'status-rejected' };
}

function formatTime(iso) {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function Dashboard({ onStatsSync }) {
  const [readings, setReadings] = useState([]);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [statusFilter, setStatusFilter] = useState('All');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const loadDashboardData = useCallback(
    async ({ silent = false } = {}) => {
      if (silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setError(null);

      try {
        const data = await fetchReadings();
        const nextReadings = data.readings || [];
        const nextSummary = {
          ...EMPTY_SUMMARY,
          ...(data.summary || {}),
          speedThreshold: data.summary?.speedThreshold ?? data.speedThreshold ?? null,
        };
        setReadings(nextReadings);
        setSummary(nextSummary);
        if (onStatsSync) {
          onStatsSync(nextSummary.pendingReview || 0);
        }
      } catch (err) {
        setError(err.message || 'Failed to load dashboard data from backend.');
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [onStatsSync]
  );

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  const filteredReadings = useMemo(() => {
    if (statusFilter === 'All') {
      return readings;
    }
    return readings.filter((reading) => reading.status === statusFilter);
  }, [readings, statusFilter]);

  const visibleReadings = useMemo(() => filteredReadings.slice(0, 10), [filteredReadings]);

  const speedSummary = useMemo(() => {
    if (!readings.length) {
      return { average: null, peak: null };
    }
    const total = readings.reduce((acc, item) => acc + Number(item.speed || 0), 0);
    const peak = Math.max(...readings.map((item) => Number(item.speed || 0)));
    return { average: (total / readings.length).toFixed(1), peak };
  }, [readings]);

  const threshold =
    summary.speedThreshold !== null && summary.speedThreshold !== undefined
      ? summary.speedThreshold
      : null;
  const thresholdDisplay = threshold !== null ? `${threshold} km/h` : '—';
  const activeFilterLabel = FILTERS.find((filter) => filter.value === statusFilter)?.label;
  const pendingCount = summary.pendingReview || 0;

  return (
    <div className="stack-lg">
      <header className="page-header">
        <div className="page-header-main">
          <div className="title-row">
            <h1 className="page-title">Vehicle Monitoring</h1>
            <span className="limit-inline tabular-nums">Limit {thresholdDisplay}</span>
          </div>
          <p className="monitoring-summary">
            <span>
              <strong className="tabular-nums">{summary.total}</strong> readings
            </span>
            <span className="summary-sep" aria-hidden="true">
              ·
            </span>
            <span>
              <strong className="tabular-nums">{summary.normal}</strong> within limit
            </span>
            <span className="summary-sep" aria-hidden="true">
              ·
            </span>
            <span>
              <strong
                className={`tabular-nums${summary.overspeeding > 0 ? ' summary-over' : ''}`}
              >
                {summary.overspeeding}
              </strong>{' '}
              overspeeding
            </span>
          </p>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => loadDashboardData({ silent: true })}
            disabled={loading || refreshing}
          >
            <RefreshCw
              size={15}
              className={refreshing ? 'spinner' : ''}
              aria-hidden="true"
            />
            <span>{refreshing ? 'Refreshing…' : 'Refresh'}</span>
          </button>
          <Link to="/demo-controls" className="btn btn-primary">
            <Plus size={15} aria-hidden="true" />
            Simulate reading
          </Link>
        </div>
      </header>

      {error && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <div className="alert-body">
            <strong>Unable to load monitoring records.</strong> {error}
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-small"
            onClick={() => loadDashboardData()}
          >
            Retry
          </button>
        </div>
      )}

      {loading ? (
        <section className="card">
          <div className="empty-state">
            <Loader2 size={24} className="spinner" aria-hidden="true" />
            <p>Loading vehicle pass log…</p>
          </div>
        </section>
      ) : (
        <div className="monitor-grid">
          <section className="card pass-log" aria-label="Vehicle pass log">
            <div className="card-header">
              <div>
                <h2 className="card-title">Vehicle pass log</h2>
                <p className="card-subtitle tabular-nums">
                  {filteredReadings.length} reading{filteredReadings.length === 1 ? '' : 's'}
                  {statusFilter !== 'All' ? ` · ${activeFilterLabel}` : ''}
                </p>
              </div>

              <div className="filter-tabs" role="group" aria-label="Filter readings by status">
                {FILTERS.map((filter) => (
                  <button
                    key={filter.value}
                    type="button"
                    className={`filter-tab${statusFilter === filter.value ? ' active' : ''}`}
                    aria-pressed={statusFilter === filter.value}
                    onClick={() => setStatusFilter(filter.value)}
                  >
                    {filter.label}
                  </button>
                ))}
              </div>
            </div>

            {visibleReadings.length === 0 ? (
              <div className="empty-state">
                <h3>{readings.length === 0 ? 'No readings yet' : 'No matching readings'}</h3>
                <p>
                  {readings.length === 0
                    ? 'Submit a speed reading to start the pass log.'
                    : 'Try a different status filter.'}
                </p>
                {readings.length === 0 && (
                  <Link to="/demo-controls" className="btn btn-primary btn-small">
                    <Plus size={14} aria-hidden="true" />
                    Simulate reading
                  </Link>
                )}
              </div>
            ) : (
              <div className="table-wrapper">
                <table className="data-table pass-table">
                  <colgroup>
                    <col />
                    <col className="col-time" />
                    <col className="col-speed" />
                    <col className="col-status" />
                    <col className="col-action" />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>Vehicle</th>
                      <th>Time</th>
                      <th className="num">Speed</th>
                      <th>Status</th>
                      <th className="cell-right">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleReadings.map((reading) => {
                      const meta = statusMeta(reading.status);
                      const isPending = reading.status === 'Pending Review';
                      const hasChallan = Boolean(reading.challanId);
                      const needsCase = reading.isOverspeeding && !hasChallan && !isPending;
                      let actionLabel = null;
                      if (isPending) {
                        actionLabel = 'Review case';
                      } else if (hasChallan) {
                        actionLabel = 'View challan';
                      } else if (needsCase) {
                        actionLabel = 'Open case';
                      }

                      return (
                        <tr key={reading.id}>
                          <td>
                            <span className="cell-strong tabular-nums">{reading.vehicleId}</span>
                            <span className="cell-sub tabular-nums">{reading.readingId}</span>
                          </td>
                          <td className="cell-time tabular-nums">
                            {formatTime(reading.timestamp)}
                          </td>
                          <td
                            className={`num tabular-nums${
                              reading.isOverspeeding ? ' over' : ''
                            }`}
                          >
                            {reading.speed}
                            <span className="num-unit">km/h</span>
                          </td>
                          <td>
                            <span className={`status-badge ${meta.className}`}>{meta.label}</span>
                          </td>
                          <td className="cell-right">
                            {actionLabel ? (
                              <Link
                                to={`/review-queue?case=${reading.id}`}
                                className="row-action"
                              >
                                {actionLabel}
                              </Link>
                            ) : (
                              <span className="cell-empty">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {filteredReadings.length > visibleReadings.length && (
              <p className="table-foot tabular-nums">
                Showing the {visibleReadings.length} most recent of {filteredReadings.length}{' '}
                readings.
              </p>
            )}
          </section>

          <aside className="rail" aria-label="Monitoring summary">
            <section className={`card needs-review${pendingCount > 0 ? ' has-pending' : ''}`}>
              <div className="rail-head">
                <h2 className="card-title">Needs review</h2>
                {pendingCount > 0 && (
                  <span className="status-badge status-pending-review tabular-nums">
                    {pendingCount} pending
                  </span>
                )}
              </div>

              {pendingCount > 0 ? (
                <>
                  <p className="needs-count">
                    <strong className="tabular-nums">{pendingCount}</strong> case
                    {pendingCount === 1 ? '' : 's'} awaiting a decision
                  </p>
                  <Link to="/review-queue" className="btn btn-secondary btn-small">
                    Open review queue
                  </Link>
                </>
              ) : (
                <p className="needs-empty">No cases awaiting review.</p>
              )}

              {summary.approved > 0 && (
                <p className="rail-meta tabular-nums">
                  {summary.approved} approved with challan
                </p>
              )}
            </section>

            <section className="card chart-card" aria-label="Speed trend">
              <div className="card-header">
                <div>
                  <h2 className="card-title">Speed trend</h2>
                  <p className="card-subtitle tabular-nums">
                    {speedSummary.average !== null
                      ? `Avg ${speedSummary.average} · Peak ${speedSummary.peak} · Limit ${thresholdDisplay}`
                      : `No readings plotted · Limit ${thresholdDisplay}`}
                  </p>
                </div>
              </div>
              <SpeedTrendChart readings={readings} speedThreshold={threshold} compact />
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
