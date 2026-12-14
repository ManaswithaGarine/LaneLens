import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Loader2,
  Send,
  ShieldAlert,
} from 'lucide-react';
import { fetchSystemConfig, submitSpeedReading } from '../services/readingService';

const VEHICLE_OPTIONS = ['VH-101', 'VH-102', 'VH-103', 'VH-104', 'VH-105'];
const DEFAULT_THRESHOLD = 60;

const STATUS_META = {
  Normal: { label: 'Within limit', className: 'status-normal' },
  Overspeeding: { label: 'Overspeeding', className: 'status-overspeeding' },
  'Pending Review': { label: 'Pending', className: 'status-pending-review' },
  Approved: { label: 'Approved', className: 'status-approved' },
  Rejected: { label: 'Rejected', className: 'status-rejected' },
};

function statusMeta(status) {
  return STATUS_META[status] || { label: status, className: 'status-rejected' };
}

function classify(speed, threshold) {
  if (speed > threshold) {
    return { label: 'Overspeeding', variant: 'over' };
  }
  if (speed === threshold) {
    return { label: 'At the limit', variant: 'limit' };
  }
  return { label: 'Within limit', variant: 'normal' };
}

function formatTime(iso) {
  return new Date(iso).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function DemoControls({ onReadingSubmitted }) {
  const [selectedVehicle, setSelectedVehicle] = useState('VH-101');
  const [configuredThreshold, setConfiguredThreshold] = useState(null);
  const [configError, setConfigError] = useState(null);
  const [submittingKey, setSubmittingKey] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [recentSubmissions, setRecentSubmissions] = useState([]);
  const [customSpeed, setCustomSpeed] = useState('');

  useEffect(() => {
    let active = true;
    async function loadConfig() {
      try {
        const config = await fetchSystemConfig();
        if (active) {
          setConfiguredThreshold(config.speedThreshold);
          setConfigError(null);
        }
      } catch (err) {
        if (active) {
          setConfigError(err.message || 'Unable to load backend configuration.');
        }
      }
    }
    loadConfig();
    return () => {
      active = false;
    };
  }, []);

  const threshold = configuredThreshold ?? DEFAULT_THRESHOLD;
  const presets = [
    { key: 'within', speed: Math.max(1, threshold - 12) },
    { key: 'limit', speed: threshold },
    { key: 'over', speed: threshold + 15 },
  ].map((preset) => ({ ...preset, ...classify(preset.speed, threshold) }));

  const configReady = configuredThreshold !== null && !configError;
  const isBusy = submittingKey !== null;

  async function submitReading(rawSpeed, key) {
    if (isBusy) {
      return;
    }

    const speed = Number(rawSpeed);
    if (!Number.isFinite(speed) || speed <= 0 || speed > 350) {
      setFeedback({
        type: 'error',
        message: 'Invalid speed. Enter a value greater than 0 and up to 350 km/h.',
      });
      return;
    }

    setSubmittingKey(key);
    setFeedback(null);

    try {
      const result = await submitSpeedReading({ speed, vehicleId: selectedVehicle });
      if (typeof result.threshold === 'number') {
        setConfiguredThreshold(result.threshold);
      }

      const saved = result.reading;
      setRecentSubmissions((prev) => [saved, ...prev].slice(0, 6));
      setFeedback({
        type: saved.isOverspeeding ? 'warning' : 'success',
        reading: saved,
      });
      if (key === 'custom') {
        setCustomSpeed('');
      }
      if (onReadingSubmitted) {
        onReadingSubmitted();
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err.message || 'Backend request failed. Ensure the server is running.',
      });
    } finally {
      setSubmittingKey(null);
    }
  }

  function handleCustomSubmit(event) {
    event.preventDefault();
    submitReading(customSpeed, 'custom');
  }

  return (
    <div className="stack-lg">
      <header className="page-header">
        <div className="page-header-main">
          <div className="title-row">
            <h1 className="page-title">Simulator</h1>
            <span className="limit-inline tabular-nums">
              Limit{' '}
              {configuredThreshold !== null ? `${configuredThreshold} km/h` : 'loading…'}
            </span>
          </div>
        </div>
      </header>

      {configError && (
        <div className="alert alert-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <div className="alert-body">
            <strong>Backend configuration error.</strong> {configError}
          </div>
        </div>
      )}

      <section className="card control-form" aria-label="Speed reading simulator">
        <div className="card-header">
          <div>
            <h2 className="card-title">New reading</h2>
          </div>
        </div>

        <div className="control-form-body">
          <div className="form-row">
            <label className="field-inline">
              <span>Vehicle</span>
              <select
                className="select-input"
                value={selectedVehicle}
                onChange={(event) => setSelectedVehicle(event.target.value)}
                disabled={isBusy}
              >
                {VEHICLE_OPTIONS.map((vehicle) => (
                  <option key={vehicle} value={vehicle}>
                    {vehicle}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="preset-grid">
            {presets.map((preset) => {
              const loadingKey = submittingKey === preset.key;
              return (
                <button
                  key={preset.key}
                  type="button"
                  className={`speed-preset-btn speed-preset-${preset.variant}`}
                  onClick={() => submitReading(preset.speed, preset.key)}
                  disabled={!configReady || isBusy}
                  aria-busy={loadingKey}
                  aria-label={`Send ${preset.speed} km/h reading (${preset.label})`}
                >
                  <span className="speed-preset-top">
                    <span className="speed-preset-value tabular-nums">{preset.speed}</span>
                    <span className="speed-preset-unit">km/h</span>
                    {loadingKey ? (
                      <Loader2 size={17} className="spinner" aria-hidden="true" />
                    ) : (
                      <Send size={17} aria-hidden="true" />
                    )}
                  </span>
                  <span className={`preset-class preset-class-${preset.variant}`}>
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>

          <form className="custom-row" onSubmit={handleCustomSubmit}>
            <label className="field-inline grow" htmlFor="custom-speed">
              <span>Custom speed</span>
              <input
                id="custom-speed"
                type="number"
                className="text-input"
                min="1"
                max="350"
                step="1"
                inputMode="numeric"
                placeholder="1–350 km/h"
                value={customSpeed}
                onChange={(event) => setCustomSpeed(event.target.value)}
                disabled={isBusy}
              />
            </label>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={isBusy || customSpeed === ''}
            >
              {submittingKey === 'custom' ? (
                <Loader2 size={15} className="spinner" aria-hidden="true" />
              ) : (
                <Send size={15} aria-hidden="true" />
              )}
              <span>{submittingKey === 'custom' ? 'Sending…' : 'Send custom'}</span>
            </button>
          </form>

          {feedback && (
            <div
              className={`result-line result-${feedback.type}`}
              role={feedback.type === 'error' ? 'alert' : 'status'}
            >
              {feedback.type === 'error' ? (
                <AlertCircle size={17} aria-hidden="true" />
              ) : feedback.type === 'warning' ? (
                <ShieldAlert size={17} aria-hidden="true" />
              ) : (
                <CheckCircle2 size={17} aria-hidden="true" />
              )}

              {feedback.reading ? (
                <>
                  <span className="result-text tabular-nums">
                    <strong>{feedback.reading.readingId}</strong> · {feedback.reading.vehicleId} ·{' '}
                    {feedback.reading.speed} km/h ·{' '}
                    <span
                      className={`status-badge ${
                        statusMeta(feedback.reading.status).className
                      }`}
                    >
                      {statusMeta(feedback.reading.status).label}
                    </span>
                  </span>
                  {feedback.reading.status === 'Pending Review' && (
                    <Link
                      to={`/review-queue?case=${feedback.reading.id}`}
                      className="result-link"
                    >
                      Review case
                      <ArrowRight size={13} aria-hidden="true" />
                    </Link>
                  )}
                </>
              ) : (
                <span className="result-text">{feedback.message}</span>
              )}
            </div>
          )}
        </div>
      </section>

      {recentSubmissions.length > 0 && (
        <section className="card" aria-label="Session submissions">
          <div className="card-header">
            <div>
              <h2 className="card-title">Session submissions</h2>
              <p className="card-subtitle tabular-nums">
                {recentSubmissions.length} reading{recentSubmissions.length === 1 ? '' : 's'} this
                session
              </p>
            </div>
          </div>

          <div className="table-wrapper">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th className="num">Speed</th>
                  <th>Time</th>
                  <th>Status</th>
                  <th className="cell-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {recentSubmissions.map((item) => {
                  const meta = statusMeta(item.status);
                  const isPendingRow = item.status === 'Pending Review';
                  return (
                    <tr key={item.id}>
                      <td>
                        <span className="cell-strong tabular-nums">{item.vehicleId}</span>
                        <span className="cell-sub tabular-nums">{item.readingId}</span>
                      </td>
                      <td className={`num tabular-nums${item.isOverspeeding ? ' over' : ''}`}>
                        {item.speed}
                        <span className="num-unit">km/h</span>
                      </td>
                      <td className="cell-time tabular-nums">{formatTime(item.timestamp)}</td>
                      <td>
                        <span className={`status-badge ${meta.className}`}>{meta.label}</span>
                      </td>
                      <td className="cell-right">
                        {isPendingRow || item.challanId ? (
                          <Link
                            to={`/review-queue?case=${item.id}`}
                            className="row-action"
                          >
                            {isPendingRow ? 'Review case' : 'View challan'}
                            <ArrowRight size={13} aria-hidden="true" />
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
        </section>
      )}
    </div>
  );
}
